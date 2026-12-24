"""Loopback-only scanner verification server. No AWS clients are initialized."""

import ast
from copy import deepcopy
from email import policy
from email.parser import BytesParser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from io import BytesIO
import json
from pathlib import Path
import re
import sys
from threading import RLock, Timer
from time import sleep
from types import SimpleNamespace
from urllib.parse import parse_qs, unquote, urlsplit

from botocore.exceptions import ClientError
from pypdf import PdfReader, PdfWriter
from pypdf.annotations import FreeText

SOURCE = Path(__file__).resolve().parents[1] / "src"
sys.path.insert(0, str(SOURCE))
OWNER = "204263a1-3ad2-4d27-9d6b-38743f51ab50"
PREFIX = "/__scanner_mock"
FIXTURES = {"pan", "pan-replacement", "aadhaar", "passport", "passport-conflict", "voter", "voter-conflict",
            "rc", "rc-conflict", "rc-uncertain", "ration", "ration-conflict", "birth", "birth-unnamed", "birth-manual",
            "bank-passbook", "bank-statement", "bank-cheque", "caste-integrated", "caste-paper", "caste-unconfirmed",
            "income-certificate", "ews-certificate", "ambiguous-income-ews",
            "household-invoice", "household-warranty", "household-extended", "service-receipt",
            "education", "class-ten-alternate", "education-consolidated", "novel", "partial", "failed",
            "policy", "policy-replacement", "policy-error"}


def error(code):
    return ClientError({"Error": {"Code": code, "Message": "Local scanner fixture"}}, "LocalScanner")


