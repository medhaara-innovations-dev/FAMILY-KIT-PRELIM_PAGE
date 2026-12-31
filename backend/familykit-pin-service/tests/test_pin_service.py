"""Offline tests for the FamilyKit PIN service. No AWS calls are made.

Run from backend/familykit-pin-service:  python -m unittest discover -s tests
"""
import hashlib
import json
import os
import re
import sys
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

os.environ.setdefault("AWS_DEFAULT_REGION", "ap-south-1")
os.environ.setdefault("PIN_TABLE_NAME", "test-pin")
os.environ.setdefault("OTP_TABLE_NAME", "test-otp")
os.environ.setdefault("USER_POOL_ID", "ap-south-1_test")

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
with patch("boto3.resource"), patch("boto3.client"):
    import lambda_function as fn

UUID_RE = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$")


class FakeTable:
    """Tiny in-memory stand-in that understands the SET/REMOVE updates used here."""

    def __init__(self):
        self.items = {}

    def get_item(self, Key, **_):
        item = self.items.get(Key["userId"])
        return {"Item": dict(item)} if item else {}

    def update_item(self, Key, UpdateExpression, ExpressionAttributeValues=None, **_):
        item = self.items[Key["userId"]]
        values = ExpressionAttributeValues or {}
        set_part, _, remove_part = UpdateExpression.partition("REMOVE")
        for assignment in set_part.replace("SET", "", 1).split(","):
            if "=" in assignment:
                name, value = (s.strip() for s in assignment.split("="))
                item[name] = values[value]
        for name in remove_part.split(","):
            item.pop(name.strip(), None)


def make_pin_record(pin):
    salt = b"\x01" * 32
    return {"userId": "user-1", "salt": salt.hex(), "iterations": 1000,
            "pinHash": hashlib.pbkdf2_hmac("sha256", pin.encode(), salt, 1000).hex()}


class AccountLockoutTests(unittest.TestCase):
    def setUp(self):
        self.table = FakeTable()
        self.table.items["user-1"] = make_pin_record("1234")
        patcher = patch.object(fn, "table", self.table)
        patcher.start()
        self.addCleanup(patcher.stop)

    def test_correct_pin_succeeds_and_clears_failures(self):
        self.table.items["user-1"]["failedPinAttempts"] = 3
        self.assertTrue(fn.verify_pin_with_lockout("user-1", "1234", now=1000))
        self.assertNotIn("failedPinAttempts", self.table.items["user-1"])

    def test_five_wrong_pins_lock_account_across_sessions(self):
        self.assertEqual(fn.ACCOUNT_MAX_FAILED_PINS, 5)
        for _ in range(fn.ACCOUNT_MAX_FAILED_PINS):
            self.assertFalse(fn.verify_pin_with_lockout("user-1", "0000", now=1000))
        self.assertEqual(self.table.items["user-1"]["pinLockedUntil"], 1000 + fn.ACCOUNT_LOCK_SECONDS)
        # Even the right PIN is refused while locked.
        self.assertFalse(fn.verify_pin_with_lockout("user-1", "1234", now=1000 + 60))

    def test_lock_expires_after_fifteen_minutes(self):
        self.table.items["user-1"].update(pinLockedUntil=1900, failedPinAttempts=0)
        self.assertTrue(fn.verify_pin_with_lockout("user-1", "1234", now=1900))
        self.assertNotIn("pinLockedUntil", self.table.items["user-1"])

    def test_wrong_pin_after_expired_lock_restarts_count(self):
        self.table.items["user-1"].update(pinLockedUntil=1900, failedPinAttempts=0)
        self.assertFalse(fn.verify_pin_with_lockout("user-1", "0000", now=2000))
        self.assertEqual(self.table.items["user-1"]["failedPinAttempts"], 1)
        self.assertNotIn("pinLockedUntil", self.table.items["user-1"])

    def test_one_to_four_wrong_pins_reset_after_fifteen_quiet_minutes(self):
        window = fn.FAILED_PIN_WINDOW_SECONDS
        for misses in range(1, fn.ACCOUNT_MAX_FAILED_PINS):
            self.table.items["user-1"] = make_pin_record("1234")
            for _ in range(misses):
                self.assertFalse(fn.verify_pin_with_lockout("user-1", "0000", now=1000))
            self.assertEqual(self.table.items["user-1"]["failedPinAttempts"], misses)
            self.assertEqual(self.table.items["user-1"]["lastFailedPinAt"], 1000)
            # 15 minutes and a second later the next wrong PIN is counted as the first.
            self.assertFalse(fn.verify_pin_with_lockout("user-1", "0000", now=1000 + window + 1))
            self.assertEqual(self.table.items["user-1"]["failedPinAttempts"], 1)
            self.assertNotIn("pinLockedUntil", self.table.items["user-1"])

    def test_wrong_pins_within_fifteen_minutes_keep_counting(self):
        window = fn.FAILED_PIN_WINDOW_SECONDS
        for step in range(4):
            self.assertFalse(fn.verify_pin_with_lockout("user-1", "0000", now=1000 + step * (window - 60)))
        self.assertEqual(self.table.items["user-1"]["failedPinAttempts"], 4)
        self.assertEqual(fn.check_pin_with_lockout("user-1", "0000", now=1000 + 4 * (window - 60))[0], "locked")
        self.assertNotIn("lastFailedPinAt", self.table.items["user-1"])

    def test_correct_pin_after_quiet_period_succeeds_and_clears(self):
        self.table.items["user-1"].update(failedPinAttempts=4, lastFailedPinAt=1000)
        self.assertTrue(fn.verify_pin_with_lockout("user-1", "1234", now=1000 + fn.FAILED_PIN_WINDOW_SECONDS + 1))
        self.assertNotIn("failedPinAttempts", self.table.items["user-1"])
        self.assertNotIn("lastFailedPinAt", self.table.items["user-1"])

    def test_count_saved_without_time_starts_again(self):
        self.table.items["user-1"]["failedPinAttempts"] = 4
        self.assertFalse(fn.verify_pin_with_lockout("user-1", "0000", now=5000))
        self.assertEqual(self.table.items["user-1"]["failedPinAttempts"], 1)

    def test_malformed_pin_counts_as_failure(self):
        self.assertFalse(fn.verify_pin_with_lockout("user-1", "12ab", now=1000))
        self.assertEqual(self.table.items["user-1"]["failedPinAttempts"], 1)

    def test_unknown_user_is_rejected_without_writes(self):
        self.assertFalse(fn.verify_pin_with_lockout("missing", "1234", now=1000))
        self.assertFalse(fn.verify_pin_with_lockout(None, "1234", now=1000))


