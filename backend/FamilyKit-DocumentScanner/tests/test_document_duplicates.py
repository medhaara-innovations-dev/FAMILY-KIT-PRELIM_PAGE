import ast
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock
from uuid import uuid4
import sys

SOURCE = Path(__file__).resolve().parents[1] / "src"
sys.path.insert(0, str(SOURCE))
import document_duplicates


def document(member="member", fingerprint="digest", ref="BILL-123456", period="2026-11-01"):
    return {"memberId": member, "fileSha256": fingerprint, "extracted": {
        "documentType": "Utility Bill",
        "details": [{"label": "Bill number", "value": ref}, {"label": "Billing period", "value": period}],
    }}


class ComparisonTests(unittest.TestCase):
    def test_same_bytes_with_different_filename(self):
        self.assertEqual("exact", document_duplicates.match(
            {**document(), "fileName": "one.pdf"}, {**document(), "fileName": "two.pdf"}))

    def test_cross_format_with_normalized_reference(self):
        self.assertEqual("possible", document_duplicates.match(
            document(), {**document(fingerprint="image", ref="bill 123456"), "mime": "image/png"}))

    def test_different_billing_period_or_reference(self):
        self.assertIsNone(document_duplicates.match(document(), document(fingerprint="other", period="2026-12-01")))
        self.assertIsNone(document_duplicates.match(document(), document(fingerprint="other", ref="BILL-654321")))

    def test_wrong_member_and_masked_identifier(self):
        self.assertIsNone(document_duplicates.match(document(), document(member="other")))
        self.assertIsNone(document_duplicates.match(document(ref="1234"), document(fingerprint="other", ref="1234")))

    def test_pan_identity_survives_changed_name_and_file(self):
        def pan(member, fingerprint, name, number):
            return {"memberId": member, "fileSha256": fingerprint, "extracted": {"documentType": "PAN Card",
                "details": [{"label": "Name", "value": name}, {"label": "PAN number", "value": number}]}}
        saved = pan("one", "pdf", "Sample Name", "AAAAA1234A")
        updated = pan("two", "image", "Sample Names", "aaaaa 1234 a")
        different = pan("two", "image", "Sample Name", "AAAAA5678A")
        self.assertEqual("identity", document_duplicates.match(updated, saved, across_profiles=True))
        self.assertIsNone(document_duplicates.match(different, saved, across_profiles=True))
        self.assertTrue(document_duplicates.needs_verification(pan("two", "image", "Sample Name", "1234")))


class ReviewTests(unittest.TestCase):
    def setUp(self):
        # Load the handler functions without initializing AWS clients or credentials.
        tree = ast.parse((SOURCE / "lambda_function.py").read_text(encoding="utf-8"))
        nodes = [node for node in tree.body if getattr(node, "name", None) in
                 {"finish_duplicate_review", "duplicate_payload"}]
        self.conflict = type("TransactionCanceledException", (Exception,), {})
        self.transaction = Mock()
        self.cleanup = Mock(return_value=False)
        self.key = {"userId": "owner", "documentId": "draft"}
        self.draft = {**self.key, **document(), "objectKey": "new", "scanStatus": "READY", "reviewPending": True}
        self.target = {**document(), "userId": "owner", "documentId": "saved",
                       "objectKey": "old", "revision": "old-revision", "linkedMemberIds": ["related"]}
        self.values = {":member": "member", ":category": "Bills & Warranties", ":sub": "Utility Bill",
                       ":links": [], ":reviewed": "now", ":extracted": self.draft["extracted"]}
        scope = dict(uuid4=uuid4, now=lambda: "now",
                     key_for=lambda user, doc: {"userId": user, "documentId": doc},
                     scans=SimpleNamespace(get_item=Mock(return_value={})),
                     duplicate_matches=lambda incoming, original=None: {"saved": ("exact", self.target)},
                     scanner_transaction=self.transaction, cleanup_receipt=self.cleanup,
                     public=lambda item, **kwargs: item, InvalidRequest=ValueError,
                     transaction_client=SimpleNamespace(exceptions=SimpleNamespace(TransactionCanceledException=self.conflict)))
        exec(compile(ast.Module(body=nodes, type_ignores=[]), "scanner", "exec"), scope)
        self.review = scope["finish_duplicate_review"]

    def run_review(self, **data):
        return self.review(self.key, self.draft, data, self.values)

    def test_warning_and_exact_keep_both_do_not_write(self):
        self.assertEqual("verified", self.run_review()["duplicate"]["kind"])
        self.assertEqual("verified", self.run_review(duplicateAction="keepBoth")["duplicate"]["kind"])
        self.transaction.assert_not_called()

    def test_replacement_preserves_id_and_sharing_references(self):
        result = self.run_review(duplicateAction="replace", replacementId="saved", replacementRevision="old-revision")
        self.assertEqual(("saved", "new", ["related"]),
                         (result["documentId"], result["objectKey"], result["linkedMemberIds"]))
        guard, draft, history, target = self.transaction.call_args.args
        self.assertEqual("guard", guard[1]["Item"]["internalKind"])
        self.assertEqual("receipt", draft[1]["Item"]["internalKind"])
        self.assertEqual("saved", target[1]["Item"]["documentId"])
        self.assertNotIn("old", self.cleanup.call_args.args[1]["cleanupKeys"])
        self.assertEqual("old", history[1]["Item"]["snapshot"]["objectKey"])
        self.assertNotIn("memberId", history[1]["Item"])

    def test_cross_profile_match_requires_existing_owner(self):
        self.target["memberId"] = "other"
        self.assertEqual("other", self.run_review()["duplicate"]["candidates"][0]["memberId"])
        with self.assertRaises(ValueError):
            self.run_review(duplicateAction="replace", replacementId="saved", replacementRevision="old-revision")
        self.transaction.assert_not_called()

    def test_cancel_only_cleans_incoming_objects(self):
        self.assertTrue(self.run_review(duplicateAction="cancel")["cancelled"])
        self.assertEqual(2, len(self.transaction.call_args.args))
        self.assertIn("new", self.cleanup.call_args.args[1]["cleanupKeys"])
        self.assertNotIn("old", self.cleanup.call_args.args[1]["cleanupKeys"])

    def test_stale_or_unrecognized_target_never_writes(self):
        for target, revision in (("saved", "stale"), ("unowned", "old-revision")):
            with self.assertRaises(ValueError):
                self.run_review(duplicateAction="replace", replacementId=target, replacementRevision=revision)
        self.transaction.assert_not_called()

    def test_failed_transaction_does_not_clean_original(self):
        self.transaction.side_effect = self.conflict
        with self.assertRaises(ValueError):
            self.run_review(duplicateAction="replace", replacementId="saved", replacementRevision="old-revision")
        self.cleanup.assert_not_called()

    def test_cleanup_failure_preserves_new_pointer(self):
        self.cleanup.return_value = True
        result = self.run_review(duplicateAction="replace", replacementId="saved", replacementRevision="old-revision")
        self.assertTrue(result["cleanupPending"])
        self.assertEqual("new", result["objectKey"])
