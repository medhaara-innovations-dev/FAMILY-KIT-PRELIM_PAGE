import ast
from decimal import Decimal
from io import BytesIO
import json
from pathlib import Path
import sys
import unittest
from types import SimpleNamespace
from unittest.mock import Mock
from uuid import uuid4

from pypdf import PdfWriter

SOURCE = Path(__file__).resolve().parents[1] / "src"
sys.path.insert(0, str(SOURCE))
import document_validation
import document_config
import dynamic_fields
import extraction_trace
from extraction_provider import ExtractionError


class DocumentValidationTests(unittest.TestCase):
    def test_status_serializes_dynamodb_validation(self):
        tree = ast.parse((SOURCE / "lambda_function.py").read_text(encoding="utf-8"))
        functions = [node for node in tree.body if getattr(node, "name", "") in {"public", "response"}]
        namespace = {"json": json}
        exec(compile(ast.Module(body=functions, type_ignores=[]), str(SOURCE), "exec"), namespace)
        item = dict.fromkeys(("documentId", "memberId", "fileName", "mime", "createdAt"), "example")
        item.update(scanStatus="READY", extracted={}, additionalFields=[
            {"label": "Campus", "page": Decimal(2)}, {"label": "Course", "page": None},
        ])
        for validation, expected in (
            ({"verdict": "single_document", "pageCount": Decimal(2)}, {"verdict": "single_document", "pageCount": 2}),
            ({"verdict": "uncertain"}, {"verdict": "uncertain"}),
        ):
            item["validation"] = validation
            response = namespace["response"](200, namespace["public"](item, details=True))
            self.assertEqual(json.loads(response["body"])["validation"], expected)
            self.assertEqual([field["page"] for field in json.loads(response["body"])["additionalFields"]], [2, None])

    def test_counts_full_policy_pdf(self):
        writer = PdfWriter()
        for _ in range(60):
            writer.add_blank_page(width=200, height=300)
        buffer = BytesIO()
        writer.write(buffer)
        self.assertEqual(document_validation.page_count(buffer.getvalue(), "pdf"), 60)
        self.assertEqual(document_validation.validate_result(
            {"verdict": "single_document", "coveredThrough": 60}, 60)["verdict"], "single_document")

    def test_paired_sides_and_no_copied_identity_fields(self):
        self.assertEqual(document_validation.validate_result({
            "verdict": "single_document", "coveredThrough": 2, "pageSides": ["front", "back"], "name": "not persisted",
        }, 2), {"verdict": "single_document", "pageCount": 2, "pageSides": ["front", "back"]})

    def test_uninspected_page_is_not_accepted(self):
        for result in (None, {}, {"verdict": "single_document", "coveredThrough": 59},
                       {"verdict": "single_document", "coveredThrough": True}):
            with self.subTest(result=result):
                self.assertEqual(document_validation.validate_result(result, 60), {"verdict": "uncertain"})

    def test_distinct_document_reasons_are_retained(self):
        for reason in ("different_types", "different_people", "separate_documents", "uncertain"):
            with self.subTest(reason=reason):
                self.assertEqual(document_validation.validate_result(
                    {"verdict": reason, "coveredThrough": 1}, 1)["verdict"], reason)

    def test_worker_extracts_only_after_acceptance(self):
        tree = ast.parse((SOURCE / "lambda_function.py").read_text(encoding="utf-8"))
        selected = [node for node in tree.body if getattr(node, "name", "") in {"scan", "UploadValidationBlocked"}]
        validation = Mock()
        extract = Mock(return_value=({}, None, {"subject": {}, "people": []}))
        update = Mock()
        scope = dict(uuid4=uuid4, model="synthetic", document_config=document_config,
                     ExtractionError=ExtractionError, extraction_trace=extraction_trace,
                     key_for=lambda user, doc: {"userId": user, "documentId": doc}, scans=SimpleNamespace(update_item=update),
                     now=lambda: "now", s3=SimpleNamespace(get_object=lambda **_: {"Body": BytesIO(b"original")}),
                     bucket="synthetic", FORMATS={"image/png": ("png",)}, validate_upload=validation,
                     extract=extract, dynamic_fields=dynamic_fields, observe_config=False, logger=Mock())
        exec(compile(ast.Module(body=selected, type_ignores=[]), "scanner", "exec"), scope)
        item = {"userId": "owner", "documentId": "draft", "objectKey": "original", "mime": "image/png"}
        validation.return_value = {"verdict": "different_people"}
        scope["scan"](item)
        extract.assert_not_called()
        self.assertEqual(update.call_args.kwargs["ExpressionAttributeValues"][":status"], "VALIDATION_BLOCKED")
        validation.return_value = {"verdict": "single_document"}
        scope["scan"](item)
        self.assertEqual(extract.call_args.args[:2], (b"original", "image/png"))
        self.assertEqual(extract.call_args.args[2]["documentId"], "draft")
        self.assertEqual(update.call_args.kwargs["ExpressionAttributeValues"][":status"], "READY")
        self.assertEqual(update.call_args.kwargs["ExpressionAttributeValues"][":outcome"], "empty")
        self.assertEqual(update.call_args.kwargs["ExpressionAttributeValues"][":run"]["outcome"], "empty")
        extract.side_effect = ExtractionError("truncated_response")
        scope["scan"](item)
        values = update.call_args.kwargs["ExpressionAttributeValues"]
        self.assertEqual((values[":status"], values[":outcome"], values[":run"]["error"]),
                         ("FAILED", "failed", "truncated_response"))

    def test_dynamic_fields_keep_printed_labels_and_page_without_enabling_reveal(self):
        observed = {"details": [{"label": "Campus", "value": "North Campus"},
                                {"label": "Account number", "value": "123456789012"},
                                {"label": "University", "value": "Example University"}],
                    "fieldEvidence": [{"caption": "Campus", "value": "North Campus", "page": 2}]}
        extracted = {"details": [{"label": "Institution", "value": "Example University"}]}
        fields = dynamic_fields.preserve(observed, extracted, 2, education=True)
        self.assertEqual([(row["label"], row["originalValue"], row["page"]) for row in fields],
                         [("Campus", "North Campus", 2)])
        self.assertEqual(dynamic_fields.outcome({"title": "Certificate"}, fields), "partial")

    def test_snapshot_retains_original_btech_fields(self):
        observed = {"details": [
            {"label": "Candidate Name", "value": "Example Student", "fieldKey": "holderName"},
            {"label": "University", "value": "Example University"},
            {"label": "College", "value": "Example College"},
            {"label": "Degree Awarded", "value": "Bachelor of Technology"},
        ], "fieldEvidence": [{"caption": "University", "value": "Example University", "page": 2}]}
        fields = dynamic_fields.candidate_snapshot(observed, 2)["fields"]
        self.assertEqual([row["label"] for row in fields],
                         ["Candidate Name", "University", "College", "Degree Awarded"])
        self.assertEqual(fields[0]["semanticId"], "holder name")
        self.assertEqual(fields[1]["page"], 2)
        observed["details"][0]["value"] = "Corrected name"
        self.assertEqual(fields[0]["originalValue"], "Example Student")

    def test_snapshot_excludes_sensitive_identifiers_and_checks_outcomes(self):
        snapshot = dynamic_fields.candidate_snapshot(
            {"pan": {"panNumber": "ABCDE1234F", "holderName": "Example Holder"},
             "aadhaar": {"number": "123456789012", "fullName": "Example Holder"}}, 1)
        self.assertEqual([row["label"] for row in snapshot["fields"]], ["holderName", "fullName"])
        self.assertEqual(snapshot["omittedCount"], 2)
        self.assertEqual(dynamic_fields.outcome({"details": [{"label": "Name", "value": "Example"}]}, []), "complete")
        self.assertEqual(dynamic_fields.outcome({"details": [{"value": "Example"}, {"value": None}]}, []), "partial")
        self.assertEqual(dynamic_fields.outcome({"title": "Unknown"}, [], unknown_type=True), "unknown_type")
