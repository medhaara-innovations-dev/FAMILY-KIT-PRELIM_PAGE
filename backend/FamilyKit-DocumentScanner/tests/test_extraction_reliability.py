import ast
from datetime import datetime, timezone
from io import BytesIO
import json
from pathlib import Path
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import Mock
from uuid import uuid4

from botocore.exceptions import ClientError

SOURCE = Path(__file__).resolve().parents[1] / "src"
sys.path.insert(0, str(SOURCE))
import document_config
import document_recognition
import dynamic_fields
from extraction_fields import observation_status
from extraction_provider import ExtractionError, ExtractionRequest, ExtractionResult
import extraction_trace
import policy_details


class ReliabilityTests(unittest.TestCase):
    def test_retry_provenance_is_field_local_and_conflict_does_not_overwrite(self):
        run = {"runId": "base", "purpose": "initial_extraction", "baseResultRunId": "base",
               "supportingRuns": [{"runId": "retry", "purpose": "policy_contacts", "resultStatus": "received"}]}
        token = extraction_trace.active_run.set(run)
        try:
            extraction_trace.observe_field("advisorContact.name", "Example Advisor", "Example Advisor")
            extraction_trace.observe_field("policy.renewalDate", "01/02/2027", "2027-02-01", "policy_contacts")
            extraction_trace.observe_field("advisorContact.name", "Different Advisor", "Different Advisor",
                                           "policy_contacts", conflict=True)
            extraction_trace.observe_field("advisorContact.mobile", "1234567890", "1234567890", "policy_contacts")
        finally:
            extraction_trace.active_run.reset(token)
        sources = run["fieldSources"]
        self.assertEqual(sources["advisorContact.name"]["runId"], "base")
        self.assertEqual(sources["advisorContact.name"]["originalValue"], "Example Advisor")
        self.assertEqual(sources["advisorContact.name"]["conflict"]["runId"], "retry")
        self.assertEqual(sources["policy.renewalDate"]["normalizedValue"], "2027-02-01")
        self.assertEqual(sources["policy.renewalDate"]["runId"], "retry")
        self.assertNotIn("originalValue", sources["advisorContact.mobile"])

    def test_page_ranges_distinguish_unknown_partial_complete_and_skipped(self):
        self.assertEqual(extraction_trace.coverage(3)["unknown"], [[1, 3]])
        self.assertEqual(extraction_trace.coverage(3, (1, 2, 3))["status"], "complete")
        self.assertEqual(extraction_trace.coverage(3, (1, 3), skipped=(2,))["status"], "skipped")
        partial = extraction_trace.coverage(4, (1,), skipped=(4,), failed=(2,))
        self.assertEqual((partial["status"], partial["failed"], partial["unknown"]), ("partial", [[2, 2]], [[3, 3]]))
        self.assertEqual(extraction_trace.coverage(None)["status"], "unknown")

    def test_supporting_runs_preserve_success_and_failure(self):
        request = ExtractionRequest(b"fixture", "pdf", "Read", "test", 100)
        run = {"runId": "initial", "totalPages": 2}
        token = extraction_trace.active_run.set(run)
        try:
            for result, purpose in (
                (ExtractionResult("test", "target", payload={"value": "valid"}), "licence_fields"),
                (ExtractionResult("test", "target", error="truncated_response"), "ssc_fields"),
            ):
                invoke = lambda _: result
                if result.error:
                    with self.assertRaises(ExtractionError):
                        extraction_trace.supporting_call(request, invoke, lambda: "now", purpose)
                else:
                    self.assertEqual(extraction_trace.supporting_call(request, invoke, lambda: "now", purpose),
                                     {"value": "valid"})
        finally:
            extraction_trace.active_run.reset(token)
        earlier, later = run["supportingRuns"]
        self.assertEqual(earlier["resultStatus"], "received")
        self.assertEqual(later["precedingRunId"], earlier["runId"])
        self.assertEqual(later["error"], "truncated_response")
        self.assertNotIn("payload", earlier)

    def test_observation_states_and_person_evidence(self):
        self.assertEqual([
            observation_status("Example"), observation_status("Example", verified=True),
            observation_status(None, requested=True), observation_status(None),
            observation_status(None, applicable=False), observation_status(None, requested=True, failed=True),
        ], ["unverified", "found", "not_found", "not_extracted", "not_applicable", "extraction_failed"])
        payload = {"people": [{"name": "Example One", "personId": "p1", "role": "applicant"},
                              {"name": "Example Two", "personId": "p2", "role": "nominee"}],
                   "details": [{"label": "Name", "value": "Example One", "personId": "p1", "role": "applicant", "page": 1},
                               {"label": "Name", "value": "Example Two", "personId": "p2", "role": "nominee", "page": 2},
                               {"label": "Name", "value": "Unclear", "personId": "p1", "role": "nominee"}]}
        first, second, uncertain, *_ = dynamic_fields.candidate_snapshot(payload, 2, "run")["fields"]
        self.assertEqual((first["personRef"], first["sourcePages"]), ("0:p1", [1]))
        self.assertEqual((second["personRef"], second["sourcePages"]), ("0:p2", [2]))
        self.assertEqual(uncertain["personAssociation"], "needs_review")

    def test_education_review_ranks_identity_without_removing_approved_rows(self):
        rows = [{"label": "Grade", "value": "A"}, {"label": "Student name", "value": "Example"}]
        self.assertEqual(document_recognition.rank_registered(rows), list(reversed(rows)))

    def test_representative_large_archived_record_below_budget(self):
        fixture = {"details": [{"label": f"Printed fact {index}", "value": "Example detail " * 33,
                               "sourcePages": list(range(1, 17))} for index in range(96)]}
        snapshot = dynamic_fields.candidate_snapshot(fixture, 100, "example-run")
        retries = [dict(coverage=extraction_trace.coverage(100), usage={"inputTokens": 1000, "outputTokens": 512})
                   for _ in range(extraction_trace.MAX_RETRIES)]
        record = {"snapshot": {"candidateSnapshot": {"passes": [snapshot, snapshot]},
                              "extractionRun": {"supportingRuns": retries}, "objectKey": "documents/example"}}
        size = policy_details.serialized_size(record)
        self.assertGreater(size, 60_000)
        self.assertLess(size, policy_details.ITEM_BUDGET)


