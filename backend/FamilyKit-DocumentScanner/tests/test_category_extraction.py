from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import patch

from local_scanner import Storage, fixture, scanner

import category_extraction


class CategoryExtractionTests(TestCase):
    def test_service_receipt_keeps_readable_fields_and_cleans_total_caption(self):
        payload = {"confirmed": True, "fields": {
            "customerName": {"value": "Demo Customer", "printedLabel": "Name"},
            "supplierName": {"value": "Demo Service Centre"},
            "supplierPhone": {"value": "90000 00000", "printedLabel": "Cell"},
            "customerPhone": {"value": "90000 00001"},
            "receiptNumber": {"value": "KED 1234", "printedLabel": "Cash Receipt No"},
            "serialNumber": {"value": ""},
            "labourCharges": {"value": "700"},
            "partsCharges": {"value": "486, 67, 697"},
            "totalAmount": {"value": "₹1,958", "printedLabel": "Total Amount to be received (₹) (C+F+G+H+I)"},
            "supplierPAN": {"value": "ABCDE1234F"},
        }}
        result, _, filing = category_extraction.project("Service Receipt", payload)
        self.assertEqual(filing["subject"]["name"], "Demo Customer")
        self.assertEqual(filing["category"], "Invoice & Warranties")
        self.assertEqual([row["fieldKey"] for row in result["details"]], [
            "customerName", "supplierName", "supplierPhone", "receiptNumber", "labourCharges", "partsCharges", "totalAmount",
        ])
        self.assertEqual(result["details"][2], {
            "fieldKey": "supplierPhone", "label": "Cell", "value": "90000 00000",
        })
        self.assertEqual(result["details"][-1], {
            "fieldKey": "totalAmount", "label": "Total Amount to be received (₹)", "value": "₹1,958",
        })
        for other_type in ("Cash Receipt", "Purchase Invoice", "Manufacturer Warranty"):
            self.assertIsNone(category_extraction.recognized_type(other_type))

    def test_specialists_dispatch_for_both_providers(self):
        code = scanner(Storage())
        for provider in ("bedrock", "gemini"):
            for kind, (category, _, fields) in category_extraction.SCHEMAS.items():
                with self.subTest(provider=provider, kind=kind):
                    first = fields[0][0]
                    discovery = SimpleNamespace(require_payload=lambda: {"documentType": kind})
                    specialist = {"confirmed": True, "fields": {
                        first: {"value": "Demo Person", "printedLabel": "Person on Record"},
                        "unapproved": {"value": "Ignored"},
                    }}
                    def read_specialist(_client, _media, _prompt, _limit, purpose):
                        return specialist if purpose == "category_document_extraction" else {}

                    with patch.dict(code, {"extract_document": lambda *_: discovery,
                                           "read_extraction": read_specialist}), patch.object(
                        code["extraction_trace"], "record_result"
                    ):
                        result, _, filing = code["extract"](fixture("rc"), "application/pdf",
                                                            {"provider": provider, "runId": "synthetic"})
                    self.assertEqual(filing["category"], category)
                    self.assertEqual(result["documentType"], kind)
                    self.assertEqual(result["details"], [
                        {"fieldKey": first, "label": "Person on Record", "value": "Demo Person"},
                    ])

    def test_gemini_rc_uses_validated_specialist(self):
        code = scanner(Storage())
        original = code["extract_document"]
        discovery = SimpleNamespace(require_payload=lambda: {"documentType": "RC Book"})
        with patch.dict(code, {"extract_document": lambda client, request: (
            original(client, request) if request.scope == "rc_book_extraction" else discovery
        )}), patch.object(code["extraction_trace"], "record_result"):
            extracted, _, filing = code["extract"](fixture("rc"), "application/pdf", {"provider": "gemini"})
            with self.assertRaises(code["UploadValidationBlocked"]):
                code["extract"](fixture("rc-conflict"), "application/pdf", {"provider": "gemini"})
        self.assertEqual(extracted["documentType"], "RC Book")
        self.assertEqual(filing["category"], "Vehicles")

    def test_medical_results_preserve_units_and_omit_sensitive_values(self):
        payload = {"confirmed": True, "fields": {
            "patientName": {"value": "Aadhaar 2345 6789 0123"},
            "results": {"value": "Glucose 91 mg/dL (70–99)\nSodium 140 mmol/L (135–145)"},
        }}
        result, _, filing = category_extraction.project("Lab Report", payload)
        self.assertIsNone(filing["subject"]["name"])
        self.assertEqual(result["details"], [
            {"fieldKey": "results", "label": "Test results", "value": payload["fields"]["results"]["value"]},
        ])
        self.assertIsNone(category_extraction.project("Lab Report", {"confirmed": False, "fields": payload["fields"]}))
