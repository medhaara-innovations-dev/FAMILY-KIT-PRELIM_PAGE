"""Offline tests for the Protected tier module (Secure Vault Phase 3).

Run from backend/FamilyKit-DocumentScanner:  python -m unittest tests.test_protected_access
"""
import os
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "FamilyKit-DocumentScanner" / "src"))
os.environ["STEP_UP_KEY_ID"] = "alias/test"
import protected_access as pa  # noqa: E402


class FakeKms:
    """HMAC stand-in for KMS GenerateMac/VerifyMac."""
    def __init__(self):
        import hashlib, hmac
        self._mac = lambda message: hmac.new(b"k", message, hashlib.sha256).digest()

    def generate_mac(self, KeyId, MacAlgorithm, Message):
        return {"Mac": self._mac(Message)}

    def verify_mac(self, KeyId, MacAlgorithm, Message, Mac):
        import hmac
        if not hmac.compare_digest(self._mac(Message), Mac):
            raise RuntimeError("KMSInvalidMacException")
        return {"MacValid": True}


class ClassificationTests(unittest.TestCase):
    def test_protected_documents(self):
        for doc in ({"category": "Identity & Personal", "subcategory": "PAN Card"},
                    {"category": "Identity & Personal", "subcategory": "Bank Passbook"},
                    {"category": "Money", "subcategory": "Bank Accounts"},
                    {"category": "Money", "subcategory": "Fixed Deposit receipt"},
                    {"category": "Money", "fileName": "cancelled_cheque_savings-account.jpg"},
                    {"category": "Money", "subcategory": "PPF passbook"},
                    {"category": "Finance & Tax", "subcategory": "EPF statement"}):
            self.assertTrue(pa.is_protected(doc), doc)

    def test_standard_documents(self):
        for doc in ({"category": "Money", "subcategory": "Credit Card statement"},
                    {"category": "Money", "subcategory": "Mutual fund statement"},
                    {"category": "Money", "subcategory": "Home loan"},
                    {"category": "Money", "subcategory": "Form 16"},
                    {"category": "Insurance", "subcategory": "Health policy"},
                    {"category": "Education & Career", "subcategory": "Degree certificate"},
                    {"fileName": "bank statement.pdf"}, {}):
            self.assertFalse(pa.is_protected(doc), doc)


class TokenTests(unittest.TestCase):
    def setUp(self):
        self.kms = FakeKms()
        self.token = pa.issue_token("user-1", self.kms, now=1000)["token"]

    def test_valid_for_owner_within_five_minutes(self):
        self.assertTrue(pa.token_valid(self.token, "user-1", self.kms, now=1001))
        self.assertTrue(pa.token_valid(self.token, "user-1", self.kms, now=1299))

    def test_rejected_after_expiry_for_other_users_and_when_tampered(self):
        self.assertFalse(pa.token_valid(self.token, "user-1", self.kms, now=1300))
        self.assertFalse(pa.token_valid(self.token, "user-2", self.kms, now=1001))
        payload, mac = self.token.split(".")
        forged = pa._b64(b"v1|user-2|1300") + "." + mac
        self.assertFalse(pa.token_valid(forged, "user-2", self.kms, now=1001))
        far = pa._b64(b"v1|user-1|99999") + "." + mac
        self.assertFalse(pa.token_valid(far, "user-1", self.kms, now=1001))
        for junk in (None, "", "a.b.c", "x" * 600, "!!.??"):
            self.assertFalse(pa.token_valid(junk, "user-1", self.kms, now=1001))

    def test_allowed_reads_header_case_insensitively(self):
        protected = {"category": "Identity & Personal"}
        event = {"headers": {"X-FamilyKit-Step-Up": self.token}}
        self.assertTrue(pa.token_valid(pa.request_token(event), "user-1", self.kms, now=1001))
        self.assertFalse(pa.allowed({"headers": {}}, "user-1", protected, self.kms))
        self.assertTrue(pa.allowed({"headers": {}}, "user-1", {"category": "Insurance"}, self.kms))


class CopiesTests(unittest.TestCase):
    def test_lambda_copies_are_identical(self):
        source = (ROOT / "FamilyKit-DocumentScanner" / "src" / "protected_access.py").read_bytes()
        for other in ("FamilyKit-Connections", "familykit-pin-service"):
            self.assertEqual((ROOT / other / "protected_access.py").read_bytes(), source, other)


if __name__ == "__main__":
    unittest.main()
