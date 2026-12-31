import json
import os
import sys
import unittest
from datetime import date, timedelta
from unittest import mock

os.environ.setdefault("AWS_DEFAULT_REGION", "ap-south-1")
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

with mock.patch("boto3.resource"), mock.patch("boto3.client"):
    import lambda_function as fm

from botocore.exceptions import ClientError


class FakeTable:
    """update_item / query on an in-memory table keyed by (userId, memberId)."""

    def __init__(self, items=()):
        self.items = {(item["userId"], item["memberId"]): dict(item) for item in items}

    def update_item(self, Key, UpdateExpression, ExpressionAttributeNames, ReturnValues,
                    ExpressionAttributeValues=None, ConditionExpression=None):
        key = (Key["userId"], Key["memberId"])
        if ConditionExpression and key not in self.items:
            raise ClientError({"Error": {"Code": "ConditionalCheckFailedException"}}, "UpdateItem")
        item = self.items.setdefault(key, dict(Key))
        attribute = ExpressionAttributeNames["#choice"]
        if UpdateExpression.startswith("REMOVE"):
            item.pop(attribute, None)
        else:
            item[attribute] = ExpressionAttributeValues[":value"]
        return {"Attributes": dict(item)}

    def query(self, **_):
        return {"Items": [dict(item) for item in self.items.values()]}


def put(member_id, body, user="user-1"):
    return fm.lambda_handler({
        "requestContext": {"http": {"method": "PUT"}, "authorizer": {"jwt": {"claims": {"sub": user}}}},
        "pathParameters": {"memberId": member_id},
        "body": json.dumps(body),
    }, None)


def get_list(user="user-1"):
    return fm.lambda_handler({
        "requestContext": {"http": {"method": "GET"}, "authorizer": {"jwt": {"claims": {"sub": user}}}},
    }, None)


class InsightChoiceTests(unittest.TestCase):
    def setUp(self):
        self.table = FakeTable([
            {"userId": "user-1", "memberId": "m1", "name": "Aarya Vardhan NV", "createdAt": "1"},
            {"userId": "user-1", "memberId": "PROFILE#SELF", "profilePictureKey": "k"},
        ])
        patcher = mock.patch.object(fm, "table", self.table)
        patcher.start()
        self.addCleanup(patcher.stop)

    def test_saves_confirmed_names_on_member(self):
        result = put("m1", {"insightChoice": {"field": "sameName",
                                              "value": ["Aarya Vardhan NV", " NOTI  VENKATA AARYA VARDHAN", "Aarya Vardhan NV"]}})
        self.assertEqual(result["statusCode"], 200)
        self.assertEqual(json.loads(result["body"]), {"insightChoices": {
            "sameName": ["Aarya Vardhan NV", "NOTI VENKATA AARYA VARDHAN"]}})
        member = self.table.items[("user-1", "m1")]
        self.assertEqual(member["name"], "Aarya Vardhan NV")
        self.assertNotIn("updatedAt", member)

    def test_self_alias_writes_owner_record_and_list_returns_it(self):
        self.assertEqual(put("self", {"insightChoice": {"field": "healthCovered", "value": True}})["statusCode"], 200)
        self.assertTrue(self.table.items[("user-1", "PROFILE#SELF")]["insightHealthCovered"])
        self.assertEqual(self.table.items[("user-1", "PROFILE#SELF")]["profilePictureKey"], "k")
        body = json.loads(get_list()["body"])
        self.assertEqual(body["selfInsights"], {"healthCovered": True})
        self.assertEqual([member["memberId"] for member in body["members"]], ["m1"])

    def test_self_alias_creates_owner_record_when_missing(self):
        del self.table.items[("user-1", "PROFILE#SELF")]
        self.assertEqual(put("self", {"insightChoice": {"field": "sameFather", "value": ["A", "B"]}})["statusCode"], 200)
        self.assertEqual(self.table.items[("user-1", "PROFILE#SELF")]["insightSameFather"], ["A", "B"])

    def test_empty_value_removes_choice(self):
        put("m1", {"insightChoice": {"field": "healthCovered", "value": True}})
        result = put("m1", {"insightChoice": {"field": "healthCovered", "value": False}})
        self.assertEqual(json.loads(result["body"]), {"insightChoices": {}})
        self.assertNotIn("insightHealthCovered", self.table.items[("user-1", "m1")])

    def test_invite_later_date_limits(self):
        soon = (date.today() + timedelta(days=90)).isoformat()
        self.assertEqual(put("m1", {"insightChoice": {"field": "inviteLater", "value": soon}})["statusCode"], 200)
        for bad in ["2020-01-01", (date.today() + timedelta(days=500)).isoformat(), "31/03/2027", 5]:
            self.assertEqual(put("m1", {"insightChoice": {"field": "inviteLater", "value": bad}})["statusCode"], 400, bad)

    def test_rejects_unknown_or_mixed_requests(self):
        for body in [
            {"insightChoice": {"field": "name", "value": "x"}},
            {"insightChoice": {"field": "sameName", "value": "x"}},
            {"insightChoice": {"field": "sameName", "value": ["x"] * 21}},
            {"insightChoice": {"field": "healthCovered", "value": "yes"}},
            {"insightChoice": {"field": "sameName", "value": []}, "name": "Someone"},
            {"name": "Someone"},
        ]:
            self.assertEqual(put("self", body)["statusCode"], 400, body)

    def test_never_creates_missing_member_or_touches_raw_self_id(self):
        self.assertEqual(put("missing", {"insightChoice": {"field": "healthCovered", "value": True}})["statusCode"], 404)
        self.assertNotIn(("user-1", "missing"), self.table.items)
        self.assertEqual(put("PROFILE#SELF", {"insightChoice": {"field": "healthCovered", "value": True}})["statusCode"], 404)


if __name__ == "__main__":
    unittest.main()
