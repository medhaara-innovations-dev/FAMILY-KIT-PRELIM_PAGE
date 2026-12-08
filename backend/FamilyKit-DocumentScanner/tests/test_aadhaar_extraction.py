import ast
from pathlib import Path
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import Mock

SOURCE = Path(__file__).resolve().parents[1] / "src"
sys.path.insert(0, str(SOURCE))
import aadhaar_extraction
import caste_certificate_extraction
import education_extraction
import household_extraction
import income_ews_extraction


class AadhaarExtractionTests(unittest.TestCase):
    def test_allowlist_and_separate_number(self):
        fields, private_number = aadhaar_extraction.normalize({
            "fullName": "Synthetic Holder", "dateOfBirth": "2000-02-29", "gender": "Female",
            "number": "2345 0000 6789", "address": "Fictional location",
            "fatherName": "Demo Parent", "mobile": "Do not retain",
        })
        self.assertEqual(tuple(fields), aadhaar_extraction.REVIEW_KEYS)
        self.assertEqual(fields["lastFourDigits"], "6789")
        self.assertNotIn("gender", fields)
        self.assertEqual(fields["fatherName"], "Demo Parent")
        self.assertEqual(private_number, "234500006789")
        self.assertNotIn(private_number, str(fields))

    def test_masked_and_unreadable_formats(self):
        fields, number = aadhaar_extraction.normalize({
            "dateOfBirth": "1980", "number": "XXXX XXXX ६७८९",
            "fullName": "unreadable", "gender": None, "address": "",
        })
        self.assertEqual(fields, {"dateOfBirth": "1980", "lastFourDigits": "6789"})
        self.assertIsNone(number)
        self.assertEqual(aadhaar_extraction.normalize({"dateOfBirth": "2025-02-30", "number": "12345678"}), ({}, None))

    def test_legacy_projection_removes_extra_fields(self):
        projected = aadhaar_extraction.project({
            "title": "Synthetic Aadhaar", "details": [{"label": "Unapproved field"}],
            "aadhaar": {"fullName": "Synthetic Holder", "spouseName": "Do not expose", "lastFourDigits": "6789"},
        })
        self.assertEqual(projected["aadhaar"], {"fullName": "Synthetic Holder", "lastFourDigits": "6789"})
        self.assertNotIn("details", projected)

    def test_classification_gates_extraction_for_pdf_and_image(self):
        tree = ast.parse((SOURCE / "lambda_function.py").read_text(encoding="utf-8"))
        fn = next(node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name == "extract")
        general = Mock(return_value=SimpleNamespace(require_payload=lambda: {"documentType": "Invoice"}))
        stop = RuntimeError("General path reached")
        read = Mock()
        scope = dict(aadhaar_extraction=aadhaar_extraction, FORMATS={"image/png": ("png",), "application/pdf": ("pdf",)},
                     read_extraction=read, bedrock_field_retry=object(), bedrock=object(), pilot_enabled=False,
                     PROMPT="general extraction", model="test", ExtractionRequest=Mock(), extract_document=general,
                     safe_text=lambda value: value, recover_category_only_extraction=Mock(side_effect=stop))
        exec(compile(ast.Module(body=[fn], type_ignores=[]), str(SOURCE), "exec"), scope)
        for mime in scope["FORMATS"]:
            read.reset_mock()
            read.side_effect = [{"confirmedAadhaar": True}, {"fullName": "Synthetic Holder", "spouseName": "Ignore"}]
            result, _, filing = scope["extract"](b"fixture", mime)
            self.assertEqual(result["aadhaar"], {"fullName": "Synthetic Holder"})
            self.assertEqual(filing["people"], [])
            self.assertEqual([call.args[-1] for call in read.call_args_list], ["aadhaar_identification", "aadhaar_extraction"])
        general.assert_not_called()
        read.reset_mock()
        read.side_effect = [{"confirmedAadhaar": False}]
        with self.assertRaisesRegex(RuntimeError, "General path reached"):
            scope["extract"](b"non-aadhaar fixture", "image/png")
        read.assert_called_once()
        general.assert_called_once()

    def test_reviewed_values_reopen_without_an_extraction_call(self):
        tree = ast.parse((SOURCE / "lambda_function.py").read_text(encoding="utf-8"))
        names = {"reviewed_fields", "public", "safe_text"}
        functions = [node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name in names]
        scope = {"aadhaar_extraction": aadhaar_extraction, "InvalidRequest": ValueError,
                 "education_extraction": education_extraction, "household_extraction": household_extraction,
                 "caste_certificate_extraction": caste_certificate_extraction,
                 "income_ews_extraction": income_ews_extraction}
        exec(compile(ast.Module(body=functions, type_ignores=[]), str(SOURCE), "exec"), scope)
        original = {"documentType": "Aadhaar Card", "title": "Synthetic document",
                    "aadhaar": {"fullName": "Synthetic Holder", "lastFourDigits": "6789"}}
        edited = {**original, "aadhaar": {"fullName": "Corrected Holder", "lastFourDigits": "0000"}}
        reviewed = scope["reviewed_fields"](original, edited)
        item = dict.fromkeys(("documentId", "memberId", "fileName", "mime", "createdAt"), "test")
        item.update(scanStatus="READY", extracted=reviewed, aadhaarNumber="234500006789",
                    additionalFields=[{"label": "Unapproved extra"}])
        result = scope["public"](item, details=True)
        self.assertEqual(result["extracted"]["aadhaar"], {"fullName": "Corrected Holder", "lastFourDigits": "6789"})
        self.assertTrue(result["canRevealAadhaar"])
        self.assertNotIn("aadhaarNumber", result)
        self.assertNotIn("additionalFields", result)
