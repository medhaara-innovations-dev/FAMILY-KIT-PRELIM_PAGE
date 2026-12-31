import base64
import json
import os
import unittest
from unittest.mock import Mock, patch

from botocore.exceptions import ClientError

import contact_messages

ROUTES = json.dumps({"default": "support@example.invalid", "business": "team@example.invalid",
                     "privacy": "team@example.invalid", "grievance": "team@example.invalid"})


def conditional_failure():
    return ClientError({"Error": {"Code": "ConditionalCheckFailedException"}}, "UpdateItem")


class FakeTable:
    """Keeps rows in memory and evaluates the update conditions the module uses."""

    def __init__(self):
        self.rows = {}

    def update_item(self, Key, UpdateExpression, ExpressionAttributeValues, ConditionExpression=None, **_):
        row = self.rows.get(Key["pk"])
        values = ExpressionAttributeValues
        if UpdateExpression == "SET emailStatus = :status":
            row["emailStatus"] = values[":status"]
        elif UpdateExpression.startswith("SET sent = sent"):
            if not row or row["window"] != values[":window"] or row["sent"] >= values[":limit"]:
                raise conditional_failure()
            row["sent"] += 1
        else:
            if row and row["window"] == values[":window"]:
                raise conditional_failure()
            self.rows[Key["pk"]] = {"pk": Key["pk"], "window": values[":window"], "sent": 1}

    def put_item(self, Item, ConditionExpression):
        assert ConditionExpression == "attribute_not_exists(pk)"
        self.rows[Item["pk"]] = dict(Item)


def reply(code, body):
    return {"statusCode": code, "body": json.dumps(body)}


