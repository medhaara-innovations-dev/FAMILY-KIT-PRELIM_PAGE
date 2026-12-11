import sys
from pathlib import Path
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
from passport_extraction import project, saved_fields, validate_regions


class PassportExtractionTests(unittest.TestCase):
    def test_order_and_allowlist(self):
        extracted, subject = project({
            "givenNames": "Example Given", "surname": "Example Surname", "dateOfBirth": "14/05/1980",
            "passportNumber": "TEST0123", "expiryDate": "2031-02-03", "placeOfBirth": "Birth City",
            "placeOfIssue": "Issue City", "nationality": "Example", "fatherName": "Example Father",
            "motherName": "Example Mother", "spouseName": "Example Spouse", "address": "Example Address",
            "issueDate": "2021-02-03", "mrz": "Excluded", "gender": "Excluded",
        }, {"holderName": "Given names / Surname", "issueDate": "Issued on", "fatherName": "Paternal parent"})
        self.assertEqual([row["fieldKey"] for row in extracted["details"]], [
            "holderName", "dateOfBirth", "passportNumber", "issueDate", "expiryDate", "address",
            "fatherName", "motherName", "spouseName", "nationality",
        ])
        self.assertEqual([extracted["details"][i]["label"] for i in (0, 3, 6)],
                         ["Given names / Surname", "Issued on", "Paternal parent"])
        self.assertEqual(project(*saved_fields(extracted))[0], extracted)
        self.assertEqual(subject, {"name": "Example Given Example Surname", "dateOfBirth": "1980-05-14"})
        self.assertEqual(extracted["details"][4]["value"], "2031-02-03")

    def test_missing_fields_are_omitted_and_issue_date_stays_separate(self):
        extracted, _ = project({"givenNames": "Example", "surname": "N/A", "motherName": "",
                                "expiryDate": "2030-02-30", "issueDate": "2020-02-25"})
        self.assertEqual([row["fieldKey"] for row in extracted["details"]], ["holderName", "issueDate"])

    def test_printed_sex_preserves_caption_and_value(self):
        extracted, _ = project({"gender": "F"}, {"gender": "Sex"})
        self.assertEqual(extracted["details"], [{"fieldKey": "gender", "label": "Sex", "value": "F"}])
        self.assertEqual(project(*saved_fields(extracted))[0], extracted)

    def test_single_region_combined_image_and_separate_pages(self):
        front = {"page": 1, "side": "biodata", "number": "TEST0123"}
        back = {"page": 1, "side": "continuation", "number": None}
        for total, regions in ((1, [front]), (1, [front, back]), (2, [front, {**back, "page": 2}]),
                               (2, [front, {**back, "page": 2, "number": "TEST0123"}])):
            payload = {"confirmedPassport": True, "samePassport": True, "regions": regions}
            self.assertEqual(validate_regions(payload, total), ("single_document", "TEST0123"))
        self.assertEqual(validate_regions(payload, 3)[0], "uncertain")
        self.assertEqual(validate_regions({**payload, "samePassport": False}, 2)[0], "uncertain")
        regions[-1]["number"] = "TEST1234"
        self.assertEqual(validate_regions(payload, 2)[0], "separate_documents")
