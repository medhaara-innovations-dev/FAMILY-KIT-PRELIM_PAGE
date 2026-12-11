"""Validate document proposals and select browser-safe generic review fields."""

import re

import document_config
from dynamic_fields import EXAM_FIELD, FATHER_FIELD, key, safe_candidate, safe_exam_candidate

PROMPT = """
For a non-policy document also return a recognition object with printedTitle,
category, type, subtype, purpose, issuer, primarySubject, and evidence
{page, excerpt}. Use null for unknown values. The excerpt must quote the text
supporting the classification. Use a specific type even when it is not listed.
Only use a registered typeKey when the document actually fits that type.
Preserve people's roles separately. Generic details may include fieldKey, page,
importance (essential, useful or supporting), and sensitivity (public, personal,
restricted or uncertain). Include the person's role when a field describes a
person. Include printed important dates in details. Use fieldKey for meaning,
not for the printed caption.
Use document-local personId values p1, p2 and so on in people; repeat a personId
on a field only if the document associates that field with that person.
Never include authentication secrets in generic details. For identifiers, follow
the explicit education exam candidate identifier exception and omit other full identifiers.
"""

GENERIC = {"document", "certificate", "unknown", "other", "other documents", "unclassified"}
RESTRICTED = re.compile(
    r"\b(?:reference|ref|credential|routing|ifsc|swift|iban|identifier|serial|registration|"
    r"aadhaar|aadhar|uid|pan|epic|passport|licence|license|account|taxpayer|ssn|"
    r"password|passcode|token|otp|cvv|secret|code|number|no|phone|mobile|email|"
    r"address|signature|qr|biometric|pin)\b", re.I,
)
COMPACT_ID = re.compile(r"\b(?=[a-z0-9]*[a-z])(?=[a-z0-9]*\d)[a-z0-9]{8,}\b", re.I)
DIGITS = re.compile(r"\d(?:[\s.\-/]*\d){6,}")
ISO_DATE = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}")


def priority(context):
    if re.search(r"\b(?:nominee|advisor|staff|witness)\b", context):
        return 0
    if re.search(r"\b(?:holder|applicant|student name|candidate name)\b", context):
        return 4
    if re.search(r"\b(?:name|issuer|authority|organization|owner|asset|date|degree|"
                 r"qualification|expiry|validity|amount|award|university)\b", context):
        return 2
    return 0


def rank_registered(rows):
    # Keep every approved editable row and the original field identities.
    return sorted(rows, key=lambda row: -priority(key(row.get("fieldKey") or row["label"])))


def text(value, limit=120):
    return value.strip()[:limit] if isinstance(value, str) and value.strip() else None


def proposal(payload):
    details = payload.get("recognition")
    return details if isinstance(details, dict) else {}


def classify(payload, registered_type, category, page_count):
    raw = proposal(payload)
    observed_type = text(raw.get("type")) or text(payload.get("documentType"))
    observed_title = text(raw.get("printedTitle")) or text(payload.get("title"))
    evidence = raw.get("evidence")
    evidence = evidence if isinstance(evidence, dict) else {}
    page, excerpt = evidence.get("page"), text(evidence.get("excerpt"), 240)
    grounded = bool(type(page) is int and 1 <= page <= page_count and excerpt and any(
        key(value) and f" {key(value)} " in f" {key(excerpt)} "
        for value in (observed_type, observed_title) if value and key(value) not in GENERIC
    ))
    specific = observed_type and key(observed_type) not in GENERIC | {key(category)}
    state = "registered" if registered_type else "novel" if specific and grounded else "uncertain" if specific else "unknown"
    observed = {name: value for name in ("category", "subtype", "purpose", "issuer", "primarySubject")
                if (value := text(raw.get(name)))}
    if "category" not in observed and (value := text(payload.get("category"))):
        observed["category"] = value
    observed.update(type=observed_type, printedTitle=observed_title)
    return {
        "status": state, "certainty": "supported" if grounded else "unverified",
        "registeredType": registered_type, "proposed": observed,
        "filingCategorySuggestion": category, "registryVersion": document_config.CONFIG_VERSION,
        "evidencePage": page if grounded else None,
        "configuredVerificationFields": list(
            document_config.DOCUMENT_CONFIG.get(registered_type, {}).get("verification", ())
        ),
    }