class ResolveLoginTests(unittest.TestCase):
    def call(self, email):
        return fn.handle_resolve_login_api({"body": json.dumps({"email": email})})

    def test_unknown_email_looks_like_a_registered_one(self):
        with patch.object(fn, "resolve_cognito_username_by_email", return_value=None), \
                patch.dict(os.environ, {"RESOLVE_LOGIN_SECRET": "k"}):
            response = self.call("nobody@example.com")
        self.assertEqual(response["statusCode"], 200)
        username = json.loads(response["body"])["username"]
        self.assertRegex(username, UUID_RE)

    def test_placeholder_is_stable_and_secret_dependent(self):
        with patch.dict(os.environ, {"RESOLVE_LOGIN_SECRET": "k1"}):
            first = fn.placeholder_login_username("a@example.com")
            again = fn.placeholder_login_username("a@example.com")
        with patch.dict(os.environ, {"RESOLVE_LOGIN_SECRET": "k2"}):
            other_key = fn.placeholder_login_username("a@example.com")
        self.assertEqual(first, again)
        self.assertNotEqual(first, other_key)

    def test_registered_email_returns_real_username(self):
        with patch.object(fn, "resolve_cognito_username_by_email", return_value="real-user"):
            response = self.call("me@example.com")
        self.assertEqual(json.loads(response["body"])["username"], "real-user")


class PinResetRequestTests(unittest.TestCase):
    def setUp(self):
        self.otp = MagicMock()
        self.otp.get_item.return_value = {}
        patcher = patch.object(fn, "otp_table", self.otp)
        patcher.start()
        self.addCleanup(patcher.stop)

    def request(self, email):
        return fn.handle_request_pin_reset({"body": json.dumps({"email": email})})

    def test_email_failure_returns_generic_success(self):
        with patch.object(fn, "find_recovery_user", return_value="user-1"), \
                patch.object(fn, "send_gmail", side_effect=KeyError("GMAIL_SECRET_NAME")):
            response = self.request("me@example.com")
        self.assertEqual(response["statusCode"], 200)
        self.assertEqual(json.loads(response["body"])["message"], fn.GENERIC_OTP_MESSAGE)
        self.otp.delete_item.assert_called_once()  # the unusable code is discarded

    def test_unknown_and_known_emails_get_identical_responses(self):
        with patch.object(fn, "find_recovery_user", return_value=None):
            unknown = self.request("nobody@example.com")
        with patch.object(fn, "find_recovery_user", return_value="user-1"), \
                patch.object(fn, "send_gmail"):
            known = self.request("me@example.com")
        self.assertEqual(unknown, known)


if __name__ == "__main__":
    unittest.main()


