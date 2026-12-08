import sys
from pathlib import Path
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
import document_validation
import voter_id_extraction as voter


class VoterIdTests(unittest.TestCase):
    def test_preserves_printed_relationship_and_keeps_dob_separate(self):
        for label in ("Father's Name", "Mother's Name", "Husband's Name", "Son of", "Daughter of", "W/O:", None):
            with self.subTest(label=label):
                extracted, subject = voter.project({
                    "name": "Fixture Elector", "relative": {"label": label, "name": "Fixture Relative"},
                    "dateOfBirth": "15/08/1990", "age": "40", "partNumber": "999",
                    "address": "Fictional locality", "gender": "Female",
                }, number="ZZZ0001234", labels={"name": "Elector", "dateOfBirth": "Born on",
                                                 "epicNumber": "Elector ID", "address": "Residence"})
                self.assertEqual(subject, {"name": "Fixture Elector", "dateOfBirth": "1990-08-15"})
                self.assertEqual([(row["label"], row["value"]) for row in extracted["details"]], [
                    ("Elector", "Fixture Elector"), ("Born on", "1990-08-15"),
                    ("Elector ID", "ZZZ0001234"), (label or "Relative name", "Fixture Relative"),
                    ("Residence", "Fictional locality"),
                ])
                self.assertEqual(voter.for_review(extracted)["details"][2]["value"], "1234")
                self.assertEqual(voter.project_saved(extracted), extracted)

    def test_age_without_birth_date_and_no_blank_rows(self):
        extracted, subject = voter.project({"age": "42 years", "relative": {"label": "Son of"}})
        self.assertIsNone(subject["dateOfBirth"])
        self.assertEqual(extracted["details"], [])
        self.assertEqual(voter.project({"age": "42", "dateOfBirth": "2000-02-30"})[0]["details"], [])

    def test_validates_printed_epic_formats(self):
        self.assertEqual(voter.epic_number("zzz 0001234"), "ZZZ0001234")
        self.assertEqual(voter.epic_number("ZZ/09/123/456789"), "ZZ/09/123/456789")
        for value in ("1234567890", "PART123", "XXXX1234", None):
            self.assertIsNone(voter.epic_number(value))

    def test_grouping_cases(self):
        front = {"page": 1, "side": "front", "number": "ZZZ0001234"}
        back = {"page": 1, "side": "back", "number": None}
        for total, sides in ((1, [front]), (1, [front, back]), (2, [front, {**back, "page": 2}]),
                             (2, [front, {**back, "page": 2, "number": "ZZZ0001234"}])):
            evidence = {"confirmedVoterId": True, "sameCard": True, "sides": sides}
            self.assertEqual(voter.validate_sides(evidence, total), ("single_document", "ZZZ0001234"))
            generic = {"verdict": "uncertain", "coveredThrough": total, "voterEvidence": evidence}
            self.assertEqual(document_validation.validate_result(generic, total)["verdict"], "single_document")
            self.assertEqual(document_validation.validate_result({**generic, "verdict": "different_types"}, total)["verdict"],
                             "different_types")
        conflict = {**evidence, "sides": [front, {**back, "page": 2, "number": "ZZZ0004321"}]}
        self.assertEqual(voter.validate_sides(conflict, 2)[0], "separate_documents")
        self.assertEqual(voter.validate_sides({**evidence, "sameCard": False}, 2)[0], "uncertain")
        self.assertEqual(voter.validate_sides(evidence, 3)[0], "uncertain")
