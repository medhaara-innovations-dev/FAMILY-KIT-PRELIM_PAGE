"""One patient's hospital papers uploaded together are kept as one Medical Records document with a page index."""
import ast
from decimal import Decimal
from io import BytesIO
import json
import logging
from pathlib import Path
import sys
import unittest

from pypdf import PdfReader, PdfWriter

SOURCE = Path(__file__).resolve().parents[1] / "src"
sys.path.insert(0, str(SOURCE))
import medical_bundles as bundles
from extraction_provider import ExtractionError


def pdf(count):
    writer = PdfWriter()
    for index in range(count):
        writer.add_blank_page(width=200 + index, height=300)
    buffer = BytesIO()
    writer.write(buffer)
    return buffer.getvalue()


def page(kind, name=None, facility=None, date=None):
    return {"kind": kind, "patientName": name, "facility": facility, "date": date}


def lambda_functions(*names, **namespace):
    tree = ast.parse((SOURCE / "lambda_function.py").read_text(encoding="utf-8"))
    functions = [node for node in tree.body if getattr(node, "name", "") in names]
    namespace.setdefault("json", json)
    exec(compile(ast.Module(body=functions, type_ignores=[]), str(SOURCE), "exec"), namespace)
    return namespace


class SamePersonTests(unittest.TestCase):
    def test_same_patient_printed_differently(self):
        for first, second in (("Krishna Mohan Noti", "KRISHNA MOHAN NOTI"), ("Mr. Krishna Mohan Noti", "Noti Krishna Mohan"),
                              ("K. Mohan Noti", "Krishna Mohan Noti"), ("KRISHNAMOHAN NOTI", "Krishna Mohan Noti"),
                              ("Varalakshmi", "Smt. Varalakshmi Neelam")):
            with self.subTest(first=first, second=second):
                self.assertIs(bundles.same_person(first, second), True)

    def test_different_patients(self):
        for first, second in (("Ravi Kumar", "Sunil Kumar"), ("Krishna Mohan Noti", "Varalakshmi Neelam"),
                              ("K. Mohan", "S. Mohan")):
            with self.subTest(first=first, second=second):
                self.assertIs(bundles.same_person(first, second), False)

    def test_no_name_is_unknown(self):
        self.assertIsNone(bundles.same_person(None, "Krishna"))
        self.assertIsNone(bundles.same_person("Mr.", "Krishna"))


class BundleTests(unittest.TestCase):
    def test_hospital_stay_is_indexed_by_kind(self):
        pages = [page("Blank"), page("Discharge Summary", "KRISHNA MOHAN NOTI", "City Hospital", "15/03/2025"),
                 page("Discharge Summary"), page("Lab Report", "Mr. Krishna Mohan Noti", "City Labs", "12/03/2025"),
                 page("Lab Report", None, None, "13/03/2025"), page("Blank"), page("Prescription", "K. Mohan Noti", "City Hospital"),
                 page("Hospital Bill", "Krishna Mohan Noti", "City Hospital", "15/03/2025")]
        validation, plan = bundles.bundle(pages)
        self.assertEqual(validation, {"verdict": "single_document", "pageCount": 8, "medicalBundle": True, "medicalSections": [
            {"kind": "Discharge Summary", "from": 1, "to": 3, "date": "15/03/2025"},
            {"kind": "Lab Report", "from": 4, "to": 6, "date": "12/03/2025"},
            {"kind": "Prescription", "from": 7, "to": 7},
            {"kind": "Hospital Bill", "from": 8, "to": 8, "date": "15/03/2025"},
        ]})
        self.assertEqual(plan, {"kind": "Discharge Summary", "pages": [2, 3], "patient": "Mr. Krishna Mohan Noti",
                                "facility": "City Hospital"})

    def test_without_discharge_the_largest_kind_is_read(self):
        pages = [page("Prescription", "Krishna"), page("Lab Report", "Krishna"), page("Lab Report"), page("Scan Report")]
        _, plan = bundles.bundle(pages)
        self.assertEqual((plan["kind"], plan["pages"]), ("Lab Report", [2, 3]))
        _, plan = bundles.bundle([page("Scan Report", "Krishna"), page("Prescription")])
        self.assertEqual((plan["kind"], plan["pages"]), ("Medical Report", [1]))

    def test_different_patients_stay_blocked(self):
        result = bundles.bundle([page("Lab Report", "Krishna Mohan Noti"), page("Lab Report", "Varalakshmi Neelam")])
        self.assertEqual(result, ({"verdict": "different_people", "pageCount": 2}, None))

    def test_not_a_bundle(self):
        for pages in ([page("Lab Report", "Krishna"), page("Not medical", "Krishna")],
                      [page("Hospital Bill", "Krishna"), page("Blank")],
                      [page("Lab Report"), page("Prescription")]):
            with self.subTest(pages=pages):
                self.assertIsNone(bundles.bundle(pages))

    def test_fallback_keeps_patient_and_hospital(self):
        extracted, filing = bundles.fallback({"kind": "Discharge Summary", "pages": [1], "patient": "Krishna", "facility": "City Hospital"})
        self.assertEqual(extracted["details"], [{"fieldKey": "patientName", "label": "Patient name", "value": "Krishna"},
                                                {"fieldKey": "facility", "label": "Hospital", "value": "City Hospital"}])
        self.assertEqual((filing["category"], filing["subcategory"], filing["subject"]["name"]),
                         ("Medical Records", "Discharge Summary", "Krishna"))


