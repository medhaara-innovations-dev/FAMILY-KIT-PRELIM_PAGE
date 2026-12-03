"""Private field semantics shared independently of model invocation."""

from datetime import date
import re

SCHEMA_VERSION = "2"
SEMANTICS = {
    "person.name": {"name", "candidate name", "student name", "applicant name",
                    "policyholder name", "insured person name", "nominee name"},
    "person.birth_date": {"date of birth", "birth date"},
    "person.father_name": {"father name", "father s name"},
    "person.mother_name": {"mother name", "mother s name"},
    "person.gender": {"gender"},
    "issuer.organization": {"issuing organization", "issuing authority", "issuer"},
    "education.university": {"university", "university name", "awarding university"},
    "education.degree": {"degree", "degree awarded"},
}


def observation_status(value, requested=False, applicable=None, failed=False, verified=False):
    if isinstance(value, str) and value.strip():
        return "found" if verified else "unverified"
    if applicable is False:
        return "not_applicable"
    if not requested:
        return "not_extracted"
    return "extraction_failed" if failed else "not_found"


def field_metadata(field_id, row, pages, run_id, scope, normalize_key):
    """Keep source claims as unverified evidence scoped to one observation."""
    label = row.get("printedLabel")
    normalized = normalize_key(row.get("fieldKey") or row.get("key") or label or "")
    semantic = next((
        concept for concept, terms in SEMANTICS.items()
        if (scope == "person") == concept.startswith("person.")
        and (normalized in terms or normalized == normalize_key(concept))
    ), None)
    metadata = {
        "fieldId": field_id,
        "originalLabel": label,
        "semanticKey": semantic,
        "scope": scope,
        "sourcePages": pages,
        "verificationStatus": "needs_review",
        "observationStatus": observation_status(row["originalValue"]),
    }
    value = row["originalValue"]
    if semantic == "person.birth_date" and re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
        try:
            metadata["normalizedValue"] = date.fromisoformat(value).isoformat()
        except ValueError:
            pass
    confidence = row.get("confidence")
    if type(confidence) in (int, float) and 0 <= confidence <= 1:
        metadata["confidence"] = str(confidence)
    if pages:
        metadata["evidence"] = [
            {"type": "model_reported_page", "page": page, "fieldId": field_id, "runId": run_id}
            for page in pages
        ]
    return metadata