class Storage:
    def __init__(self):
        self.rows, self.files, self.calls = {}, {}, {}
        self.lock = RLock()
        self.name = "synthetic"
        self.meta = SimpleNamespace(client=SimpleNamespace(exceptions=SimpleNamespace(
            ConditionalCheckFailedException=ClientError)))
        self.exceptions = SimpleNamespace(TransactionCanceledException=ClientError)

    def index(self, key):
        if key["userId"] != OWNER:
            raise ValueError("Only the synthetic account is supported.")
        return key["documentId"]

    def get_item(self, Key, **_):
        if "memberId" in Key:
            if Key["userId"] == OWNER and Key["memberId"] == "synthetic-related-member":
                return {"Item": {"memberId": Key["memberId"]}}
            return {}
        with self.lock:
            return {"Item": deepcopy(self.rows.get(self.index(Key)))} if self.index(Key) in self.rows else {}

    def query(self, KeyConditionExpression, **_):
        with self.lock:
            return {"Items": deepcopy([
                row for row in self.rows.values()
                if all(row.get(field) == value if operation == "eq" else row.get(field, "").startswith(value)
                       for field, operation, value in KeyConditionExpression)
            ])}

    def check(self, current, expression, values, names):
        expression = expression or ""
        for alias, actual in names.items():
            expression = expression.replace(alias, actual)
        lease_clause = "(attribute_not_exists(policyDetailsLease) OR policyDetailsLease.expires < :now)"
        if lease_clause in expression:
            if "policyDetailsLease" in current and current["policyDetailsLease"]["expires"] >= values[":now"]:
                raise error("ConditionalCheckFailedException")
            expression = expression.replace(lease_clause, "lease_checked")
        for clause in expression.split(" AND ") if expression else ():
            if clause == "lease_checked":
                continue
            if match := re.fullmatch(r"attribute_not_exists\((\w+)\)", clause):
                accepted = match[1] not in current
            elif match := re.fullmatch(r"([\w.]+) = (:\w+)", clause):
                parts = match[1].split(".")
                actual = current
                for part in parts:
                    actual = actual.get(part) if isinstance(actual, dict) else None
                accepted = actual == values[match[2]]
            else:
                raise ValueError(f"Unsupported local condition: {clause}")
            if not accepted:
                raise error("ConditionalCheckFailedException")

    def put_item(self, Item, ConditionExpression=None, ExpressionAttributeValues=None, **_):
        with self.lock:
            index = self.index(Item)
            self.check(self.rows.get(index, {}), ConditionExpression, ExpressionAttributeValues or {}, {})
            self.rows[index] = deepcopy(Item)

    def update_item(self, Key, UpdateExpression, ConditionExpression=None, ExpressionAttributeValues=None,
                    ExpressionAttributeNames=None, **_):
        with self.lock:
            index = self.index(Key)
            current = deepcopy(self.rows.get(index, Key))
            values = ExpressionAttributeValues or {}
            self.check(self.rows.get(index, {}), ConditionExpression, values, ExpressionAttributeNames or {})
            setters, _, removals = UpdateExpression.partition("REMOVE ")
            if setters:
                for assignment in setters.removeprefix("SET ").strip().split(", "):
                    name, value = assignment.split(" = ")
                    current[name] = deepcopy(values[value])
            for field in removals.split(", "):
                current.pop(field, None)
            self.rows[index] = current

    def transact_write_items(self, TransactItems):
        with self.lock:
            before = deepcopy(self.rows)
            try:
                for operation in TransactItems:
                    if "Put" in operation:
                        self.put_item(**operation["Put"])
                    else:
                        action = operation["Delete"]
                        index = self.index(action["Key"])
                        self.check(self.rows.get(index, {}), action["ConditionExpression"],
                                   action["ExpressionAttributeValues"], {})
                        self.rows.pop(index, None)
            except Exception:
                self.rows = before
                raise

    def generate_presigned_post(self, bucket, key, Fields, **_):
        return {"url": f"{PREFIX}/upload", "fields": {**Fields, "key": key}}

    def generate_presigned_url(self, operation, Params, **_):
        return f"{PREFIX}/original/{Params['Key']}"

    def put_object(self, Key, Body, ContentType, IfNoneMatch=None, **_):
        with self.lock:
            if IfNoneMatch and Key in self.files:
                raise error("PreconditionFailed")
            self.files[Key] = (Body, ContentType)

    def get_object(self, Key, **_):
        with self.lock:
            if Key not in self.files:
                raise error("NoSuchKey")
            data, mime = self.files[Key]
        return {"Body": BytesIO(data), "ContentType": mime, "ContentLength": len(data)}

    def delete_object(self, Key, **_):
        with self.lock:
            self.files.pop(Key, None)


def fixture(kind):
    writer = PdfWriter()
    for index in range(2):
        writer.add_blank_page(width=320, height=480)
        # Fixture pages stand in for printed pages, so they must not look blank to the scanner.
        writer.add_annotation(index, FreeText(text=f"Synthetic {kind} page {index + 1}", rect=(10, 10, 200, 40)))
    writer.add_metadata({"/Title": f"FamilyKit synthetic {kind}"})
    output = BytesIO()
    writer.write(output)
    return output.getvalue()