class ContactMessageTests(unittest.TestCase):
    def setUp(self):
        self.table = FakeTable()
        self.event = {"requestContext": {"http": {"sourceIp": "203.0.113.7"}}}
        self.body = {"topic": "support", "name": "  Asha   Rao ", "mobile": "9876543210",
                     "email": "Asha@Example.com", "message": "Please tell me how family sharing works."}
        self.ses = Mock()
        contact_messages._ses = self.ses
        self.addCleanup(setattr, contact_messages, "_ses", None)
        env = patch.dict(os.environ, {"CONTACT_FROM_EMAIL": "sender@example.invalid", "CONTACT_ROUTES": ROUTES})
        env.start()
        self.addCleanup(env.stop)

    def submit(self, body=None, now=7200, event=None):
        result = contact_messages.submit(event or self.event, self.body if body is None else body,
                                         table=self.table, now=now, reply=reply)
        return result["statusCode"], json.loads(result["body"])

    def messages(self):
        return [row for pk, row in self.table.rows.items() if pk.startswith("CONTACT#")]

    def sent(self):
        return self.ses.send_email.call_args.kwargs

    def test_stores_cleaned_message_and_emails_support(self):
        code, body = self.submit()
        self.assertEqual(code, 200)
        [saved] = self.messages()
        self.assertEqual(body["reference"], saved["reference"])
        self.assertEqual(len(saved["reference"]), 8)
        self.assertEqual((saved["name"], saved["email"], saved["topic"]), ("Asha Rao", "asha@example.com", "support"))
        self.assertEqual((saved["status"], saved["emailStatus"], saved["createdAt"]), ("new", "sent", 7200))
        mail = self.sent()
        self.assertEqual(mail["Destination"], {"ToAddresses": ["support@example.invalid"]})
        self.assertEqual(mail["FromEmailAddress"], "FamilyKit Website <sender@example.invalid>")
        self.assertEqual(mail["ReplyToAddresses"], ["asha@example.com"])
        self.assertEqual(mail["Content"]["Simple"]["Subject"]["Data"], f"[Support] Asha Rao · REF {saved['reference']}")
        text = mail["Content"]["Simple"]["Body"]["Text"]["Data"]
        self.assertIn("Please tell me how family sharing works.", text)
        self.assertIn("Received: 01 Jan 1970, 07:30 AM IST", text)

    def test_routes_each_topic_to_its_team(self):
        expected = {"general": "support", "support": "support", "billing": "support",
                    "business": "team", "privacy": "team", "grievance": "team"}
        for topic, team in expected.items():
            with self.subTest(topic=topic):
                self.submit({**self.body, "topic": topic}, now=3600 * len(self.messages()))
                self.assertEqual(self.sent()["Destination"]["ToAddresses"], [f"{team}@example.invalid"])
                tag = contact_messages.TOPICS[topic][0]
                self.assertTrue(self.sent()["Content"]["Simple"]["Subject"]["Data"].startswith(f"[{tag}] "))

    def test_grievance_email_states_the_deadline(self):
        self.submit({**self.body, "topic": "grievance"})
        self.assertIn("within 24 hours", self.sent()["Content"]["Simple"]["Body"]["Text"]["Data"])

    def test_company_kept_only_for_business(self):
        self.submit({**self.body, "topic": "business", "company": "Acme Pvt Ltd"})
        self.submit({**self.body, "company": "Ignored Ltd"}, now=10800)
        companies = sorted(row.get("company", "") for row in self.messages())
        self.assertEqual(companies, ["", "Acme Pvt Ltd"])

    def test_email_optional_except_privacy(self):
        del self.body["email"]
        self.assertEqual(self.submit()[0], 200)
        self.assertNotIn("email", self.messages()[0])
        self.assertNotIn("ReplyToAddresses", self.sent())
        self.assertIn("gave no email", self.sent()["Content"]["Simple"]["Body"]["Text"]["Data"])
        with self.assertRaises(ValueError) as caught:
            self.submit({**self.body, "topic": "privacy"})
        self.assertIn("email address", str(caught.exception))

    def test_rejects_invalid_fields(self):
        cases = [({"topic": "sales"}, "Choose what"), ({"mobile": "12345"}, "mobile"),
                 ({"mobile": "5876543210"}, "mobile"), ({"name": "  "}, "name"),
                 ({"email": "not-an-email"}, "email"), ({"message": "Hi"}, "more details"),
                 ({"message": "x" * 1001}, "under 1000"), ({"name": ["Asha"]}, "valid name"),
                 ({"extra": "field"}, "Invalid request")]
        for change, expected in cases:
            with self.subTest(change=change):
                with self.assertRaises(ValueError) as caught:
                    self.submit({**self.body, **change})
                self.assertIn(expected, str(caught.exception))
        self.assertEqual(self.messages(), [])
        self.ses.send_email.assert_not_called()

    def test_email_failure_still_saves_the_message(self):
        self.ses.send_email.side_effect = ClientError({"Error": {"Code": "MessageRejected"}}, "SendEmail")
        code, body = self.submit()
        self.assertEqual(code, 200)
        self.assertEqual(self.messages()[0]["emailStatus"], "failed")

    def test_without_settings_no_email_is_sent(self):
        with patch.dict(os.environ, {"CONTACT_ROUTES": "not json"}):
            self.assertEqual(self.submit()[0], 200)
        self.ses.send_email.assert_not_called()
        self.assertEqual(self.messages()[0]["emailStatus"], "disabled")

    def test_hidden_field_is_accepted_but_not_stored(self):
        code, body = self.submit({**self.body, "website": "spam.example"})
        self.assertEqual((code, body), (200, {"received": True}))
        self.assertEqual(self.table.rows, {})
        self.ses.send_email.assert_not_called()

    def test_limits_each_caller_per_hour_without_storing_the_address(self):
        for _ in range(contact_messages.HOURLY_LIMIT):
            self.assertEqual(self.submit()[0], 200)
        self.assertEqual(self.submit()[0], 429)
        other = {"requestContext": {"http": {"sourceIp": "198.51.100.2"}}}
        self.assertEqual(self.submit(event=other)[0], 200)
        self.assertEqual(self.submit(now=7200 + 3600)[0], 200)
        self.assertEqual(len(self.messages()), contact_messages.HOURLY_LIMIT + 2)
        self.assertNotIn("203.0.113.7", json.dumps(self.table.rows))


JPEG = b"\xff\xd8\xff\xe0" + b"0" * 64


