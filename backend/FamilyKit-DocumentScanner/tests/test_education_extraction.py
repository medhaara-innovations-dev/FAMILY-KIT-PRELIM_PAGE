import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
import education_extraction as education


class EducationExtractionTests(unittest.TestCase):
    def test_generated_titles(self):
        for kind, qualification, expected in (
            ("TC", "10th", "10th TC"),
            ("Transfer Certificate", "Intermediate", "Intermediate TC"),
            ("Transfer Certificate", "B.Tech", "B.Tech TC"),
            ("Bonafide Certificate", "4th Class", "4th Class Study Certificate"),
            ("Study Certificate", "B.Tech", "B.Tech Study Certificate"),
            ("SSC Certificate", "SSC", "SSC Certificate"),
            ("OD", "Degree", "Degree OD"),
            ("PC", "B.Tech", "B.Tech PC"),
            ("Course Completion Certificate", "New fictional course", "New fictional course Course Completion Certificate"),
            ("Conduct Certificate", "B.Com", "B.Com Conduct Certificate"),
            ("Diploma Certificate", "Polytechnic", "Polytechnic Diploma Certificate"),
            ("ITI Certificate", None, "ITI Certificate"),
            ("Professional Certification", "CMA", "CMA Professional Certification"),
            ("Ph.D. Certificate", None, "Ph.D. Certificate"),
        ):
            with self.subTest(kind=kind, qualification=qualification):
                document = education.extract({"documentType": kind, "fields": {"qualification": qualification}})
                self.assertEqual(document["title"], expected)
                self.assertEqual(education.field_values(document).get("qualification"), qualification)

    def test_memo_subtypes_and_period(self):
        for subtype, period, caption in (
            ("Semester-wise", "1-1", "1-1 Marks Memo"),
            ("Consolidated", None, "Consolidated Marks Memo"),
            ("Individual Examination", None, "Individual Examination Marks Memo"),
            ("Annual Examination", None, "Annual Examination Marks Memo"),
            ("Supplementary Examination", None, "Supplementary Examination Marks Memo"),
            ("ambiguous", None, "Marks Memo \u2013 Type Unclassified"),
        ):
            with self.subTest(subtype=subtype):
                document = education.extract({"documentType": "Statement of Marks",
                    "memoType": subtype, "memoPeriod": period, "fields": {"qualification": "B.Tech"}})
                self.assertEqual(document["title"], f"B.Tech {caption}")
                self.assertEqual(document["documentType"], "Marks Memo")

    def test_percentage_and_allowlists(self):
        fields = {"studentName": "Fixture Learner", "fatherName": "Fixture Parent", "qualification": "10th",
                  "rollNumber": "QA-111", "dateOfBirth": "2000-01-02", "percentage": "73.50%",
                  "institution": "Fixture School", "board": "Fixture Board", "institutionCity": "Fixture City",
                  "admissionNumber": "Excluded"}
        result = education.extract({"documentType": "Marks Memo", "fields": fields,
                                    "totals": {"marksObtained": "777", "maximumMarks": "1000"}})
        self.assertEqual(list(education.field_values(result)), [key for key, _ in education.FIELDS if key in fields] + ["marksObtained"])
        self.assertEqual(result["education"]["percentage"], {"source": "printed", "value": "73.50%"})
        self.assertNotIn("admissionNumber", education.field_values(result))
        for totals in ({"marksObtained": "777"}, {"marksObtained": "777", "maximumMarks": "0"},
                       {"marksObtained": "777", "maximumMarks": "700"}):
            document = education.extract({"documentType": "Marks Memo", "fields": {"cgpa": "9"},
                                          "totals": totals})
            self.assertEqual(education.field_values(document), {"marksObtained": "777"})
            self.assertNotIn("percentage", document["education"])

    def test_printed_labels_and_independent_aggregate_marks(self):
        labels = {"studentName": "This is to certify that", "rollNumber": "H.T. No.",
                  "marksObtained": "Total marks in figures", "marksInWords": "Total in words"}
        document = education.extract({"documentType": "Marks Memo",
            "fields": {"studentName": "Fixture Learner", "rollNumber": "000123"},
            "fieldLabels": labels, "totals": {"marksObtained": "943", "marksInWords": "Nine four three"}})
        self.assertEqual({row["fieldKey"]: row["label"] for row in document["details"]}, labels)
        values = education.field_values(document)
        self.assertEqual(values["rollNumber"], "000123")
        self.assertEqual(values["marksObtained"], "943")
        self.assertNotIn("percentage", values)
        self.assertEqual(education.project(education.MARKS, values, document["education"], labels), document)

    def test_unlabelled_holder_and_words_only_do_not_invent_printed_values(self):
        document = education.extract({"documentType": "SSC Certificate",
            "fields": {"studentName": "Fixture Learner"}, "totals": {"marksInWords": "Nine four three"}})
        self.assertEqual(education.field_values(document), {"studentName": "Fixture Learner", "marksInWords": "Nine four three"})
        self.assertTrue(all(not row["label"] for row in document["details"]))

    def test_passing_year_retains_printed_caption_and_omits_ambiguous_values(self):
        document = education.extract({"documentType": "SSC Certificate",
            "fields": {"passingYear": "15 May 2022"}, "fieldLabels": {"passingYear": "Examination passed in"}})
        self.assertEqual(document["details"], [
            {"fieldKey": "passingYear", "label": "Examination passed in", "value": "2022"}])
        for value in ("May", "2021 / 2022"):
            document = education.extract({"documentType": "SSC Certificate", "fields": {"passingYear": value}})
            self.assertEqual(document["details"], [])

    def test_exam_period_fills_missing_passing_year_only(self):
        for fields, expected in (({}, "2022"), ({"passingYear": "2023"}, "2023")):
            document = education.extract({"documentType": "Marks Memo", "memoPeriod": "MAY-2022", "fields": fields})
            self.assertEqual(education.field_values(document)["passingYear"], expected)
