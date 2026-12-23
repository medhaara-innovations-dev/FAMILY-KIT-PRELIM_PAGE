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

    def test_aadhaar_address_side_and_independent_conflicts(self):
        paired = {"verdict": "single_document", "coveredThrough": 2, "pageSides": ["back", "front"]}
        self.assertEqual(document_validation.validate_result(paired, 2)["pageSides"], ["back", "front"])
        for holders, numbers, expected in (
            (False, False, "uncertain"),
            (False, True, "separate_documents"),
            (True, False, "different_people"),
        ):
            result = {"verdict": "different_people", "coveredThrough": 2,
                      "aadhaarConflict": {"distinctHolders": holders, "conflictingNumbers": numbers}}
            self.assertEqual(document_validation.validate_result(result, 2)["verdict"], expected)

    def test_distinct_document_reasons_are_retained(self):
        for reason in ("different_types", "different_people", "separate_documents", "uncertain"):
            with self.subTest(reason=reason):
                self.assertEqual(document_validation.validate_result(
                    {"verdict": reason, "coveredThrough": 1}, 1)["verdict"], reason)

    def test_pdf_pair_accepts_numberless_back_and_rejects_conflicts(self):
        front = {"side": "front", "number": "2345 0000 6789"}
        for back, verdict in (
            ({"side": "back", "number": None}, "single_document"),
            ({"side": "back", "number": "234500006789"}, "single_document"),
            ({"side": "back", "number": "234500006788"}, "separate_documents"),
            ({"side": None, "number": None}, "uncertain"),
            ({"side": "back", "number": "unreadable"}, "uncertain"),
        ):
            result = document_validation.validate_aadhaar_pdf_pair([back, front])
            self.assertEqual(result["verdict"], verdict)
            self.assertNotIn("2345", str(result))
        self.assertEqual(document_validation.validate_aadhaar_pdf_pair([front, front])["verdict"], "uncertain")

    def test_combined_front_and_back_preserves_single_page_count(self):
        front = {"side": "front", "number": "234500006789"}
        back = {"side": "back", "number": None}
        self.assertEqual(document_validation.validate_aadhaar_pdf_pair([front, back], page_count=1),
                         {"verdict": "single_document", "pageCount": 1})
        self.assertEqual(document_validation.validate_aadhaar_pdf_pair([front, {**back, "number": "234500006788"}],
                                                                       page_count=1)["verdict"], "separate_documents")
        for invalid in (None, [], [front], [front, back, back]):
            self.assertEqual(document_validation.validate_aadhaar_pdf_pair(invalid, page_count=1)["verdict"], "uncertain")

    def test_upload_fallback_reads_each_pdf_page_only_after_uncertain_grouping(self):
        writer = PdfWriter()
        writer.add_blank_page(width=200, height=300)
        writer.add_blank_page(width=300, height=200)
        buffer = BytesIO()
        writer.write(buffer)
        tree = ast.parse((SOURCE / "lambda_function.py").read_text(encoding="utf-8"))
        fn = next(node for node in tree.body if getattr(node, "name", "") == "validate_upload")
        read = Mock()
        scope = dict(document_validation=document_validation, extraction_trace=extraction_trace,
                     read_extraction=read, bedrock_validation=object(), bedrock_field_retry=object(), logger=Mock())
        exec(compile(ast.Module(body=[fn], type_ignores=[]), "scanner", "exec"), scope)
        validate = scope["validate_upload"]
        read.side_effect = [{"verdict": "uncertain", "coveredThrough": 2},
                            {"side": "front", "number": "234500006789"}, {"side": "back", "number": None}]
        self.assertEqual(validate(buffer.getvalue(), "pdf")["verdict"], "single_document")
        for call in read.call_args_list[1:]:
            self.assertEqual(document_validation.page_count(call.args[1]["document"]["source"]["bytes"], "pdf"), 1)
        for outcome in ("single_document", "different_types", "different_people", "separate_documents"):
            read.reset_mock()
            read.side_effect = [{"verdict": outcome, "coveredThrough": 2}]
            self.assertEqual(validate(buffer.getvalue(), "pdf")["verdict"], outcome)
            read.assert_called_once()
        read.reset_mock()
        read.side_effect = [{"verdict": "single_document", "coveredThrough": 1}]
        self.assertEqual(validate(b"synthetic", "png")["verdict"], "single_document")
        read.assert_called_once()
        writer = PdfWriter()
        writer.add_blank_page(width=200, height=300)
        buffer = BytesIO()
        writer.write(buffer)
        for content, format_ in ((b"synthetic", "png"), (buffer.getvalue(), "pdf")):
            read.reset_mock()
            read.side_effect = [{"verdict": "uncertain", "coveredThrough": 1},
                                {"sides": [{"side": "front", "number": "234500006789"},
                                           {"side": "back", "number": None}]}]
            self.assertEqual(validate(content, format_), {"verdict": "single_document", "pageCount": 1})
            self.assertEqual(read.call_args.args[-1], "aadhaar_combined_validation")

    def test_worker_extracts_only_after_acceptance(self):
        tree = ast.parse((SOURCE / "lambda_function.py").read_text(encoding="utf-8"))
        selected = [node for node in tree.body if getattr(node, "name", "") in {"scan", "UploadValidationBlocked"}]
        validation = Mock()
        extract = Mock(return_value=({}, None, {"subject": {}, "people": []}))
        update = Mock()
        scope = dict(uuid4=uuid4, model="synthetic", provider="bedrock", document_config=document_config,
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