class ReadPagesTests(unittest.TestCase):
    def test_reads_in_batches_of_twelve_in_order(self):
        calls = []

        def read_batch(data, prompt):
            count = len(PdfReader(BytesIO(data)).pages)
            first = int(PdfReader(BytesIO(data)).pages[0].mediabox.width) - 200
            calls.append((first, count))
            return {"pages": [{"page": n + 1, "kind": "Lab Report", "patientName": f"P{first + n}"} for n in range(count)],
                    "verifiedPages": count}

        pages = bundles.read_pages(pdf(30), 30, read_batch)
        self.assertEqual(sorted(calls), [(0, 12), (12, 12), (24, 6)])
        self.assertEqual([row["patientName"] for row in pages], [f"P{n}" for n in range(30)])

    def test_unreadable_batch_or_size_is_not_a_bundle(self):
        attempts = []

        def failing(data, prompt):
            attempts.append(1)
            raise ExtractionError("provider_failure")

        self.assertIsNone(bundles.read_pages(pdf(3), 3, failing))
        self.assertEqual(len(attempts), 2)
        wrong_count = lambda data, prompt: {"pages": [{"kind": "Lab Report"}]}
        self.assertIsNone(bundles.read_pages(pdf(3), 3, wrong_count))
        unknown_kind = lambda data, prompt: {"pages": [{"kind": "Invoice"}] * 3}
        self.assertIsNone(bundles.read_pages(pdf(3), 3, unknown_kind))
        self.assertIsNone(bundles.read_pages(pdf(1), 1, wrong_count))
        self.assertIsNone(bundles.read_pages(b"", 41, wrong_count))

    def test_pdf_pages_keeps_requested_pages(self):
        reader = PdfReader(BytesIO(bundles.pdf_pages(pdf(5), [2, 4])))
        self.assertEqual([int(p.mediabox.width) for p in reader.pages], [201, 203])


class ScannerHookTests(unittest.TestCase):
    def scanner(self, pages, extract):
        class Blocked(Exception):
            pass

        def read_extraction(client, media, prompt, max_tokens, purpose):
            count = len(PdfReader(BytesIO(media["document"]["source"]["bytes"])).pages)
            self.read.append((purpose, count))
            if purpose == "medical_bundle_pages":
                return {"pages": pages, "verifiedPages": count}
            raise AssertionError(purpose)

        self.read = []
        return lambda_functions("medical_bundle", medical_bundles=bundles, read_extraction=read_extraction,
                                extract_category_document=extract, bedrock_field_retry=None, UploadValidationBlocked=Blocked,
                                ExtractionError=ExtractionError, logger=logging.getLogger("test"))

    def test_bundle_reads_its_discharge_pages(self):
        seen = []

        def extract(media, kind):
            seen.append((kind, len(PdfReader(BytesIO(media["document"]["source"]["bytes"])).pages)))
            return ({"documentType": kind, "title": kind, "details": [{"fieldKey": "patientName", "value": "Krishna"}]}, None,
                    {"category": "Medical Records", "subcategory": kind, "subject": {"name": "Krishna", "dateOfBirth": None}, "people": []})

        pages = [page("Discharge Summary", "Krishna"), page("Discharge Summary"), page("Lab Report", "Krishna")]
        validation, extracted, filing = self.scanner(pages, extract)["medical_bundle"](pdf(3), 3)
        self.assertTrue(validation["medicalBundle"])
        self.assertEqual(seen, [("Discharge Summary", 2)])
        self.assertEqual((extracted["documentType"], filing["subcategory"]), ("Discharge Summary", "Discharge Summary"))

    def test_unreadable_details_fall_back_and_different_people_stay_blocked(self):
        def blocked(media, kind):
            raise ExtractionError("provider_failure")

        validation, extracted, filing = self.scanner([page("Lab Report", "Krishna"), page("Prescription")], blocked)[
            "medical_bundle"](pdf(2), 2)
        self.assertEqual((extracted["documentType"], filing["subject"]["name"]), ("Lab Report", "Krishna"))
        result = self.scanner([page("Lab Report", "Krishna"), page("Lab Report", "Sunil")], blocked)["medical_bundle"](pdf(2), 2)
        self.assertEqual(result, ({"verdict": "different_people", "pageCount": 2}, None, None))

    def test_scan_flow_uses_the_bundle_for_blocked_pdfs_only(self):
        tree = ast.parse((SOURCE / "lambda_function.py").read_text(encoding="utf-8"))
        scan = next(node for node in tree.body if getattr(node, "name", "") == "scan")
        source = ast.unparse(scan)
        self.assertIn("validation['verdict'] in ('different_types', 'separate_documents')", source)
        self.assertIn("2 <= total <= medical_bundles.MAX_PAGES", source)
        self.assertLess(source.index("medical = medical_bundle(content, total)"), source.index("values[':validation'] = validation"))

    def test_status_serializes_medical_sections(self):
        import education_extraction
        import household_extraction
        namespace = lambda_functions("public", "response", education_extraction=education_extraction,
                                     household_extraction=household_extraction)
        item = dict.fromkeys(("documentId", "memberId", "fileName", "mime", "createdAt"), "example")
        item.update(scanStatus="READY", extracted={}, validation={
            "verdict": "single_document", "pageCount": Decimal(3), "medicalBundle": True,
            "medicalSections": [{"kind": "Lab Report", "from": Decimal(1), "to": Decimal(3), "date": "12/03/2025"}]})
        body = json.loads(namespace["response"](200, namespace["public"](item))["body"])
        self.assertEqual(body["validation"]["medicalSections"], [{"kind": "Lab Report", "from": 1, "to": 3, "date": "12/03/2025"}])
        self.assertEqual(body["validation"]["pageCount"], 3)


if __name__ == "__main__":
    unittest.main()
