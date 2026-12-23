import ast
import json
from decimal import Decimal
from pathlib import Path
import sys
import unittest
from unittest.mock import Mock, patch

from botocore.exceptions import ClientError

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
import dynamic_fields
from extraction_provider import ExtractionRequest, extract_bedrock, extract_document
import re


class ProviderTests(unittest.TestCase):
    def setUp(self):
        self.client = Mock()
        self.request = ExtractionRequest(b"synthetic", "pdf", "Read", "test-model", 512,
                                         required_keys=("documentType",), page_refs=(1, 2))

    def response(self, content, stop="end_turn", **metadata):
        self.client.converse.return_value = {
            "stopReason": stop, "output": {"message": {"content": [{"text": content}]}}, **metadata,
        }
        return extract_bedrock(self.client, self.request)

    def test_normalizes_payload_and_usage_without_inventing_coverage(self):
        payload = {"documentType": "Certificate", "details": [{"label": "Degree", "value": "Example"}],
                   "people": [{"role": "candidate"}]}
        result = self.response(json.dumps(payload), usage={"inputTokens": 20})
        self.assertEqual((result.classification, result.candidates, result.people),
                         ("Certificate", payload["details"], payload["people"]))
        self.assertEqual((result.usage, result.processed_pages), ({"inputTokens": 20}, ()))
        request = self.client.converse.call_args.kwargs
        self.assertEqual(request["messages"][0]["content"][1]["document"]["source"]["bytes"], b"synthetic")

    def test_missing_optional_metadata(self):
        self.assertEqual(self.response('{"documentType":"Certificate"}').usage, {})

    def test_provider_errors_do_not_keep_provider_message(self):
        self.client.converse.side_effect = ClientError({"Error": {"Code": "ThrottlingException",
                                                                  "Message": "private"}}, "Converse")
        self.assertEqual(extract_bedrock(self.client, self.request).error, "provider_failure")

    def test_invalid_output_and_truncation_are_distinct(self):
        self.assertEqual(self.response("{").error, "malformed_response")
        self.assertEqual(self.response("{}").error, "validation_failure")
        self.assertEqual(self.response("{", "max_tokens").error, "truncated_response")


class GeminiProviderTests(unittest.TestCase):
    def setUp(self):
        self.client = Mock()
        self.client.meta.config.read_timeout = 12
        self.session = Mock()
        self.session.post.return_value.status_code = 200
        self.request = ExtractionRequest(b"synthetic", "pdf", "Read", "gemini-test", 512,
                                         required_keys=("documentType",))

    def extract(self, response):
        self.session.post.return_value.json.return_value = response
        with patch.dict("os.environ", {"SCANNER_EXTRACTION_PROVIDER": "gemini"}), patch(
            "extraction_provider.vertex_connection", return_value=(self.session, "https://example.invalid/models")
        ):
            return extract_document(self.client, self.request)

    def test_routes_pdf_and_normalizes_result(self):
        result = self.extract({"candidates": [{"finishReason": "STOP", "content": {"parts": [
            {"text": "ignore", "thought": True}, {"text": '{"documentType":"Certificate"}'},
        ]}}], "usageMetadata": {"promptTokenCount": 7}})
        self.assertEqual((result.provider, result.classification, result.usage, result.processed_pages),
                         ("gemini", "Certificate", {"inputTokens": 7}, ()))
        _, options = self.session.post.call_args
        self.assertEqual(options["json"]["contents"][0]["parts"][1]["inlineData"],
                         {"mimeType": "application/pdf", "data": "c3ludGhldGlj"})
        self.assertFalse(options["allow_redirects"])
        self.client.converse.assert_not_called()

    def test_distinguishes_blocked_truncated_and_invalid_output(self):
        for response, error in (
            ({"promptFeedback": {"blockReason": "SAFETY"}}, "safety_rejection"),
            ({"candidates": [{"finishReason": "MAX_TOKENS"}]}, "truncated_response"),
            ({"candidates": [{"finishReason": "STOP", "content": {"parts": [{"text": "{}"}]}}]},
             "validation_failure"),
        ):
            with self.subTest(error=error):
                self.assertEqual(self.extract(response).error, error)

    def test_sends_images_and_normalizes_http_failure(self):
        self.request = ExtractionRequest(b"synthetic image", "png", "Read", "gemini-test", 512)
        self.session.post.return_value.status_code = 429
        self.assertEqual(self.extract({}).error, "provider_failure")
        parts = self.session.post.call_args.kwargs["json"]["contents"][0]["parts"]
        self.assertEqual(parts[1]["inlineData"]["mimeType"], "image/png")

    def test_default_path_remains_bedrock(self):
        self.client.converse.return_value = {"stopReason": "end_turn", "output": {"message": {
            "content": [{"text": '{"documentType":"Certificate"}'}],
        }}}
        with patch.dict("os.environ", {}, clear=True):
            self.assertEqual(extract_document(self.client, self.request).provider, "bedrock")
        self.client.converse.assert_called_once()


