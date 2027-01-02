import json
import sys
from pathlib import Path
import unittest
from uuid import uuid4

sys.path.insert(0, str(Path(__file__).resolve().parent))
from local_scanner import OWNER, Storage, scanner  # noqa: E402


class DueDetailsTests(unittest.TestCase):
    """GET /scans?due=1 returns the saved details Home needs with the list, in one request."""

    def setUp(self):
        self.storage = Storage()
        self.handler = scanner(self.storage)["lambda_handler"]

    def add(self, extracted, user=OWNER, **values):
        doc = str(uuid4())
        self.storage.rows[doc] = {"userId": user, "documentId": doc, "memberId": "synthetic-member", "fileName": "bill.pdf",
                                  "mime": "application/pdf", "scanStatus": "READY", "createdAt": "2026-12-01T10:00:00+00:00",
                                  "extracted": extracted, **values}
        return doc

    def call(self, route, doc=None, query=None):
        event = {"routeKey": route, "queryStringParameters": query, "pathParameters": {"documentId": doc} if doc else {},
                 "requestContext": {"authorizer": {"jwt": {"claims": {"sub": OWNER, "token_use": "access"}}}}}
        result = self.handler(event, None)
        return result["statusCode"], json.loads(result["body"])

    def listed(self, query):
        status, body = self.call("GET /scans", query=query)
        self.assertEqual(status, 200)
        return {row["documentId"]: row for row in body["documents"]}

    def test_details_match_the_single_document_request(self):
        paid = [{"id": "familykit-bill-paid-date", "title": "Bill marked paid on", "value": "2026-12-20"}]
        docs = [self.add({"documentType": "Electricity Bill", "title": "Power", "dueDate": "23/12/2026"}, category="Bills & Renewals",
                         customFields=paid, revision="r1"),
                self.add({"documentType": "Life Insurance", "title": "LIC", "policy": {"expiryDate": "2045-01-01"}}),
                self.add({"documentType": "Aadhaar Card", "title": "Aadhaar", "details": [
                    {"label": "Aadhaar number", "fieldKey": "aadhaar number", "value": "123412341234"}]}, category="Identity & Personal")]
        rows = self.listed({"due": "1"})
        for doc in docs:
            single = self.call("GET /scans/{documentId}", doc)[1]
            for field in ("extracted", "customFields", "customFieldsRevision"):
                self.assertEqual(rows[doc][field], single[field])
        self.assertNotIn("123412341234", json.dumps(rows))

    def test_plain_list_and_other_documents_are_unchanged(self):
        ready = self.add({"documentType": "Electricity Bill", "title": "Power"})
        scanning = self.add({}, scanStatus="SCANNING")
        self.add({"documentType": "Electricity Bill", "title": "Draft"}, reviewPending=True)
        self.add({"documentType": "Electricity Bill", "title": "Someone else"}, user=str(uuid4()))
        self.assertNotIn("extracted", self.listed(None)[ready])
        rows = self.listed({"due": "1"})
        self.assertEqual(set(rows), {ready, scanning})
        self.assertNotIn("extracted", rows[scanning])

    def test_large_replies_leave_details_out_instead_of_failing(self):
        docs = [self.add({"documentType": "Report", "title": "x", "note": "a" * 900_000}) for _ in range(6)]
        event = {"routeKey": "GET /scans", "queryStringParameters": {"due": "1"},
                 "requestContext": {"authorizer": {"jwt": {"claims": {"sub": OWNER, "token_use": "access"}}}}}
        result = self.handler(event, None)
        self.assertLess(len(json.dumps(result)), 5_500_000)
        rows = json.loads(result["body"])["documents"]
        self.assertEqual(len(rows), len(docs))
        self.assertEqual(sum("extracted" in row for row in rows), 4)

    def test_one_unreadable_record_does_not_hide_the_others(self):
        good = self.add({"documentType": "Electricity Bill", "title": "Power"})
        bad = self.add({"documentType": "Passport", "title": "Passport", "details": 5})
        rows = self.listed({"due": "1"})
        self.assertIn("extracted", rows[good])
        self.assertIn(bad, rows)


if __name__ == "__main__":
    unittest.main()
