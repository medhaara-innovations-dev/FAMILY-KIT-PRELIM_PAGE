import sys
from pathlib import Path
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
import document_validation
import ration_card_extraction as ration


class RationCardTests(unittest.TestCase):
    def test_allowlist_and_variable_roster_preserve_printed_names(self):
        members = ["\u0938\u0940\u0924\u093e", "Fixture Head", "fixture head", "Name 1234", None]
        members.extend(f"Fixture Member {chr(65 + index)}" for index in range(26))
        extracted = ration.project({"headName": "Fixture Head", "memberNames": members,
                                    "address": "Fictional locality", "issueDate": "02/01/2021",
                                    "memberCount": 40, "shopNumber": "Excluded"}, number="SYN1234567")
        self.assertEqual(len(extracted["familyMembers"]), 28)
        self.assertEqual(extracted["familyMembers"][0], members[0])
        self.assertEqual(extracted["familyMembers"].count("Fixture Head"), 1)
        self.assertEqual(extracted["details"][-1]["value"], "2021-01-02")
        self.assertNotIn("Excluded", str(extracted))
        self.assertEqual(ration.for_review(extracted)["details"][0]["value"], "4567")

    def test_saved_legacy_fields_are_filtered(self):
        previous = {"details": [{"label": "Rice card number", "value": "1234"},
                                {"label": "Total members", "value": "2"}],
                    "familyMembers": [{"name": "Fixture Member", "idNumber": "9876"}]}
        projected = ration.for_review(previous)
        self.assertEqual(projected["title"], "Ration Card")
        self.assertEqual(projected["familyMembers"], ["Fixture Member"])
        self.assertEqual(len(projected["details"]), 1)
        self.assertNotIn("9876", str(projected))

    def test_grouping_single_combined_and_multipage(self):
        front = {"page": 1, "number": "SYN1234567"}
        for total, regions in ((1, [front]), (1, [front, {"page": 1, "number": None}]),
                               (2, [front, {"page": 2, "number": None}])):
            evidence = {"confirmedRationCard": True, "sameCard": True, "regions": regions}
            self.assertEqual(ration.validate_regions(evidence, total), ("single_document", "SYN1234567"))
            generic = {"verdict": "uncertain", "coveredThrough": total, "rationEvidence": evidence}
            self.assertEqual(document_validation.validate_result(generic, total)["verdict"], "single_document")
        self.assertEqual(ration.validate_regions({**evidence, "sameCard": False}, 2)[0], "uncertain")
        self.assertEqual(ration.validate_regions({**evidence, "regions": [front, {"page": 2, "number": "SYN7654321"}]}, 2)[0],
                         "separate_documents")
