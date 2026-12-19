import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
import extraction_pilot


class ExtractionPilotTests(unittest.TestCase):
    def test_universal_evidence_cannot_restore_masked_or_unapproved_values(self):
        extracted = {"details": [{"label": "Account number", "value": "1234"},
                                 {"label": "Bank name", "value": "Example Bank"}]}
        result = extraction_pilot.field_evidence(extracted, [
            {"key": "Account number", "caption": "A/C no.", "value": "987654321234", "page": 1},
            {"key": "Bank name", "caption": "Bank", "value": "Example Bank", "page": 1},
            {"key": "PIN", "value": "5678", "page": 1},
        ], 1, "test-time", "test-model", str.casefold)
        self.assertEqual([(row["label"], row["originalValue"], row["page"]) for row in result["fields"]],
                         [("Account number", "1234", None), ("Bank", "Example Bank", 1)])

    def test_generic_education_requires_printed_ssc_designation(self):
        self.assertTrue(extraction_pilot.confirms_ssc({"sscEvidence": "S.S.C. Marks Memorandum"}))
        self.assertTrue(extraction_pilot.confirms_ssc({"sscEvidence": "Class-10 Examination"}))
        for designation in ("Education Certificate", "Board of Secondary Education", "Class XII", None):
            self.assertFalse(extraction_pilot.confirms_ssc({"sscEvidence": designation}))

    def test_only_pilot_types(self):
        self.assertEqual(extraction_pilot.pick_type(None, "Class X Certificate", None), "ssc")
        self.assertEqual(extraction_pilot.pick_type("Driving Licence", "", None), "licence")
        for name in ("Aadhaar Card", "PAN Card", "Degree Certificate", "Health Insurance Policy"):
            self.assertIsNone(extraction_pilot.pick_type(name, name, None))

    def test_ssc_uses_printed_labels_and_ignores_subject_marks(self):
        rows, evidence = extraction_pilot.select("ssc", [
            {"key": "name", "caption": "Candidate", "value": "Test Student", "page": 1},
            {"key": "result", "caption": "CGPA", "value": "9.2", "page": 2},
            {"key": "subject marks", "value": "99", "page": 2},
        ], 1, "test-time", "test-model")
        self.assertEqual([(row["label"], row["value"]) for row in rows],
                         [("Candidate", "Test Student"), ("CGPA", "9.2")])
        self.assertIsNone(evidence["fields"][1]["page"])
        rows[0]["value"] = "Corrected Student"
        self.assertEqual(evidence["fields"][0]["originalValue"], "Test Student")

    def test_licence_keeps_validity_separate_and_flags_conflicts(self):
        rows, evidence = extraction_pilot.select("licence", [
            {"key": "name", "value": "Test Driver"},
            {"key": "licence number", "caption": "DL No.", "value": "AP0120000123456"},
            {"key": "non transport expiry", "caption": "Validity (NT)", "value": "15-09-2031",
             "comparisonValue": "2031-09-15", "page": 1},
            {"key": "transport expiry", "value": "2029-01-01"},
            {"key": "transport expiry", "value": "2030-01-01"},
        ], 2, "test-time", "test-model")
        self.assertEqual(rows[-1]["fieldKey"], "transport expiry")
        self.assertIsNone(rows[-1]["value"])
        self.assertEqual(evidence["fields"][-1]["normalizedValue"], "2031-09-15")

    def test_missing_core_fields_fall_back(self):
        self.assertIsNone(extraction_pilot.select("licence", [{"key": "name", "value": "Test"}], 1, "", ""))