class FieldTests(unittest.TestCase):
    def test_evidence_and_fields_remain_independent(self):
        result = {"details": [
            {"label": "Degree Awarded", "value": "Example", "sourcePages": [1, 2, 2, 9]},
            {"label": "Degree Awarded", "value": "Example", "page": 2},
            {"label": "Degree Awarded", "value": "Different"},
            {"value": "Unregistered", "page": 0},
        ], "subject": {"dateOfBirth": "2000-01-02"}}
        first, repeated, conflicting, unlabeled, dob = dynamic_fields.candidate_snapshot(
            result, 2, "run"
        )["fields"]
        self.assertEqual(first["semanticKey"], "education.degree")
        self.assertEqual(first["originalLabel"], "Degree Awarded")
        self.assertEqual(first["sourcePages"], [1, 2])
        self.assertTrue(all(e["fieldId"] == first["fieldId"] and e["runId"] == "run"
                            for e in first["evidence"]))
        self.assertNotEqual(first["fieldId"], repeated["fieldId"])
        self.assertEqual(conflicting["originalValue"], "Different")
        self.assertIsNone(unlabeled["originalLabel"])
        self.assertIsNone(unlabeled["semanticKey"])
        self.assertNotIn("evidence", unlabeled)
        self.assertEqual((dob["normalizedValue"], dob["originalValue"]), ("2000-01-02", "2000-01-02"))

    def test_sensitive_rows_cannot_enter_snapshot_through_unlabeled_fields(self):
        result = {"details": [{"fieldKey": "aadhaarNumber", "value": "masked"}, {"value": "AAAAA1234A"}]}
        self.assertEqual(dynamic_fields.candidate_snapshot(result, 1, "run")["fields"], [])

    def test_candidate_safety_and_size_diagnostics_are_separate(self):
        result = {"details": [
            {"label": "Note", "value": "Confidential prose", "sensitivity": "restricted"},
            {"label": "Long note", "value": "x" * 501},
            {"label": "Course", "printedLabel": "Program of study", "value": "Engineering"},
        ]}
        snapshot = dynamic_fields.candidate_snapshot(result, 1, "run")
        self.assertEqual((snapshot["safetyRejectedCount"], snapshot["truncatedCount"]), (1, 1))
        fields = dynamic_fields.project_candidates([snapshot], {}, lambda *_: True)
        self.assertEqual([(row["label"], row["originalValue"]) for row in fields],
                         [("Program of study", "Engineering")])


