import sys
from pathlib import Path
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
import bank_details_extraction as bank
import document_duplicates


class BankDetailsTests(unittest.TestCase):
    def test_bank_list_groups_only_verified_matches_without_exposing_account_numbers(self):
        groups = {}

        def summary(doc, member="self", name="Mock Bank", number="000012345678"):
            extracted = bank.project({"bankName": name, "account number": number, "holders": "Test Holder",
                                      "accountType": "Savings", "branch": "Private branch"})
            extracted["documentKind"] = "Bank Statement"
            return bank.list_summary({"memberId": member, "documentId": doc, "extracted": extracted}, groups)

        self.assertEqual(summary("first"), {"bankName": "Mock Bank", "accountType": "Savings",
            "holders": "Test Holder", "suffix": "5678", "documentKind": "Bank Statement", "groupId": "first"})
        self.assertEqual(summary("second", name="MOCK BANK")["groupId"], "first")
        self.assertEqual(summary("different", number="999912345678")["groupId"], "different")
        self.assertEqual(summary("another", name="Another Bank")["groupId"], "another")
        self.assertEqual(summary("family", member="sibling")["groupId"], "family")
        self.assertNotIn("groupId", summary("missing", name=None))
        self.assertNotIn("groupId", summary("masked", number="5678"))

    def test_owner_edits_keep_the_account_number_and_validate_codes(self):
        saved = bank.project({"bankName": "Fixture Bank", "holders": "First Holder", "account number": "000012345678",
                              "ifsc": "TEST0000001", "branch": "Old Branch", "accountType": "Savings"},
                             {"holders": "Customer(s)"})
        saved["documentKind"] = "Bank Statement"
        edited = bank.edit_saved(saved, {"branch": "  New   Branch ", "ifsc": "sbin0001234", "accountType": "",
                                         "ownership": "joint"})
        values = {row["fieldKey"]: row["value"] for row in edited["details"]}
        self.assertEqual(values["branch"], "New Branch")
        self.assertEqual(values["ifsc"], "SBIN0001234")
        self.assertEqual(values["ownership"], "Joint")
        self.assertNotIn("accountType", values)
        self.assertEqual(bank.account_number(edited), "000012345678")
        self.assertEqual(edited["details"][0]["label"], "Customer(s)")
        self.assertEqual(edited["documentKind"], "Bank Statement")
        for updates in ({"ifsc": "SBIN123"}, {"micr": "12ab"}, {"ownership": "Shared"}, {"account number": "1"},
                        {}, {"branch": 5}, {"bankName": ""}):
            with self.assertRaises(ValueError):
                bank.edit_saved({"details": [{"fieldKey": "bankName", "label": "Bank name", "value": "Fixture Bank"}]},
                                updates)

    def test_approved_fields_and_masking(self):
        extracted = bank.project({"bankName": "Fixture Bank", "holders": "First Holder, Second Holder",
            "account number": "000012345678", "ifsc": "TEST0000001", "branch": "Fixture Branch",
            "micr": "000000001", "accountType": "Current", "ownership": "Joint",
            "bankAddress": "Fixture Address", "balance": "Excluded"},
            {"holders": "Customer(s)", "account number": "A/C No.", "bankAddress": "Branch location"})
        self.assertEqual([row["fieldKey"] for row in extracted["details"]], [key for key, _ in bank.FIELDS])
        self.assertEqual(bank.account_number(extracted), "000012345678")
        self.assertEqual(bank.for_review(extracted)["details"][2]["value"], "5678")
        self.assertEqual(bank.for_review(extracted)["details"][2]["label"], "A/C No.")
        self.assertEqual(extracted["details"][7]["label"], "Branch location")
        self.assertEqual(bank.project_saved(extracted), extracted)
        self.assertNotIn("Excluded", str(extracted))

    def test_partial_cheque_and_no_name_based_duplicates(self):
        details = bank.project({"holders": "Fixture Holder", "bankName": "Fixture Bank", "ifsc": "TEST0000001"})
        self.assertEqual(len(details["details"]), 3)
        self.assertIsNone(document_duplicates.match({"extracted": details}, {"extracted": details}, across_profiles=True))
        with_number = bank.project({"bankName": "Fixture Bank", "account number": "000012345678"})
        same = {"extracted": with_number}
        different_bank = {"extracted": bank.project({"bankName": "Other Bank", "account number": "000012345678"})}
        self.assertEqual(document_duplicates.match(same, same, across_profiles=True), "identity")
        self.assertIsNone(document_duplicates.match(same, different_bank, across_profiles=True))

    def test_does_not_infer_ownership_from_two_printed_names(self):
        details = bank.project({"holders": "First Holder, Second Holder"})
        self.assertEqual([row["fieldKey"] for row in details["details"]], ["holders"])
        for document in ("Bank Passbook", "Bank Statement", "Cancelled Cheque"):
            self.assertTrue(bank.is_bank_details(document))
        self.assertFalse(bank.is_bank_details("Payment Receipt"))
