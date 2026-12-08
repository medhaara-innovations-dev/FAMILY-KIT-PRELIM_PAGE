import ast
from pathlib import Path
import sys
import unittest
from unittest.mock import Mock

SOURCE = Path(__file__).resolve().parents[1] / "src"
sys.path.insert(0, str(SOURCE))
import driving_licence_extraction as licence
import document_duplicates


class DrivingLicenceExtractionTests(unittest.TestCase):
    def test_recovered_holder_respects_label_and_line_boundary(self):
        original, subject = licence.project_requested({})
        for labels, expected in (({}, "A B EXAMPLE"), ({"holderName": "Permittee"}, "A B EXAMPLE\nSURNAME")):
            with self.subTest(labels=labels):
                result, filing = licence.recover_missing_fields(original, {"subject": subject}, {
                    "confirmedLicence": True, "holderName": "A B EXAMPLE\nSURNAME", "labels": labels,
                })
                self.assertEqual(result["details"][0]["value"], expected)
                self.assertEqual(filing["subject"]["name"], expected)

    def test_recovery_only_fills_missing_fields_and_preserves_captions(self):
        original, subject = licence.project_requested({
            "holderName": "Demo Holder", "licenceNumber": "AP0120001234567",
            "labels": {"holderName": "Permittee"},
        })
        merged, filing = licence.recover_missing_fields(original, {"subject": subject}, {
            "confirmedLicence": True, "holderName": "Different Reading",
            "relative": {"relationship": "D / O:", "name": "Demo Relative"},
            "dateOfBirth": "10/11/1949", "licenceType": {"NT": "Non Transport"},
            "transportValidity": "15/09/2031", "labels": {"transportValidity": "Validity (NT)"},
        })
        self.assertEqual([row["label"] for row in merged["details"]],
                         ["Permittee", "D / O:", "Driving licence number", "Date of birth"])
        self.assertEqual(filing["subject"], {"name": "Demo Holder", "dateOfBirth": "1949-11-10"})
        self.assertEqual(licence.recover_missing_fields(original, filing, {"confirmedLicence": False}),
                         (original, filing))

    def test_licence_type_keeps_categories_with_printed_descriptions_only(self):
        for raw, expected in (
            ({"NT": "Motor Cycle With / Without Gear", "TR": "Goods Carriage"},
             "NT (Motor Cycle With / Without Gear); TR (Goods Carriage)"),
            ({"NT": "NT", "TR": "Goods Carriage"}, "TR (Goods Carriage)"),
            ({"NT": "NT", "TR": "Transport"}, None),
            ("NT/TR", None),
        ):
            with self.subTest(raw=raw):
                result, _ = licence.project_requested({"licenceType": raw})
                values = [row["value"] for row in result["details"] if row["fieldKey"] == "licence type"]
                self.assertEqual(values, [expected] if expected else [])

    def test_allowlist_preserves_classes_and_distinct_validity_dates(self):
        extracted, subject = licence.project({
            "holderName": "Example Holder", "relative": {"relationship": "W/O", "name": "Example Spouse"},
            "dateOfBirth": "14/05/1980", "licenceNumber": "MH-00 20001234567",
            "vehicleClasses": ["MCWG", "LMV", "Adapted Vehicle", "MCWG"],
            "licenceValidity": [{"scope": "Non-Transport", "date": "20-05-2030"},
                                {"scope": "Transport", "date": "2028-05-20"},
                                {"scope": "MCWG", "date": "20 May 2029"}],
            "address": "Example Street, Fictional City", "bloodGroup": "Exclude", "referenceNumber": "Exclude", "issueDate": "Exclude",
        })
        self.assertEqual(subject, {"name": "Example Holder", "dateOfBirth": "1980-05-14"})
        self.assertEqual([row["fieldKey"] for row in extracted["details"]],
                         ["name", "relationship and relative's name", "date of birth", "licence number"])
        self.assertEqual(extracted["details"][1]["value"], "Example Spouse")
        self.assertEqual(extracted["details"][1]["label"], "W/O")
        self.assertEqual(extracted["vehicleClasses"], ["MCWG", "LMV", "Adapted Vehicle"])
        self.assertEqual(extracted["licenceValidity"], [
            {"scope": "Non-Transport", "date": "2030-05-20"}, {"scope": "Transport", "date": "2028-05-20"},
            {"scope": "MCWG", "date": "2029-05-20"},
        ])
        self.assertNotIn("Exclude", str(extracted))
        self.assertEqual(extracted["address"], "Example Street, Fictional City")
        self.assertEqual(list(extracted)[-1], "address")
        self.assertFalse(document_duplicates.needs_verification({"extracted": extracted}))

    def test_front_only_back_only_and_optional_values(self):
        front, _ = licence.project({"holderName": "Example Holder", "licenceNumber": "AP0120001234567",
                                    "relative": {"relationship": "S/O", "name": "Example Father"}})
        self.assertEqual(front["details"][1]["value"], "Example Father")
        back, subject = licence.project({"vehicleClasses": ["Non-Transport"],
            "licenceValidity": [{"date": "2030/05/20"}, {"date": "unreadable"}, {"date": "2031-02-30"}],
            "relative": {"name": "Unknown relationship"}})
        self.assertEqual(back["title"], "Driving Licence")
        self.assertEqual(back["details"], [])
        self.assertEqual(back["licenceValidity"], [{"date": "2030-05-20"}])
        self.assertNotIn("address", back)
        self.assertIsNone(subject["dateOfBirth"])

    def test_relative_value_contains_only_the_printed_name(self):
        for caption in ("Son/Daughter/Wife of:", "Daughter of ", "Wife of:", "S / O:", "Mother of:", "Mother's Name:"):
            with self.subTest(caption=caption):
                extracted, _ = licence.project({"relative": {"name": f"{caption} Example Relative"}})
                self.assertEqual([row["value"] for row in extracted["details"]], ["Example Relative"])
                self.assertEqual(extracted["details"][0]["label"], caption.rstrip(": "))
        extracted, _ = licence.project({"relative": {"relationship": "W/O", "name": "Wife of:"}})
        self.assertEqual(extracted["details"], [])

    def test_saved_record_projects_relationship_caption_without_mutation(self):
        saved = {"documentType": licence.TYPE, "details": [
            {"label": "Father's / Spouse name", "fieldKey": licence.RELATIVE_KEY,
             "value": "Son/Daughter/Wife of: Example Relative"},
        ]}
        shown = licence.normalize_relative(saved)
        self.assertEqual(shown["details"][0], {"label": "Son/Daughter/Wife of", "fieldKey": licence.RELATIVE_KEY,
                                               "value": "Example Relative"})
        self.assertEqual(licence.normalize_relative(shown), shown)
        self.assertTrue(saved["details"][0]["value"].startswith("Son/"))

    def test_printed_caption_keeps_its_own_separators(self):
        for caption in ("Son / Daughter / Wife of", "Son/Daughter/Wife of", "Mother of", "S/O"):
            with self.subTest(caption=caption):
                result, _ = licence.project({"relative": {"relationship": caption, "name": "Example Relative"}})
                self.assertEqual(result["details"][0]["label"], caption)
                self.assertEqual(result["details"][0]["value"], "Example Relative")

    def test_confirmed_specialist_receives_full_pdf_or_image(self):
        tree = ast.parse((SOURCE / "lambda_function.py").read_text(encoding="utf-8"))
        fn = next(node for node in tree.body if getattr(node, "name", "") == "extract")
        module = ast.Module(body=[fn], type_ignores=[])
        from types import SimpleNamespace
        read = Mock()
        scope = dict(FORMATS={"application/pdf": ("pdf",), "image/png": ("png",)},
                     read_extraction=read, bedrock_field_retry=None, PROMPT="general",
                     pilot_enabled=False, model="test", ExtractionRequest=Mock(),
                     extract_document=Mock(return_value=SimpleNamespace(
                         require_payload=lambda: {"documentType": "Driving Licence", "address": "Exclude"})),
                     bedrock=None, safe_text=lambda value: value, recover_category_only_extraction=lambda value, _: value,
                     identity_type=lambda value: value, aadhaar_extraction=SimpleNamespace(TYPE="Aadhaar Card", CLASSIFY="classify"),
                     driving_licence_extraction=licence)
        exec(compile(module, "scanner", "exec"), scope)
        for mime in scope["FORMATS"]:
            for confirmed in (True, False):
                read.side_effect = [{"confirmedAadhaar": False}, {"confirmedLicence": confirmed, "holderName": "Example"}]
                extracted, _, filing = scope["extract"](b"entire upload", mime)
                self.assertEqual(extracted["documentType"], "Driving Licence" if confirmed else "Unknown Document")
                media = next(iter(read.call_args.args[1].values()))
                self.assertEqual(media["source"]["bytes"], b"entire upload")
                self.assertNotIn("candidateSnapshot", filing)
