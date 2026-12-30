import json
import io
import os
import unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch

from dependent_sharing import route_request, SELF_PROFILE


class CategoryPermissionTests(unittest.TestCase):
    owner = "owner"
    peer = "recipient"
    child = "12345678-1234-1234-1234-123456789abc"

    def setUp(self):
        self.family = {"pk": "family", "firstUser": self.owner, "secondUser": self.peer}
        self.rows = {}
        self.documents = []
        self.transactions = []
        self.scans = Mock(name="scans")
        self.scans.query.side_effect = lambda **kwargs: {"Items": self.documents}
        self.uploads = Mock(name="uploads")
        self.uploads.query.return_value = {"Items": []}
        self.members = Mock()
        self.members.get_item.return_value = {"Item": {"name": "Child", "memberId": self.child}}
        self.s3 = Mock()
        self.s3.generate_presigned_url.return_value = "signed-url"
        self.env = patch.dict(os.environ, {"PUBLIC_LAZY_ENROLLMENT": "1", "SCANS_TABLE": "scans",
            "UPLOADS_TABLE": "uploads", "SCANS_BUCKET": "bucket", "UPLOADS_BUCKET": "bucket", "UPLOADS_FUNCTION": "uploads"})
        self.env.start()
        self.addCleanup(self.env.stop)

    def call(self, route, data, user=None, step_up_token=None):
        result = route_request(route, data, user or self.owner, step_up_token=step_up_token,
            db=SimpleNamespace(Table=lambda name: self.scans if name == "scans" else self.uploads),
            table=SimpleNamespace(name="connections"), members=self.members, s3=self.s3,
            photo_bucket="photos", family_record=lambda account: self.family,
            profile=lambda account: {"yourName": account}, get=self.rows.get,
            transact=lambda *items: self.transactions.append(items),
            reply=lambda code, body: {"statusCode": code, "body": json.dumps(body)})
        return result["statusCode"], json.loads(result["body"])

    def grant_request(self, member=SELF_PROFILE):
        return {"memberId": member, "recipient": "connected", "profileAccess": "view", "documentAccess": "categories",
                "categoryPermissions": {"Education & Career": ["download", "edit", "delete"]},
                "documentIds": [], "documentPermissions": {}, "expectedRevision": ""}

    def add_document(self, category, doc_id, subcategory=None):
        self.documents.append({"documentId": doc_id, "memberId": SELF_PROFILE, "fileName": "test.pdf", "category": category,
                               "objectKey": f"documents/{self.owner}/{doc_id}",
                               **({"subcategory": subcategory} if subcategory else {})})

    def install_grant(self):
        status, _ = self.call("POST /dependent-profiles/grant", self.grant_request())
        self.assertEqual(status, 200)
        grant = self.transactions[-1][-1]["Put"]["Item"]
        self.rows[grant["pk"]] = grant

    def test_empty_category_then_new_document(self):
        self.install_grant()
        self.add_document("Education & Career", "first")
        self.add_document("Insurance", "second")
        status, result = self.call("POST /dependent-profiles/open", {"memberId": SELF_PROFILE}, self.peer)
        self.assertEqual(status, 200)
        self.assertEqual([doc["id"] for doc in result["documents"]], ["scan:first"])
        self.assertEqual(set(result["documents"][0]["permissions"]), {"download", "edit", "delete"})
        status, _ = self.call("POST /dependent-profiles/document", {"memberId": SELF_PROFILE, "documentId": "scan:second", "action": "delete"}, self.peer)
        self.assertEqual(status, 404)
        status, _ = self.call("POST /dependent-profiles/document", {"memberId": SELF_PROFILE, "documentId": "scan:first", "action": "share"}, self.peer)
        self.assertEqual(status, 403)

    def test_renamed_folders_match_earlier_names(self):
        # A grant saved with an earlier folder name still covers documents saved under either name, and is stored and
        # returned under the current name.
        self.install_grant()
        grant = next(row for key, row in self.rows.items())
        self.assertEqual(set(grant["categoryPermissions"]), {"Education & Work"})
        self.add_document("Education & Career", "earlier")
        self.add_document("Education & Work", "current")
        self.add_document("Legal", "legal")
        status, result = self.call("POST /dependent-profiles/open", {"memberId": SELF_PROFILE}, self.peer)
        self.assertEqual(status, 200)
        self.assertEqual(sorted(doc["id"] for doc in result["documents"]), ["scan:current", "scan:earlier"])
        grant["categoryPermissions"] = {"Bills & Warranties": ["download"], "Legal & Family": []}
        self.documents.clear()
        self.add_document("Invoice & Warranties", "bill")
        self.add_document("Legal", "legal")
        status, result = self.call("POST /dependent-profiles/open", {"memberId": SELF_PROFILE}, self.peer)
        self.assertEqual(sorted(doc["id"] for doc in result["documents"]), ["scan:bill", "scan:legal"])
        self.assertEqual(next(doc for doc in result["documents"] if doc["id"] == "scan:bill")["permissions"], ["download"])

    def test_bills_have_their_own_scope_and_earlier_grants_still_cover_them(self):
        request = self.grant_request()
        request["categoryPermissions"] = {"Bills & Renewals": ["download"], "Warranties": []}
        status, _ = self.call("POST /dependent-profiles/grant", request)
        self.assertEqual(status, 200)
        grant = self.transactions[-1][-1]["Put"]["Item"]
        self.rows[grant["pk"]] = grant
        self.assertEqual(set(grant["categoryPermissions"]), {"Bills & Renewals", "Warranties"})
        self.add_document("Bills & Warranties", "bill", "Electricity Bill")
        self.add_document("Invoice & Warranties", "invoice", "Purchase Invoice")
        self.add_document("Invoice & Warranties", "warranty", "Manufacturer Warranty")
        cases = [
            ({"Bills & Warranties": ["download"]}, {"scan:bill": ["download"]}),
            ({"Bills & Renewals": ["share"]}, {"scan:bill": ["share"]}),
            ({"Bills & Renewals": [], "Invoice & Warranties": ["share"]}, {"scan:bill": []}),
            ({"Warranties": ["download"]}, {"scan:invoice": ["download"], "scan:warranty": ["download"]}),
        ]
        for permissions, expected in cases:
            grant["categoryPermissions"] = permissions
            status, result = self.call("POST /dependent-profiles/open", {"memberId": SELF_PROFILE}, self.peer)
            self.assertEqual(status, 200)
            self.assertEqual({doc["id"]: doc["permissions"] for doc in result["documents"]}, expected, permissions)

    def test_shared_pan_matches_own_record_without_returning_number(self):
        request = self.grant_request()
        request["categoryPermissions"] = {"Identity & Personal": []}
        status, _ = self.call("POST /dependent-profiles/grant", request)
        self.assertEqual(status, 200)
        grant = self.transactions[-1][-1]["Put"]["Item"]
        self.rows[grant["pk"]] = grant
        self.add_document("Identity & Personal", "peer-pan")
        extracted = {"documentType": "PAN Card", "details": [{"fieldKey": "pan number", "value": "ABCDE1234F"}]}
        self.documents[0].update(scanStatus="READY", extracted=extracted, subcategory="PAN Card")
        own = {"documentId": "own-pan", "memberId": SELF_PROFILE, "scanStatus": "READY", "extracted": extracted}
        self.scans.query.side_effect = lambda **kwargs: {"Items": [own] if "ProjectionExpression" not in kwargs else self.documents}
        self.scans.get_item.return_value = {"Item": self.documents[0]}
        status, result = self.call("POST /dependent-profiles/open", {"memberId": SELF_PROFILE}, self.peer)
        self.assertEqual(status, 200)
        self.assertEqual(result["documents"][0]["duplicateOf"], ["own-pan"])
        self.assertNotIn("ABCDE1234F", json.dumps(result))

    def test_atomic_multi_member_grant_and_conflict(self):
        status, _ = self.call("POST /dependent-profiles/grant", {"grants": [self.grant_request(), self.grant_request(self.child)]})
        self.assertEqual(status, 200)
        self.assertEqual(len(self.transactions), 1)
        guard, index, *writes = self.transactions[0]
        self.assertEqual(len(writes), 2)
        self.assertEqual(index["Update"]["ExpressionAttributeValues"][":final"], {SELF_PROFILE, self.child})
        self.rows[writes[0]["Put"]["Item"]["pk"]] = writes[0]["Put"]["Item"]
        status, _ = self.call("POST /dependent-profiles/grant", {"grants": [self.grant_request(), self.grant_request(self.child)]})
        self.assertEqual(status, 409)
        self.assertEqual(len(self.transactions), 1)

    def test_individual_exclusion_overrides_future_category(self):
        self.install_grant()
        self.add_document("Education & Career", "first")
        self.add_document("Education & Career", "second")
        key = f"DEPENDENT#{self.peer}#{self.owner}#{SELF_PROFILE}"
        request = {**self.grant_request(), "expectedRevision": self.rows[key]["revision"], "excludedDocumentIds": ["scan:first"]}
        self.assertEqual(self.call("POST /dependent-profiles/grant", request)[0], 200)
        self.rows[key] = self.transactions[-1][-1]["Put"]["Item"]
        status, result = self.call("POST /dependent-profiles/open", {"memberId": SELF_PROFILE}, self.peer)
        self.assertEqual(status, 200)
        self.assertEqual([doc["id"] for doc in result["documents"]], ["scan:second"])

    def test_only_authorized_edit_and_delete_invoke_owner_service(self):
        self.install_grant()
        self.add_document("Education & Career", "first")
        with patch("dependent_sharing.boto3.client") as client:
            client.return_value.invoke.return_value = {"Payload": io.BytesIO(b'{"statusCode":200}')}
            body = {"memberId": SELF_PROFILE, "documentId": "scan:first", "action": "edit", "fileName": "renamed.pdf"}
            self.assertEqual(self.call("POST /dependent-profiles/document", body, self.peer)[0], 200)
            event = json.loads(client.return_value.invoke.call_args.kwargs["Payload"])
            self.assertEqual(event["routeKey"], "POST /scans/{documentId}/rename")
            self.assertEqual(event["requestContext"]["authorizer"]["jwt"]["claims"]["sub"], self.owner)
            client.return_value.invoke.return_value = {"Payload": io.BytesIO(b'{"statusCode":200}')}
            self.assertEqual(self.call("POST /dependent-profiles/document", {**body, "action": "delete"}, self.peer)[0], 200)
            self.assertEqual(json.loads(client.return_value.invoke.call_args.kwargs["Payload"])["routeKey"], "DELETE /scans/{documentId}")

    def share_identity(self, doc_id, extracted, **fields):
        request = self.grant_request()
        request["categoryPermissions"] = {"Identity & Personal": []}
        self.assertEqual(self.call("POST /dependent-profiles/grant", request)[0], 200)
        grant = self.transactions[-1][-1]["Put"]["Item"]
        self.rows[grant["pk"]] = grant
        self.add_document("Identity & Personal", doc_id, extracted["documentType"])
        self.documents[-1].update(scanStatus="READY", extracted=extracted, **fields)
        self.scans.get_item.return_value = {"Item": self.documents[-1]}

    def test_shared_numbers_use_the_owner_reveal(self):
        self.share_identity("pan", {"documentType": "PAN Card", "details": []})
        body = {"memberId": SELF_PROFILE, "documentId": "scan:pan", "action": "revealNumber"}
        with patch("dependent_sharing.boto3.client") as client:
            client.return_value.invoke.return_value = {"Payload": io.BytesIO(json.dumps(
                {"statusCode": 200, "body": json.dumps({"number": "ABCDE1234F"})}).encode())}
            self.assertEqual(self.call("POST /dependent-profiles/document", body, self.peer), (200, {"number": "ABCDE1234F"}))
            event = json.loads(client.return_value.invoke.call_args.kwargs["Payload"])
            self.assertEqual(event["routeKey"], "POST /scans/{documentId}/review")
            self.assertEqual(json.loads(event["body"]), {"action": "revealPan"})
            self.assertEqual(event["requestContext"]["authorizer"]["jwt"]["claims"]["sub"], self.owner)
            # A document that is not shared with the caller is never read.
            client.reset_mock()
            self.assertEqual(self.call("POST /dependent-profiles/document", {**body, "documentId": "scan:other"}, self.peer)[0], 404)
            client.return_value.invoke.assert_not_called()

    def test_shared_aadhaar_needs_the_callers_own_pin(self):
        self.share_identity("aadhaar", {"documentType": "Aadhaar Card"}, aadhaarNumber="987654321234")
        body = {"memberId": SELF_PROFILE, "documentId": "scan:aadhaar", "action": "revealNumber"}
        status, result = self.call("POST /dependent-profiles/document", body, self.peer)
        self.assertEqual((status, result["code"]), (403, "PIN_REQUIRED"))
        with patch("dependent_sharing.protected_access.token_valid", side_effect=lambda token, user: token == "pass" and user == self.peer):
            self.assertEqual(self.call("POST /dependent-profiles/document", body, self.peer, "pass"), (200, {"number": "987654321234"}))

    def test_unshared_or_unready_documents_reveal_nothing(self):
        self.share_identity("pending", {"documentType": "PAN Card"}, reviewPending=True)
        body = {"memberId": SELF_PROFILE, "documentId": "scan:pending", "action": "revealNumber"}
        with patch("dependent_sharing.boto3.client") as client:
            self.assertEqual(self.call("POST /dependent-profiles/document", body, self.peer)[0], 404)
            client.return_value.invoke.assert_not_called()
        key = f"DEPENDENT#{self.peer}#{self.owner}#{SELF_PROFILE}"
        self.rows[key]["documentAccess"] = "none"
        self.assertEqual(self.call("POST /dependent-profiles/document", body, self.peer)[0], 404)


class FamilyFiledIdentityTests(unittest.TestCase):
    def test_family_filed_birth_certificates_and_ration_cards_use_identity_permission(self):
        from dependent_sharing import category_scope
        for subtype in ("Birth Certificate", "Ration Card", "Rice Card"):
            self.assertEqual(category_scope({"category": "Family", "subcategory": subtype}), "Identity & Personal")
        self.assertEqual(category_scope({"category": "Identity & Personal", "subcategory": "Birth Certificate"}), "Identity & Personal")
        self.assertEqual(category_scope({"category": "Legal", "subcategory": "Affidavit"}), "Legal")


if __name__ == "__main__":
    unittest.main()
