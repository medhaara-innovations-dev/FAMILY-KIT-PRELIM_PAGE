import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
import household_extraction as household


class HouseholdExtractionTests(unittest.TestCase):
    def test_invoice_title_uses_buyer_and_short_product_description(self):
        full_name = "Example 1.5 Ton 3 Star Wi-Fi Smart Inverter Split AC (White)"
        payload = {
            "invoice": {"buyerName": "Sample Buyer"},
            "productTitle": "Example 1.5 Ton AC",
            "products": [{"productName": full_name}],
        }
        projected = household.project(household.INVOICE, payload)
        self.assertEqual(projected["title"], "Sample Buyer / Example 1.5 Ton AC Invoice")
        self.assertEqual(projected["products"][0]["productName"], full_name)
        self.assertEqual(projected["products"][0]["productSummary"], "Example 1.5 Ton AC")
        self.assertEqual(household.project(household.INVOICE, projected), projected)
        payload["products"].append({"productName": "Example TV"})
        self.assertEqual(household.project(household.INVOICE, payload)["title"],
                         "Sample Buyer / Purchase Invoice")

    def test_replacement_keeps_existing_device_link(self):
        product = {"productName": "Fixture TV", "serialNumber": "TV001"}
        link = {"assetId": "tv", "productIndex": "0"}
        target = {"extracted": {"documentType": household.INVOICE, "products": [product]}, "householdLinks": [link]}
        other = {"productName": "Fixture Fridge", "serialNumber": "FR002"}
        self.assertEqual(household.replacement_links(target, [other, product]),
                         [{"assetId": "tv", "productIndex": "1"}])
        self.assertIsNone(household.replacement_links(target, [other]))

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

    def test_warranty_keeps_printed_purchase_and_dealer_fields(self):
        result = household.project(household.MANUFACTURER, {"products": [{
            "productName": "Fixture Laptop", "purchaseDate": "15-Jan-2025",
            "purchasePrice": "Rs. 40,000",
            "dealerName": "Fixture Computers", "dealerAddress": "24 Fixture Market, Fixture City",
            "warranties": [{"provider": "Fixture Manufacturer", "duration": "1 year"}],
        }]})
        product = result["products"][0]
        self.assertEqual(product["purchaseDate"], "2025-01-15")
        self.assertEqual(product["purchasePrice"], "Rs. 40,000")
        self.assertEqual(product["dealerName"], "Fixture Computers")
        self.assertEqual(product["dealerAddress"], "24 Fixture Market, Fixture City")
        self.assertEqual(product["warranties"][0]["provider"], "Fixture Manufacturer")
        self.assertNotIn("startDate", product["warranties"][0])

    def test_device_matching(self):
        tv = {"serialNumber": "QA-10000", "brand": "Fixture", "productName": "TV", "modelNumber": "QA-55"}
        self.assertEqual(household.match({"serialNumber": "qa10000"}, tv), "serial")
        self.assertEqual(household.match({"modelNumber": "QA55"}, tv), "model")
        self.assertEqual(household.match({"brand": "Fixture", "productName": "TV"}, tv), "product")
        self.assertIsNone(household.match({"productName": "TV"}, tv))
        self.assertIsNone(household.match({**tv, "serialNumber": "QA-20000"}, tv))
        self.assertTrue(household.identity_conflict({"serialNumber": "QA-20000"}, tv))

    def test_service_links_use_only_reviewed_device_identity(self):
        receipt = {"documentType": household.SERVICE, "details": [
            {"fieldKey": "modelNumber", "value": "QA-55"},
            {"fieldKey": "serialNumber", "value": "TV001"},
            {"fieldKey": "totalAmount", "value": "0"},
            {"fieldKey": "complaintNumber", "value": "JOB001"},
        ]}
        self.assertEqual(household.link_products(receipt), [{"modelNumber": "QA-55", "serialNumber": "TV001"}])
        self.assertEqual(household.link_products({"documentType": household.SERVICE}), [{}])

    def test_invoice_headings_are_not_values_and_totals_stay_separate(self):
        result = household.project(household.INVOICE, {
            "invoice": {"invoiceNumber": "Invoice Number", "purchaseDate": "Invoice Date",
                        "invoiceTotal": "3500", "sellerName": "Fixture Store"},
            "products": [{"productName": "Fixture TV", "quantity": "Qty", "purchasePrice": "Total Amount",
                          "finalPayable": "Total Amount", "lineTotal": "2500"}],
        })
        self.assertEqual(result["invoice"], {"sellerName": "Fixture Store", "invoiceTotal": "3500"})
        self.assertEqual(result["products"], [{"productName": "Fixture TV", "lineTotal": "2500"}])
