import ast
from pathlib import Path
import re
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
import gemini_discovery


class GeminiDiscoveryTests(unittest.TestCase):
    def project(self, payload):
        return gemini_discovery.project(payload, {"Education & Career", "Identity & Personal"}, 2,
                                        "gemini-test", "timestamp", "run")

    def test_unknown_layout_preserves_printed_labels_and_holder_for_matching(self):
        result, number, filing = self.project({
            "documentType": "Archive Access Permit", "category": "invalid",
            "details": [
                {"label": "Reading Room / Desk", "value": "East Wing", "importance": "essential",
                 "fieldKey": "archive.location", "page": 2},
                {"label": "Permittee", "value": "Demo Orion", "fieldKey": "person.name", "page": 1},
                {"label": "Access password", "value": "example-secret", "page": 2},
            ],
        })
        self.assertIsNone(number)
        self.assertEqual(filing["category"], "Other Documents")
        self.assertEqual(filing["subject"]["name"], "Demo Orion")
        self.assertEqual([row["label"] for row in result["details"]], ["Permittee", "Reading Room / Desk"])
        snapshot = filing["candidateSnapshot"]["passes"][0]
        self.assertEqual(snapshot["safetyRejectedCount"], 1)
        self.assertEqual(snapshot["fields"][0]["page"], 2)

    def test_pan_keeps_full_number_for_explicit_reveal_and_masks_review(self):
        result, _, filing = self.project({
            "documentType": "PAN Card", "subject": {"name": "Demo Orion"},
            "details": [{"label": "Permanent A/C No.", "value": "ZZZPZ0000Z", "fieldKey": "identity.pan_number"}],
        })
        source = Path(__file__).resolve().parents[1] / "src" / "lambda_function.py"
        tree = ast.parse(source.read_text(encoding="utf-8"))
        names = {"safe_text", "full_pan_number", "pan_number_for_reveal", "pan_review_projection"}
        code = ast.Module(body=[node for node in tree.body if isinstance(node, ast.FunctionDef)
                                and node.name in names], type_ignores=[])
        scope = {"re": re}
        exec(compile(code, str(source), "exec"), scope)
        self.assertEqual(scope["pan_number_for_reveal"](result), "ZZZPZ0000Z")
        masked = scope["pan_review_projection"](result)
        self.assertEqual(masked["details"][-1]["value"], "•••• 000Z")
        self.assertNotIn("ZZZPZ0000Z", str(masked))
        self.assertIsNone(scope["pan_number_for_reveal"](masked))
        self.assertIsNone(scope["pan_number_for_reveal"]({**result, "documentType": "Other Document"}))
        self.assertEqual(filing["subject"]["name"], "Demo Orion")

    def test_aadhaar_reuses_existing_reveal_boundary(self):
        result, number, _ = self.project({
            "documentType": "Aadhaar Card", "subject": {"name": "Demo Orion"},
            "details": [{"label": "Identifier", "value": "0000 0000 1234", "fieldKey": "identity.aadhaar_number"},
                        {"label": "Address", "value": "Fictional Street", "fieldKey": "person.address"}],
        })
        self.assertIsNone(number)
        self.assertEqual(result["aadhaar"], {"fullName": "Demo Orion", "address": "Fictional Street"})


if __name__ == "__main__":
    unittest.main()