class Provider:
    def __init__(self, storage):
        self.storage = storage

    def converse(self, messages, **_):
        instruction, media = messages[0]["content"]
        pdf = PdfReader(BytesIO(media["document"]["source"]["bytes"]))
        title = str(pdf.metadata.title)
        kind = title.removeprefix("FamilyKit synthetic ")
        if title == kind or kind not in FIXTURES:
            raise error("InvalidSyntheticFixture")
        prompt = instruction["text"]
        scope = ("validation" if "coveredThrough" in prompt else "additional" if
                 prompt.startswith("Read only printed health insurance") else "retry" if
                 prompt.startswith("Read this PAN card.") else "initial")
        key = f"{kind}:{scope}"
        with self.storage.lock:
            count = self.storage.calls[key] = self.storage.calls.get(key, 0) + 1
        if scope != "validation":
            sleep(0.35 if scope == "additional" else 0.12)
        if scope == "validation":
            result = {"verdict": "single_document", "coveredThrough": len(pdf.pages)}
        elif scope == "additional":
            if kind == "policy-error" and count == 1:
                raise error("SyntheticFailure")
            result = {"waitingPeriods": "36 months" if kind.endswith("replacement") else "24 months",
                      "roomRentLimits": "Shared room", "copayment": "10%",
                      "annualHealthCheckups": {"value": "One check-up per policy year", "page": 1},
                      "tollFreeNumbers": "1800 000 000",
                      "emails": "claims@example.invalid",
                      "preExistingConditions": [{"memberName": "Fixture Person", "value": "Printed disclosure", "page": 1}]}
        elif scope == "retry":
            result = {"dateOfBirth": "2000-01-02"}
        elif kind.startswith("passport"):
            if "samePassport" in prompt:
                result = {
                    "confirmedPassport": True, "samePassport": True,
                    "regions": [{"page": 1, "side": "biodata", "number": "TEST0123"},
                                {"page": 2, "side": "continuation",
                                 "number": "TEST1234" if kind == "passport-conflict" else None}],
                    "fields": {"givenNames": "Synthetic Holder", "dateOfBirth": "2000-01-02",
                               "expiryDate": "2032-02-03", "issueDate": "2022-02-04",
                               "address": "Fictional address", "mrz": "Excluded"},
                }
            else:
                result = {"documentType": "Passport", "typeKey": "Passport"}
        elif kind.startswith("voter"):
            if "confirmedVoterId" in prompt:
                result = {
                    "confirmedVoterId": True, "sameCard": True,
                    "sides": [{"page": 1, "side": "front", "number": "ZZZ0001234"},
                              {"page": 2, "side": "back",
                               "number": "ZZZ0004321" if kind == "voter-conflict" else None}],
                    "fields": {"name": "Fixture Elector", "relative": {"label": "Mother's Name", "name": "Fixture Relative"},
                               "age": "42", "gender": "Female", "address": "Fictional locality",
                               "epicNumber": "ZZZ0001234", "constituency": "Excluded", "partNumber": "999"},
                }
            else:
                result = {"documentType": "Elector Photo Identity Card", "typeKey": "Voter Card"}
        elif kind.startswith("rc"):
            if "confirmedRc" in prompt:
                result = {
                    "confirmedRc": True, "sameRc": True,
                    "regions": [{"page": 1, "registrationNumber": "ZZ00AA1234", "chassisNumber": "SYNTHETIC00001234"},
                                {"page": 2, "registrationNumber": "ZZ00AA9876" if kind == "rc-conflict" else None,
                                 "chassisNumber": None}],
                    "fields": {"ownerName": "Fixture Owner", "relative": {"label": "D/O", "name": "Fixture Relative"},
                               "fieldLabels": {"ownerName": "Registered Keeper", "registrationNumber": "Regn. Mark",
                                               "manufactureDate": "Mfg. Month / Year"},
                               "registrationDate": "2021-04-01", "manufactureDate": "03/2021",
                               "powerUnit": {"label": "Motor number", "number": "MOTOR0007"},
                               "hypothecationStatus": "Present", "financierName": "Fixture Finance",
                               "hypothecationType": "Hypothecation", "emi": "999", "fitnessValidity": "2035-04-01"},
                    "uncertainIdentifiers": ["chassisNumber"] if kind == "rc-uncertain" else [],
                }
            else:
                result = {"documentType": "RC Smart Card", "typeKey": "Vehicle Registration"}
        elif kind.startswith("ration"):
            if "confirmedRationCard" in prompt:
                result = {
                    "confirmedRationCard": True, "sameCard": True,
                    "regions": [{"page": 1, "number": "SYNTHETIC001234"},
                                {"page": 2, "number": "SYNTHETIC009876" if kind.endswith("conflict") else None}],
                    "fields": {"headName": "Fixture Head", "memberNames": ["Fixture Head", "Fixture Member",
                               "fixture member", {"name": "Unapproved structured entry", "idNumber": "000000000000"}],
                               "address": "Fictional locality", "issueDate": "2021-01-03",
                               "shopNumber": "Excluded", "rationType": "Excluded"},
                }
            else:
                result = {"documentType": "Rice Card", "typeKey": "Ration Card"}
        elif kind.startswith("birth"):
            if "confirmedBirthCertificate" in prompt:
                result = {"confirmedBirthCertificate": True, "fields": {
                    "childName": "Fixture Child" if kind == "birth" else None, "dateOfBirth": "2020-02-01",
                    "gender": "Female", "fatherName": "Fixture Father", "motherName": "Fixture Mother",
                    "hospitalName": "Fixture Hospital" if kind == "birth" else None, "placeOfBirth": "Fixture Town",
                    "registrationNumber": "SYNTHETIC1234", "registrationDate": "2020-02-04",
                    "addressAtBirth": "Birth address", "permanentAddress": "Permanent address",
                    "issueDate": "2020-02-08", "parentAadhaar": "Excluded",
                }}
            else:
                result = {"documentType": "Birth Certificate", "typeKey": "Birth Certificate"}
        elif kind in {"income-certificate", "ews-certificate", "ambiguous-income-ews"}:
            document_type = {"income-certificate": "Income Certificate", "ews-certificate": "EWS Certificate",
                             "ambiguous-income-ews": "Unverified Income/EWS Certificate"}[kind]
            if "confirmedCertificateType" in prompt:
                result = {"confirmedCertificateType": document_type, "fields": {
                    "holderName": "Fixture Holder", "relativeName": {"label": "Mother's name", "value": "Fixture Relative"},
                    "certificateNumber": f"QA-{kind}-065432", "annualIncome": "INR 1,25,000",
                    "financialYear": "2023–24", "validityYear": "2024–25", "declaration": "Printed EWS eligibility",
                    "validity": "Valid until 31 March 2025", "issueDate": "2024-06-01",
                    "issuingAuthority": "Fixture District Office", "address": "Fixture address",
                    "transactionId": "Excluded administrative detail",
                }}
            else:
                result = {"documentType": document_type, "typeKey": document_type}
        elif kind.startswith("caste-"):
            if "confirmedCasteCertificate" in prompt:
                result = {"confirmedCasteCertificate": kind != "caste-unconfirmed", "fields": {
                    "holderName": "Fixture Holder", "relativeName": {"label": "Guardian's name", "value": "Fixture Guardian"},
                    "community": "Fixture Community", "category": "BC", "certificateNumber": "QA-CERT-012345",
                    "issueDate": "2021-01-03", "applicationNumber": "Excluded", "expiryDate": "2022-01-03",
                }}
                if kind == "caste-integrated":
                    result["fields"].update(subCaste="Printed group", dateOfBirth="1980-01-01",
                                            nativePlace="Fixture village", issuingAuthority="Tahsildar")
            else:
                result = {"documentType": "Integrated Community Certificate" if kind == "caste-integrated" else "Community Certificate"}
        elif kind.startswith("bank-"):
            if "confirmedBankDetails" in prompt:
                result = {"confirmedBankDetails": True, "fields": {
                    "bankName": "Fixture Bank", "holders": ["Fixture Holder", "Joint Holder"],
                    "accountNumber": "000012345678", "ifsc": "TEST0000001", "branch": "Fixture Branch",
                    "micr": None if kind == "bank-cheque" else "000000001", "bankAddress": "Fixture Address",
                    "ownership": None if kind == "bank-cheque" else "Joint",
                    "accountType": None if kind == "bank-cheque" else "Current", "balance": "Excluded",
                }}
            else:
                document_type = {"bank-passbook": "Bank Passbook", "bank-statement": "Bank Statement",
                                 "bank-cheque": "Cancelled Cheque"}[kind]
                result = {"documentType": document_type, "typeKey": document_type}
        elif kind == "failed":
            raise error("SyntheticFailure")
        elif kind.startswith("pan"):
            result = {"documentType": "PAN Card", "typeKey": "PAN Card", "pan": {
                "holderName": "Fixture Revised" if kind.endswith("replacement") else "Fixture Person",
                "panNumber": "ZZZPZ0000Z", "dateOfBirth": None}}
        elif kind == "aadhaar":
            result = {"documentType": "Aadhaar Card", "typeKey": "Aadhaar Card",
                      "aadhaar": {"fullName": "Fixture Person", "dateOfBirth": "2000-01-02",
                                  "address": "Synthetic locality", "lastFourDigits": "0000"}}
        elif kind.startswith("policy"):
            result = {"documentType": "Health Insurance Policy", "typeKey": "Health Insurance Policy",
                      "policy": {"insurer": "Fixture Insurer", "policyholder": "Fixture Person",
                                 "policyNumber": "SYN-LOCAL-2" if kind == "policy-error" else "SYN-LOCAL-1",
                                 "planName": "Fixture Plan", "inceptionDate": "2020-01-01",
                                 "startDate": "2026-01-01", "premium": "INR 3502", "paymentFrequency": "Quarterly",
                                 "renewalDate": "2027-01-01",
                                 "expiryDate": "2027-01-01"},
                      "policyCaptions": {"inceptionDate": "Original inception", "startDate": "Period begins"},
                      "coveredMembers": ["Fixture Person", "Fixture Member"],
                      "insuredPeople": [{"name": "Fixture Member", "dateOfBirth": "2005-05-01"},
                                        {"name": "Fixture Nominee", "dateOfBirth": "1998-01-02"}],
                      "nominees": [{"name": "Fixture Nominee", "dateOfBirth": "1998-01-02", "relationship": "Spouse"}],
                      "advisorContact": {"name": "Fixture Advisor", "mobile": "0000000000"}}
        elif kind in {"education", "class-ten-alternate", "education-consolidated", "partial"} and "memoPeriod, and totals" in prompt:
            is_marks = kind in {"class-ten-alternate", "education-consolidated"}
            result = {"documentType": "Marks Memo" if is_marks else
                      "Provisional Certificate" if kind == "education" else "Other Education Document",
                      "fields": {"studentName": "Fixture Learner",
                                 "qualification": "SSC" if kind == "class-ten-alternate" else
                                 "B.Tech" if kind != "partial" else None,
                                 "institution": "Fixture College" if is_marks else None,
                                 "schoolAssessmentScheme": "Excluded"},
                      "memoType": "Consolidated" if kind == "education-consolidated" else "Individual Examination",
                      "totals": {"marksObtained": "777", "maximumMarks": "1000",
                                 "maximumMarksEvidence": "Maximum marks: 1000"},
                      "subjects": [{"subjectName": "Mathematics", "marksObtained": "80", "maximumMarks": "100",
                                    "result": "Pass", "grade": "A", "unapproved": "Excluded"},
                                   {"subjectName": "Physics", "marksObtained": "95", "maximumMarks": "100"}]}
            if not is_marks:
                result.pop("totals")
        elif kind == "service-receipt":
            result = {"documentType": "Service Receipt", "typeKey": "Service Receipt"}
            if "supplierPhone" in prompt:
                result = {"confirmed": True, "fields": {
                    key: {"value": value} for key, value in {
                        "supplierName": "Fixture Service Centre", "serialNumber": "QATEST1234",
                        "receiptNumber": "SR-10001", "totalAmount": "0",
                    }.items()
                }}
        elif kind.startswith("household-"):
            document_type = {"household-invoice": "Purchase Invoice", "household-warranty": "Manufacturer Warranty",
                             "household-extended": "Extended Warranty"}[kind]
            result = {"documentType": document_type, "typeKey": document_type}
            if "household details pass" in prompt:
                item = {"productName": "Fixture TV", "brand": "Fixture", "modelNumber": "QA-55", "serialNumber": "QATEST1234"}
                if kind == "household-invoice":
                    result["invoice"] = {"invoiceNumber": "QA-INV-1234", "sellerName": "Fixture Shop"}
                    result["products"] = [{**item, "purchasePrice": "40000"},
                        {"productName": "Fixture Fridge", "purchasePrice": "28000", "quantity": "1"},
                        {"productName": "Fixture Washer", "purchasePrice": "22000", "quantity": "1"}]
                else:
                    result["products"] = [{**item, "purchaseDate": "15-Jan-2025", "dealerName": "Fixture Dealer",
                        "dealerAddress": "24 Fixture Market", "warranties": [{"provider": "Fixture Cover",
                        "duration": "2 years" if kind == "household-extended" else "1 year",
                        "components": [{"component": "Panel", "duration": "5 years"}]}]}]
        elif kind == "class-ten-alternate":
            result = {"documentType": "Education Certificate", "typeKey": "Education Certificate",
                      "details": [{"label": "Certified in respect of", "fieldKey": "person.name",
                                   "value": "Fixture Learner", "page": 1},
                                  {"label": "School assessment scheme", "value": "Composite evaluation",
                                   "page": 2}]}
        elif kind in {"education", "education-consolidated", "partial"}:
            result = {"documentType": "Education Certificate", "typeKey": "Education Certificate",
                      "details": [{"label": "Student name", "value": "Fixture Learner"},
                                  {"label": "Qualification", "value": "Fixture award" if kind == "education" else None}]}
        else:
            name = "Community Resource Commissioning Certificate"
            result = {"documentType": name, "category": "Other Documents",
                      "recognition": {"type": name, "printedTitle": name, "evidence": {"page": 1, "excerpt": name}},
                      "people": [{"personId": "p1", "role": "applicant", "name": "Fixture Applicant", "filingRole": "primary"},
                                 {"personId": "p2", "role": "nominee", "name": "Fixture Nominee", "filingRole": "related"}],
                      "details": [
                          {"label": "Issuing authority", "value": "Synthetic Council", "page": 1},
                          {"label": "Applicant name", "value": "Fixture Applicant", "page": 1, "personId": "p1"},
                          {"label": "Nominee name", "value": "Fixture Nominee", "page": 2, "personId": "p2"},
                          {"label": "Supplementary document processing method and descriptive notes",
                           "value": "Long synthetic supporting text " * 12, "page": 2},
                      ]}
        return {"stopReason": "end_turn", "output": {"message": {"content": [{"text": json.dumps(result)}]}}}


