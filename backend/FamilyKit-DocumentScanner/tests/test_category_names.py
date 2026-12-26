import pathlib
import sys
import unittest

SOURCE = pathlib.Path(__file__).resolve().parents[1] / "src"
sys.path.insert(0, str(SOURCE))

import category_names  # noqa: E402


class CategoryNamesTests(unittest.TestCase):
    def test_earlier_folder_names_read_as_current_names(self):
        self.assertEqual(category_names.canonical_category("Bills & Warranties"), "Invoice & Warranties")
        self.assertEqual(category_names.canonical_category("Education & Career"), "Education & Work")
        self.assertEqual(category_names.canonical_category("Property & Home"), "Property")
        self.assertEqual(category_names.canonical_category("Health & Records"), "Medical Records")
        self.assertEqual(category_names.canonical_category("Legal & Family"), "Legal")
        self.assertEqual(category_names.canonical_category("Finance & Tax"), "Money")

    def test_current_and_other_values_pass_through(self):
        for value in ("Invoice & Warranties", "Identity & Personal", "Vehicles", "Family", "Other Documents", "", None):
            self.assertEqual(category_names.canonical_category(value), value)

    def test_earlier_names_appear_only_in_the_lookup(self):
        for path in SOURCE.glob("*.py"):
            if path.name == "category_names.py":
                continue
            text = path.read_text(encoding="utf-8")
            for earlier in ("Bills & Warranties", "Education & Career", "Property & Home", "Health & Records", "Legal & Family"):
                self.assertNotIn(earlier, text, f"{earlier} in {path.name}")


if __name__ == "__main__":
    unittest.main()
