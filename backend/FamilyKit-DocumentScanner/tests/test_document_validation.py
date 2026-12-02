import ast
from decimal import Decimal
from io import BytesIO
import json
from pathlib import Path
import sys
import unittest
from types import SimpleNamespace
from unittest.mock import Mock

from pypdf import PdfWriter

SOURCE = Path(__file__).resolve().parents[1] / "src"
sys.path.insert(0, str(SOURCE))
import document_validation


class DocumentValidationTests(unittest.TestCase):
    def test_status_serializes_dynamodb_validation(self):
        tree = ast.parse((SOURCE / "lambda_function.py").read_text(encoding="utf-8"))
        functions = [node for node in tree.body if getattr(node, "name", "") in {"public", "response"}]
        namespace = {"json": json}
        exec(compile(ast.Module(body=functions, type_ignores=[]), str(SOURCE), "exec"), namespace)
        item = dict.fromkeys(("documentId", "memberId", "fileName", "mime", "createdAt"), "example")
        item["scanStatus"] = "VALIDATION_BLOCKED"
        for validation, expected in (
            ({"verdict": "single_document", "pageCount": Decimal(2)}, {"verdict": "single_document", "pageCount": 2}),
            ({"verdict": "uncertain"}, {"verdict": "uncertain"}),
        ):
            item["validation"] = validation
            response = namespace["response"](200, namespace["public"](item, details=True))
            self.assertEqual(json.loads(response["body"])["validation"], expected)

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
        scope = dict(key_for=lambda user, doc: {"userId": user, "documentId": doc}, scans=SimpleNamespace(update_item=update),
                     now=lambda: "now", s3=SimpleNamespace(get_object=lambda **_: {"Body": BytesIO(b"original")}),
                     bucket="synthetic", FORMATS={"image/png": ("png",)}, validate_upload=validation,
                     extract=extract, observe_config=False, logger=Mock())
        exec(compile(ast.Module(body=selected, type_ignores=[]), "scanner", "exec"), scope)
        item = {"userId": "owner", "documentId": "draft", "objectKey": "original", "mime": "image/png"}
        validation.return_value = {"verdict": "different_people"}
        scope["scan"](item)
        extract.assert_not_called()
        self.assertEqual(update.call_args.kwargs["ExpressionAttributeValues"][":status"], "VALIDATION_BLOCKED")
        validation.return_value = {"verdict": "single_document"}
        scope["scan"](item)
        extract.assert_called_once_with(b"original", "image/png")
        self.assertEqual(update.call_args.kwargs["ExpressionAttributeValues"][":status"], "READY")
