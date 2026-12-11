import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
from document_config import DOCUMENT_CONFIG, FIELD_LIBRARY, observation


class DocumentConfigTests(unittest.TestCase):
    def test_defaults_use_defined_field_ids(self):
        for config in DOCUMENT_CONFIG.values():
            for group in ("verification", "details", "optional"):
                self.assertLessEqual(set(config[group]), FIELD_LIBRARY.keys())
                self.assertLessEqual(set(config[group]), config["sources"].keys())

    def test_pan_validation_and_review_provenance(self):
        initial = {"documentType": "PAN Card", "details": [
            {"label": "PAN number", "value": "234F"},
            {"label": "Date of birth", "value": "31/02/2000"},
        ]}
        reviewed = {"documentType": "PAN Card", "details": [
            {"label": "PAN number", "value": "ABCDE1234F"},
            {"label": "Date of birth", "value": "29/02/2000"},
        ]}
        first = observation(initial, "scan-time")
        after = observation(reviewed, "review-time", corrected=initial)
        self.assertEqual(first["fields"]["pan_number"]["validation"], "needs_review")
        self.assertEqual(first["fields"]["birth_date"]["validation"], "needs_review")
        self.assertEqual(after["fields"]["birth_date"]["validation"], "format_valid")
        self.assertTrue(after["fields"]["pan_number"]["corrected"])
        self.assertIsNone(after["fields"]["pan_number"]["confidence"])
        self.assertIsNone(after["fields"]["pan_number"]["sourcePage"])
        self.assertNotIn("ABCDE1234F", repr(after))

    def test_aadhaar_year_and_suffix(self):
        result = observation({"documentType": "Aadhaar Card", "aadhaar": {
            "dateOfBirth": "1970", "lastFourDigits": "1234",
        }}, "scan-time")
        self.assertEqual(result["fields"]["birth_date"]["validation"], "format_valid")
        self.assertEqual(result["fields"]["aadhaar_suffix"]["validation"], "format_valid")
        self.assertNotIn("address", DOCUMENT_CONFIG["Aadhaar Card"]["verification"])

    def test_passport_legacy_name_is_not_guessed(self):
        result = observation({"documentType": "Passport", "details": [
            {"label": "Name", "value": "Synthetic Holder"},
        ]}, "scan-time")
        self.assertEqual(result["fields"]["given_name"]["validation"], "missing")
        self.assertEqual(result["fields"]["surname"]["validation"], "missing")

    def test_roster_validation_and_unknown_type(self):
        result = observation({"documentType": "Ration Card",
                              "familyMembers": [{"name": "Synthetic Member"}]}, "scan-time")
        self.assertEqual(result["fields"]["member_names"]["validation"], "format_valid")
        self.assertIsNone(observation({"documentType": "Unknown"}, "scan-time"))


if __name__ == "__main__":
    unittest.main()