class ProblemReportTests(unittest.TestCase):
    def setUp(self):
        self.table = FakeTable()
        self.ses = Mock()
        contact_messages._ses = self.ses
        self.addCleanup(setattr, contact_messages, "_ses", None)
        env = patch.dict(os.environ, {"CONTACT_FROM_EMAIL": "sender@example.invalid", "CONTACT_ROUTES": ROUTES})
        env.start()
        self.addCleanup(env.stop)
        self.account = {"name": "Asha", "email": "asha@example.invalid"}
        self.body = {"section": "Documents", "category": "Documents", "documentSection": "Identity",
                     "description": "The upload button does nothing on my phone.", "device": "Pixel 8",
                     "platform": "Android"}

    def submit(self, body=None, user="user-1", now=7200, account=None):
        result = contact_messages.submit_report(self.body if body is None else body, user, table=self.table,
                                                now=now, reply=reply, account=lambda: account or self.account)
        return result["statusCode"], json.loads(result["body"])

    def reports(self):
        return [row for pk, row in self.table.rows.items() if pk.startswith("REPORT#")]

    def raw(self):
        from email import message_from_bytes, policy
        return message_from_bytes(self.ses.send_email.call_args.kwargs["Content"]["Raw"]["Data"], policy=policy.default)

    def test_stores_report_and_emails_support_with_account_details(self):
        code, body = self.submit()
        self.assertEqual(code, 200)
        [saved] = self.reports()
        self.assertEqual((saved["reference"], saved["userId"], saved["accountEmail"]),
                         (body["reference"], "user-1", "asha@example.invalid"))
        self.assertEqual((saved["emailStatus"], saved["hasScreenshot"], saved["recordType"]), ("sent", False, "problemReport"))
        mail = self.raw()
        self.assertEqual(mail["To"], "support@example.invalid")
        self.assertEqual(mail["Reply-To"], "asha@example.invalid")
        self.assertEqual(mail["Subject"], f"[Problem] Asha · REF {body['reference']}")
        text = mail.get_body(("plain",)).get_content()
        self.assertIn("Screen or section: Documents · Identity", text)
        self.assertIn("The upload button does nothing", text)
        self.assertEqual(list(mail.iter_attachments()), [])

    def test_attaches_jpeg_screenshot(self):
        self.submit({**self.body, "screenshot": {"data": base64.b64encode(JPEG).decode()}})
        [attachment] = list(self.raw().iter_attachments())
        self.assertEqual(attachment.get_content_type(), "image/jpeg")
        self.assertEqual(attachment.get_content(), JPEG)
        self.assertTrue(self.reports()[0]["hasScreenshot"])

    def test_rejects_bad_screenshots_and_fields(self):
        cases = [({"screenshot": {"data": base64.b64encode(b"<svg/>").decode()}}, "screenshot again"),
                 ({"screenshot": {"data": "not base64!"}}, "screenshot again"),
                 ({"screenshot": "x"}, "screenshot again"),
                 ({"screenshot": {"data": base64.b64encode(JPEG + b"0" * contact_messages.SCREENSHOT_MAX).decode()}}, "smaller"),
                 ({"section": ""}, "section"), ({"device": ""}, "device"),
                 ({"description": "short"}, "more details"), ({"extra": 1}, "Invalid request")]
        for change, expected in cases:
            with self.subTest(change=str(change)[:40]):
                with self.assertRaises(ValueError) as caught:
                    self.submit({**self.body, **change})
                self.assertIn(expected, str(caught.exception))
        self.assertEqual(self.reports(), [])

    def test_missing_account_email_still_sends(self):
        self.submit(account={"name": "", "email": None})
        mail = self.raw()
        self.assertIsNone(mail["Reply-To"])
        self.assertTrue(mail["Subject"].startswith("[Problem] FamilyKit user"))
        self.assertNotIn("accountEmail", self.reports()[0])

    def test_limits_each_account_per_hour(self):
        for _ in range(contact_messages.HOURLY_LIMIT):
            self.assertEqual(self.submit()[0], 200)
        self.assertEqual(self.submit()[0], 429)
        self.assertEqual(self.submit(user="user-2")[0], 200)
        self.assertNotIn("user-1", json.dumps([row for row in self.table.rows.values() if "window" in row]))


