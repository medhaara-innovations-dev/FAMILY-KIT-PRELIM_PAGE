"""Offline check of what a connected family member receives: python -m unittest test_shared_events"""
import os
import unittest
from unittest import mock

for name, value in (("AWS_DEFAULT_REGION", "ap-south-1"), ("TABLE_NAME", "test"), ("ACTIVATION_TABLE", "test")):
    os.environ.setdefault(name, value)
import lambda_function as api


class SharedEventsTest(unittest.TestCase):
    def shared(self, *items):
        table = mock.Mock()
        table.query.return_value = {"Items": [{"userId": "owner", "familyEvent": True, "kind": "special", **item} for item in items]}
        family = {"firstUser": "owner", "secondUser": "peer"}
        with mock.patch.object(api, "family_record", return_value=family), mock.patch.object(api, "db") as db, \
                mock.patch.dict(os.environ, {"EVENTS_TABLE": "events"}):
            db.Table.return_value = table
            return api.family_records("GET /family-connection/events", "peer")["events"]

    def test_only_early_reminders_are_shared(self):
        early, same_day, schedule, plain = self.shared(
            {"eventId": "a", "reminderDays": "3", "reminderTime": "10:00", "notes": "private"},
            {"eventId": "b", "reminderDays": "", "reminderTime": "07:15"},
            {"eventId": "c", "kind": "schedule", "reminderDays": "1", "reminderTime": "10:00"},
            {"eventId": "d"})
        self.assertEqual((early["reminderDays"], early["reminderTime"]), ("3", "10:00"))
        self.assertNotIn("notes", early)
        for event in (same_day, schedule, plain):
            self.assertEqual(event["reminderDays"], "")
            self.assertNotIn("reminderTime", event)

    def test_single_occurrences(self):
        event, = self.shared({"eventId": "a", "reminderDays": "3", "reminderTime": "10:00", "exceptions": {
            "2027-01-05": {"startDate": "2027-01-06", "reminderDays": "1", "reminderTime": "11:00", "notes": "private"},
            "2027-02-05": {"startDate": "2027-02-05", "reminderDays": "", "reminderTime": "07:15"},
            "2027-03-05": {"cancelled": True}}})
        changes = event["exceptions"]
        self.assertEqual(changes["2027-01-05"], {"startDate": "2027-01-06", "reminderDays": "1", "reminderTime": "11:00"})
        self.assertEqual(changes["2027-02-05"], {"startDate": "2027-02-05", "reminderDays": ""})
        self.assertTrue(changes["2027-03-05"]["cancelled"])

    def test_early_reminder_on_one_date_only(self):
        change = {"startDate": "2027-01-05", "reminderDays": "2", "reminderTime": "11:00"}
        event, schedule = self.shared({"eventId": "a", "exceptions": {"2027-01-05": change}},
                                      {"eventId": "b", "kind": "schedule", "exceptions": {"2027-01-05": change}})
        self.assertEqual(event["exceptions"]["2027-01-05"], change)
        self.assertEqual(schedule["exceptions"]["2027-01-05"], {"startDate": "2027-01-05", "reminderDays": ""})


if __name__ == "__main__":
    unittest.main()