def scanner(storage):
    # Load the real handler, excluding the small AWS bootstrap block. Missing
    # dependencies fail locally instead of resolving credentials or network clients.
    source = SOURCE / "lambda_function.py"
    tree = ast.parse(source.read_text(encoding="utf-8"))
    skip = {"observe_config", "pilot_enabled", "db", "scans", "members", "bucket", "s3", "bedrock",
            "bedrock_field_retry", "bedrock_validation", "model", "decode", "encode", "transaction_client"}
    nodes = []
    for node in tree.body:
        if isinstance(node, ast.Import) and any(name.name == "boto3" for name in node.names):
            continue
        if isinstance(node, ast.ImportFrom) and (node.module or "").startswith("boto3"):
            continue
        if isinstance(node, ast.Assign) and any(isinstance(t, ast.Name) and t.id in skip for t in node.targets):
            continue
        nodes.append(node)
    provider = Provider(storage)
    scope = dict(observe_config=True, pilot_enabled=True, scans=storage, members=storage, s3=storage,
                 bucket="synthetic", model="synthetic", bedrock=provider, bedrock_field_retry=provider,
                 bedrock_validation=provider, transaction_client=storage, encode=lambda value: value,
                 decode=lambda value: value, Key=lambda field: SimpleNamespace(
                     eq=lambda value: frozenset({(field, "eq", value)}),
                     begins_with=lambda value: frozenset({(field, "begins_with", value)}),
                 ))
    exec(compile(ast.Module(body=nodes, type_ignores=[]), str(source), "exec"), scope)
    return scope