class FeedbackTests(unittest.TestCase):
    def setUp(self):
        self.table = FakeTable()
        self.ses = Mock()
        contact_messages._ses = self.ses
        self.addCleanup(setattr, contact_messages, "_ses", None)
        env = patch.dict(os.environ, {"CONTACT_FROM_EMAIL": "sender@example.invalid", "CONTACT_ROUTES": ROUTES})
        env.start()
        self.addCleanup(env.stop)
        self.body = {"rating": 4, "thoughts": "Reminders are great!", "tags": ["Needs improvement", "Easy to use"]}

    def submit(self, body=None, user="user-1", now=7200, account=None):
        result = contact_messages.submit_feedback(self.body if body is None else body, user, table=self.table, now=now,
                                                  reply=reply, account=lambda: account or {"name": "Asha", "email": "asha@example.invalid"})
        return result["statusCode"], json.loads(result["body"])

    def saved(self):
        return [row for pk, row in self.table.rows.items() if pk.startswith("FEEDBACK#")]

    def test_stores_feedback_and_emails_support(self):
        code, body = self.submit()
        self.assertEqual(code, 200)
        [row] = self.saved()
        self.assertEqual((row["rating"], row["tags"], row["emailStatus"]), (4, ["Easy to use", "Needs improvement"], "sent"))
        mail = self.ses.send_email.call_args.kwargs
        self.assertEqual(mail["Destination"]["ToAddresses"], ["support@example.invalid"])
        self.assertEqual(mail["ReplyToAddresses"], ["asha@example.invalid"])
        self.assertEqual(mail["Content"]["Simple"]["Subject"]["Data"], f"[Feedback] ★★★★☆ Asha · REF {body['reference']}")
        text = mail["Content"]["Simple"]["Body"]["Text"]["Data"]
        self.assertIn("Rating: ★★★★☆ 4/5 (Very Good)", text)
        self.assertIn("Reminders are great!", text)

    def test_rating_only_is_enough(self):
        self.assertEqual(self.submit({"rating": 1})[0], 200)
        self.assertNotIn("thoughts", self.saved()[0])
        self.assertIn("(No comments)", self.ses.send_email.call_args.kwargs["Content"]["Simple"]["Body"]["Text"]["Data"])

    def test_rejects_invalid_feedback(self):
        cases = [({"rating": 0}, "rating"), ({"rating": 6}, "rating"), ({"rating": "5"}, "rating"),
                 ({"rating": True}, "rating"), ({"tags": ["Other"]}, "tags"), ({"tags": "Easy to use"}, "tags"),
                 ({"thoughts": "x" * 501}, "under 500"), ({"extra": 1}, "Invalid request")]
        for change, expected in cases:
            with self.subTest(change=change):
                with self.assertRaises(ValueError) as caught:
                    self.submit({**self.body, **change})
                self.assertIn(expected, str(caught.exception))
        self.assertEqual(self.saved(), [])

    def test_limits_each_account_per_hour(self):
        for _ in range(contact_messages.HOURLY_LIMIT):
            self.assertEqual(self.submit()[0], 200)
        self.assertEqual(self.submit()[0], 429)
        self.assertEqual(self.submit(user="user-2")[0], 200)

    def test_without_permission_feedback_is_private(self):
        self.submit()
        [row] = self.saved()
        self.assertFalse(row["publicConsent"])
        self.assertNotIn("displayName", row)
        self.assertNotIn("testimonialStatus", row)
        self.assertIn("Website permission: No", self.ses.send_email.call_args.kwargs["Content"]["Simple"]["Body"]["Text"]["Data"])

    def test_permission_keeps_display_name_pending_approval(self):
        self.submit({**self.body, "publicConsent": True, "displayName": "  Priya S.,   Hyderabad "})
        [row] = self.saved()
        self.assertEqual((row["publicConsent"], row["displayName"], row["testimonialStatus"]),
                         (True, "Priya S., Hyderabad", "pending"))
        text = self.ses.send_email.call_args.kwargs["Content"]["Simple"]["Body"]["Text"]["Data"]
        self.assertIn('Website permission: Yes, show as "Priya S., Hyderabad". Awaiting your approval', text)

    def test_permission_needs_a_display_name(self):
        for change, expected in [({"publicConsent": True}, "name to show"), ({"publicConsent": True, "displayName": "P"}, "name to show"),
                                 ({"publicConsent": True, "displayName": "x" * 41}, "under 40"), ({"publicConsent": "yes"}, "Invalid request")]:
            with self.subTest(change=change):
                with self.assertRaises(ValueError) as caught:
                    self.submit({**self.body, **change})
                self.assertIn(expected, str(caught.exception))
        self.assertEqual(self.saved(), [])

    def test_display_name_ignored_without_permission(self):
        self.submit({**self.body, "displayName": "Priya"})
        self.assertNotIn("displayName", self.saved()[0])


if __name__ == "__main__":
    unittest.main()
