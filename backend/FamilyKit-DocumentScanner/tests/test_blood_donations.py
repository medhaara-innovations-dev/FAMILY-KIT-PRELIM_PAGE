from copy import deepcopy
from datetime import datetime, timezone
import sys
from pathlib import Path
import unittest
from uuid import uuid4

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
import blood_donations as bd  # noqa: E402


class Conflict(Exception):
    pass


class Table:
    """Just enough of a DynamoDB table for the donation conditions."""

    def __init__(self):
        self.rows = {}

    def get_item(self, Key, ConsistentRead=False):
        row = self.rows.get((Key["userId"], Key["documentId"]))
        return {"Item": deepcopy(row)} if row else {}

    def _check(self, current, condition, values):
        if condition == "attribute_not_exists(documentId)":
            ok = current is None
        else:
            ok = (current is not None and current.get("internalKind") == values[":kind"]
                  and current.get("revision") == values[":revision"]
                  and (":member" not in values or current.get("memberId") == values[":member"]))
        if not ok:
            raise Conflict()

    def put_item(self, Item, ConditionExpression, ExpressionAttributeValues=None):
        index = (Item["userId"], Item["documentId"])
        self._check(self.rows.get(index), ConditionExpression, ExpressionAttributeValues)
        self.rows[index] = deepcopy(Item)

    def delete_item(self, Key, ConditionExpression, ExpressionAttributeValues):
        index = (Key["userId"], Key["documentId"])
        self._check(self.rows.get(index), ConditionExpression, ExpressionAttributeValues)
        del self.rows[index]

    def update_item(self, Key, UpdateExpression, ConditionExpression, ExpressionAttributeValues):
        index = (Key["userId"], Key["documentId"])
        self._check(self.rows.get(index), ConditionExpression, ExpressionAttributeValues)
        values = ExpressionAttributeValues
        self.rows[index].update(certificateId=values[":certificate"], revision=values[":new"], updatedAt=values[":at"])

    def query(self, **_):
        return {"Items": [deepcopy(row) for (user, doc), row in self.rows.items()
                          if user == "user-a" and doc.startswith(bd.PREFIX)]}


NOW = datetime(2026, 12, 28, 6, 0, tzinfo=timezone.utc)
OWNED = {"PROFILE#SELF", "m1"}


def owns(user, member):
    return user == "user-a" and member in OWNED


class BloodDonationTests(unittest.TestCase):
    def setUp(self):
        self.table = Table()

    def add(self, **fields):
        data = {"memberId": "PROFILE#SELF", "donationDate": "2026-06-14", "place": "Red Cross Blood Bank",
                "donatedFor": "Voluntary", **fields}
        return bd.save(self.table, "user-a", bd.PREFIX + str(uuid4()), data, owns, NOW)

    def test_add_lists_newest_first_and_is_internal(self):
        older = self.add(donationDate="2025-01-02")
        newer = self.add(memberId="m1", notes="  Camp at   office  ")
        self.assertEqual([d["donationId"] for d in bd.list_donations(self.table, "user-a condition")],
                         [newer["donationId"], older["donationId"]])
        self.assertEqual(newer["notes"], "Camp at   office")
        stored = self.table.rows[("user-a", newer["donationId"])]
        self.assertEqual(stored["internalKind"], "bloodDonation")
        self.assertNotIn("objectKey", stored)

    def test_rejects_bad_input(self):
        cases = [({"memberId": "other"}, "family member"), ({"donationDate": "2026-12-31"}, "future"),
                 ({"donationDate": "14/06/2026"}, "date"), ({"donationDate": "2026-02-30"}, "valid donation date"),
                 ({"donatedFor": "Money"}, "who the donation"), ({"place": "x" * 121}, "up to 120"),
                 ({"notes": "bad\x00"}, "notes")]
        for fields, message in cases:
            with self.subTest(fields=fields), self.assertRaisesRegex(bd.Invalid, message):
                self.add(**fields)
        with self.assertRaises(bd.Invalid):
            bd.save(self.table, "user-a", "not-a-donation", {}, owns, NOW)
        self.assertEqual(self.table.rows, {})

    def test_today_in_india_is_not_future(self):
        late = datetime(2026, 12, 28, 20, 0, tzinfo=timezone.utc)  # already 29 Dec in India
        saved = bd.save(self.table, "user-a", bd.PREFIX + str(uuid4()),
                        {"memberId": "m1", "donationDate": "2026-12-29", "donatedFor": "For a Friend"}, owns, late)
        self.assertEqual(saved["donationDate"], "2026-12-29")
        self.assertNotIn("place", saved)

    def test_add_never_overwrites(self):
        saved = self.add()
        with self.assertRaises(Conflict):
            bd.save(self.table, "user-a", saved["donationId"], {"memberId": "m1", "donationDate": "2026-01-01",
                                                                 "donatedFor": "Voluntary"}, owns, NOW)

    def test_edit_needs_current_revision_and_keeps_certificate(self):
        saved = self.add()
        certificate = str(uuid4())
        self.table.rows[("user-a", certificate)] = {"userId": "user-a", "documentId": certificate, "memberId": "PROFILE#SELF",
                                                     "scanStatus": "READY"}
        linked = bd.link_certificate(self.table, "user-a", saved["donationId"], {"certificateId": certificate}, NOW)
        with self.assertRaises(Conflict):
            bd.save(self.table, "user-a", saved["donationId"], {"memberId": "PROFILE#SELF", "donationDate": "2026-06-15",
                    "donatedFor": "For a Patient", "expectedRevision": saved["revision"]}, owns, NOW)
        edited = bd.save(self.table, "user-a", saved["donationId"], {"memberId": "PROFILE#SELF", "donationDate": "2026-06-15",
                         "donatedFor": "For a Patient", "expectedRevision": linked["revision"]}, owns, NOW)
        self.assertEqual(edited["certificateId"], certificate)
        self.assertEqual(edited["createdAt"], saved["createdAt"])
        self.assertNotIn("place", edited)
        moved = bd.save(self.table, "user-a", saved["donationId"], {"memberId": "m1", "donationDate": "2026-06-15",
                        "donatedFor": "For a Patient", "expectedRevision": edited["revision"]}, owns, NOW)
        self.assertNotIn("certificateId", moved)

    def test_link_only_saved_certificate_of_same_member(self):
        saved = self.add()
        for name, row in {"other member": {"memberId": "m1"}, "pending": {"memberId": "PROFILE#SELF", "reviewPending": True},
                          "internal": {"memberId": "PROFILE#SELF", "internalKind": "version"}}.items():
            certificate = str(uuid4())
            self.table.rows[("user-a", certificate)] = {"userId": "user-a", "documentId": certificate, **row}
            with self.subTest(name), self.assertRaises(LookupError):
                bd.link_certificate(self.table, "user-a", saved["donationId"], {"certificateId": certificate}, NOW)
        with self.assertRaises(LookupError):
            bd.link_certificate(self.table, "user-a", saved["donationId"], {"certificateId": str(uuid4())}, NOW)
        with self.assertRaises(bd.Invalid):
            bd.link_certificate(self.table, "user-a", saved["donationId"], {"certificateId": "x"}, NOW)

    def test_delete_needs_current_revision_and_only_donations(self):
        saved = self.add()
        with self.assertRaises(Conflict):
            bd.delete(self.table, "user-a", saved["donationId"], {"expectedRevision": "stale"})
        self.assertEqual(bd.delete(self.table, "user-a", saved["donationId"], {"expectedRevision": saved["revision"]}),
                         {"deleted": True})
        with self.assertRaises(bd.Invalid):
            bd.delete(self.table, "user-a", str(uuid4()), {"expectedRevision": "r"})
        self.assertEqual(self.table.rows, {})



