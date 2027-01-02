import json
import os
import sys
import unittest
from datetime import datetime, timedelta
from pathlib import Path
from unittest.mock import MagicMock
from uuid import uuid4

from botocore.exceptions import ClientError

os.environ.update(BUDGET_TABLE_NAME="budget", BUDGET_BUCKET="bucket", CONNECTIONS_TABLE="connections",
                  MEMBERS_TABLE="members", PROFILES_TABLE="profiles", AWS_REGION="ap-south-1",
                  AWS_ACCESS_KEY_ID="test", AWS_SECRET_ACCESS_KEY="test")
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import lambda_function as api  # noqa: E402

TODAY = datetime.now(api.IST).date().isoformat()
MONTH = TODAY[:7]
SELF = api.SELF


def failure(code):
    return ClientError({"Error": {"Code": code}}, "Test")


class Table:
    """In-memory table that understands the key conditions and the two guards the service uses."""
    def __init__(self, name, *keys):
        self.name, self.keys, self.items = name, keys, {}

    def key(self, item):
        return tuple(item[name] for name in self.keys)

    def get_item(self, Key, **_):
        item = self.items.get(self.key(Key))
        return {"Item": dict(item)} if item else {}

    def put_item(self, Item, ConditionExpression=None, **_):
        exists = self.key(Item) in self.items
        if ConditionExpression and exists == ConditionExpression.startswith("attribute_not_exists"):
            raise failure("ConditionalCheckFailedException")
        self.items[self.key(Item)] = dict(Item)

    def delete_item(self, Key, **_):
        removed = self.items.pop(self.key(Key), None)
        return {"Attributes": removed} if removed else {}

    def query(self, KeyConditionExpression, **_):
        owner, span = (part.get_expression()["values"] for part in KeyConditionExpression.get_expression()["values"])
        rows = [dict(item) for key, item in sorted(self.items.items())
                if key[0] == owner[1] and span[1] <= key[1] <= span[2]]
        return {"Items": rows}


