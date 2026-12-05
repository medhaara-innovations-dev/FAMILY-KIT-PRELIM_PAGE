import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
import household_extraction as household


class HouseholdExtractionTests(unittest.TestCase):
    def test_invoice_prices_and_source_warranty(self):
        result = household.project(household.INVOICE, {
            "invoice": {"invoiceNumber": "QA-10000", "accountNumber": "Excluded"},
            "products": [{"productName": "Fixture TV", "purchasePrice": "40000", "quantity": "1",
                          "warranties": [{"type": "Manufacturer Warranty", "duration": "1 year",
                                          "components": [{"component": "Panel", "duration": "5 years"}]}]},
                         {"productName": "Fixture fridge", "purchasePrice": "28000", "imei": "Excluded"}],
        })
        self.assertEqual(result["documentType"], "Purchase Invoice")
        self.assertEqual([product["purchasePrice"] for product in result["products"]], ["40000", "28000"])
        terms = result["products"][0]["warranties"][0]
        self.assertEqual(terms["components"], [{"component": "Panel", "duration": "5 years"}])
        self.assertNotIn("expiryDate", terms)
        self.assertNotIn("Excluded", str(result))

    def test_only_explicit_warranty_dates_and_useful_invoice_data(self):
        self.assertIsNone(household.project(household.INVOICE, {"invoice": {"invoiceNumber": "QA-10000"}}))
        result = household.project(household.EXTENDED, {"products": [{"productName": "Fixture TV",
            "warranties": [{"duration": "2 years", "startDate": "2025-01-01"}]}]})
        self.assertNotIn("serialNumber", result["products"][0])
        self.assertNotIn("expiryDate", result["products"][0]["warranties"][0])

    def test_device_matching(self):
        tv = {"serialNumber": "QA-10000", "brand": "Fixture", "productName": "TV", "modelNumber": "QA-55"}
        self.assertEqual(household.match({"serialNumber": "qa10000"}, tv), "serial")
        self.assertEqual(household.match({"modelNumber": "QA55"}, tv), "model")
        self.assertEqual(household.match({"brand": "Fixture", "productName": "TV"}, tv), "product")
        self.assertIsNone(household.match({"productName": "TV"}, tv))
        self.assertIsNone(household.match({**tv, "serialNumber": "QA-20000"}, tv))
        self.assertTrue(household.identity_conflict({"serialNumber": "QA-20000"}, tv))
