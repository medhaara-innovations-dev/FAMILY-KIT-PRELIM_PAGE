import ast
import json
from pathlib import Path
import re
import sys
import unicodedata
import unittest
from unittest.mock import Mock

SOURCE = Path(__file__).resolve().parents[1] / "src"
sys.path.insert(0, str(SOURCE))
import document_recognition as recognition
import dynamic_fields
import extraction_pilot
import extraction_trace
from extraction_provider import ExtractionRequest, extract_bedrock


class RecognitionTests(unittest.TestCase):
    def test_academic_fields_use_printed_captions_and_reject_government_ids(self):
        payload = {"category": "Education & Career", "details": [
            {"label": "Examination seat reference", "fieldKey": "education.exam_candidate_id", "value": "QA-17482"},
            {"label": "Presented as child of", "fieldKey": "person.father_name", "value": "Fixture Parent"},
            {"label": "Additional reference", "fieldKey": "education.exam_candidate_id", "value": "123456789012"},
        ]}
        rows, _ = recognition.review_fields(payload, 1, education=True)
        self.assertEqual([(row["label"], row["value"]) for row in rows],
                         [("Examination seat reference", "QA-17482"),
                          ("Presented as child of", "Fixture Parent")])
        self.assertEqual(len(dynamic_fields.candidate_snapshot(payload, 1)["fields"]), 2)
        rows, _ = recognition.review_fields(payload, 1)
        self.assertFalse(any(row["value"] == "QA-17482" for row in rows))

    def test_review_promotes_subject_and_keeps_the_observed_caption(self):
        payload = {"subject": {"name": "Fixture Learner"}, "details": [
            {"label": "Degree", "value": "Fixture award"},
            {"label": "Certified in respect of", "value": "Fixture Learner"},
        ]}
        rows, _ = recognition.review_fields(payload, 1)
        self.assertEqual(rows[0], {"label": "Certified in respect of", "value": "Fixture Learner",
                                   "fieldKey": "person.name"})
        payload["details"].pop()
        rows, _ = recognition.review_fields(payload, 1)
        self.assertEqual(rows[0]["value"], "Fixture Learner")
        self.assertEqual(rows[0]["fieldKey"], "person.name")

    def test_known_types_keep_registered_status(self):
        for name in ("PAN Card", "Aadhaar Card", "SSC Certificate", "Driving Licence",
                     "Education Certificate", "Health Insurance Policy"):
            with self.subTest(name=name):
                metadata = recognition.classify({"documentType": name}, name, "Other Documents", 1)
                self.assertEqual(metadata["status"], "registered")
                self.assertEqual(metadata["registeredType"], name)
        pan = recognition.classify({"documentType": "PAN Card"}, "PAN Card", "Identity & Personal", 1)
        self.assertIn("pan_number", pan["configuredVerificationFields"])

    def test_novel_needs_page_evidence_and_keeps_original_title(self):
        for name in ("Municipal Commissioning Certificate", "Employment Continuity Certificate",
                     "Regional Apprenticeship Award", "Escrow Release Memorandum"):
            with self.subTest(name=name):
                payload = {"documentType": name, "recognition": {
                    "printedTitle": name, "type": name, "subtype": "Final", "category": "Local records",
                    "evidence": {"page": 2, "excerpt": f"Issued as a {name}"},
                }}
                result = recognition.classify(payload, None, "Other Documents", 2)
                self.assertEqual((result["status"], result["certainty"]), ("novel", "supported"))
                self.assertEqual(result["proposed"]["printedTitle"], name)
                self.assertEqual(result["proposed"]["category"], "Local records")
                self.assertEqual(result["proposed"]["subtype"], "Final")
                self.assertEqual(recognition.classify(payload, None, "Other Documents", 1)["status"], "uncertain")
        self.assertEqual(recognition.classify({"documentType": "Document"}, None, "Other Documents", 1)["status"],
                         "unknown")

    def test_review_prioritizes_useful_facts_and_filters_unknown_identifier_formats(self):
        fixture = {"details": [
            {"label": "Printing method", "value": "Offset"},
            {"label": "Issuing authority", "value": "Example Council", "page": 1},
            {"label": "Date issued", "value": "2026-12-03"},
            {"label": "Reference", "value": "ABCD"},
            {"label": "Value", "value": "A B C D E 1 2 3 4 F"},
            {"label": "Tag", "value": "1048 1234 5678"},
            {"label": "Descriptor", "value": "Short entry", "fieldKey": "bank.account_reference"},
            {"label": "Other", "value": "Confirm privately", "sensitivity": "uncertain"},
        ]}
        review, extra = recognition.review_fields(fixture, 1)
        self.assertEqual([row["label"] for row in review], ["Issuing authority", "Date issued"])
        self.assertEqual([row["label"] for row in extra], ["Printing method"])
        self.assertEqual(recognition.review_fields({"details": fixture["details"][1:2]}, 1)[0], review[:1])

    def test_roles_and_original_captions_survive_normalization(self):
        details = [
            {"label": "Candidate Name", "role": "candidate", "value": "Example One"},
            {"label": "Student Name", "role": "student", "value": "Example Two"},
            *({"label": "Name", "role": role, "value": "Example Person"}
              for role in ("policyholder", "insured person", "applicant", "nominee")),
            {"label": "University Name", "value": "Example University"},
            {"label": "Awarding University", "value": "Example University"},
            {"label": "College", "value": "Example College"},
        ]
        fields = dynamic_fields.candidate_snapshot({"details": details}, 1, "run")["fields"]
        self.assertEqual(len({row["fieldId"] for row in fields}), len(details))
        self.assertEqual([row["personRole"] for row in fields[:6]], [row["role"] for row in details[:6]])
        self.assertEqual([row["semanticKey"] for row in fields[:6]], ["person.name"] * 6)
        self.assertEqual([row["semanticKey"] for row in fields[6:]], ["education.university", "education.university", None])
        self.assertEqual([row["originalLabel"] for row in fields], [row["label"] for row in details])

    def test_novel_education_worker_keeps_title_and_uses_existing_editable_rows(self):
        payload = {
            "typeKey": "Education Certificate", "documentType": "Regional Apprenticeship Award",
            "category": "Education & Career",
            "recognition": {"printedTitle": "Regional Apprenticeship Award", "type": "Regional Apprenticeship Award",
                            "evidence": {"page": 1, "excerpt": "Regional Apprenticeship Award"}},
            "details": [{"label": "Award date", "value": "2026-12-03"},
                        {"label": "Workshop process", "value": "Hand finishing"},
                        {"label": "Reference", "value": "PRIVATE"}],
        }
        client = Mock()
        client.converse.return_value = {"stopReason": "end_turn", "output": {"message": {
            "content": [{"text": json.dumps(payload)}]}}}
        tree = ast.parse((SOURCE / "lambda_function.py").read_text(encoding="utf-8"))
        names = {"extract", "safe_text", "named_fields"}
        scope = dict(re=re, unicodedata=unicodedata, FORMATS={"image/png": ("png",)}, PROMPT="Test",
                     pilot_enabled=True, model="test", bedrock=client,
                     ExtractionRequest=ExtractionRequest, extract_document=extract_bedrock,
                     document_recognition=recognition, dynamic_fields=dynamic_fields,
                     extraction_pilot=extraction_pilot, extraction_trace=extraction_trace,
                     document_validation=Mock(page_count=lambda *_: 1),
                     recover_category_only_extraction=lambda value, _: value, identity_type=lambda _: None,
                     DOCUMENT_TYPES={"Education Certificate": ("Education & Career", ("Student name",))},
                     DOCUMENT_CATEGORIES={"Education & Career"}, filing_people=lambda _: [],
                     now=lambda: "now", bedrock_field_retry=Mock(), read_extraction=lambda *_: {},
                     DETAIL_ALIASES={}, IDENTITY_TYPE_NAMES={}, detail_label_key=dynamic_fields.key)
        nodes = [node for node in tree.body if getattr(node, "name", None) in names]
        exec(compile(ast.Module(body=nodes, type_ignores=[]), "scanner", "exec"), scope)
        result, _, filing = scope["extract"](b"test", "image/png", {"runId": "test"})
        self.assertEqual(result["title"], "Regional Apprenticeship Award")
        self.assertEqual(result["details"], [{"label": "Award date", "value": "2026-12-03"}])
        self.assertEqual(filing["additionalFields"][0]["label"], "Workshop process")
        self.assertEqual(filing["classification"]["status"], "novel")
        self.assertEqual(filing["classification"]["fieldOutcome"], "complete")
        self.assertTrue(filing["unknownExtractionType"])
        client.converse.assert_called_once()