class CompatibilityTests(unittest.TestCase):
    def load_functions(self, names, scope):
        path = Path(__file__).resolve().parents[1] / "src" / "lambda_function.py"
        tree = ast.parse(path.read_text(encoding="utf-8"))
        nodes = [node for node in tree.body if getattr(node, "name", None) in names]
        exec(compile(ast.Module(body=nodes, type_ignores=[]), str(path), "exec"), scope)
        return scope

    def test_private_run_and_snapshot_do_not_leak_in_review(self):
        scope = self.load_functions({"public", "reviewed_fields"}, {"safe_text": str})
        item = dict.fromkeys(("documentId", "memberId", "fileName", "mime", "createdAt"), "test")
        item.update(scanStatus="READY", extracted={}, extractionOutcome="partial",
                    candidateSnapshot={"private": True}, extractionRun={"private": True},
                    classification={"private": True})
        response = scope["public"](item, details=True)
        self.assertEqual(response["extractionOutcome"], "partial")
        self.assertNotIn("candidateSnapshot", response)
        self.assertNotIn("extractionRun", response)
        self.assertNotIn("classification", response)
        original = {"label": "Name", "value": "Original"}
        self.assertEqual(scope["reviewed_fields"](original, {"label": "Edited label", "value": "Corrected"}),
                         {"label": "Name", "value": "Corrected"})
        self.assertEqual(original["value"], "Original")

    def test_ready_status_serializes_dynamodb_candidate_diagnostics(self):
        scope = self.load_functions({"public", "response"}, {"json": json})
        item = dict.fromkeys(("documentId", "memberId", "fileName", "mime", "createdAt"), "test")
        item.update(scanStatus="READY", extracted={}, candidateSnapshot={"passes": [
            {"safetyRejectedCount": Decimal(2), "truncatedCount": Decimal(1)},
            {"safetyRejectedCount": Decimal(3), "truncatedCount": Decimal(0)},
        ]})
        response = scope["response"](200, scope["public"](item, details=True))
        self.assertEqual(response["statusCode"], 200)
        self.assertEqual(json.loads(response["body"])["candidateDiagnostics"],
                         {"safetyRejectedCount": 5, "truncatedCount": 1})

    def test_semantic_candidates_keep_distinct_printed_labels_and_hide_identifiers(self):
        observations = {"details": [
            {"label": "Certified in respect of", "fieldKey": "person.name", "value": "Fictional Student", "page": 1},
            {"label": "Pupil particulars", "fieldKey": "person.name", "value": "Another Student", "page": 2},
            {"label": "Credential reference", "fieldKey": "pan", "value": "ZZZZZ0000Z"},
            {"label": "Credential reference", "fieldKey": "aadhaar", "value": "0000 0000 0000"},
        ]}
        snapshot = dynamic_fields.candidate_snapshot(observations, 2, "local-run")
        self.assertEqual(snapshot["safetyRejectedCount"], 2)
        self.assertEqual([row["semanticKey"] for row in snapshot["fields"]], ["person.name", "person.name"])
        self.assertEqual([row["originalLabel"] for row in snapshot["fields"]],
                         ["Certified in respect of", "Pupil particulars"])
        self.assertEqual([row["page"] for row in snapshot["fields"]], [1, 2])

    def test_initial_policy_projection_ignores_out_of_scope_policy_terms(self):
        payload = {"documentType": "Health Insurance Policy", "category": "Insurance",
                   "policy": {"policyholder": "Test Person", "waitingPeriod": "24 months"},
                   "advisorContact": {"name": "Test Advisor"}, "coveredMembers": ["Test Person"]}
        client = Mock()
        client.converse.return_value = {"stopReason": "end_turn", "output": {"message": {
            "content": [{"text": json.dumps(payload)}]}}}
        scope = self.load_functions({"extract", "named_fields", "safe_text"}, {
            "re": re, "unicodedata": __import__("unicodedata"), "FORMATS": {"application/pdf": ("pdf",)},
            "PROMPT": "Synthetic test", "pilot_enabled": False, "bedrock": client, "model": "test",
            "ExtractionRequest": ExtractionRequest, "extract_document": extract_bedrock,
            "recover_category_only_extraction": lambda value, media: value,
            "identity_type": lambda value: None, "DOCUMENT_TYPES": {}, "DOCUMENT_CATEGORIES": {"Insurance"},
            "filing_people": lambda value: [], "POLICY_FIELDS": ("policyholder",),
            "recover_policy_contacts": Mock(), "apply_policy_renewal_reference": Mock(),
            "IDENTITY_TYPE_NAMES": {}, "dynamic_fields": dynamic_fields,
            "document_validation": Mock(page_count=lambda *_: 1), "now": lambda: "2040-01-02",
        })
        output, _, filing = scope["extract"](b"synthetic", "application/pdf")
        self.assertEqual(output["policy"], {"policyholder": "Test Person"})
        self.assertEqual(output["advisorContact"]["name"], "Test Advisor")
        self.assertEqual(filing["subject"]["name"], "Test Person")
        client.converse.assert_called_once()