def browser_safe(label, value, semantic="", sensitivity=None, *, heading=False):
    if not isinstance(label, str) or not isinstance(value, str):
        return False
    if sensitivity is not None and sensitivity not in ("public", "personal"):
        return False
    context = f"{key(label)} {key(semantic) if isinstance(semantic, str) else ''}"
    # Calendar dates are useful observations and are not identifier-shaped in a date context.
    safe_value = "Calendar date" if re.search(r"\bdate\b", context) and ISO_DATE.fullmatch(value) else value
    return (safe_candidate(label, safe_value) and not RESTRICTED.search(context)
            and not DIGITS.search(safe_value) and not COMPACT_ID.search(safe_value)
            and not re.search(r"\b(?:[a-z][ -]*){5}(?:\d[ -]*){4}[a-z]\b", safe_value, re.I)
            and (heading or not RESTRICTED.search(key(safe_value))))


def review_fields(payload, page_count, *, education=False, discovery=False):
    details = payload.get("details")
    if isinstance(details, dict):
        details = [{"label": label, "value": value} for label, value in details.items()]
    additional = payload.get("additionalDetails")
    rows = (details[:24] if isinstance(details, list) else []) + (additional[:16] if isinstance(additional, list) else [])
    subject = payload.get("subject")
    primary_name = text(subject.get("name"), 500) if isinstance(subject, dict) else None
    if not browser_safe("name", primary_name):
        primary_name = None
    ranked = []
    for index, row in enumerate(rows):
        if not isinstance(row, dict):
            continue
        label, value = text(row.get("label"), 80), text(row.get("value"), 500)
        semantic = text(row.get("fieldKey") or row.get("key")) or ""
        academic_key = next((field for field in (EXAM_FIELD, FATHER_FIELD) if key(field) == key(semantic)), None)
        exam = (education and academic_key == EXAM_FIELD and row.get("sensitivity") in (None, "public", "personal")
                and safe_exam_candidate(label, value, semantic))
        if not exam and not browser_safe(label, value, semantic, row.get("sensitivity")):
            continue
        context = f"{key(label)} {key(semantic)}"
        page = row.get("page")
        page = page if type(page) is int and 1 <= page <= page_count else None
        score = priority(context) + int(row.get("importance") == "essential" and page is not None)
        incidental = re.search(r"\b(?:nominee|advisor|staff|witness)\b", context)
        if incidental:
            score = 0
        is_primary = bool(primary_name and key(value) == key(primary_name) and not incidental and not academic_key)
        reviewed = {"label": label, "value": value}
        if discovery and semantic:
            reviewed["fieldKey"] = semantic
        if discovery and row.get("importance") == "essential" and not incidental:
            score = max(2, score)
        if education and academic_key:
            score = 5
            reviewed["fieldKey"] = academic_key
        if is_primary:
            score = 10
            reviewed["fieldKey"] = "person.name"
        ranked.append((score, index, reviewed, page))
    if primary_name and not any(row.get("fieldKey") == "person.name" for _, _, row, _ in ranked):
        semantic = "person.name"
        ranked.append((10, -1, {"label": semantic.rsplit(".", 1)[-1].capitalize(),
                                "fieldKey": semantic, "value": primary_name}, None))
    ranked.sort(key=lambda entry: (-entry[0], entry[1]))
    review, extras, seen = [], [], set()
    for score, index, row, page in ranked:
        identity = (key(row["label"]), row["value"])
        if identity in seen:
            continue
        seen.add(identity)
        if score >= 2 and len(review) < 10:
            review.append(row)
        elif len(extras) < 16:
            extras.append({"id": f"detail-{index + 1}", "label": row["label"],
                           "originalValue": row["value"], "page": page, "status": "needs_review"})
    return review, extras