def create_server(port=0):
    storage = Storage()
    code = scanner(storage)

    class Handler(BaseHTTPRequestHandler):
        def reply(self, status, payload, mime="application/json"):
            body = json.dumps(payload).encode() if mime == "application/json" else payload
            self.send_response(status)
            self.send_header("Content-Type", mime)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def handle_request(self):
            url = urlsplit(self.path)
            path = url.path.removeprefix(PREFIX)
            size = int(self.headers.get("Content-Length", "0"))
            if not url.path.startswith(f"{PREFIX}/") or not 0 <= size <= 11 * 1024**2:
                return self.reply(404, {})
            body = self.rfile.read(size)
            if self.command == "GET" and path.startswith("/fixture/") and path.split("/")[-1] in FIXTURES:
                return self.reply(200, fixture(path.split("/")[-1]), "application/pdf")
            if self.command == "GET" and path == "/metrics":
                return self.reply(200, storage.calls.copy())
            if self.command == "GET" and re.fullmatch(r"/proof/[0-9a-f-]{36}", path):
                doc_id = path.split("/")[-1]
                with storage.lock:
                    item = storage.rows.get(doc_id, {})
                    run = item.get("extractionRun", {})
                    return self.reply(200, {"runId": run.get("runId"), "savedRevision": run.get("savedRevision"),
                        "archiveCount": sum(row.get("versionOf") == doc_id for row in storage.rows.values())})
            if self.command == "POST" and path == "/upload":
                envelope = f"Content-Type: {self.headers['Content-Type']}\r\n\r\n".encode() + body
                message = BytesParser(policy=policy.default).parsebytes(envelope)
                fields = {part.get_param("name", header="content-disposition"): part.get_payload(decode=True)
                          for part in message.iter_parts()}
                key = fields["key"].decode()
                if not re.fullmatch(fr"uploads/{OWNER}/[0-9a-f-]{{36}}", key):
                    return self.reply(400, {})
                storage.put_object(Key=key, Body=fields["file"], ContentType=fields["Content-Type"].decode())
                return self.reply(204, b"", "text/plain")
            if self.command == "GET" and path.startswith(f"/original/documents/{OWNER}/"):
                result = storage.get_object(Key=path.removeprefix("/original/"))
                return self.reply(200, result["Body"].read(), result["ContentType"])
            match = re.fullmatch(r"/scans(?:/((?:_asset%23)?[0-9a-f-]{36})(/complete|/review|/original|/aadhaar/reveal)?)?", path)
            if not match and path != "/scans/upload":
                return self.reply(404, {})
            doc_id, action = match.groups() if match else (None, None)
            route = "/scans" + ("/{documentId}" if doc_id else "") + (action or "")
            if path == "/scans/upload":
                route = path
            event = {"routeKey": f"{self.command} {route}", "body": body.decode(),
                     "pathParameters": {"documentId": unquote(doc_id) if doc_id else None},
                     "queryStringParameters": {key: value[-1] for key, value in parse_qs(url.query).items()},
                     "requestContext": {"authorizer": {"jwt": {"claims": {"sub": OWNER, "token_use": "access"}}}}}
            result = code["lambda_handler"](event, None)
            if result["statusCode"] == 202 and action == "/complete":
                timer = Timer(0.35, code["scan"], args=(storage.get_item(Key={
                    "userId": OWNER, "documentId": doc_id})["Item"],))
                timer.daemon = True
                timer.start()
            return self.reply(result["statusCode"], json.loads(result["body"]))

        do_GET = do_POST = do_DELETE = handle_request

        def log_message(self, *_):
            pass

    return ThreadingHTTPServer(("127.0.0.1", port), Handler)


if __name__ == "__main__":
    with create_server(8765) as server:
        print("FamilyKit synthetic scanner listening on 127.0.0.1:8765", flush=True)
        server.serve_forever()
