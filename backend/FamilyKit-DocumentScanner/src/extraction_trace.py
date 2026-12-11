"""Bounded private extraction telemetry for one scanner job."""

from contextvars import ContextVar
import re
from uuid import uuid4

from dynamic_fields import safe_candidate

active_run = ContextVar("scanner_extraction_run", default=None)
MAX_PAGE_RANGES = 64
MAX_RETRIES = 12
MAX_TRACKED_FIELDS = 40


def record_usage(result):
    run = active_run.get()
    if run is None or result.error == "unreadable_input":
        return
    model = run.setdefault("usageByModel", {}).setdefault(
        f"{result.provider}/{result.model}",
        {"provider": result.provider, "model": result.model, "inputTokens": 0, "outputTokens": 0,
         "missingUsage": False},
    )
    for key in ("inputTokens", "outputTokens"):
        if key in result.usage:
            model[key] += result.usage[key]
        else:
            model["missingUsage"] = True


def private_value(field, value):
    if not isinstance(value, str) or not value.strip():
        return None
    if field.casefold().endswith(("date", "dateofbirth")) and re.fullmatch(
        r"(?:\d{4}|\d{4}-\d{2}-\d{2}|\d{2}[/-]\d{2}[/-]\d{4})", value
    ):
        return value
    return value[:500] if safe_candidate(field, value) else None


def observe_field(path, original, normalized, purpose=None, conflict=False):
    parent = active_run.get()
    if parent is None or not normalized:
        return
    source = parent
    expected = purpose or "classification_recovery"
    eligible = purpose is not None or parent.get("baseResultRunId") != parent["runId"]
    if eligible:
        source = next((child for child in reversed(parent.get("supportingRuns", []))
                       if child["purpose"] == expected and child.get("resultStatus") == "received"), None)
        if source is None:
            return
    fields = parent.setdefault("fieldSources", {})
    if len(fields) >= MAX_TRACKED_FIELDS and path not in fields:
        return
    field = {"runId": source["runId"], "purpose": source["purpose"], "verificationStatus": "needs_review"}
    for key, value in (("originalValue", original), ("normalizedValue", normalized)):
        if safe := private_value(path, value):
            field[key] = safe
    if conflict:
        existing = fields.get(path)
        if existing:
            existing["conflict"] = field
        else:
            field["accepted"] = False
            fields[path] = field
    else:
        fields[path] = field


def with_corrections(run, original, reviewed):
    corrections = {}
    for group in ("aadhaar", "policy", "advisorContact"):
        before, after = original.get(group) or {}, reviewed.get(group) or {}
        for key, value in after.items():
            if value != before.get(key):
                path = f"{group}.{key}"
                corrections[path] = {"verificationStatus": "user_corrected"}
                if safe := private_value(path, value):
                    corrections[path]["correctedValue"] = safe
    for index, (before, after) in enumerate(zip(original.get("details") or [], reviewed.get("details") or [])):
        if before.get("value") != after.get("value"):
            path = f"details.{index}"
            corrections[path] = {"verificationStatus": "user_corrected"}
            if safe := private_value(before.get("label") or "Field", after.get("value")):
                corrections[path]["correctedValue"] = safe
    return {**run, **({"userCorrections": corrections} if corrections else {})}


def coverage(total, processed=(), skipped=(), failed=()):
    """Represent absolute page references without treating a response as proof of coverage."""
    total = total if type(total) is int and total > 0 else None
    if total is None:
        return {"status": "unknown", "totalPages": None}

    def pages(values):
        return {page for page in values if type(page) is int and 1 <= page <= total}

    def ranges(numbers):
        result = []
        for page in sorted(numbers):
            if result and result[-1][1] == page - 1:
                result[-1][1] = page
            else:
                result.append([page, page])
                if len(result) > MAX_PAGE_RANGES:
                    return None
        return result

    skipped = pages(skipped)
    failed = pages(failed) - skipped
    processed = pages(processed) - skipped - failed
    requested = set(range(1, total + 1)) - skipped
    unknown = requested - processed - failed
    status = ("partial" if failed or (processed and unknown) else "unknown" if unknown
              else "skipped" if skipped else "complete")
    return {"status": status, "totalPages": total, "requested": ranges(requested),
            "processed": ranges(processed), "skipped": ranges(skipped), "failed": ranges(failed),
            "unknown": ranges(unknown), "processedCount": len(processed), "skippedCount": len(skipped),
            "failedCount": len(failed), "unknownCount": len(unknown)}


def record_result(run, result):
    run.update(provider=result.provider, model=result.model, usage=result.usage,
               stopReason=result.stop_reason, resultStatus="failed" if result.error else "received")
    run["coverage"] = coverage(run.get("totalPages"), result.processed_pages)
    if result.error:
        run["error"] = result.error


def supporting_call(request, invoke, now, purpose):
    parent = active_run.get()
    if parent is None:
        return invoke(request).require_payload()
    children = parent.setdefault("supportingRuns", [])
    if len(children) >= MAX_RETRIES:
        parent["omittedRuns"] = parent.get("omittedRuns", 0) + 1
        return invoke(request).require_payload()
    preceding = next((run["runId"] for run in reversed(children)
                      if run["purpose"] != "grouping_validation"), parent["runId"])
    child = {"runId": str(uuid4()), "purpose": purpose, "scope": request.scope,
             "precedingRunId": preceding if purpose != "grouping_validation" else None,
             "totalPages": parent.get("totalPages"), "startedAt": now()}
    children.append(child)
    try:
        result = invoke(request)
        record_result(child, result)
        return result.require_payload()
    except Exception:
        child.setdefault("error", "processing_failure")
        child["resultStatus"] = "failed"
        raise
    finally:
        child["completedAt"] = now()