class BudgetTest(unittest.TestCase):
    """Users: a (Krishna) and b (Varalakshmi) are connected; c is not. Charan is a's son without an account."""
    def setUp(self):
        api.table = Table("budget", "userId", "recordId")
        api.connections = Table("connections", "pk")
        api.members = Table("members", "userId", "memberId")
        api.profiles = Table("profiles", "userId")
        api.s3 = MagicMock()
        api.s3.head_object.return_value = {"ContentType": "image/jpeg", "ContentLength": 100}
        api.s3.generate_presigned_url.return_value = "https://signed"
        api.db = MagicMock()

        def transact(TransactItems):
            api.table.delete_item(Key=TransactItems[0]["Delete"]["Key"])
            api.table.put_item(Item=TransactItems[1]["Put"]["Item"])
        api.db.meta.client.transact_write_items.side_effect = transact
        self.connect()
        for user, member, name in (("a", "wife", "Varalakshmi"), ("a", "son", "Charan"), ("b", "husband", "Krishna")):
            api.members.put_item({"userId": user, "memberId": member, "name": name})
        api.profiles.put_item({"userId": "b", "yourName": "Varalakshmi"})

    def connect(self, family="f1", linked=True):
        api.connections.items.clear()
        api.connections.put_item({"pk": "USER#a", "familyId": family})
        api.connections.put_item({"pk": "USER#b", "familyId": "own", "connectionFamilyIds": [family]})
        api.connections.put_item({"pk": "FAMILY#own", "firstUser": "b"})
        api.connections.put_item({"pk": "FAMILY#" + family, "firstUser": "a", "secondUser": "b",
                                  **({"linkedMemberId": "wife", "secondLinkedMemberId": "husband"} if linked else {})})

    def call(self, user, route, body=None, expense_id=None, **params):
        result = api.lambda_handler({
            "routeKey": route, "body": json.dumps(body) if body is not None else None,
            "pathParameters": {"expenseId": expense_id} if expense_id else None, "queryStringParameters": params or None,
            "requestContext": {"authorizer": {"jwt": {"claims": {"sub": user, "token_use": "access"}}}}}, None)
        return result["statusCode"], json.loads(result["body"])

    def add(self, user, member=SELF, amount=100000, kind="individual", **extra):
        status, data = self.call(user, "POST /budget/expenses", {
            "expenseType": kind, "memberId": member, "category": "Other", "title": "Item", "amountPaise": amount,
            "date": TODAY, **extra})
        self.assertEqual(status, 201, data)
        return data["expense"]

    def seen(self, user, **params):
        status, data = self.call(user, "GET /budget", month=params.pop("month", MONTH), **params)
        self.assertEqual(status, 200, data)
        return data["expenses"]

    def allow(self, user, **access):
        self.assertEqual(self.call(user, "PUT /budget/access", {"individual": False, "family": True, **access})[0], 200)

    def saved(self, user):
        return [item for (owner, key), item in api.table.items.items() if owner == user and key.startswith("EXPENSE#")]

    def test_fields_are_filled_in_by_the_service(self):
        self.add("a", "wife", enteredBy="x", paidBy="x", visibility="family")
        item = self.saved("a")[0]
        self.assertEqual((item["enteredBy"], item["paidBy"], item["expenseType"], item["visibility"]),
                         ("a", "a", "individual", "member"))
        self.assertEqual(item["expenseMember"], {"memberId": "wife", "name": "Varalakshmi", "userId": "b"})

    def test_account_ids_and_payer_are_never_sent(self):
        self.add("a", "wife")
        self.add("a", kind="family")
        for user in "ab":
            for item in self.seen(user):
                self.assertFalse({"enteredBy", "paidBy", "userId", "recordId"} & item.keys())
                self.assertNotIn("userId", item["member"] or {})

    def test_own_expense_is_private_by_default(self):
        self.assertEqual(self.add("a")["visibility"], "private")
        self.add("b")
        self.assertEqual([len(self.seen("a")), len(self.seen("b"))], [1, 1])
        self.assertTrue(self.seen("b")[0]["mine"])

    def test_expense_for_the_connected_member_is_shared_with_them(self):
        self.add("a", "wife")
        item, = self.seen("b")
        self.assertEqual((item["member"]["id"], item["mine"], item["visibility"]), (SELF, False, "member"))
        self.assertEqual(len(self.seen("a")), 1)

    def test_connected_member_without_a_profile(self):
        self.connect(linked=False)
        self.assertEqual(self.add("a", "connected")["member"], {"id": "connected", "name": "Varalakshmi"})
        self.assertEqual(self.seen("b")[0]["member"]["id"], SELF)

    def test_expense_for_a_member_without_an_account_stays_with_the_person_who_entered_it(self):
        self.add("a", "son")
        self.assertEqual(self.seen("b"), [])

    def test_earlier_expenses_reach_a_member_who_connects_later(self):
        api.connections.items.clear()
        self.add("a", "wife")
        self.connect()
        self.assertEqual(len(self.seen("b")), 1)

    def test_expense_of_a_former_connection_is_not_passed_on(self):
        self.add("a", "wife")
        api.table.items = {key: {**item, "expenseMember": {**item["expenseMember"], "userId": "c"}}
                           for key, item in api.table.items.items()}
        self.allow("a", individual=True)
        self.assertEqual(self.seen("b"), [])

    def test_granting_and_removing_individual_access(self):
        self.add("a", amount=5000)
        self.add("a", "son", amount=7000)
        self.allow("a", individual=True)
        members = {item["member"]["id"]: item["member"]["name"] for item in self.seen("b")}
        self.assertEqual(members, {"husband": "", "shared:son": "Charan"})
        self.allow("a", individual=False)
        self.assertEqual(self.seen("b"), [])

    def test_access_is_one_way(self):
        self.add("b")
        self.allow("a", individual=True)
        self.assertEqual(self.seen("a"), [])

    def test_family_expenses_follow_family_access(self):
        self.add("a", kind="family", member=None)
        self.assertEqual(self.seen("b")[0]["member"], None)
        self.allow("a", family=False)
        self.assertEqual(self.seen("b"), [])

    def test_family_access_off_still_shares_an_expense_entered_for_them(self):
        self.allow("a", family=False)
        self.add("a", "wife")
        self.assertEqual(len(self.seen("b")), 1)

    def test_disconnecting_ends_access_and_a_new_connection_starts_private(self):
        self.add("a")
        self.add("a", "wife")
        self.allow("a", individual=True)
        self.assertEqual(len(self.seen("b")), 2)
        api.connections.items[("FAMILY#f1",)]["supersededBy"] = "DISCONNECTED"
        self.assertEqual(self.seen("b"), [])
        self.connect("f2")
        self.assertEqual(len(self.seen("b")), 1)

    def test_stranger_sees_nothing(self):
        item = self.add("a", kind="family")
        self.allow("a", individual=True)
        self.assertEqual(self.seen("c"), [])
        for route in ("PUT /budget/expenses/{expenseId}", "DELETE /budget/expenses/{expenseId}"):
            self.assertEqual(self.call("c", route, {}, item["expenseId"])[0], 404)

    def test_only_the_person_who_entered_it_can_change_it(self):
        item = self.add("a", "wife")
        self.assertEqual(self.call("b", "DELETE /budget/expenses/{expenseId}", None, item["expenseId"])[0], 404)
        self.assertEqual(self.call("b", "PUT /budget/expenses/{expenseId}", {"title": "x"}, item["expenseId"])[0], 404)
        self.assertEqual(len(self.saved("a")), 1)

    def test_unknown_member_is_refused(self):
        for member in ("husband", "nobody", "", None, 5, "shared:son"):
            status, _ = self.call("a", "POST /budget/expenses", {"expenseType": "individual", "memberId": member,
                                  "category": "Other", "title": "Item", "amountPaise": 1, "date": TODAY})
            self.assertEqual(status, 400, member)
        api.connections.items.clear()
        self.assertEqual(self.call("a", "POST /budget/expenses", {"expenseType": "individual", "memberId": "connected",
                         "category": "Other", "title": "Item", "amountPaise": 1, "date": TODAY})[0], 400)

    def test_invalid_details_are_refused(self):
        good = {"expenseType": "family", "category": "Milk", "title": "Milk", "amountPaise": 100, "date": TODAY}
        later = (datetime.now(api.IST) + timedelta(days=3)).date().isoformat()
        for change in ({"amountPaise": 0}, {"amountPaise": -5}, {"amountPaise": 1.5}, {"amountPaise": "5"}, {"amountPaise": True},
                       {"amountPaise": api.MAX_PAISE + 1}, {"title": " "}, {"title": "x" * 121}, {"category": ""},
                       {"date": "2026-02-30"}, {"date": later}, {"date": "x"}, {"expenseType": "other"}, {"notes": 5}):
            status, data = self.call("a", "POST /budget/expenses", {**good, **change})
            self.assertEqual(status, 400, change)
            self.assertNotIn("isoformat", data["message"])
        self.assertEqual(self.saved("a"), [])

    def test_sending_the_same_save_twice_adds_one_expense(self):
        unique = str(uuid4())
        self.add("a", id=unique)
        body = {"id": unique, "expenseType": "individual", "memberId": SELF, "category": "Other", "title": "Item",
                "amountPaise": 100000, "date": TODAY}
        self.assertEqual(self.call("a", "POST /budget/expenses", body)[0], 200)
        self.assertEqual(len(self.saved("a")), 1)

    def test_editing_moves_dates_and_changes_sharing(self):
        item = self.add("a", "wife")
        status, data = self.call("a", "PUT /budget/expenses/{expenseId}", {
            "expenseType": "individual", "memberId": SELF, "category": "Other", "title": "New", "amountPaise": 5,
            "date": "2026-01-05"}, item["expenseId"])
        self.assertEqual((status, data["expense"]["date"], data["expense"]["visibility"]), (200, "2026-01-05", "private"))
        self.assertEqual(len(self.saved("a")), 1)
        self.assertEqual(self.seen("b", month="2026-01"), [])

    def test_expense_can_be_corrected_after_its_member_is_removed(self):
        item = self.add("a", "son")
        api.members.items.pop(("a", "son"))
        status, data = self.call("a", "PUT /budget/expenses/{expenseId}", {
            "expenseType": "individual", "memberId": "son", "category": "Other", "title": "New", "amountPaise": 5,
            "date": TODAY}, item["expenseId"])
        self.assertEqual((status, data["expense"]["member"]["name"]), (200, "Charan"))

    def test_months(self):
        for day in ("2025-11-30", "2025-12-01", "2025-12-31", "2026-01-01"):
            self.add("a", date=day)
        days = lambda **params: [item["date"] for item in self.seen("a", **params)]
        self.assertEqual(days(month="2025-12"), ["2025-12-31", "2025-12-01"])
        self.assertEqual(len(days(month="2026-01", months="3")), 4)
        self.assertEqual(api.months_before("2026-01", 1), "2025-12")
        for month, months in (("2026-13", "1"), ("x", "1"), ("2026-01", "13"), ("2026-01", "0")):
            self.assertEqual(self.call("a", "GET /budget", month=month, months=months)[0], 400)

    def budget(self, user, month):
        return (self.call(user, "GET /budget", month=month)[1]["budget"] or {}).get("amountPaise")

    def test_budget_carries_forward_and_is_shared_with_family_access(self):
        self.call("a", "PUT /budget/limit", {"month": "2026-03", "amountPaise": 6000000})
        self.assertEqual([self.budget("a", month) for month in ("2026-02", "2026-03", "2026-07")], [None, 6000000, 6000000])
        self.assertEqual(self.budget("b", "2026-04"), 6000000)
        self.call("b", "PUT /budget/limit", {"month": "2026-05", "amountPaise": 7000000})
        self.assertEqual([self.budget("a", "2026-04"), self.budget("a", "2026-05")], [6000000, 7000000])
        self.allow("a", family=False)
        self.assertEqual(self.budget("b", "2026-04"), None)
        self.call("a", "PUT /budget/limit", {"month": "2026-06", "amountPaise": 0})
        self.assertEqual(self.budget("a", "2026-06"), None)

    def test_attachment_follows_the_expense(self):
        file_id = str(uuid4())
        item = self.add("a", attachment={"id": file_id, "name": "bill.jpg"})
        self.assertEqual(item["attachment"], {"id": file_id, "name": "bill.jpg", "type": "image/jpeg"})
        route = "GET /budget/expenses/{expenseId}/attachment"
        self.assertEqual(self.call("a", route, None, item["expenseId"])[0], 200)
        self.assertEqual(self.call("b", route, None, item["expenseId"], shared="1")[0], 404)
        self.assertEqual(self.call("b", route, None, item["expenseId"])[0], 404)
        self.assertEqual(self.call("c", route, None, item["expenseId"], shared="1")[0], 404)
        self.allow("a", individual=True)
        self.assertEqual(self.call("b", route, None, item["expenseId"], shared="1")[0], 200)
        self.assertEqual(api.s3.generate_presigned_url.call_args.kwargs["Params"]["Key"], f"files/a/{file_id}")
        body = {"expenseType": "family", "category": "Milk", "title": "Milk", "amountPaise": 1, "date": TODAY}
        kept = self.call("a", "PUT /budget/expenses/{expenseId}", body, item["expenseId"])[1]["expense"]
        self.assertEqual(kept["attachment"]["id"], file_id)
        api.s3.delete_object.assert_not_called()
        gone = self.call("a", "PUT /budget/expenses/{expenseId}", {**body, "attachment": None}, item["expenseId"])[1]["expense"]
        self.assertIsNone(gone["attachment"])
        api.s3.delete_object.assert_called_once_with(Bucket="bucket", Key=f"files/a/{file_id}")

    def test_deleting_removes_the_file(self):
        file_id = str(uuid4())
        item = self.add("a", attachment={"id": file_id})
        self.assertEqual(self.call("a", "DELETE /budget/expenses/{expenseId}", None, item["expenseId"])[0], 200)
        api.s3.delete_object.assert_called_once()
        self.assertEqual(self.seen("a"), [])

    def test_unsafe_or_missing_files_are_refused(self):
        self.assertEqual(self.call("a", "POST /budget/attachments", {"type": "text/html"})[0], 400)
        body = {"expenseType": "family", "category": "Milk", "title": "Milk", "amountPaise": 1, "date": TODAY}
        for attachment in ({"id": "../b/x"}, {"id": 5}, "x", {}):
            expected = 201 if attachment == {} else 400
            self.assertEqual(self.call("a", "POST /budget/expenses", {**body, "attachment": attachment})[0], expected, attachment)
        api.s3.head_object.return_value = {"ContentType": "text/html", "ContentLength": 5}
        self.assertEqual(self.call("a", "POST /budget/expenses", {**body, "attachment": {"id": str(uuid4())}})[0], 400)
        api.s3.head_object.side_effect = failure("404")
        self.assertEqual(self.call("a", "POST /budget/expenses", {**body, "attachment": {"id": str(uuid4())}})[0], 400)

    def test_access_settings(self):
        self.assertEqual(self.call("a", "GET /budget/access")[1], {"connected": True, "access": {"individual": False, "family": True}})
        for body in ({}, {"individual": True}, {"individual": 1, "family": True}, {"individual": True, "family": True, "x": True}):
            self.assertEqual(self.call("a", "PUT /budget/access", body)[0], 400)
        self.assertEqual(self.call("c", "PUT /budget/access", {"individual": True, "family": True})[0], 409)

    def test_sign_in_is_required(self):
        self.assertEqual(api.lambda_handler({"routeKey": "GET /budget"}, None)["statusCode"], 401)


if __name__ == "__main__":
    unittest.main()
