"""Exercise the mock transport and real scanner contracts over loopback HTTP."""

import json
from threading import Thread
from time import monotonic, sleep
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.parse import quote
from urllib.request import build_opener, ProxyHandler, Request

from local_scanner import PREFIX, Storage, create_server, fixture, scanner


class LocalScannerHttpTests(unittest.TestCase):
    def setUp(self):
        self.server = create_server()
        self.thread = Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.base = f"http://127.0.0.1:{self.server.server_port}"
        self.client = build_opener(ProxyHandler({}))

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join()

    def request(self, path, payload=None, encoding="application/json"):
        if isinstance(payload, dict):
            payload = json.dumps(payload).encode()
        request = Request(self.base + path, data=payload, headers={"Content-Type": encoding})
        try:
            response = self.client.open(request, timeout=6)
        except HTTPError as error:
            response = error
        with response:
            return response.status, json.loads(response.read() or b"{}")

    def scan(self, kind, content=None):
        status, stage = self.request(f"{PREFIX}/scans/upload", {"mime": "application/pdf"})
        self.assertEqual(status, 201)
        upload = stage["upload"]
        boundary = "familykit-synthetic-fixture"
        parts = []
        for key, value in upload["fields"].items():
            parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{key}"\r\n\r\n{value}\r\n'.encode())
        parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="{kind}.pdf"\r\n'
                     'Content-Type: application/pdf\r\n\r\n'.encode() + (fixture(kind) if content is None else content) + b"\r\n")
        parts.append(f"--{boundary}--\r\n".encode())
        self.assertEqual(self.request(upload["url"], b"".join(parts), f"multipart/form-data; boundary={boundary}")[0], 204)
        path = f"{PREFIX}/scans/{stage['documentId']}"
        status, queued = self.request(path + "/complete", {"mime": "application/pdf", "fileName": kind + ".pdf",
                                                           "memberId": "", "reviewPending": True})
        self.assertEqual((status, queued["scanStatus"]), (202, "QUEUED"))
        end = monotonic() + 6
        while monotonic() < end:
            status, details = self.request(path)
            if status == 200 and details["scanStatus"] in {"READY", "FAILED", "VALIDATION_BLOCKED"}:
                return path, details
            sleep(0.05)
        self.fail(f"Mock scan {kind} did not complete")

    def test_wrapped_pdf_is_cleaned_before_scanning(self):
        wrapped = (b"--download\r\nContent-Type: application/pdf\r\n\r\n" + fixture("pan")
                   + b"\r\n--download\r\nContent-Type: application/json\r\n\r\n{}\r\n--download--\r\n")
        _, draft = self.scan("pan", wrapped)
        self.assertEqual(draft["scanStatus"], "READY")
        self.assertEqual(draft["validation"]["pageCount"], 2)

    def test_upload_retry_and_save_reopen_through_http(self):
        path, draft = self.scan("pan")
        self.assertEqual(draft["validation"]["pageCount"], 2)
        self.assertEqual(draft["extracted"]["details"][-1]["value"], "2000-01-02")
        draft["extracted"]["details"][0]["value"] = "Synthetic correction"
        response, saved = self.request(path + "/review", {"memberId": "PROFILE#SELF",
            "category": "Identity & Personal", "subcategory": "PAN Card", "extracted": draft["extracted"]})
        self.assertEqual(response, 200)
        self.assertEqual(self.request(path)[1]["extracted"], saved["extracted"])
        self.assertNotIn("extractionRun", saved)
        self.assertEqual(self.request(f"{PREFIX}/metrics")[1]["pan:retry"], 1)

    def test_fixture_recognition_and_failure_contracts(self):
        for kind, state, type_name in [
            ("aadhaar", "READY", "Aadhaar Card"),
            ("education", "READY", "Provisional Certificate"),
            ("novel", "READY", "Community Resource Commissioning Certificate"),
            ("partial", "READY", "Other Education Document"),
            ("failed", "FAILED", None),
        ]:
            with self.subTest(kind=kind):
                _, draft = self.scan(kind)
                self.assertEqual(draft["scanStatus"], state)
                self.assertEqual(draft.get("extracted", {}).get("documentType"), type_name)
                if kind == "novel":
                    self.assertEqual(len(draft["filingSuggestion"]["people"]), 2)
                    self.assertTrue(any(row["page"] == 2 for row in draft["additionalFields"]))
                if kind == "partial":
                    self.assertEqual(draft["extractionOutcome"], "complete")
                    self.assertTrue(draft["extracted"]["details"])
                    self.assertTrue(all(row["value"] for row in draft["extracted"]["details"]))

    def test_passport_save_and_reopen(self):
        path, draft = self.scan("passport")
        self.assertEqual(draft["scanStatus"], "READY")
        self.assertEqual(draft["filingSuggestion"]["subject"]["name"], "Synthetic Holder")
        extracted = draft["extracted"]
        fields = {row["fieldKey"]: row["value"] for row in extracted["details"]}
        self.assertEqual(fields, {"holderName": "Synthetic Holder", "dateOfBirth": "2000-01-02",
                                  "passportNumber": "TEST0123", "issueDate": "2022-02-04",
                                  "expiryDate": "2032-02-03", "address": "Fictional address"})
        self.assertNotIn("additionalFields", draft)
        self.assertEqual(draft["filingSuggestion"]["category"], "Identity & Personal")
        self.assertEqual(draft["filingSuggestion"]["subcategory"], "Passport")
        extracted["details"][0]["value"] = "Corrected Holder"
        before = self.request(f"{PREFIX}/metrics")[1]
        payload = {"memberId": "PROFILE#SELF", "category": "Identity & Personal", "subcategory": "Passport",
                   "extracted": extracted, "identityVerified": True}
        status, saved = self.request(path + "/review", payload)
        self.assertEqual(status, 200)
        reopened = self.request(path)[1]
        self.assertEqual(reopened["extracted"], saved["extracted"])
        self.assertEqual(reopened["extracted"]["title"], "Corrected Holder \u2013 Passport")
        self.assertEqual(self.request(f"{PREFIX}/metrics")[1], before)

    def test_passport_conflicting_numbers_block_review(self):
        _, draft = self.scan("passport-conflict")
        self.assertEqual(draft["scanStatus"], "VALIDATION_BLOCKED")
        self.assertEqual(draft["validation"]["verdict"], "separate_documents")
        self.assertNotIn("extracted", draft)

    def test_voter_id_save_and_reopen_with_masked_epic(self):
        path, draft = self.scan("voter")
        self.assertEqual(draft["scanStatus"], "READY")
        self.assertEqual(draft["filingSuggestion"]["subcategory"], "Voter ID")
        self.assertEqual(draft["filingSuggestion"]["category"], "Identity & Personal")
        extracted = draft["extracted"]
        self.assertEqual(extracted["documentType"], "Voter ID")
        self.assertEqual([(row["label"], row["value"]) for row in extracted["details"]], [
            ("Name", "Fixture Elector"), ("Voter ID number", "1234"),
            ("Mother's Name", "Fixture Relative"), ("Address", "Fictional locality"),
        ])
        self.assertNotIn("ZZZ0001234", json.dumps(draft))
        self.assertTrue(draft["canRevealVoterId"])
        self.assertEqual(self.request(path + "/review", {"action": "revealVoterId"}),
                         (200, {"number": "ZZZ0001234"}))
        self.assertNotIn("additionalFields", draft)
        payload = {"memberId": "PROFILE#SELF", "category": "Identity & Personal", "subcategory": "Voter ID",
                   "extracted": extracted, "identityVerified": True}
        extracted["details"][1]["value"] = "4321"
        self.assertEqual(self.request(path + "/review", payload)[0], 400)
        extracted["details"][1]["value"] = "1234"
        extracted["details"][2]["value"] = "Corrected Relative"
        before = self.request(f"{PREFIX}/metrics")[1]
        status, saved = self.request(path + "/review", payload)
        self.assertEqual(status, 200)
        reopened = self.request(path)[1]
        self.assertEqual(reopened["extracted"], saved["extracted"])
        self.assertEqual(reopened["extracted"]["details"][2]["label"], "Mother's Name")
        self.assertEqual(reopened["extracted"]["details"][2]["value"], "Corrected Relative")
        self.assertNotIn("ZZZ0001234", json.dumps(reopened))
        self.assertEqual(self.request(path + "/review", {"action": "revealVoterId"}),
                         (200, {"number": "ZZZ0001234"}))
        self.assertEqual(self.request(f"{PREFIX}/metrics")[1], before)

    def test_voter_id_conflicting_numbers_block_review(self):
        _, draft = self.scan("voter-conflict")
        self.assertEqual(draft["scanStatus"], "VALIDATION_BLOCKED")
        self.assertEqual(draft["validation"]["verdict"], "separate_documents")
        self.assertNotIn("extracted", draft)

    def test_rc_book_save_and_reopen(self):
        path, draft = self.scan("rc")
        self.assertEqual(draft["scanStatus"], "READY")
        self.assertEqual(draft["filingSuggestion"]["category"], "Vehicles")
        self.assertEqual(draft["filingSuggestion"]["subject"]["name"], "Fixture Owner")
        fields = {row["fieldKey"]: row for row in draft["extracted"]["details"]}
        self.assertEqual(fields["relative"]["label"], "D/O")
        self.assertEqual(fields["ownerName"]["label"], "Registered Keeper")
        self.assertEqual(fields["registrationNumber"]["label"], "Regn. Mark")
        self.assertEqual(fields["powerUnit"]["label"], "Motor number")
        self.assertEqual(fields["manufactureDate"]["value"], "2021-03")
        self.assertEqual(fields["chassisNumber"]["value"], "SYNTHETIC00001234")
        self.assertEqual(fields["financierName"]["value"], "Fixture Finance")
        self.assertNotIn("emi", fields)
        self.assertNotIn("registrationValidity", fields)
        self.assertNotIn("additionalFields", draft)
        self.assertEqual(draft["extracted"]["title"], "ZZ00AA1234 \u2013 RC Book")
        payload = {"memberId": "PROFILE#SELF", "category": "Vehicles", "subcategory": "RC Book",
                   "extracted": draft["extracted"], "identityVerified": True}
        fields["manufactureDate"]["value"] = "invalid"
        self.assertEqual(self.request(path + "/review", payload)[0], 400)
        fields["manufactureDate"]["value"] = "2021"
        before = self.request(f"{PREFIX}/metrics")[1]
        status, saved = self.request(path + "/review", payload)
        self.assertEqual(status, 200)
        self.assertEqual(saved["category"], "Vehicles")
        self.assertEqual(self.request(path)[1]["extracted"], saved["extracted"])
        self.assertEqual(self.request(f"{PREFIX}/metrics")[1], before)

    def test_rc_book_conflicts_and_uncertain_identifiers(self):
        _, conflict = self.scan("rc-conflict")
        self.assertEqual(conflict["scanStatus"], "VALIDATION_BLOCKED")
        self.assertEqual(conflict["validation"]["verdict"], "separate_documents")
        _, uncertain = self.scan("rc-uncertain")
        self.assertEqual(uncertain["scanStatus"], "READY")
        self.assertEqual(uncertain["extractionOutcome"], "partial")
        self.assertNotIn("chassisNumber", [row["fieldKey"] for row in uncertain["extracted"]["details"]])

    def test_gemini_ration_card_uses_dedicated_validation_and_extraction(self):
        code = scanner(Storage())
        discovery = SimpleNamespace(require_payload=lambda: {"documentType": "Rice Card"})
        extract_document = code["extract_document"]
        with patch.dict(code, {"extract_document": lambda client, request: (
            extract_document(client, request) if request.scope == "ration_card_extraction" else discovery
        )}), patch.object(code["extraction_trace"], "record_result"):
            run = {"provider": "gemini"}
            extracted, _, filing = code["extract"](fixture("ration"), "application/pdf", run)
            self.assertEqual(extracted["familyMembers"], ["Fixture Head", "Fixture Member"])
            self.assertEqual(filing["subcategory"], "Ration Card")
            review = code["ration_card_extraction"].for_review(extracted)
            self.assertEqual(review["details"][0]["value"], "1234")
            with self.assertRaises(code["UploadValidationBlocked"]):
                code["extract"](fixture("ration-conflict"), "application/pdf", run)

    def test_ration_card_save_reopen_and_family_suggestions(self):
        path, draft = self.scan("ration")
        self.assertEqual(draft["scanStatus"], "READY")
        self.assertEqual(draft["filingSuggestion"]["category"], "Family")
        self.assertEqual(draft["filingSuggestion"]["subject"]["name"], "Fixture Head")
        self.assertEqual(draft["filingSuggestion"]["people"], [{"name": "Fixture Member", "filingRole": "related"}])
        extracted = draft["extracted"]
        self.assertEqual(extracted["familyMembers"], ["Fixture Head", "Fixture Member"])
        self.assertEqual(extracted["details"][0]["value"], "1234")
        self.assertNotIn("SYNTHETIC001234", json.dumps(draft))
        self.assertTrue(draft["canRevealRationCard"])
        self.assertEqual(self.request(path + "/review", {"action": "revealRationCard"}),
                         (200, {"number": "SYNTHETIC001234"}))
        self.assertNotIn("Excluded", json.dumps(draft))
        self.assertNotIn("additionalFields", draft)
        payload = {"memberId": "PROFILE#SELF", "category": "Family", "subcategory": "Ration Card",
                   "extracted": extracted, "identityVerified": True}
        extracted["familyMembers"][1] = "Fixture Member 1234"
        self.assertEqual(self.request(path + "/review", payload)[0], 400)
        extracted["familyMembers"][1] = "Corrected Member"
        payload["linkedMemberIds"] = ["unrecognized-member"]
        self.assertEqual(self.request(path + "/review", payload)[0], 400)
        payload["linkedMemberIds"] = ["synthetic-related-member"]
        before = self.request(f"{PREFIX}/metrics")[1]
        status, saved = self.request(path + "/review", payload)
        self.assertEqual(status, 200)
        self.assertEqual(saved["category"], "Family")
        reopened = self.request(path)[1]
        self.assertEqual(reopened["linkedMemberIds"], ["synthetic-related-member"])
        self.assertEqual(reopened["extracted"]["familyMembers"], ["Fixture Head", "Corrected Member"])
        self.assertEqual(reopened["extracted"], saved["extracted"])
        self.assertEqual(self.request(f"{PREFIX}/metrics")[1], before)

    def test_ration_card_conflict_blocks_review(self):
        _, conflict = self.scan("ration-conflict")
        self.assertEqual(conflict["scanStatus"], "VALIDATION_BLOCKED")
        self.assertEqual(conflict["validation"]["verdict"], "separate_documents")

    def test_gemini_birth_certificate_recovers_missing_fields(self):
        code = scanner(Storage())
        discovery = SimpleNamespace(require_payload=lambda: {
            "documentType": "Birth Certificate",
            "subject": {"name": "Fixture Child", "dateOfBirth": "2020-02-01"},
        })
        recovered = {
            "confirmedBirthCertificate": True,
            "fields": {"childName": "Different Name", "dateOfBirth": "2020-02-02",
                       "motherName": "Fixture Mother", "fatherName": "Fixture Father",
                       "registrationNumber": "QA-123456", "placeOfBirth": "Fixture Town",
                       "gender": "Male", "issueDate": "2020-02-03", "issuingAuthority": "Fixture Council"},
            "labels": {"registrationNumber": "Entry reference"},
        }
        with patch.dict(code), patch.object(code["extraction_trace"], "record_result"):
            code["extract_document"] = lambda *_: discovery
            for response in (recovered, {"confirmedBirthCertificate": False}, None):
                with self.subTest(response=response):
                    def retry(*args):
                        self.assertEqual(args[-1], "birth_certificate_extraction")
                        if response is None:
                            raise code["ExtractionError"]("test_failure")
                        return response

                    code["read_extraction"] = retry
                    extracted, _, filing = code["extract"](
                        fixture("birth"), "application/pdf", {"provider": "gemini", "runId": "test"},
                    )
                    rows = extracted["details"]
                    self.assertEqual(len(rows), 9 if response is recovered else 2)
                    self.assertEqual(filing["subject"], {"name": "Fixture Child", "dateOfBirth": "2020-02-01"})
                    if response is recovered:
                        self.assertEqual(rows[4]["label"], "Entry reference")
                        self.assertEqual(rows[4]["value"], "QA-123456")

    def test_birth_certificate_all_fields_and_suggested_child(self):
        _, draft = self.scan("birth")
        self.assertEqual(draft["scanStatus"], "READY")
        self.assertEqual(draft["filingSuggestion"]["subject"], {"name": "Fixture Child", "dateOfBirth": "2020-02-01"})
        self.assertEqual(draft["extracted"]["childNameSource"], "extracted")
        details = draft["extracted"]["details"]
        self.assertEqual([row["fieldKey"] for row in details], [
            "childName", "dateOfBirth", "motherName", "fatherName", "registration number",
            "placeOfBirth", "gender", "issueDate",
        ])
        self.assertEqual([details[i]["value"] for i in (1, 4)], ["2020-02-01", "SYNTHETIC1234"])
        self.assertNotIn("Excluded", json.dumps(draft))
        self.assertNotIn("additionalFields", draft)

    def test_gemini_caste_certificate_routes_to_dedicated_extractor(self):
        code = scanner(Storage())
        discovery = SimpleNamespace(require_payload=lambda: {"documentType": "Community Certificate"})
        extract_document = code["extract_document"]
        with patch.dict(code, {"extract_document": lambda client, request: (
            extract_document(client, request) if request.scope == "caste_certificate_extraction" else discovery
        )}), patch.object(
            code["extraction_trace"], "record_result",
        ):
            extracted, _, filing = code["extract"](
                fixture("caste-integrated"), "application/pdf", {"provider": "gemini"},
            )
        self.assertEqual(extracted["documentType"], "Caste Certificate")
        self.assertEqual(len(extracted["details"]), 10)
        self.assertEqual(filing["subcategory"], "Caste Certificate")

    def test_caste_certificate_review_save_and_reopen(self):
        path, draft = self.scan("caste-integrated")
        self.assertEqual(draft["scanStatus"], "READY")
        fields = draft["extracted"]
        self.assertEqual(fields["documentType"], "Caste Certificate")
        self.assertEqual([row["fieldKey"] for row in fields["details"]], ["holderName", "relativeName",
            "community", "category", "subCaste", "dateOfBirth", "caste certificate number", "nativePlace",
            "issueDate", "issuingAuthority"])
        self.assertEqual(fields["details"][1]["label"], "Guardian's name")
        self.assertEqual(fields["details"][6]["value"], "2345")
        self.assertTrue(draft["canRevealCasteCertificate"])
        self.assertNotIn("QA-CERT-012345", json.dumps(draft))
        self.assertEqual(self.request(path + "/review", {"action": "revealCasteCertificate"}),
                         (200, {"number": "QA-CERT-012345"}))
        self.assertEqual(draft["filingSuggestion"]["subject"], {"name": "Fixture Holder", "dateOfBirth": "1980-01-01"})
        self.assertNotIn("additionalFields", draft)
        self.assertNotIn("Excluded", json.dumps(draft))
        self.assertNotIn("expiryDate", json.dumps(draft))
        before = self.request(f"{PREFIX}/metrics")[1]
        fields["details"][0]["value"] = "Corrected Holder"
        status, saved = self.request(path + "/review", {"memberId": "PROFILE#SELF",
            "category": "Identity & Personal", "subcategory": "Caste Certificate",
            "extracted": fields, "identityVerified": True})
        self.assertEqual(status, 200)
        reopened = self.request(path)[1]["extracted"]
        self.assertEqual(reopened, saved["extracted"])
        self.assertTrue(reopened["title"].startswith("Corrected Holder"))
        self.assertEqual(self.request(f"{PREFIX}/metrics")[1], before)

    def test_caste_certificate_partial_and_unconfirmed(self):
        _, partial = self.scan("caste-paper")
        self.assertEqual(partial["scanStatus"], "READY")
        self.assertEqual(len(partial["extracted"]["details"]), 6)
        _, blocked = self.scan("caste-unconfirmed")
        self.assertEqual(blocked["scanStatus"], "VALIDATION_BLOCKED")

    def test_income_ews_certificate_filing_and_reopen(self):
        for kind, document_type, number_of_fields in (
            ("income-certificate", "Income Certificate", 9), ("ews-certificate", "EWS Certificate", 11),
        ):
            with self.subTest(kind=kind):
                path, draft = self.scan(kind)
                self.assertEqual(draft["scanStatus"], "READY")
                self.assertEqual(draft["filingSuggestion"]["subject"]["name"], "Fixture Holder")
                fields = draft["extracted"]
                self.assertEqual(fields["documentType"], document_type)
                self.assertEqual(len(fields["details"]), number_of_fields)
                values = {row["fieldKey"]: row["value"] for row in fields["details"]}
                self.assertEqual(values["certificate number"], "5432")
                self.assertEqual(values["financialYear"], "2023–24")
                self.assertEqual(values["validity"], "Valid until 31 March 2025")
                self.assertEqual(values.get("validityYear"), "2024–25" if kind == "ews-certificate" else None)
                self.assertEqual(fields["details"][1]["label"], "Mother's name")
                self.assertNotIn("additionalFields", draft)
                self.assertNotIn("Excluded", json.dumps(draft))
                before = self.request(f"{PREFIX}/metrics")[1]
                status, saved = self.request(path + "/review", {"memberId": "PROFILE#SELF",
                    "category": "Identity & Personal", "subcategory": document_type,
                    "extracted": fields, "identityVerified": True})
                self.assertEqual(status, 200)
                self.assertEqual(self.request(path)[1]["extracted"], saved["extracted"])
                self.assertEqual(self.request(f"{PREFIX}/metrics")[1], before)

    def test_unverified_income_ews_certificate_stops_before_extraction(self):
        _, draft = self.scan("ambiguous-income-ews")
        self.assertEqual(draft["scanStatus"], "VALIDATION_BLOCKED")
        self.assertEqual(draft["validation"]["verdict"], "unverified_certificate")
        self.assertNotIn("extracted", draft)

    def test_income_ews_explicit_validity_only(self):
        import income_ews_extraction as certificates

        fields = {"financialYear": "2023–24", "issueDate": "2024-06-01", "expiryDate": "2025-06-01"}
        for document_type in certificates.FIELDS:
            with self.subTest(document_type=document_type):
                extracted = certificates.from_model(document_type, fields)
                self.assertEqual([row["fieldKey"] for row in extracted["details"]], ["financialYear", "issueDate"])
        applicable = certificates.from_model(certificates.INCOME, {**fields, "validity": "Applicable for FY 2025–26"})
        self.assertEqual(applicable["details"][-1]["value"], "Applicable for FY 2025–26")
        ews = certificates.from_model(certificates.EWS, {"validityYear": "2025–26", "validity": "2025–26"})
        self.assertEqual([row["fieldKey"] for row in ews["details"]], ["validityYear"])

    def test_income_certificate_disambiguates_date_and_omits_designation(self):
        import income_ews_extraction as certificates

        fields = {"issueDate": "2022-06-14", "issuingAuthority": "Deputy Tahsildar"}
        extracted = certificates.from_model(certificates.INCOME, fields, {
            "issueDate": "Date:", "issuingAuthority": "Designation",
        })
        self.assertEqual(extracted["details"], [
            {"fieldKey": "issueDate", "label": "Date of issue", "value": "2022-06-14"},
        ])
        extracted = certificates.from_model(certificates.INCOME, {
            **fields, "issuingAuthority": "Fixture Revenue Office",
        }, {"issueDate": "Issued on", "issuingAuthority": "Issuing office"})
        self.assertEqual([row["label"] for row in extracted["details"]], ["Issued on", "Issuing office"])
        self.assertEqual(certificates.project_saved(extracted), extracted)

    def test_income_certificate_preserves_printed_captions(self):
        import income_ews_extraction as certificates

        extracted = certificates.from_model(certificates.INCOME, {
            "holderName": "Demo Person", "annualIncome": "INR 120000",
            "certificateNumber": "QA-123456", "applicationNumber": "APP-123",
        }, {"holderName": "Certified in favour of", "annualIncome": "Total income per annum",
            "certificateNumber": "Certificate Serial", "validity": "Valid until"})
        self.assertEqual(certificates.project_saved(extracted), extracted)
        rows = certificates.for_review(extracted)["details"]
        self.assertEqual([row["label"] for row in rows],
                         ["Certified in favour of", "Total income per annum", "Certificate Serial"])
        self.assertEqual(rows[-1]["value"], "3456")

    def test_bank_details_reveal_save_reopen_and_duplicates(self):
        path, draft = self.scan("bank-passbook")
        self.assertEqual(draft["scanStatus"], "READY")
        self.assertEqual(draft["filingSuggestion"]["subcategory"], "Bank Accounts")
        self.assertEqual(len(draft["filingSuggestion"]["people"]), 2)
        fields = draft["extracted"]
        self.assertEqual(len(fields["details"]), 9)
        self.assertNotIn("000012345678", json.dumps(draft))
        self.assertNotIn("Excluded", json.dumps(draft))
        self.assertEqual(self.request(path + "/review", {"action": "revealBankAccount"})[1],
                         {"number": "000012345678"})
        before = self.request(f"{PREFIX}/metrics")[1]
        status, saved = self.request(path + "/review", {"memberId": "PROFILE#SELF",
            "linkedMemberIds": ["synthetic-related-member"], "category": "Money", "subcategory": "Bank Accounts",
            "extracted": fields, "identityVerified": True})
        self.assertEqual(status, 200)
        self.assertEqual(self.request(path)[1]["extracted"], saved["extracted"])
        self.assertEqual(self.request(f"{PREFIX}/metrics")[1], before)
        listed = self.request(f"{PREFIX}/scans")[1]["documents"]
        account = next(row for row in listed if row["documentId"] == saved["documentId"])
        self.assertEqual(account["bankSummary"]["suffix"], "5678")
        self.assertEqual(account["bankSummary"]["accountType"], "Current")
        self.assertNotIn("000012345678", json.dumps(listed))
        statement_path, statement = self.scan("bank-statement")
        self.assertEqual(statement["extracted"]["documentType"], "Bank Details")
        status, duplicate = self.request(statement_path + "/review", {"duplicateAction": "check"})
        self.assertEqual((status, duplicate["duplicate"]["kind"]), (409, "verified"))
        self.assertEqual(duplicate["duplicate"]["candidates"][0]["documentId"], saved["documentId"])
        _, cheque = self.scan("bank-cheque")
        self.assertEqual(cheque["extracted"]["documentType"], "Bank Details")
        self.assertFalse({"micr", "ownership", "accountType"} &
                         {row["fieldKey"] for row in cheque["extracted"]["details"]})

    def test_birth_certificate_name_optional_and_editable_on_same_record(self):
        for entered in ("", "Entered Child"):
            with self.subTest(entered=entered):
                path, draft = self.scan("birth-manual" if entered else "birth-unnamed")
                self.assertEqual(draft["extracted"]["title"], "Birth Certificate")
                self.assertEqual(draft["extracted"]["details"][0]["value"], "")
                self.assertNotIn("hospitalName", [row["fieldKey"] for row in draft["extracted"]["details"]])
                fields = draft["extracted"]
                fields["details"][0]["value"] = entered
                data = {"memberId": "synthetic-related-member", "category": "Family", "subcategory": "Birth Certificate",
                        "extracted": fields, "identityVerified": True}
                status, saved = self.request(path + "/review", data)
                if status == 409 and saved.get("duplicate", {}).get("kind") == "possible":
                    status, saved = self.request(path + "/review", {**data, "duplicateAction": "keepBoth"})
                self.assertEqual(status, 200, saved)
                self.assertEqual(saved["extracted"]["childNameSource"], "user_entered" if entered else None)
                before = self.request(f"{PREFIX}/metrics")[1]
                status, updated = self.request(path + "/review", {"action": "updateBirthCertificateName",
                    "expectedChildName": entered, "childName": "Updated Child"})
                self.assertEqual(status, 200)
                self.assertEqual(updated["documentId"], saved["documentId"])
                self.assertEqual(updated["memberId"], "synthetic-related-member")
                self.assertEqual(self.request(path)[1]["extracted"], updated["extracted"])
                self.assertEqual(self.request(f"{PREFIX}/metrics")[1], before)

    def test_dynamic_correction_preserves_source_on_reopen(self):
        path, draft = self.scan("novel")
        extra = draft["additionalFields"][0]
        payload = {"memberId": "PROFILE#SELF", "category": "Other Documents",
                   "subcategory": draft["extracted"]["documentType"], "extracted": draft["extracted"]}
        payload["additionalCorrections"] = {"unknown-field": "Fictional value"}
        self.assertEqual(self.request(path + "/review", payload)[0], 400)
        payload["additionalCorrections"] = {extra["id"]: "Fictional correction"}
        self.assertEqual(self.request(path + "/review", payload)[0], 200)
        reopened = self.request(path)[1]
        saved = next(row for row in reopened["additionalFields"] if row["id"] == extra["id"])
        self.assertEqual(saved["originalValue"], extra["originalValue"])
        self.assertEqual(saved["correctedValue"], "Fictional correction")
        self.assertNotIn("candidateSnapshot", reopened)

    def test_unfamiliar_certificate_labels_reach_review(self):
        _, draft = self.scan("class-ten-alternate")
        self.assertEqual(draft["extracted"]["documentType"], "Marks Memo")
        self.assertEqual(draft["extracted"]["details"][0]["value"], "Fixture Learner")
        self.assertNotIn("additionalFields", draft)

    def test_gemini_household_routes_invoices_and_warranties_to_structured_extraction(self):
        code = scanner(Storage())
        extract_document = code["extract_document"]
        for fixture_name, kind in (("household-invoice", "Purchase Invoice"),
                                   ("household-warranty", "Manufacturer Warranty"),
                                   ("household-extended", "Extended Warranty")):
            with self.subTest(kind=kind):
                discovery = SimpleNamespace(require_payload=lambda: {"documentType": kind})
                with patch.dict(code, {"extract_document": lambda client, request: (
                    extract_document(client, request) if request.scope == "household_document_extraction" else discovery
                )}), patch.object(code["extraction_trace"], "record_result"):
                    extracted, _, filing = code["extract"](
                        fixture(fixture_name), "application/pdf", {"provider": "gemini"},
                    )
                self.assertEqual(extracted["documentType"], kind)
                self.assertEqual(filing["category"], "Invoice & Warranties")
                self.assertEqual(extracted["products"][0]["serialNumber"], "QATEST1234")
                if kind == "Purchase Invoice":
                    self.assertEqual(len(extracted["products"]), 3)
                    self.assertEqual(extracted["invoice"]["invoiceNumber"], "QA-INV-1234")
                else:
                    self.assertEqual(extracted["products"][0]["warranties"][0]["type"], kind)

    def test_household_invoice_automatically_links_existing_warranty_by_serial(self):
        warranty_path, warranty = self.scan("household-warranty")
        invoice_path, invoice = self.scan("household-invoice")
        for path, draft in ((warranty_path, warranty), (invoice_path, invoice)):
            status, _ = self.request(path + "/review", {
                "memberId": "PROFILE#SELF", "category": "Invoice & Warranties",
                "subcategory": draft["extracted"]["documentType"], "extracted": draft["extracted"],
            })
            self.assertEqual(status, 200)
        _, listing = self.request(f"{PREFIX}/scans?household=1")
        self.assertEqual(len(listing["devices"]), 1)
        asset = listing["devices"][0]["assetId"]
        _, view = self.request(f"{PREFIX}/scans?household={quote(asset)}")
        self.assertEqual({row["documentId"] for row in view["documents"]},
                         {warranty["documentId"], invoice["documentId"]})
        self.assertEqual(self.request(warranty_path + "/original")[0], 200)
        self.assertEqual(self.request(invoice_path + "/original")[0], 200)

    def test_service_receipt_links_to_purchase_and_warranty_without_changing_purchase_price(self):
        saved = []
        for kind in ("household-warranty", "household-invoice", "service-receipt"):
            path, draft = self.scan(kind)
            status, result = self.request(path + "/review", {
                "memberId": "PROFILE#SELF", "category": "Invoice & Warranties",
                "subcategory": draft["extracted"]["documentType"], "extracted": draft["extracted"],
            })
            self.assertEqual(status, 200)
            saved.append(result)
        asset = saved[-1]["household"]["links"][0]["assetId"]
        _, view = self.request(f"{PREFIX}/scans?household={quote(asset)}")
        documents = {item["documentType"]: item for item in view["documents"]}
        self.assertEqual(set(documents), {"Purchase Invoice", "Manufacturer Warranty", "Service Receipt"})
        self.assertEqual(documents["Purchase Invoice"]["purchase"]["purchasePrice"], "40000")
        self.assertEqual(documents["Service Receipt"]["purchase"], {})
        self.assertEqual(next(row["value"] for row in documents["Service Receipt"]["details"]
                              if row["fieldKey"] == "totalAmount"), "0")

    def test_delete_household_device_keeps_its_saved_originals(self):
        warranty_path, warranty = self.scan("household-warranty")
        invoice_path, invoice = self.scan("household-invoice")
        for path, draft in ((warranty_path, warranty), (invoice_path, invoice)):
            status, _ = self.request(path + "/review", {
                "memberId": "PROFILE#SELF", "category": "Invoice & Warranties",
                "subcategory": draft["extracted"]["documentType"], "extracted": draft["extracted"],
            })
            self.assertEqual(status, 200)

        _, listing = self.request(f"{PREFIX}/scans?household=1")
        self.assertEqual(len(listing["devices"]), 1)
        asset_id = quote(listing["devices"][0]["assetId"])
        request = Request(f"{self.base}{PREFIX}/scans/{asset_id}", method="DELETE")
        for _ in range(2):
            with self.client.open(request, timeout=6) as response:
                self.assertEqual(response.status, 200)

        self.assertEqual(self.request(f"{PREFIX}/scans?household=1")[1]["devices"], [])
        self.assertEqual(self.request(f"{PREFIX}/scans?household={asset_id}")[0], 404)
        for path in (warranty_path, invoice_path):
            self.assertFalse(self.request(path)[1]["householdLinked"])
            self.assertEqual(self.request(path + "/original")[0], 200)

    def test_household_warranty_can_be_filed_without_a_device(self):
        path, draft = self.scan("household-warranty")
        product = draft["extracted"]["products"][0]
        self.assertEqual(product["purchaseDate"], "2025-01-15")
        self.assertEqual(product["dealerName"], "Fixture Dealer")
        self.assertEqual(product["dealerAddress"], "24 Fixture Market")
        status, saved = self.request(path + "/review", {
            "memberId": "PROFILE#SELF", "category": "Invoice & Warranties",
            "subcategory": "Manufacturer Warranty", "extracted": draft["extracted"],
        })
        self.assertEqual(status, 200)
        self.assertFalse(saved["householdLinked"])
        self.assertEqual(self.request(path)[1]["extracted"], draft["extracted"])
        self.assertEqual(self.request(f"{PREFIX}/scans?household=1")[1]["devices"], [])

    def test_household_invoice_multiple_assets_and_separate_warranties(self):
        def save(path, draft, devices, keep_separate=False):
            return self.request(path + "/review", {"memberId": "PROFILE#SELF",
                "category": "Invoice & Warranties", "subcategory": draft["extracted"]["documentType"],
                "extracted": draft["extracted"], "householdDevices": devices,
                "keepSeparateWarranty": keep_separate})

        invoice_path, invoice = self.scan("household-invoice")
        self.assertEqual(invoice["scanStatus"], "READY")
        self.assertEqual([product["purchasePrice"] for product in invoice["extracted"]["products"]],
                         ["40000", "28000", "22000"])
        self.assertEqual(save(invoice_path, invoice, [])[0], 400)
        status, saved = save(invoice_path, invoice, ["new", "new", "new"])
        self.assertEqual(status, 200)
        links = saved["household"]["links"]
        self.assertEqual(len({link["assetId"] for link in links}), 3)
        self.assertTrue(all(link["documents"][0]["documentId"] == saved["documentId"] for link in links))
        tv = links[0]["assetId"]

        warranty_path, warranty = self.scan("household-warranty")
        self.assertTrue(any(device["assetId"] == tv and device["matches"] == ["serial"]
                            for device in warranty["household"]["devices"]))
        self.assertEqual(save(warranty_path, warranty, ["new"])[0], 400)
        self.assertEqual(save(warranty_path, warranty, [tv])[0], 200)
        extended_path, extended = self.scan("household-extended")
        self.assertEqual(save(extended_path, extended, [tv])[0], 400)
        self.assertEqual(save(extended_path, extended, [tv], keep_separate=True)[0], 200)
        calls = self.request(f"{PREFIX}/metrics")[1]
        documents = self.request(invoice_path)[1]["household"]["links"][0]["documents"]
        self.assertEqual({document["documentType"] for document in documents},
                         {"Purchase Invoice", "Manufacturer Warranty", "Extended Warranty"})
        self.assertEqual(self.request(f"{PREFIX}/metrics")[1], calls)

        _, listing = self.request(f"{PREFIX}/scans?household=1")
        self.assertEqual(len(listing["devices"]), 3)
        asset_views = [self.request(f"{PREFIX}/scans?household={quote(link['assetId'])}")[1] for link in links]
        invoices = [next(doc for doc in view["documents"] if doc["documentType"] == "Purchase Invoice")
                    for view in asset_views]
        self.assertEqual([invoice["purchase"]["purchasePrice"] for invoice in invoices], ["40000", "28000", "22000"])
        self.assertEqual(len({invoice["documentId"] for invoice in invoices}), 1)
        self.assertEqual(len(asset_views[0]["documents"]), 3)
        manufacturer = next(doc for doc in asset_views[0]["documents"] if doc["documentType"] == "Manufacturer Warranty")
        self.assertEqual(manufacturer["warranties"][0]["components"][0]["duration"], "5 years")
        unlink = {"action": "unlinkHouseholdDocument", "assetId": tv, "revision": "stale"}
        self.assertEqual(self.request(invoice_path + "/review", unlink)[0], 409)
        unlink["revision"] = invoices[0]["revision"]
        self.assertEqual(self.request(invoice_path + "/review", unlink), (200, {"unlinked": True}))
        self.assertEqual(self.request(invoice_path + "/original")[0], 200)
        for link in links[1:]:
            view = self.request(f"{PREFIX}/scans?household={quote(link['assetId'])}")[1]
            self.assertEqual(view["documents"][0]["documentId"], invoices[0]["documentId"])
        self.assertEqual(self.request(f"{PREFIX}/scans?household={quote(tv)}")[0], 200)
        fridge = links[1]["assetId"]
        view = self.request(f"{PREFIX}/scans?household={quote(fridge)}")[1]
        self.assertEqual(self.request(invoice_path + "/review", {
            "action": "unlinkHouseholdDocument", "assetId": fridge, "revision": view["documents"][0]["revision"],
        })[0], 200)
        self.assertEqual(self.request(f"{PREFIX}/scans?household={quote(fridge)}")[1]["documents"], [])
        self.assertEqual(self.request(invoice_path + "/original")[0], 200)

    def test_education_omits_unprinted_intermediate_stream_and_keeps_marks(self):
        code = scanner(Storage())
        first = {"documentType": "Marks Memo", "fields": {
            "qualification": "Intermediate", "specialization": "HE", "institution": "Fixture College",
        }, "printedStreamEvidence": "HE passed", "fieldLabels": {"institution": "Principal"},
            "totals": {"marksObtained": "943"}}
        second = {"streamSubjects": ["Mathematics IA", "Mathematics IB", "Physics", "Chemistry"],
                  "totals": {"marksObtained": "1000"}}
        with patch.dict(code):
            code["read_extraction"] = lambda *args: second if args[-1] == "education_marks_recovery" else first
            extracted = code["extract_academic_document"]({})
        rows = {row["fieldKey"]: (row["label"], row["value"]) for row in extracted["details"]}
        self.assertEqual(rows["institution"], ("School / College name", "Fixture College"))
        self.assertNotIn("specialization", rows)
        self.assertEqual(rows["marksObtained"][1], "943")

    def test_education_recovers_printed_aggregate_without_removing_printed_grade(self):
        code = scanner(Storage())
        first = {"documentType": "Marks Memo", "fields": {"studentName": "Fixture Learner", "grade": "A"}}
        second = {"totals": {"marksObtained": 943}, "fieldLabels": {"marksObtained": "Grand Total"}}
        with patch.dict(code), patch.object(code["extraction_trace"], "record_result"):
            code["read_extraction"] = lambda *args: second if args[-1] == "education_marks_recovery" else first
            extracted = code["extract_academic_document"]({})
        self.assertIn({"fieldKey": "marksObtained", "label": "Grand Total", "value": "943"}, extracted["details"])
        self.assertEqual(code["education_extraction"].field_values(extracted)["grade"], "A")

    def test_ssc_recovers_only_available_printed_birth_date(self):
        code = scanner(Storage())
        for kind, qualification in (("SSC Certificate", "SSC"), ("Marks Memo", "Class X")):
            for recovery, expected in (
                ({"dateOfBirth": "2007-06-09", "printedDate": "09/06/2007", "label": "D.O.B."}, "2007-06-09"),
                ({"dateOfBirth": "2008-11-23", "printedDate": "23-Nov-2008", "label": "Date of Birth"}, "2008-11-23"),
                ({"dateOfBirth": None, "printedDate": None}, None),
                ({"dateOfBirth": "2007-06-09", "printedDate": "10/06/2007"}, None),
                ({"dateOfBirth": "2007-06-09", "printedDate": "June 2007"}, None),
            ):
                with self.subTest(kind=kind, recovery=recovery):
                    first = {"documentType": kind, "fields": {"studentName": "Fixture Learner", "qualification": qualification}}
                    responses = {"education_extraction": first, "education_ssc_birth_date_recovery": recovery,
                                 "education_branch_recovery": {}, "education_marks_recovery": {}}
                    with patch.dict(code, {"read_extraction": lambda *args: responses[args[-1]]}):
                        extracted = code["extract_academic_document"]({})
                    self.assertEqual(code["education_extraction"].field_values(extracted).get("dateOfBirth"), expected)
                    self.assertEqual(code["education_extraction"].filing_suggestion(extracted)["subject"]["dateOfBirth"], expected)

    def test_education_recovers_printed_degree_branch(self):
        code = scanner(Storage())
        first = {"documentType": "Marks Memo", "fields": {
            "qualification": "Bachelor of Technology", "specialization": "EEE"}}
        recovered = {"specialization": "E.E.E.", "printedStreamEvidence": "Branch: E.E.E.", "label": "Branch"}
        with patch.dict(code, {"read_extraction": lambda *args: {
            "education_extraction": first, "education_branch_recovery": recovered,
            "education_marks_recovery": {},
        }[args[-1]]}):
            result = code["extract_academic_document"]({})
        self.assertIn({"fieldKey": "specialization", "label": "Branch", "value": "E.E.E."}, result["details"])

    def test_gemini_education_routes_to_shared_extractor(self):
        code = scanner(Storage())
        extract_document = code["extract_document"]
        for payload in ({"documentType": "Marks Memo / Sheet"},
                        {"documentType": "Academic Results Record", "category": "Education & Work"}):
            discovery = SimpleNamespace(require_payload=lambda: payload)
            with self.subTest(payload=payload), patch.dict(code, {"extract_document": lambda client, request: (
                extract_document(client, request) if request.scope == "education_extraction" else discovery
            )}), patch.object(code["extraction_trace"], "record_result"):
                extracted, _, filing = code["extract"](
                    fixture("education-consolidated"), "application/pdf", {"provider": "gemini"},
                )
                self.assertEqual(extracted["documentType"], "Marks Memo")
                self.assertEqual(filing["category"], "Education & Work")
                self.assertNotIn("subjects", extracted["education"])

    def test_education_marks_save_reopen_and_distinct_originals(self):
        certificate_path, certificate = self.scan("education")
        marks_path, marks = self.scan("education-consolidated")
        self.assertEqual(certificate["title"], "Fixture Learner – B.Tech PC")
        self.assertEqual(marks["title"], "Fixture Learner – B.Tech Consolidated Marks Memo")
        self.assertNotIn("percentage", marks["education"])
        self.assertEqual(marks["education"]["maximumMarks"], "1000")
        self.assertNotIn("subjects", marks["education"])
        self.assertNotIn("Excluded", json.dumps(marks))
        before = self.request(f"{PREFIX}/metrics")[1]
        ids = set()
        for path, record in ((certificate_path, certificate), (marks_path, marks)):
            status, saved = self.request(path + "/review", {"memberId": "PROFILE#SELF",
                "category": "Education & Work", "subcategory": record["extracted"]["documentType"],
                "extracted": record["extracted"],
                **({"manualEducationResult": "8.5 CGPA"} if path == marks_path else {})})
            self.assertEqual(status, 200, saved)
            reopened = self.request(path)[1]
            if path == marks_path:
                self.assertEqual(reopened["education"]["manualResult"], "cgpa")
                self.assertIn({"fieldKey": "cgpa", "label": "CGPA", "value": "8.5 CGPA"}, reopened["extracted"]["details"])
            self.assertEqual(reopened["education"], saved["education"])
            self.assertEqual(reopened["extracted"], saved["extracted"])
            ids.add(reopened["documentId"])
            if path == marks_path:
                self.assertNotIn("subjects", reopened["education"])
                self.assertNotIn("Excluded", json.dumps(reopened))
        self.assertEqual(len(ids), 2)
        self.assertEqual(self.request(f"{PREFIX}/metrics")[1], before)

    def test_household_warranty_first_and_conflicting_serial(self):
        path, draft = self.scan("household-warranty")
        status, saved = self.request(path + "/review", {"memberId": "PROFILE#SELF",
            "category": "Invoice & Warranties", "subcategory": "Manufacturer Warranty",
            "extracted": draft["extracted"], "householdDevices": ["new"]})
        self.assertEqual(status, 200)
        asset = saved["household"]["links"][0]["assetId"]
        invoice_path, invoice = self.scan("household-invoice")
        payload = {"memberId": "PROFILE#SELF", "category": "Invoice & Warranties", "subcategory": "Purchase Invoice",
                   "extracted": invoice["extracted"], "householdDevices": [asset, "new", "new"]}
        product = payload["extracted"]["products"][0]
        product["serialNumber"] = "DIFFERENT1234"
        self.assertEqual(self.request(invoice_path + "/review", payload)[0], 400)
        product["serialNumber"] = "QA-TEST1234"
        status, saved = self.request(invoice_path + "/review", payload)
        self.assertEqual(status, 200)
        self.assertEqual(saved["household"]["links"][0]["assetId"], asset)

    def test_replaced_scan_exposes_version_metadata_and_authorized_original(self):
        path, draft = self.scan("pan")
        payload = {"memberId": "PROFILE#SELF", "category": "Identity & Personal", "subcategory": "PAN Card"}
        self.assertEqual(self.request(path + "/review", {**payload, "extracted": draft["extracted"]})[0], 200)

        replacement_path, replacement = self.scan("pan-replacement")
        review_path = replacement_path + "/review"
        replacement_payload = {**payload, "extracted": replacement["extracted"]}
        status, warning = self.request(review_path, replacement_payload)
        self.assertEqual(status, 409)
        previous = warning["duplicate"]["candidates"][0]
        self.assertEqual(self.request(review_path, {**replacement_payload, "duplicateAction": "replace",
                                                     "replacementId": previous["documentId"],
                                                     "replacementRevision": previous["revision"]})[0], 200)
        self.assertNotIn("versions", self.request(path)[1])
        status, details = self.request(path + "?versions=1")
        self.assertEqual(status, 200)
        version, = details["versions"]
        self.assertEqual(version["fileName"], "pan.pdf")
        self.assertNotIn("snapshot", version)
        self.assertNotIn("objectKey", version)
        # PAN cards are Protected: originals need a FamilyKit PIN pass (Secure Vault Phase 3).
        status, refusal = self.request(path + "/original")
        self.assertEqual((status, refusal["code"]), (403, "PIN_REQUIRED"))
        pin_pass = patch("protected_access.token_valid", return_value=True)
        pin_pass.start()
        self.addCleanup(pin_pass.stop)
        status, previous_original = self.request(path + "/original?version=" + version["versionId"])
        self.assertEqual(status, 200)
        self.assertNotEqual(previous_original["url"], self.request(path + "/original")[1]["url"])
        with self.client.open(self.base + previous_original["url"], timeout=6) as original:
            self.assertEqual(original.read(5), b"%PDF-")
        self.assertEqual(self.request(path + "/original?version=12345678-1234-4234-8234-123456789abc")[0], 404)

    def test_gemini_policy_uses_separate_structured_summary(self):
        code = scanner(Storage())
        result = SimpleNamespace(require_payload=lambda: {"documentType": "Insurance Policy", "category": "Insurance"})
        extract_document = code["extract_document"]

        def extract_with_missing_contacts(client, request):
            if request.scope == "insurance_policy_summary":
                summary = extract_document(client, request).require_payload()
                summary.pop("advisorContact", None)
                return SimpleNamespace(require_payload=lambda: summary)
            if request.scope == "policy_contacts":
                return SimpleNamespace(require_payload=lambda: {
                    "values": {"name": "Fixture Intermediary", "mobile": "0000000000"},
                    "captions": {"name": "Intermediary Name", "mobile": "Intermediary Contact"},
                })
            return result

        with patch.dict(code, {"extract_document": extract_with_missing_contacts}), patch.object(code["extraction_trace"], "record_result"):
            extracted, _, filing = code["extract"](
                fixture("policy-error"), "application/pdf", {"provider": "gemini"},
            )
        self.assertEqual(filing["category"], "Insurance")
        self.assertEqual(extracted["policy"]["inceptionDate"], "2020-01-01")
        self.assertEqual(extracted["policy"]["startDate"], "2026-01-01")
        self.assertEqual(extracted["policy"]["paymentFrequency"], "Quarterly")
        self.assertEqual(extracted["policyCaptions"]["inceptionDate"], "Original inception")
        self.assertEqual(extracted["advisorContact"], {"name": "Fixture Intermediary", "mobile": "0000000000"})
        self.assertEqual(extracted["policyCaptions"]["mobile"], "Intermediary Contact")
        self.assertEqual(extracted["nominees"][0]["dateOfBirth"], "1998-01-02")
        self.assertEqual(extracted["coveredMembers"], ["Fixture Person", "Fixture Member"])
        self.assertEqual(filing["people"], [{"name": "Fixture Member", "dateOfBirth": "2005-05-01",
                                            "role": "Insured member", "filingRole": "related"}])
        self.assertNotIn("preExistingConditions", extracted)

    def test_policy_nominees_list_saved_associated_policies(self):
        path, draft = self.scan("policy-error")
        path2, draft2 = self.scan("policy")
        endpoint = f"{PREFIX}/scans?nominees=1"
        self.assertEqual(self.request(endpoint), (200, {"nominees": []}))
        for record_path, record in ((path, draft), (path2, draft2)):
            status, _ = self.request(record_path + "/review", {"memberId": "PROFILE#SELF", "category": "Insurance",
                "subcategory": "Health Insurance Policy", "extracted": record["extracted"]})
            self.assertEqual(status, 200)
        status, result = self.request(endpoint)
        self.assertEqual(status, 200)
        self.assertEqual(len(result["nominees"]), 1)
        nominee = result["nominees"][0]
        self.assertEqual(nominee["name"], "Fixture Nominee")
        self.assertEqual({policy["documentId"] for policy in nominee["policies"]},
                         {draft["documentId"], draft2["documentId"]})
        self.assertTrue(all(row["relationship"] == "Spouse" for row in nominee["policies"]))
        self.assertNotIn("1998-01-02", json.dumps(result))

    def test_policy_failure_then_cache_hit_over_http(self):
        path, draft = self.scan("policy-error")
        status, _ = self.request(path + "/review", {"memberId": "PROFILE#SELF", "category": "Insurance",
            "subcategory": "Health Insurance Policy", "extracted": draft["extracted"]})
        self.assertEqual(status, 200)
        action = {"action": "additionalPolicyDetails"}
        self.assertEqual(self.request(path + "/review", action)[0], 503)
        success = self.request(path + "/review", action)
        self.assertEqual(success[0], 200)
        fields = {row["label"]: row for row in success[1]["additionalFields"]}
        self.assertEqual(fields["Pre-existing conditions · Fixture Person"]["page"], 1)
        self.assertEqual(fields["Annual health check-ups"]["page"], 1)
        self.assertEqual(fields["Insurer toll-free numbers"]["originalValue"], "1800 000 000")
        self.assertEqual(fields["Insurer email addresses"]["originalValue"], "claims@example.invalid")
        self.assertEqual(success, self.request(path + "/review", action))
        self.assertEqual(self.request(f"{PREFIX}/metrics")[1]["policy-error:additional"], 2)
