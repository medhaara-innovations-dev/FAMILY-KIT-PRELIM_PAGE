"""Exercise the mock transport and real scanner contracts over loopback HTTP."""

import json
from threading import Thread
from time import monotonic, sleep
import unittest
from urllib.error import HTTPError
from urllib.request import build_opener, ProxyHandler, Request

from local_scanner import PREFIX, create_server, fixture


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

    def scan(self, kind):
        status, stage = self.request(f"{PREFIX}/scans/upload", {"mime": "application/pdf"})
        self.assertEqual(status, 201)
        upload = stage["upload"]
        boundary = "familykit-synthetic-fixture"
        parts = []
        for key, value in upload["fields"].items():
            parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{key}"\r\n\r\n{value}\r\n'.encode())
        parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="{kind}.pdf"\r\n'
                     'Content-Type: application/pdf\r\n\r\n'.encode() + fixture(kind) + b"\r\n")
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
            ("education", "READY", "Education Certificate"),
            ("novel", "READY", "Community Resource Commissioning Certificate"),
            ("partial", "READY", "Education Certificate"),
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
                    self.assertEqual(draft["extractionOutcome"], "partial")
                    self.assertTrue(draft["extracted"]["details"])
                    self.assertTrue(all(row["value"] for row in draft["extracted"]["details"]))

    def test_passport_save_and_reopen(self):
        path, draft = self.scan("passport")
        self.assertEqual(draft["scanStatus"], "READY")
        self.assertEqual(draft["filingSuggestion"]["subject"]["name"], "Synthetic Holder")
        extracted = draft["extracted"]
        fields = {row["fieldKey"]: row["value"] for row in extracted["details"]}
        self.assertEqual(fields, {"givenNames": "Synthetic Holder", "dateOfBirth": "2000-01-02",
                                  "passportNumber": "TEST0123", "expiryDate": "2032-02-03",
                                  "address": "Fictional address"})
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
            ("Name", "Fixture Elector"), ("Mother's Name", "Fixture Relative"), ("Age", "42"),
            ("Gender", "Female"), ("Voter ID number", "1234"), ("Address", "Fictional locality"),
        ])
        self.assertNotIn("ZZZ0001234", json.dumps(draft))
        self.assertNotIn("additionalFields", draft)
        payload = {"memberId": "PROFILE#SELF", "category": "Identity & Personal", "subcategory": "Voter ID",
                   "extracted": extracted, "identityVerified": True}
        extracted["details"][4]["value"] = "4321"
        self.assertEqual(self.request(path + "/review", payload)[0], 400)
        extracted["details"][4]["value"] = "1234"
        extracted["details"][1]["value"] = "Corrected Relative"
        before = self.request(f"{PREFIX}/metrics")[1]
        status, saved = self.request(path + "/review", payload)
        self.assertEqual(status, 200)
        reopened = self.request(path)[1]
        self.assertEqual(reopened["extracted"], saved["extracted"])
        self.assertEqual(reopened["extracted"]["details"][1]["label"], "Mother's Name")
        self.assertEqual(reopened["extracted"]["details"][1]["value"], "Corrected Relative")
        self.assertNotIn("ZZZ0001234", json.dumps(reopened))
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

    def test_birth_certificate_all_fields_and_suggested_child(self):
        _, draft = self.scan("birth")
        self.assertEqual(draft["scanStatus"], "READY")
        self.assertEqual(draft["filingSuggestion"]["subject"], {"name": "Fixture Child", "dateOfBirth": "2020-02-01"})
        self.assertEqual(draft["extracted"]["childNameSource"], "extracted")
        details = draft["extracted"]["details"]
        self.assertEqual([row["fieldKey"] for row in details], [
            "childName", "dateOfBirth", "gender", "fatherName", "motherName", "hospitalName", "placeOfBirth",
            "registration number", "registrationDate", "addressAtBirth", "permanentAddress", "issueDate",
        ])
        self.assertEqual([details[i]["value"] for i in (1, 8, 11)], ["2020-02-01", "2020-02-04", "2020-02-08"])
        self.assertNotIn("Excluded", json.dumps(draft))
        self.assertNotIn("additionalFields", draft)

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
        self.assertEqual(draft["extracted"]["documentType"], "Education Certificate")
        rows = [*draft["extracted"]["details"], *draft["additionalFields"]]
        self.assertTrue(any((row.get("value") or row.get("originalValue")) == "Fixture Learner"
                            for row in rows))
        self.assertTrue(any(row["label"] == "School assessment scheme" and row["page"] == 2
                            for row in draft["additionalFields"]))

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
        status, previous_original = self.request(path + "/original?version=" + version["versionId"])
        self.assertEqual(status, 200)
        self.assertNotEqual(previous_original["url"], self.request(path + "/original")[1]["url"])
        with self.client.open(self.base + previous_original["url"], timeout=6) as original:
            self.assertEqual(original.read(5), b"%PDF-")
        self.assertEqual(self.request(path + "/original?version=12345678-1234-4234-8234-123456789abc")[0], 404)

    def test_policy_failure_then_cache_hit_over_http(self):
        path, draft = self.scan("policy-error")
        status, _ = self.request(path + "/review", {"memberId": "PROFILE#SELF", "category": "Insurance",
            "subcategory": "Health Insurance Policy", "extracted": draft["extracted"]})
        self.assertEqual(status, 200)
        action = {"action": "additionalPolicyDetails"}
        self.assertEqual(self.request(path + "/review", action)[0], 503)
        success = self.request(path + "/review", action)
        self.assertEqual(success[0], 200)
        self.assertEqual(success, self.request(path + "/review", action))
        self.assertEqual(self.request(f"{PREFIX}/metrics")[1]["policy-error:additional"], 2)