class BloodDonationRouteTests(unittest.TestCase):
    """Runs the real scanner handler on the local storage used by the other handler tests."""

    def setUp(self):
        sys.path.insert(0, str(Path(__file__).resolve().parent))
        from local_scanner import OWNER, Storage, scanner

        class DonationStorage(Storage):
            def delete_item(self, Key, ConditionExpression, ExpressionAttributeValues):
                with self.lock:
                    self.check(self.rows.get(self.index(Key), {}), ConditionExpression, ExpressionAttributeValues, {})
                    self.rows.pop(self.index(Key), None)

        self.owner, self.storage = OWNER, DonationStorage()
        self.handler = scanner(self.storage)["lambda_handler"]

    def call(self, route, doc=None, body=None, query=None):
        import json
        event = {"routeKey": route, "body": json.dumps(body or {}), "queryStringParameters": query,
                 "pathParameters": {"documentId": doc} if doc else {},
                 "requestContext": {"authorizer": {"jwt": {"claims": {"sub": self.owner, "token_use": "access"}}}}}
        result = self.handler(event, None)
        return result["statusCode"], json.loads(result["body"])

    def test_add_list_edit_link_delete(self):
        review = "POST /scans/{documentId}/review"
        donation = "%23".join(["_donation", str(uuid4())])  # "#" arrives URL-encoded in the path
        status, saved = self.call(review, donation, {"action": "saveBloodDonation", "memberId": "synthetic-related-member",
                                                     "donationDate": "2026-03-01", "donatedFor": "For a Friend"})
        self.assertEqual(status, 200)
        self.assertEqual(self.call(review, donation, {"action": "saveBloodDonation", "memberId": "someone-else",
                                                      "donationDate": "2026-03-01", "donatedFor": "Voluntary"})[0], 400)
        listed = self.call("GET /scans", query={"donations": "1"})[1]["donations"]
        self.assertEqual([d["donationId"] for d in listed], [saved["donationId"]])
        self.assertEqual(self.call("GET /scans")[1], {"documents": []})
        certificate = str(uuid4())
        self.storage.rows[certificate] = {"userId": self.owner, "documentId": certificate,
                                          "memberId": "synthetic-related-member", "scanStatus": "READY"}
        status, linked = self.call(review, donation, {"action": "linkBloodDonationCertificate", "certificateId": certificate})
        self.assertEqual((status, linked["certificateId"]), (200, certificate))
        self.assertEqual(self.call(review, donation, {"action": "deleteBloodDonation",
                                                      "expectedRevision": saved["revision"]})[0], 409)
        self.assertEqual(self.call(review, donation, {"action": "revealPan"})[0], 400)
        self.assertEqual(self.call(review, donation, {"action": "deleteBloodDonation", "expectedRevision": linked["revision"]}),
                         (200, {"deleted": True}))
        self.assertEqual(self.call(review, donation, {"action": "linkBloodDonationCertificate",
                                                      "certificateId": certificate})[0], 404)


if __name__ == "__main__":
    unittest.main()