class PolicyCacheTests(unittest.TestCase):
    def setUp(self):
        self.item = {"documentId": "doc", "revision": "one", "objectKey": "original", "mime": "application/pdf",
                     "scanStatus": "READY", "extracted": {"documentType": "Health Insurance Policy"}}
        self.key = {"userId": "test", "documentId": "doc"}
        self.model = Mock(return_value=ExtractionResult("test", policy_details.SCOPE, payload={
            "waitingPeriods": "24 months", "exclusions": "A B C D E 1 2 3 4 F",
        }))
        scanner = ast.parse((SOURCE / "lambda_function.py").read_text(encoding="utf-8"))
        nodes = [node for node in scanner.body if getattr(node, "name", "") == "additional_policy_details"]
        self.table = Mock(side_effect=self.update)
        scope = dict(now=lambda: "now", model="test", pilot_enabled=True, policy_details=policy_details,
                     datetime=datetime, timezone=timezone, uuid4=uuid4, ClientError=ClientError,
                     document_config=document_config, extraction_trace=extraction_trace,
                     document_validation=SimpleNamespace(page_count=lambda *_: 2),
                     response=lambda status, body: (status, body), record=lambda _: self.item,
                     bucket="fixture", FORMATS={"application/pdf": ("pdf", 1024, b"%PDF-")},
                     s3=SimpleNamespace(get_object=lambda **_: {"Body": BytesIO(b"fixture")}),
                     scans=SimpleNamespace(update_item=self.table), ExtractionRequest=ExtractionRequest,
                     ExtractionError=ExtractionError, extract_document=self.model, bedrock_field_retry=Mock(),
                     logger=Mock())
        exec(compile(ast.Module(body=nodes, type_ignores=[]), "scanner", "exec"), scope)
        self.details = scope["additional_policy_details"]

    def update(self, **kwargs):
        values = kwargs["ExpressionAttributeValues"]
        if ":cache" in values:
            self.item["policyDetailsCache"] = values[":cache"]

    def test_extract_reopen_and_revision_invalidation(self):
        status, result = self.details(self.key, self.item)
        self.assertEqual(status, 200)
        self.assertEqual([row["label"] for row in result["additionalFields"]], ["Waiting periods"])
        self.assertEqual(self.details(self.key, self.item), (status, result))
        self.model.assert_called_once()
        self.item["revision"] = "two"
        self.assertEqual(self.details(self.key, self.item)[0], 200)
        self.assertEqual(self.model.call_count, 2)
        self.assertEqual(self.item["policyDetailsCache"]["identity"]["revision"], "two")

    def test_failed_model_result_is_not_cached(self):
        self.model.return_value = ExtractionResult("test", policy_details.SCOPE, error="truncated_response")
        self.assertEqual(self.details(self.key, self.item)[0], 503)
        self.assertNotIn("policyDetailsCache", self.item)
        self.assertTrue(self.table.call_args.kwargs["UpdateExpression"].startswith("REMOVE"))
        self.model.return_value = ExtractionResult("test", policy_details.SCOPE,
                                                   payload={"waitingPeriods": "12 months"})
        self.assertEqual(self.details(self.key, self.item)[0], 200)
        self.assertEqual(self.model.call_count, 2)

    def test_concurrent_request_does_not_call_model_without_lease(self):
        self.table.side_effect = ClientError({"Error": {"Code": "ConditionalCheckFailedException"}}, "UpdateItem")
        self.assertEqual(self.details(self.key, self.item), (202, {"pending": True}))
        self.model.assert_not_called()
