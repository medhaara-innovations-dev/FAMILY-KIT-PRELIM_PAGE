import sys
from pathlib import Path
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
import document_validation
import rc_book_extraction as rc


class RcBookTests(unittest.TestCase):
    def test_all_approved_groups_round_trip(self):
        extracted = rc.project({
            "ownerName": "Fixture Owner", "relative": {"label": "W/O", "name": "Fixture Relative"},
            "ownerAddress": "Fictional address", "registrationNumber": "ZZ 00 AA 1234",
            "manufacturer": "Fixture Motors", "model": "Fixture Model", "vehicleClass": "Motor Car",
            "chassisNumber": "SYNTHETIC01O0I1", "powerUnit": {"label": "Motor No.", "number": "M0TORI101"},
            "fuelType": "Electric", "colour": "White", "registrationDate": "01/04/2021",
            "manufactureDate": "March 2021", "registrationValidity": "15 years",
            "hypothecationStatus": "Present", "financierName": "Fixture Finance", "hypothecationType": "Hire Purchase",
            "emi": "Excluded", "fitnessValidity": "Excluded", "wheelBase": "Excluded",
        })
        self.assertEqual([row["fieldKey"] for row in extracted["details"]], [field for field, _ in rc.FIELDS])
        self.assertEqual(rc.project_saved(extracted), extracted)
        self.assertNotIn("Excluded", str(extracted))
        rows = {row["fieldKey"]: row for row in extracted["details"]}
        self.assertEqual(rows["relative"]["label"], "W/O")
        self.assertEqual(rows["powerUnit"]["label"], "Motor No.")
        self.assertEqual(rows["chassisNumber"]["value"], "SYNTHETIC01O0I1")
        self.assertEqual(rows["registrationDate"]["value"], "2021-04-01")
        self.assertEqual(rows["manufactureDate"]["value"], "2021-03")
        self.assertEqual(rows["registrationValidity"]["value"], "15 years")

    def test_missing_fields_and_unconfirmed_financing(self):
        result = rc.project({"manufactureDate": "2021", "financierName": "Fixture Finance",
                             "registrationDate": "Not found", "colour": "N/A", "loanStatus": "Active"})
        self.assertEqual([row["fieldKey"] for row in result["details"]], ["manufactureDate", "financierName"])
        self.assertEqual(result["details"][0]["value"], "2021")
        self.assertEqual(rc.project({"hypothecationStatus": "Unclear / Needs Review"})["details"][0]["value"],
                         "Unclear / Needs Review")

    def test_grouping_variants_and_conflicts(self):
        front = {"page": 1, "registrationNumber": "ZZ00AA1234", "chassisNumber": "SYNTHETIC123"}
        back = {"page": 1, "registrationNumber": None, "chassisNumber": None}
        for total, regions in ((1, [front]), (1, [front, back]), (2, [front, {**back, "page": 2}])):
            evidence = {"confirmedRc": True, "sameRc": True, "regions": regions}
            self.assertEqual(rc.validate_regions(evidence, total)[0], "single_document")
            generic = {"verdict": "uncertain", "coveredThrough": total, "rcEvidence": evidence}
            self.assertEqual(document_validation.validate_result(generic, total)["verdict"], "single_document")
            self.assertEqual(document_validation.validate_result({**generic, "verdict": "different_types"}, total)["verdict"],
                             "different_types")
        for key, value in (("registrationNumber", "ZZ00AA4321"), ("chassisNumber", "SYNTHETIC321")):
            conflict = {**evidence, "regions": [front, {**back, "page": 2, key: value}]}
            self.assertEqual(rc.validate_regions(conflict, 2)[0], "separate_documents")
        self.assertEqual(rc.validate_regions({**evidence, "sameRc": False}, 2)[0], "uncertain")