class StepUpTests(unittest.TestCase):
    """POST /pin/step-up issues a 5-minute PIN pass only for the right PIN."""

    def setUp(self):
        self.table = FakeTable()
        self.table.items["user-1"] = make_pin_record("1234")
        for target, value in ((fn, self.table),):
            patcher = patch.object(target, "table", value)
            patcher.start()
            self.addCleanup(patcher.stop)
        issue = patch.object(fn.protected_access, "issue_token", return_value={"token": "t", "expiresAt": 9})
        self.issue = issue.start()
        self.addCleanup(issue.stop)

    def call(self, body, sub="user-1"):
        event = {"routeKey": "POST /pin/step-up", "body": json.dumps(body),
                 "requestContext": {"authorizer": {"jwt": {"claims": {"sub": sub}} if sub else {}}}}
        return fn.handle_step_up_api(event)

    def test_correct_pin_returns_pass(self):
        result = self.call({"pin": "1234"})
        self.assertEqual(result["statusCode"], 200)
        self.assertEqual(json.loads(result["body"])["token"], "t")
        self.issue.assert_called_once_with("user-1")

    def test_wrong_pin_counts_toward_lockout(self):
        result = self.call({"pin": "9999"})
        self.assertEqual(result["statusCode"], 403)
        self.assertEqual(json.loads(result["body"])["code"], "PIN_INCORRECT")
        self.assertEqual(self.table.items["user-1"]["failedPinAttempts"], 1)
        self.issue.assert_not_called()

    def test_fifth_wrong_pin_pauses_entry_for_fifteen_minutes(self):
        for _ in range(4):
            self.assertEqual(self.call({"pin": "9999"})["statusCode"], 403)
        result = self.call({"pin": "9999"})
        body = json.loads(result["body"])
        self.assertEqual(result["statusCode"], 429)
        self.assertEqual(body["code"], "PIN_LOCKED")
        self.assertEqual(body["lockedUntil"], self.table.items["user-1"]["pinLockedUntil"])
        # While paused, even the correct PIN is refused with the same answer and no pass.
        again = self.call({"pin": "1234"})
        self.assertEqual(again["statusCode"], 429)
        self.assertEqual(json.loads(again["body"])["lockedUntil"], body["lockedUntil"])
        self.issue.assert_not_called()

    def test_check_pin_reports_reason(self):
        self.assertEqual(fn.check_pin_with_lockout("user-1", "1234", now=1000), ("ok", 0))
        self.assertEqual(fn.check_pin_with_lockout("user-1", "0000", now=1000), ("wrong", 0))
        self.assertEqual(fn.check_pin_with_lockout("missing", "1234", now=1000), ("wrong", 0))

    def test_unauthenticated_and_malformed(self):
        self.assertEqual(self.call({"pin": "1234"}, sub=None)["statusCode"], 401)
        self.assertEqual(self.call({"pin": 1234})["statusCode"], 403)

    def fingerprint(self, **claims):
        base = {"sub": "user-1", "token_use": "access", "scope": "aws.cognito.signin.user.admin",
                "auth_time": str(int(fn.time()) - 5)}
        base.update(claims)
        event = {"routeKey": "POST /pin/step-up", "body": json.dumps({"method": "fingerprint"}),
                 "requestContext": {"authorizer": {"jwt": {"claims": base}}}}
        return fn.handle_step_up_api(event)

    def test_fresh_fingerprint_sign_in_returns_pass(self):
        result = self.fingerprint()
        self.assertEqual(result["statusCode"], 200)
        self.assertEqual(json.loads(result["body"])["token"], "t")
        self.issue.assert_called_once_with("user-1")
        self.assertNotIn("failedPinAttempts", self.table.items["user-1"])

    def test_fingerprint_refuses_old_google_and_id_tokens(self):
        cases = {
            "old sign-in": {"auth_time": str(int(fn.time()) - 600)},
            "Google browser token": {"scope": "openid email profile"},
            "ID token": {"token_use": "id"},
            "missing auth_time": {"auth_time": None},
            "future auth_time": {"auth_time": str(int(fn.time()) + 600)},
        }
        for name, claims in cases.items():
            with self.subTest(name):
                result = self.fingerprint(**claims)
                self.assertEqual(result["statusCode"], 403)
                self.assertEqual(json.loads(result["body"])["code"], "FINGERPRINT_NOT_RECENT")
        self.issue.assert_not_called()

    def test_fingerprint_needs_signed_in_user_and_ignores_pin_lockout_count(self):
        self.assertEqual(self.fingerprint(sub=None)["statusCode"], 401)
        self.assertEqual(self.call({"method": "fingerprint", "pin": "1234"})["statusCode"], 403)
        self.issue.assert_not_called()

    def test_freshness_window(self):
        claims = {"token_use": "access", "scope": "openid aws.cognito.signin.user.admin", "auth_time": "1000"}
        self.assertTrue(fn.is_fresh_familykit_sign_in(claims, now=1120))
        self.assertFalse(fn.is_fresh_familykit_sign_in(claims, now=1121))
        self.assertTrue(fn.is_fresh_familykit_sign_in(claims, now=980))
        self.assertFalse(fn.is_fresh_familykit_sign_in({**claims, "scope": "aws.cognito.signin.user.adminx"}, now=1000))
