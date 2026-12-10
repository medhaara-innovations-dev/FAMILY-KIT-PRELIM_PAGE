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
            "fuelType": "Electric", "colour": "White", "purchaseDate": {"label": "Date Sold", "date": "29/03/2021"},
            "registrationDate": "01/04/2021",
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

    def test_purchase_date_retains_printed_caption_and_stays_separate(self):
        result = rc.project({
            "purchaseDate": {"date": "12-10-2025", "label": "Vehicle Sold On:"},
            "registrationDate": "15-10-2025",
        })
        rows = {row["fieldKey"]: (row["label"], row["value"]) for row in result["details"]}
        self.assertEqual(rows["purchaseDate"], ("Vehicle Sold On", "2025-10-12"))
        self.assertEqual(rows["registrationDate"][1], "2025-10-15")
        self.assertEqual(rc.project_saved(result), result)
        self.assertEqual(rc.project({"registrationDate": "15-10-2025"})["details"], [result["details"][1]])
        self.assertFalse(rc.project({"purchaseDate": {"date": "2025-10"}})["details"])
        self.assertEqual(rc.project({"purchaseDate": {"date": "12/10/2025"}})["details"][0]["label"], "")

    def test_owner_registration_keeps_its_caption_without_filling_purchase(self):
        result = rc.project({"registrationDate": {"label": "Registered in Owner Name On", "date": "15-10-2025"}})
        self.assertEqual(result["details"], [{
            "fieldKey": "registrationDate", "label": "Registered in Owner Name On", "value": "2025-10-15",
        }])
        self.assertEqual(rc.project_saved(result), result)

    def test_registration_date_accepts_printed_month_with_separators(self):
        for printed in ("30-Sep-2020", "30 / September / 2020", "30.Sep.2020", "30 Sep 2020"):
            with self.subTest(printed=printed):
                result = rc.project({"registrationDate": {"label": "Registration Date", "date": printed}})
                self.assertEqual(result["details"], [{
                    "fieldKey": "registrationDate", "label": "Registration Date", "value": "2020-09-30",
                }])
                self.assertEqual(rc.project_saved(result), result)
        self.assertFalse(rc.project({"registrationDate": {"date": "31-Sep-2020"}})["details"])

    def test_scalar_and_bilingual_captions_round_trip(self):
        result = rc.project({
            "ownerName": "Fixture Owner", "registrationNumber": "ZZ00AA1234",
            "manufacturer": "Fixture Motors", "fuelType": "Electric", "manufactureDate": "03/2021",
            "powerUnit": {"label": "मोटर क्रमांक / Motor Identification", "number": "MOTOR0007"},
            "fieldLabels": {
                "ownerName": "Name of Registered Owner", "registrationNumber": "Regn. Mark",
                "manufacturer": "Maker's Name", "fuelType": "Electric", "manufactureDate": "Mfg. Month / Year",
                "chassisNumber": "Unused caption",
            },
        })
        self.assertEqual({row["fieldKey"]: row["label"] for row in result["details"]}, {
            "ownerName": "Name of Registered Owner", "registrationNumber": "Regn. Mark",
            "manufacturer": "Maker's Name", "fuelType": "", "manufactureDate": "Mfg. Month / Year",
            "powerUnit": "मोटर क्रमांक / Motor Identification",
        })
        self.assertEqual(rc.project_saved(result), result)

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
