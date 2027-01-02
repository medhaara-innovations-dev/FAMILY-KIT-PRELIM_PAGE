"""Offline checks of the Events API: python backend/FamilyKit-Events/test_events.py"""
import copy
import json
import os
import unittest
from unittest import mock

os.environ.setdefault("EVENTS_TABLE_NAME", "test")
os.environ.setdefault("AWS_DEFAULT_REGION", "ap-south-1")
import lambda_function as api


class Table:
    """Keeps one user's items and applies the SET and REMOVE expressions the handler sends."""
    def __init__(self):
        self.items = {}

    def put_item(self, Item, **_):
        self.items[Item["eventId"]] = copy.deepcopy(Item)

    def get_item(self, Key, **_):
        return {"Item": copy.deepcopy(self.items[Key["eventId"]])} if Key["eventId"] in self.items else {}

    def query(self, **_):
        return {"Items": list(self.items.values())}

    def delete_item(self, Key, **_):
        del self.items[Key["eventId"]]

    def update_item(self, Key, UpdateExpression, ExpressionAttributeNames, ExpressionAttributeValues=None, **_):
        item = self.items[Key["eventId"]]
        verb, rest = UpdateExpression.split(" ", 1)
        for part in rest.split(", "):
            path, _, value = part.partition(" = ")
            *parents, last = [ExpressionAttributeNames[name] for name in path.split(".")]
            target = item
            for name in parents:
                target = target[name]
            if verb == "REMOVE":
                target.pop(last, None)
            else:
                target[last] = ExpressionAttributeValues[value]
        return {"Attributes": copy.deepcopy(item)}


SCHEDULE = {"title": "Medicine", "startDate": "2027-01-02", "startTime": "09:00", "kind": "schedule",
            "recurrence": "weekly", "weekdays": "531", "repeatUntil": "2027-02-01", "reminderTime": "09:00",
            "reminderDays": "1", "category": "Health", "memberId": "m1", "memberName": "Dad"}


class EventsTest(unittest.TestCase):
    def setUp(self):
        patcher = mock.patch.object(api, "table", Table())
        patcher.start()
        self.addCleanup(patcher.stop)

    def call(self, method, body=None, event_id=None, day=None, user="u"):
        result = api.lambda_handler({"requestContext": {"http": {"method": method},
            "authorizer": {"jwt": {"claims": {"sub": user}}}}, "body": json.dumps(body),
            "pathParameters": {k: v for k, v in (("eventId", event_id), ("occurrenceDate", day)) if v}}, None)
        return result["statusCode"], json.loads(result["body"])

    def create(self, **changes):
        status, body = self.call("POST", {**SCHEDULE, **changes})
        self.assertEqual(status, 201, body)
        return body["event"]

    def test_schedule_is_saved(self):
        saved = self.create()
        self.assertEqual((saved["weekdays"], saved["repeatUntil"], saved["reminderDays"], saved["memberName"]),
                         ("135", "2027-02-01", "1", "Dad"))
        self.assertNotIn("userId", saved)

    def test_invalid_values(self):
        for changes in ({"weekdays": ""}, {"weekdays": "7"}, {"weekdays": "11"}, {"repeatUntil": "2027-01-01"},
                        {"reminderDays": "4"}, {"reminderDays": 1}, {"recurrence": "hourly"}, {"kind": "task"},
                        {"endDate": "2027-01-03"}, {"memberName": "x" * 121}):
            self.assertEqual(self.call("POST", {**SCHEDULE, **changes})[0], 400, changes)

    def test_old_app_requests_still_work(self):
        old = {"title": "Birthday", "startDate": "2027-01-05", "allDay": True, "recurrence": "yearly", "kind": "special"}
        status, body = self.call("POST", old)
        self.assertEqual(status, 201)
        event_id = body["event"]["eventId"]
        self.call("PUT", {**old, "reminderTime": "09:00", "reminderDays": "2"}, event_id)
        status, body = self.call("PUT", {**old, "title": "Party", "reminderTime": "09:00"}, event_id)
        self.assertEqual((status, body["event"]["title"], body["event"]["reminderDays"]), (200, "Party", "2"))

    def test_done_only_on_scheduled_days(self):
        event_id = self.create()["eventId"]
        status, body = self.call("PUT", {"completed": True}, event_id, "2027-01-04")
        self.assertEqual((status, body["event"]["completedOccurrences"]), (200, {"2027-01-04": True}))
        for day in ("2027-01-05", "2027-01-01", "2027-02-03"):
            self.assertEqual(self.call("PUT", {"completed": True}, event_id, day)[0], 400, day)
        status, body = self.call("PUT", {"completed": False}, event_id, "2027-01-04")
        self.assertEqual(body["event"]["completedOccurrences"], {})

    def test_edit_and_delete_one_day(self):
        event_id = self.create()["eventId"]
        status, body = self.call("PUT", {**SCHEDULE, "startTime": "10:00", "startDate": "2027-02-05"}, event_id, "2027-02-01")
        self.assertEqual(status, 200)
        change = body["event"]["exceptions"]["2027-02-01"]
        self.assertEqual((change["startTime"], change["recurrence"], change["reminderDays"]), ("10:00", "none", "1"))
        self.assertFalse({"weekdays", "repeatUntil", "memberId", "familyEvent"} & set(change))
        self.assertEqual(self.call("DELETE", None, event_id, "2027-01-06")[1]["event"]["exceptions"]["2027-01-06"], {"cancelled": True})

    def test_changing_days_keeps_done_history(self):
        event_id = self.create()["eventId"]
        self.call("PUT", {"completed": True}, event_id, "2027-01-04")
        self.call("DELETE", None, event_id, "2027-01-06")
        body = self.call("PUT", {**SCHEDULE, "weekdays": "12"}, event_id)[1]["event"]
        self.assertEqual((body["exceptions"], body["completedOccurrences"]), ({}, {"2027-01-04": True}))

    def test_note_reminder(self):
        note = {"title": "Idea", "startDate": "2027-01-05", "startTime": "09:00", "kind": "note", "reminderTime": "09:00", "noteId": "n1"}
        status, body = self.call("POST", note)
        self.assertEqual((status, body["event"]["noteId"]), (201, "n1"))
        for changes in ({"noteId": ""}, {"reminderTime": ""}, {"recurrence": "daily"}, {"familyEvent": True}, {"endDate": "2027-01-06"}):
            self.assertEqual(self.call("POST", {**note, **changes})[0], 400, changes)
        event_id = self.create(noteId="n1")["eventId"]
        self.assertEqual(self.call("PUT", SCHEDULE, event_id)[1]["event"]["noteId"], "n1")

    def test_delete(self):
        event_id = self.create()["eventId"]
        self.assertEqual(self.call("DELETE", None, event_id)[0], 200)
        self.assertEqual(self.call("GET")[1], {"events": []})

    def test_leap_day(self):
        event_id = self.create(kind="special", recurrence="yearly", startDate="2024-02-29", repeatUntil="")["eventId"]
        for day, status in (("2027-02-28", 200), ("2028-02-29", 200), ("2028-02-28", 400), ("2027-03-28", 400)):
            self.assertEqual(self.call("PUT", {"completed": True}, event_id, day)[0], status, day)

    def test_daily(self):
        event_id = self.create(recurrence="daily", weekdays="")["eventId"]
        self.assertEqual(self.call("PUT", {"completed": True}, event_id, "2027-01-03")[0], 200)


if __name__ == "__main__":
    unittest.main()
