import ast
from pathlib import Path
import re
import sys
from types import SimpleNamespace
import unicodedata
import unittest
from unittest.mock import Mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
import gemini_discovery


class PanDetailsTests(unittest.TestCase):
    def setUp(self):
        path = Path(__file__).resolve().parents[1] / "src" / "lambda_function.py"
        tree = ast.parse(path.read_text(encoding="utf-8"))
        names = {"safe_text", "named_fields", "full_pan_number", "detail_label_key", "pan_details"}
        constants = {"PAN_FIELD_ALIASES", "PAN_SEMANTIC_FIELDS"}
        nodes = [node for node in tree.body if getattr(node, "name", None) in names or (
            isinstance(node, ast.Assign) and any(getattr(target, "id", None) in constants for target in node.targets))]
        self.retry = Mock(return_value={})
        scope = dict(re=re, unicodedata=unicodedata, read_extraction=self.retry, bedrock_field_retry=None,
                     gemini_discovery=gemini_discovery,
                     extraction_trace=SimpleNamespace(observe_field=Mock()), logger=Mock())
        exec(compile(ast.Module(body=nodes, type_ignores=[]), str(path), "exec"), scope)
        self.extract = scope["pan_details"]

    def test_labeled_layouts_project_only_approved_fields_in_order(self):
        for label in ("Name", "Card Holder Name", "Name of Card Holder", "Applicant Name"):
            with self.subTest(label=label):
                raw = {"details": {"Permanent Account Number": "ABCDE 1234 F", label: "Example Holder",
                                   "Father's Name": "Example Parent", "DOB": "1980-04-11", "Signature": "Ignore"}}
                rows = self.extract({}, raw)
                self.assertEqual([row["label"] for row in rows], [label, "DOB", "Permanent Account Number", "Father's Name"])
                self.assertEqual(rows[2]["value"], "ABCDE1234F")
        self.retry.assert_not_called()

    def test_unlabeled_layout_uses_semantic_model_result(self):
        self.retry.return_value = {"holderName": "Example Holder", "fatherName": "Example Parent", "panNumber": "ABCDE1234F"}
        rows = self.extract({}, {"details": [{"label": "Signature", "value": "Unrelated name"}]})
        self.assertEqual([row["label"] for row in rows], ["Name", "PAN number", "Father's name"])
        self.assertIn("first personal name", self.retry.call_args.args[2])

    def test_missing_or_duplicate_names_and_missing_birth_date_are_omitted(self):
        for father in (None, "Not found", "example holder"):
            rows = self.extract({}, {"pan": {"holderName": "Example Holder", "fatherName": father,
                                             "dateOfBirth": "Unreadable", "panNumber": "ABCDE1234F"}})
            self.assertEqual([row["label"] for row in rows], ["Name", "PAN number"])
