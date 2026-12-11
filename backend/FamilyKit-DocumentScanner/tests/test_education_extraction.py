import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
import education_extraction as education


class EducationExtractionTests(unittest.TestCase):
    def test_study_certificate_keeps_attendance_fields(self):
        result = education.extract({"documentType": "Study Certificate", "fields": {
            "studentName": "Fixture Learner", "fatherName": "Fixture Parent",
            "qualification": "Classes VIII to X", "studyPeriod": "2020–2023",
            "institution": "Fixture School", "board": "Fixture Board",
            "passingYear": "2023", "percentage": "90%", "grade": "A",
        }, "fieldLabels": {"studyPeriod": "Studied from and to"}, "totals": {"marksObtained": "900"}})
        self.assertEqual(set(education.field_values(result)),
                         {"studentName", "fatherName", "classesAttended", "studyPeriod", "institution", "board", "grade"})
        self.assertEqual(next(row["label"] for row in result["details"] if row["fieldKey"] == "studyPeriod"),
                         "Studied from and to")

    def test_academic_results_keep_institution_and_awarder_separate(self):
        fields = {"institution": "Fixture College", "board": "Fixture University",
                  "passingYear": "2024", "studyPeriod": "2021–2024", "grade": "First Class with Distinction"}
        payload = {"documentType": "Marks Memo", "fields": fields, "fieldLabels": {"grade": "Class awarded"},
                   "subjects": [{"subjectName": "Physics", "marksObtained": "90"}]}
        result = education.extract(payload)
        self.assertEqual(education.field_values(result), {key: value for key, value in fields.items() if key != "studyPeriod"})
        self.assertNotIn("subjects", result["education"])
        result = education.extract({**payload, "totals": {"marksObtained": "750", "maximumMarks": "1000",
                                    "maximumMarksEvidence": "Maximum marks: 1,000"}})
        self.assertNotIn("percentage", education.field_values(result))
        self.assertEqual(result["education"]["maximumMarks"], "1000")
        self.assertEqual(education.field_values(result)["grade"], "First Class with Distinction")

    def test_degree_splits_printed_branch_and_keeps_location_separate(self):
        result = education.extract({"documentType": "Provisional Certificate", "fields": {
            "qualification": "M. Tech. (Power Electronics)", "institution": "Fixture College",
            "institutionCity": "Fixture Town", "board": "Fixture University",
        }, "fieldLabels": {
            "qualification": "passed M. Tech. (Power Electronics) degree", "institution": "College:",
            "institutionCity": "College:", "board": "Fixture University",
        }})
        self.assertEqual(education.field_values(result), {
            "qualification": "M. Tech.", "specialization": "Power Electronics",
            "institution": "Fixture College", "institutionCity": "Fixture Town", "board": "Fixture University",
        })
        labels = {row["fieldKey"]: row["label"] for row in result["details"]}
        self.assertEqual(labels["institution"], "College:")
        self.assertEqual(labels["institutionCity"], "Institution location")
        self.assertEqual(labels["qualification"], "Class / Qualification")
        self.assertEqual(labels["board"], "Board / University")

    def test_intermediate_specialization_requires_printed_branch(self):
        for group, evidence, expected in (
            ("MPC", None, None),
            ("HE", "HE passed", None),
            ("M.P.C.", "Group: M.P.C.", "MPC"),
            ("Vocational Group", "Group: Vocational Group", "Vocational Group"),
        ):
            with self.subTest(group=group):
                result = education.extract({"documentType": "Marks Memo",
                    "streamSubjects": ["Mathematics", "Physics", "Chemistry"],
                    "printedStreamEvidence": evidence,
                    "fields": {"qualification": "Intermediate", "specialization": group}})
                self.assertEqual(education.field_values(result).get("specialization"), expected)

    def test_degree_branch_matches_printed_variants(self):
        for value, evidence, expected in (
            ("Electrical and Electronics Engineering", "Electrical & Electronics Engineering", True),
            ("Electrical and Electronics Engineering", "Branch: E.E.E.", True),
            ("EEE", "Electrical & Electronics Engineering", True),
            ("E.E.E.", "EEE", True),
            ("CSE", "Computer Science and Engineering", True),
            ("EEE", "Mechanical Engineering", False),
            ("EEE", None, False),
        ):
            with self.subTest(value=value, evidence=evidence):
                result = education.extract({"documentType": "Marks Memo", "printedStreamEvidence": evidence,
                    "fields": {"qualification": "Bachelor of Technology", "specialization": value}})
                self.assertEqual(education.field_values(result).get("specialization"), value if expected else None)

    def test_generated_titles(self):
        for kind, qualification, expected in (
            ("TC", "10th", "10th TC"),
            ("Transfer Certificate", "Intermediate", "Intermediate TC"),
            ("Transfer Certificate", "B.Tech", "B.Tech TC"),
            ("Bonafide Certificate", "4th Class", "4th Class Study Certificate"),
            ("Study Certificate", "B.Tech", "B.Tech Study Certificate"),
            ("SSC Certificate", "SSC", "SSC"),
            ("SSC Certificate", "SECONDARY SCHOOL CERTIFICATE", "SECONDARY SCHOOL CERTIFICATE"),
            ("PC", "M.Tech", "M.Tech PC"),
            ("OD", "M.Tech", "M.Tech OD"),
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
                document = education.extract({"documentType": kind, "fields": {
                    "studentName": "Fixture Learner", "qualification": qualification}})
                self.assertEqual(document["title"], f"Fixture Learner – {expected}")
                self.assertEqual(education.field_values(document).get("qualification"), qualification)

    def test_memo_subtypes_and_period(self):
        for heading in ("Marks Memo / Sheet", "Consolidated Marks Memo / Credit Sheet"):
            self.assertEqual(education.recognized_type(heading), "Marks Memo")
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
        self.assertEqual(list(education.field_values(result)),
                         [key for key, _ in education.FIELDS if key in fields or key == "marksObtained"])
        self.assertEqual(result["education"]["percentage"], {"source": "printed", "value": "73.50%"})
        self.assertNotIn("admissionNumber", education.field_values(result))
        for totals in ({"marksObtained": "777"}, {"marksObtained": "777", "maximumMarks": "0"},
                       {"marksObtained": "777", "maximumMarks": "700"}):
            document = education.extract({"documentType": "Marks Memo", "fields": {"cgpa": "9"},
                                          "totals": totals})
            self.assertEqual(education.field_values(document), {"marksObtained": "777", "cgpa": "9"})
            self.assertNotIn("percentage", document["education"])

    def test_printed_labels_and_independent_aggregate_marks(self):
        labels = {"studentName": "Candidate name", "rollNumber": "H.T. No.",
                  "marksObtained": "Total marks in figures", "marksInWords": "Total in words"}
        document = education.extract({"documentType": "Marks Memo",
            "fields": {"studentName": "Fixture Learner", "rollNumber": "000123"},
            "fieldLabels": labels, "totals": {"marksObtained": "943", "marksInWords": "Nine four three"}})
        self.assertEqual({row["fieldKey"]: row["label"] for row in document["details"]},
                         {key: label for key, label in labels.items() if key != "marksInWords"})
        values = education.field_values(document)
        self.assertEqual(values["rollNumber"], "000123")
        self.assertEqual(values["marksObtained"], "943")
        self.assertNotIn("percentage", values)
        self.assertEqual(education.project(education.MARKS, values, document["education"], labels), document)

    def test_unlabelled_holder_and_words_only_do_not_invent_printed_values(self):
        document = education.extract({"documentType": "SSC Certificate",
            "fields": {"studentName": "Fixture Learner"}, "totals": {"marksInWords": "Nine four three"}})
        self.assertEqual(education.field_values(document), {"studentName": "Fixture Learner"})
        self.assertEqual([row["label"] for row in document["details"]], ["Student name"])

    def test_review_captions_and_unsubstantiated_maximum(self):
        payload = {"documentType": "Marks Memo", "passingYearSource": "exam",
                   "fields": {"studentName": "Fixture Learner", "rollNumber": "123",
                              "institution": "Fixture College", "institutionCity": "Fixture District",
                              "passingYear": "2022"},
                   "fieldLabels": {"studentName": "CERTIFIED THAT", "rollNumber": "bearing ROLL NO.",
                                   "institution": "Fixture College", "institutionCity": "DISTRICT",
                                   "passingYear": "MAY-2022"},
                   "totals": {"marksObtained": "943", "maximumMarks": "1000", "marksInWords": "NINE***FOUR***THREE*"}}
        result = education.extract(payload)
        rows = {row["fieldKey"]: (row["label"], row["value"]) for row in result["details"]}
        self.assertEqual(rows["studentName"][0], "Student name")
        self.assertEqual(rows["rollNumber"][0], "ROLL NO.")
        self.assertEqual(rows["institution"][0], "School / College name")
        self.assertEqual(rows["institutionDistrict"], ("DISTRICT", "Fixture District"))
        self.assertNotIn("institutionCity", rows)
        self.assertEqual(rows["passingYear"], ("Exam year", "2022"))
        self.assertNotIn("marksInWords", rows)
        self.assertNotIn("percentage", rows)
        payload["totals"]["marksInWords"] = "FIVETHREEZERO"
        result = education.extract(payload)
        self.assertNotIn("marksInWords", education.field_values(result))

    def test_transfer_and_degree_do_not_inherit_marks_or_invent_identifiers(self):
        for kind in ("TC", "PC", "OD"):
            record = education.extract({"documentType": kind, "fields": {
                "studentName": "Sample Student", "fatherName": "Sample Father", "percentage": "80.19%",
                "passingYear": "2013", "grade": "First Class with Distinction",
            }, "fieldLabels": {"studentName": "Mr.", "fatherName": "Son Of", "grade": "placed in"},
                "totals": {"marksObtained": "1283"}})
            rows = {row["fieldKey"]: (row["label"], row["value"]) for row in record["details"]}
            self.assertEqual(rows["studentName"][0], "Student name")
            self.assertEqual(rows["fatherName"][0], "Father Name")
            self.assertEqual(rows["grade"][0], "Division / Grade")
            for key in ("marksObtained", "percentage", "rollNumber"):
                self.assertNotIn(key, rows)
            self.assertEqual("passingYear" in rows, kind != "TC")

    def test_aggregate_marks_never_generate_a_percentage(self):
        document = education.extract({"documentType": "Marks Memo", "totals": {
            "marksObtained": "530", "maximumMarks": "600", "maximumMarksEvidence": "Maximum marks: 600",
            "subjectMaximums": [{"subject": "Maths", "maximumMarks": "100", "evidence": "Max: 100"}],
            "subjectMaximumsComplete": True,
        }})
        self.assertEqual(education.field_values(document), {"marksObtained": "530"})
        self.assertEqual(document["education"]["maximumMarks"], "600")
        self.assertNotIn("percentage", document["education"])

    def test_rank_and_full_identifier_follow_printed_result(self):
        document = education.extract({"documentType": "Rank Card", "fields": {
            "rollNumber": "00012345", "rank": "1,234", "percentage": "80.19%",
            "dateOfBirth": "09-Jun-1987", "issueDate": "15-Mar-2013",
        }, "fieldLabels": {"rollNumber": "Hall Ticket No.", "rank": "State Rank"}})
        self.assertEqual(list(education.field_values(document)),
                         ["rollNumber", "percentage", "rank", "dateOfBirth", "issueDate"])
        self.assertEqual(education.field_values(document)["rollNumber"], "00012345")
        self.assertEqual(education.field_values(document)["issueDate"], "2013-03-15")
        self.assertEqual(next(row for row in document["details"] if row["fieldKey"] == "rank")["label"], "State Rank")

    def test_manual_result_and_legacy_calculated_rows(self):
        self.assertEqual(education.manual_result("80.19"), ("percentage", "80.19%"))
        self.assertEqual(education.manual_result("8.5 cgpa"), ("cgpa", "8.5 CGPA"))
        self.assertIsNone(education.manual_result("101%"))
        self.assertIsNone(education.manual_result("invalid"))
        legacy = {"documentType": "Marks Memo", "title": "Fixture memo",
            "education": {"percentage": {"source": "calculated"}},
            "details": [{"fieldKey": "percentage", "label": "Percentage", "value": "80%"},
                        {"fieldKey": "specialization", "label": "Stream (inferred)", "value": "MPC"}]}
        self.assertEqual(education.for_review(legacy)["details"], [])

    def test_percentage_value_is_not_its_own_label(self):
        result = education.extract({"documentType": "Marks Memo", "fields": {"percentage": "80.19%"},
                                    "fieldLabels": {"percentage": "80.19%"}})
        self.assertEqual(result["details"], [{"fieldKey": "percentage", "label": "Percentage", "value": "80.19%"}])

    def test_transfer_certificate_keeps_attendance_and_only_explicit_exam_identifier(self):
        record = education.extract({"documentType": "TC", "fields": {
            "studentName": "Sample Student", "qualification": "Vth to Xth",
            "studyPeriod": "2016 to 2022", "rollNumber": "001234", "institution": "Sample School",
            "institutionCity": "Sample Town", "passingYear": "2022",
        }, "fieldLabels": {"rollNumber": "H.T. No."}})
        self.assertEqual(education.field_values(record), {
            "studentName": "Sample Student", "classesAttended": "Vth to Xth",
            "studyPeriod": "2016 to 2022", "rollNumber": "001234",
            "institution": "Sample School", "institutionCity": "Sample Town",
        })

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
