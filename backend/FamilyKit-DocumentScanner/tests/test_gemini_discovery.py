import ast
from pathlib import Path
import re
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
import gemini_discovery
import birth_certificate_extraction


class GeminiDiscoveryTests(unittest.TestCase):
    def test_driving_licence_blood_group_is_optional_and_preserves_caption(self):
        for value, expected in (("AB−", "AB−"), ("O", "O"), ("unreadable", None), (None, None)):
            with self.subTest(value=value):
                extracted, _, _ = self.project({"documentType": "Driving Licence", "details": [
                    {"fieldKey": "person.blood_group", "printedLabel": "Blood Type", "value": value},
                ]})
                self.assertEqual(extracted["details"], [
                    {"fieldKey": "blood group", "label": "Blood Type", "value": expected},
                ] if expected else [])

    def test_company_pan_keeps_incorporation_and_does_not_suggest_a_person(self):
        extracted, _, filing = self.project({
            "documentType": "PAN Card", "panHolderType": "company",
            "subject": {"name": "Demo Systems Limited", "dateOfBirth": "2020-01-02"},
            "details": [
                {"fieldKey": "organization.name", "printedLabel": "Registered Name", "value": "Demo Systems Limited"},
                {"fieldKey": "organization.incorporation_date", "printedLabel": "Incorporated On", "value": "02/01/2020"},
                {"fieldKey": "identity.pan_number", "printedLabel": "Permanent Account Number", "value": "ZZZCZ0000Z"},
                {"fieldKey": "person.father_name", "value": "Ignore"},
            ],
        })
        self.assertEqual(extracted["panHolderType"], "company")
        self.assertEqual([(row["fieldKey"], row["label"], row["value"]) for row in extracted["details"]], [
            ("company name", "Registered Name", "Demo Systems Limited"),
            ("incorporation date", "Incorporated On", "2020-01-02"),
            ("pan number", "Permanent Account Number", "ZZZCZ0000Z"),
        ])
        self.assertEqual(filing["subject"], {"name": None, "dateOfBirth": None})
        self.assertEqual(filing["people"], [])

    def test_birth_certificate_preserves_printed_labels_and_full_registration(self):
        extracted, _, filing = self.project({
            "documentType": "Certificate of Birth",
            "details": [
                {"fieldKey": "person.father_name", "printedLabel": "Paternal parent", "value": "Demo Father"},
                {"fieldKey": "identity.birth_registration_number", "printedLabel": "Entry Number", "value": "TEST/1234"},
                {"fieldKey": "person.name", "printedLabel": "Registered child", "value": "Demo Child"},
                {"fieldKey": "person.birth_date", "printedLabel": "Born on", "value": "12/04/2020"},
                {"fieldKey": "person.mother_name", "printedLabel": "Maternal parent", "value": "Demo Mother"},
                {"fieldKey": "person.birth_place", "printedLabel": "Birth locality", "value": "Demo Town"},
                {"fieldKey": "person.gender", "printedLabel": "Sex", "value": "Female"},
                {"fieldKey": "document.issue_date", "printedLabel": "Issued on", "value": "14/05/2020"},
                {"fieldKey": "document.issuing_authority", "printedLabel": "Registrar", "value": "Demo Municipal Office"},
                {"fieldKey": "hospital", "printedLabel": "Hospital", "value": "Extra field"},
            ],
        })
        self.assertEqual(filing["subject"], {"name": "Demo Child", "dateOfBirth": "2020-04-12"})
        shown = birth_certificate_extraction.project_saved(extracted)
        self.assertEqual([row["label"] for row in shown["details"]],
                         ["Registered child", "Born on", "Maternal parent", "Paternal parent", "Entry Number",
                          "Birth locality", "Sex", "Issued on", "Registrar"])
        self.assertEqual(shown["details"][4]["value"], "TEST/1234")
        self.assertEqual(shown["details"][7]["value"], "2020-05-14")
        self.assertEqual(shown, extracted)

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
            "details": [
                {"printedLabel": "Parent (Father)", "value": "Demo Parent", "fieldKey": "person.father_name"},
                {"printedLabel": "Permanent A/C No.", "value": "ZZZPZ0000Z", "fieldKey": "identity.pan_number"},
                {"printedLabel": "Born on", "value": "1980-04-11", "fieldKey": "person.birth_date"},
                {"printedLabel": "Holder", "value": "Demo Orion", "fieldKey": "person.name"},
            ],
        })
        source = Path(__file__).resolve().parents[1] / "src" / "lambda_function.py"
        tree = ast.parse(source.read_text(encoding="utf-8"))
        names = {"safe_text", "full_pan_number", "is_pan_number_row", "pan_number_for_reveal", "pan_review_projection"}
        code = ast.Module(body=[node for node in tree.body if isinstance(node, ast.FunctionDef)
                                and node.name in names], type_ignores=[])
        scope = {"re": re}
        exec(compile(code, str(source), "exec"), scope)
        self.assertEqual(scope["pan_number_for_reveal"](result), "ZZZPZ0000Z")
        masked = scope["pan_review_projection"](result)
        self.assertEqual([row["label"] for row in masked["details"]],
                         ["Holder", "Born on", "Permanent A/C No.", "Parent (Father)"])
        self.assertEqual(masked["details"][2]["value"], "•••• 000Z")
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

    def test_aadhaar_discovers_unfamiliar_captions_and_printed_year(self):
        result, number, filing = self.project({
            "documentType": "e-Aadhaar",
            "details": [
                {"printedLabel": "Holder / Bearer", "value": "Demo Orion", "fieldKey": "person.name"},
                {"printedLabel": "Born", "value": "1980", "fieldKey": "person.birth_date"},
                {"value": "XXXX XXXX 6789", "fieldKey": "identity.aadhaar_number"},
                {"printedLabel": "Residence", "value": "Fictional Street", "fieldKey": "person.address", "page": 2},
                {"value": "Female", "fieldKey": "person.gender"},
            ],
        })
        self.assertIsNone(number)
        self.assertEqual(result["aadhaar"], {"fullName": "Demo Orion", "dateOfBirth": "1980",
                                             "lastFourDigits": "6789", "address": "Fictional Street"})
        self.assertEqual(result["aadhaarLabels"], {"fullName": "Holder / Bearer", "dateOfBirth": "Born",
                                                    "address": "Residence"})
        self.assertFalse(filing["extractionHasUnreadableFields"])

    def test_aadhaar_missing_holder_keeps_an_editable_slot_and_prefers_full_dob(self):
        result, _, filing = self.project({
            "documentType": "Aadhaar Card", "subject": {"dateOfBirth": "1980"},
            "details": [{"fieldKey": "person.birth_date", "value": "1980-04-12"},
                        {"fieldKey": "person.father_name", "value": "Demo Relative"}],
        })
        self.assertEqual(result["aadhaar"], {"fullName": None, "dateOfBirth": "1980-04-12",
                                             "fatherName": "Demo Relative"})
        self.assertTrue(filing["extractionHasUnreadableFields"])

    def test_aadhaar_printed_day_first_dob_overrides_swapped_subject_date(self):
        result, _, _ = self.project({
            "documentType": "Aadhaar Card",
            "subject": {"name": "Demo Holder", "dateOfBirth": "2004-12-10"},
            "details": [{"fieldKey": "person.birth_date", "value": "12/10/2004"}],
        })
        self.assertEqual(result["aadhaar"]["dateOfBirth"], "2004-10-12")

    def test_aadhaar_preserves_printed_father_caption_and_ignores_care_of(self):
        result, _, filing = self.project({
            "documentType": "Aadhaar Card", "subject": {"name": "Demo Holder"},
            "details": [
                {"printedLabel": "D/O", "fieldKey": "person.father_name", "value": "Demo Parent"},
                {"printedLabel": "C/O", "fieldKey": "person.care_of", "value": "Demo Contact"},
            ],
        })
        self.assertEqual(result["aadhaar"], {"fullName": "Demo Holder", "fatherName": "Demo Parent"})
        self.assertEqual(result["aadhaarLabels"], {"fatherName": "D/O"})
        self.assertEqual(filing["subject"]["name"], "Demo Holder")

    def test_driving_licence_projects_only_requested_fields_in_order(self):
        result, _, filing = self.project({
            "documentType": "Indian Driving License",
            "details": [
                {"printedLabel": "Born", "fieldKey": "person.birth_date", "value": "1980-04-11"},
                {"printedLabel": "Authorisation", "fieldKey": "licence.type.nt", "value": "Motor Cycle With / Without Gear"},
                {"printedLabel": "Transport valid through", "fieldKey": "licence.transport_validity", "value": "20/05/2028"},
                {"printedLabel": "Permittee", "fieldKey": "person.name", "value": "Demo Holder"},
                {"printedLabel": "D / O:", "fieldKey": "person.relative_name", "value": "Demo Parent"},
                {"printedLabel": "Credential Reference", "fieldKey": "identity.driving_licence_number", "value": "MH-00 20001234567"},
                {"printedLabel": "Residence", "fieldKey": "person.address", "value": "Fictional Street", "page": 2},
                {"fieldKey": "licence.vehicle_class", "value": "MCWG"},
            ],
        })
        self.assertEqual([row["label"] for row in result["details"]],
                         ["Permittee", "D / O:", "Credential Reference", "Residence",
                          "Transport valid through", "Born", "Authorisation"])
        self.assertEqual([row["value"] for row in result["details"]][-3:],
                         ["2028-05-20", "1980-04-11", "NT (Motor Cycle With / Without Gear)"])
        self.assertEqual(filing["subject"]["name"], "Demo Holder")

    def test_driving_licence_does_not_project_non_transport_validity_or_vehicle_class_as_type(self):
        result, _, _ = self.project({"documentType": "Driving Licence", "details": [
            {"printedLabel": "Validity NT", "fieldKey": "licence.transport_validity", "value": "2030-05-20"},
            {"fieldKey": "licence.type", "value": "MCWG"},
        ]})
        self.assertEqual(result["details"], [])

    def test_unlabeled_driving_licence_holder_stops_at_first_line(self):
        result, _, filing = self.project({
            "documentType": "Driving Licence",
            "subject": {"name": "N K EXAMPLE OTHER PERSON"},
            "details": [{"fieldKey": "person.name", "value": "N K EXAMPLE\nOTHER PERSON"}],
        })
        self.assertEqual(result["details"][0]["value"], "N K EXAMPLE")
        self.assertEqual(filing["subject"]["name"], "N K EXAMPLE")


if __name__ == "__main__":
    unittest.main()
