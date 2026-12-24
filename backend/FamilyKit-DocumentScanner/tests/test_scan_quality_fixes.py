"""Regression tests for problems found by live extraction testing (cheque, licence, blank pages, advisor)."""
from io import BytesIO
from pathlib import Path
import sys
import unittest

from pypdf import PdfReader, PdfWriter
from pypdf.annotations import FreeText

SOURCE = Path(__file__).resolve().parents[1] / "src"
sys.path.insert(0, str(SOURCE))
import bank_details_extraction as bank
import document_validation
import driving_licence_extraction as licence
import policy_details


def pdf(*pages, title=None):
    """Build a PDF where True is a page with content and False is an empty page."""
    writer = PdfWriter()
    for index, has_content in enumerate(pages):
        writer.add_blank_page(width=300, height=400)
        if has_content:
            writer.add_annotation(index, FreeText(text="Printed page", rect=(10, 10, 200, 40)))
    if title:
        writer.add_metadata({"/Title": title})
    buffer = BytesIO()
    writer.write(buffer)
    return buffer.getvalue()


class ChequeConfirmationTests(unittest.TestCase):
    FIELDS = {"bankName": "Example Bank", "holders": ["Demo Holder"], "accountNumber": "32718456021",
              "ifsc": "EXMP0001234"}

    def test_boolean_confirmation_uses_fields(self):
        self.assertEqual(bank.confirmed_fields({"confirmedBankDetails": True, "fields": self.FIELDS}), self.FIELDS)
        self.assertEqual(bank.confirmed_fields({"confirmedBankDetails": True}), {})

    def test_fields_nested_in_confirmation_are_accepted(self):
        self.assertEqual(bank.confirmed_fields({"confirmedBankDetails": self.FIELDS}), self.FIELDS)

    def test_unconfirmed_or_empty_answers_are_rejected(self):
        for payload in ({"confirmedBankDetails": False, "fields": self.FIELDS},
                        {"confirmedBankDetails": {"holders": ["Demo"]}},
                        {"confirmedBankDetails": "yes"}, {}, None):
            with self.subTest(payload=payload):
                self.assertIsNone(bank.confirmed_fields(payload))


class LicenceValidityTests(unittest.TestCase):
    def rows(self, payload):
        extracted, _ = licence.project_requested(payload)
        return {row["fieldKey"]: row["value"] for row in extracted["details"]}

    def test_non_transport_validity_and_class_codes_are_kept(self):
        rows = self.rows({"holderName": "Demo Holder", "nonTransportValidity": "01-05-2033",
                          "licenceType": {"ALL": "MCWG, LMV"}})
        self.assertEqual(rows["non transport validity date"], "2033-05-01")
        self.assertEqual(rows["licence type"], "MCWG, LMV")
        self.assertNotIn("transport validity date", rows)

    def test_both_validities_are_separate(self):
        rows = self.rows({"nonTransportValidity": "01/05/2033", "transportValidity": "01/05/2029",
                          "licenceType": {"NT": "LMV", "TR": "HGMV"}})
        self.assertEqual((rows["non transport validity date"], rows["transport validity date"]),
                         ("2033-05-01", "2029-05-01"))
        self.assertEqual(rows["licence type"], "NT (LMV); TR (HGMV)")

    def test_transport_captioned_date_is_not_used_as_non_transport(self):
        rows = self.rows({"nonTransportValidity": "01/05/2033", "labels": {"nonTransportValidity": "Validity (TR)"}})
        self.assertNotIn("non transport validity date", rows)

    def test_review_order_includes_non_transport_validity(self):
        self.assertIn("non transport validity date", licence.REVIEW_FIELD_KEYS)


class BlankPageTests(unittest.TestCase):
    def pages(self, content):
        return len(PdfReader(BytesIO(content)).pages)

    def test_trailing_blank_pages_are_removed_and_metadata_kept(self):
        trimmed = document_validation.drop_trailing_blank_pages(pdf(True, False, False, title="Kept title"))
        self.assertEqual(self.pages(trimmed), 1)
        self.assertEqual(PdfReader(BytesIO(trimmed)).metadata.title, "Kept title")

    def test_inner_blank_pages_and_content_are_untouched(self):
        original = pdf(True, False, True)
        self.assertIs(document_validation.drop_trailing_blank_pages(original), original)

    def test_one_page_always_remains(self):
        self.assertEqual(self.pages(document_validation.drop_trailing_blank_pages(pdf(False, False))), 1)

    def test_unreadable_input_is_returned_unchanged(self):
        self.assertEqual(document_validation.drop_trailing_blank_pages(b"not a pdf"), b"not a pdf")


class AdvisorMobileTests(unittest.TestCase):
    def test_only_phone_numbers_are_kept(self):
        self.assertEqual(policy_details.advisor_mobile("+91 98450 12345"), "+91 98450 12345")
        self.assertEqual(policy_details.advisor_mobile("98450-12345"), "98450-12345")
        for value in ("advisor@example.invalid", "www.example.in", "Call 1800", "12345", None):
            with self.subTest(value=value):
                self.assertIsNone(policy_details.advisor_mobile(value))


if __name__ == "__main__":
    unittest.main()
