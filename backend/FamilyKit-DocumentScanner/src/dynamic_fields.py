"""Bounded, reviewable secondary fields from a parsed document response."""

import re
import unicodedata
import math
import json
import extraction_fields

CONCEPTS = {
    "student name": ("candidate name", "name of student", "learner name"),
    "institution": ("awarding institution", "university", "awarding university"),
    "qualification": ("degree awarded", "qualification awarded", "credential awarded"),
    "award date": ("date of award", "date of conferral", "conferral date"),
    "grade": ("final grade", "overall grade"),
}
SENSITIVE = re.compile(r"\b(?:number|no|identifier|id|aadhaar|aadhar|uid|pan|passport|licence|license|account|iban|routing|phone|mobile|email|address|password|pin|otp|cvv|secret|token|signature|qr|biometric)\b", re.I)
LONG_DIGITS = re.compile(r"\d(?:[\s-]*\d){6,}")
PAN = re.compile(r"\b[A-Z]{5}\d{4}[A-Z]\b", re.I)
EXAM_FIELD = "education.exam_candidate_id"
FATHER_FIELD = "person.father_name"


def key(text):
    text = re.sub(r"([a-z])([A-Z])", r"\1 \2", unicodedata.normalize("NFKC", text))
    return " ".join(re.findall(r"[^\W_]+", text.casefold()))


def education_aliases():
    return CONCEPTS


def safe_exam_candidate(label, value, semantic):
    """Allow an academic exam identifier without relaxing other identifier rules."""
    return (
        isinstance(semantic, str) and key(semantic) == key(EXAM_FIELD)
        and isinstance(label, str) and bool(label.strip())
        and not re.search(r"\b(?:aadhaar|aadhar|pan|passport|bank|account|phone|mobile|otp|pin|password)\b", key(label))
        and isinstance(value, str) and bool(re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9 /-]{1,29}", value))
        and any(char.isdigit() for char in value)
        and not PAN.search(value)
        and not re.fullmatch(r"\d{12}", re.sub(r"[ /-]", "", value))
    )


def safe_candidate(label, value):
    if not isinstance(label, str) or not isinstance(value, str):
        return False
    return bool(label.strip() and value.strip() and not any(
        SENSITIVE.search(key(part)) or LONG_DIGITS.search(part) or PAN.search(part) or "@" in part
        for part in (label, value)
    ))


def candidate_snapshot(result, page_count, run_id=None, pass_index=0):
    """Preserve admissible observations independently of the editable projection."""
    evidence = result.get("fieldEvidence")
    evidence = evidence if isinstance(evidence, list) else []
    fields, rejected, truncated, bytes_used = [], 0, 0, 0
    people = result.get("people")
    people = people[:20] if isinstance(people, list) else []
    person_ids = [person.get("personId") if isinstance(person, dict) else None for person in people]

    def add(path, row):
        nonlocal rejected, truncated, bytes_used
        label, value = row.get("label"), row.get("value")
        if type(value) is int or (type(value) is float and math.isfinite(value)):
            value = str(value)
        semantic = row.get("fieldKey") or row.get("key")
        check_value = value
        if (run_id and path.startswith("subject.") and isinstance(semantic, str)
                and key(semantic) in {"date of birth", "birth date"}
                and isinstance(value, str) and re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value)):
            check_value = "Date"
        if value is None or value == "":
            return
        exam_candidate = (
            result.get("category") == "Education & Career"
            and safe_exam_candidate(label, value, semantic)
            and (not row.get("printedLabel") or safe_exam_candidate(row["printedLabel"], value, semantic))
        )
        if (row.get("sensitivity") not in (None, "public", "personal")
                or not exam_candidate and (not safe_candidate(label or "Field", check_value)
                or isinstance(semantic, str) and not safe_candidate(semantic, check_value)
                or isinstance(row.get("printedLabel"), str) and not safe_candidate(row["printedLabel"], check_value))
                ):
            rejected += 1
            return
        if (len(fields) >= 96 or len(value) > 500
                or any(len(part) > 80 for part in (label, semantic, row.get("printedLabel"))
                       if isinstance(part, str))):
            truncated += 1
            return
        page = row.get("page")
        references = [item for item in evidence if isinstance(item, dict) and item.get("value") == value
                      and path.split(".")[0] in {"details", "pilotFields"}
                      and isinstance(label, str)
                      and any(isinstance(item.get(prop), str) and key(item[prop]) == key(label)
                              for prop in ("key", "caption"))]
        if page is None and len(references) == 1:
            page = references[0].get("page")
        field = {"id": path, "label": (label or "")[:80], "originalValue": value[:500],
                 "page": page if type(page) is int and 1 <= page <= page_count else None,
                 "status": "needs_review"}
        if isinstance(semantic, str) and safe_candidate(semantic, label or "Field"):
            field["semanticId"] = key(semantic)[:80]
        if len(references) == 1 and safe_candidate(references[0].get("caption"), value):
            field["sourceCaption"] = references[0]["caption"][:80]
        if run_id:
            reported = row.get("sourcePages")
            explicit_page = row.get("page")
            pages = [explicit_page] if type(explicit_page) is int and 1 <= explicit_page <= page_count else []
            if isinstance(reported, list):
                pages.extend(p for p in reported[:16] if type(p) is int and 1 <= p <= page_count)
            printed = row.get("printedLabel")
            printed = printed[:80] if safe_candidate(printed, check_value) else field.get("sourceCaption")
            scope = "person" if path.split(".")[0] in {
                "subject", "people", "nominees", "coveredMembers", "familyMembers"
            } else "document"
            role = row.get("role")
            role = key(role) if isinstance(role, str) else None
            if role in {"candidate", "student", "applicant", "nominee", "policyholder", "insured person",
                        "primary insured", "insured member", "other identified person"}:
                scope = "person"
                field["personRole"] = role
            person_id = row.get("personId")
            if (isinstance(person_id, str) and re.fullmatch(r"p[1-9][0-9]?", person_id)
                    and person_ids.count(person_id) == 1):
                person = people[person_ids.index(person_id)]
                person_role = person.get("role")
                if not role or (isinstance(person_role, str) and role == key(person_role)):
                    field["personRef"] = f"{pass_index}:{person_id}"
                    scope = "person"
            if isinstance(semantic, str) and (semantic.startswith("person.") or key(semantic) in
                    {"name", "candidate name", "student name", "date of birth", "birth date"}):
                scope = "person"
            if scope == "person" and "personRef" not in field:
                field["personAssociation"] = "needs_review"
            if (scope == "document" and result.get("category") == "Education & Career"
                    and printed and key(printed) in {"candidate name", "student name", "date of birth"}):
                scope = "person"
            field.update(extraction_fields.field_metadata(
                f"{pass_index}:{path}", {**field, "fieldKey": semantic if isinstance(semantic, str) else "",
                                         "printedLabel": printed, "confidence": row.get("confidence")},
                list(dict.fromkeys(pages)), run_id, scope, key,
            ))
        field.setdefault("originalLabel", row.get("printedLabel") or field["label"])
        field.setdefault("normalizedValue", field["originalValue"].strip())
        field["validationState"] = "unverified"
        size = len(json.dumps(field, ensure_ascii=False).encode("utf-8"))
        if bytes_used + size > 36_000:
            truncated += 1
            return
        bytes_used += size
        fields.append(field)

    def visit(path, node):
        if isinstance(node, dict):
            if "value" in node:
                add(path, {**node, "printedLabel": node.get("printedLabel") or node.get("caption") or node.get("label"),
                           "label": node.get("label") or node.get("caption") or node.get("key")})
            else:
                for index, (label, value) in enumerate(node.items()):
                    if label == "personId":
                        continue
                    visit(f"{path}.{index}", value) if isinstance(value, (dict, list)) else add(
                        f"{path}.{index}", {"label": label, "value": value, "key": label})
        elif isinstance(node, list):
            for index, value in enumerate(node):
                if path == "people" and isinstance(value, dict):
                    if "name" in value:
                        add(f"{path}.{index}.name", {"label": "name", "value": value["name"],
                            "fieldKey": "name", "personId": value.get("personId"), "role": value.get("role")})
                    value = {label: item for label, item in value.items() if label != "name"}
                visit(f"{path}.{index}", value) if isinstance(value, (dict, list)) else add(
                    f"{path}.{index}", {"label": path, "value": value})

    for group in ("details", "additionalDetails", "pilotFields", "pan", "aadhaar", "policy",
                  "advisorContact", "nominees", "coveredMembers", "familyMembers", "people", "subject"):
        visit(group, result.get(group))
    return {"fields": fields, "omittedCount": rejected + truncated,
            "safetyRejectedCount": rejected, "truncatedCount": truncated}


def project_candidates(passes, extracted, allow_field):
    """Project safe scalar details while leaving the source snapshot intact."""
    def concepts(row):
        labels = (row.get("semanticId"), row.get("fieldKey"), row.get("label"))
        return {key(label) for label in labels if isinstance(label, str)}

    shown = [(concepts(row), row.get("value")) for row in extracted.get("details", [])]
    fields = []
    for index, extraction_pass in enumerate(passes):
        for row in extraction_pass["fields"]:
            if not row["id"].startswith(("details.", "additionalDetails.")):
                continue
            label, value = row.get("originalLabel") or row["label"] or "Field", row["originalValue"]
            semantic = row.get("semanticId")
            keys = concepts(row)
            if (not allow_field(label, value, semantic)
                    or any(value == previous and keys & names for names, previous in shown)):
                continue
            fields.append({"id": f"candidate-{index}-{row['id']}", "label": label,
                           "originalValue": value, "page": row["page"], "status": row["status"],
                           **({"semanticId": semantic} if semantic else {})})
            shown.append((keys, value))
    return fields


def preserve(result, extracted, page_count, education=False, allow_field=None):
    """Keep extra scalar facts after excluding sensitive and already projected rows."""
    details = result.get("details")
    if isinstance(details, dict):
        details = [{"label": label, "value": value} for label, value in details.items()]
    additional = result.get("additionalDetails")
    details = (details[:24] if isinstance(details, list) else []) + (additional[:16] if isinstance(additional, list) else [])
    aliases = {alias: canonical for canonical, alternatives in CONCEPTS.items() for alias in alternatives} if education else {}
    shown = set()
    for row in extracted.get("details", []):
        for label in (row.get("fieldKey"), row.get("label")):
            if isinstance(label, str) and isinstance(row.get("value"), str) and row["value"].strip():
                normalized = key(label)
                shown.add((aliases.get(normalized, normalized), row["value"].strip()))
    evidence = result.get("fieldEvidence")
    evidence = evidence[:40] if isinstance(evidence, list) else []
    seen, fields = set(), []
    for position, row in enumerate(details[:40]):
        if not isinstance(row, dict) or not safe_candidate(row.get("label"), row.get("value")):
            continue
        if allow_field and not allow_field(row["label"], row["value"],
                                          row.get("fieldKey") or row.get("key"), row.get("sensitivity")):
            continue
        label, value = row["label"].strip()[:80], row["value"].strip()[:500]
        name = key(label)
        identity = (aliases.get(name, name), value)
        if identity in shown or (name, value) in seen:
            continue
        seen.add((name, value))
        matches = [item for item in evidence if isinstance(item, dict) and item.get("value") == value
                   and any(isinstance(item.get(prop), str) and key(item[prop]) == name for prop in ("key", "caption"))]
        page = matches[0].get("page") if len(matches) == 1 else None
        fields.append({"id": f"detail-{position + 1}", "label": label, "originalValue": value,
                       "page": page if type(page) is int and 1 <= page <= page_count else None,
                       "status": "needs_review"})
        if len(fields) >= 16:
            break
    return fields


def outcome(extracted, extras, unknown_type=False):
    def has_value(value):
        if isinstance(value, dict):
            return any(has_value(child) for name, child in value.items()
                       if name not in {"title", "documentType", "label", "fieldKey", "policyCaptions"})
        if isinstance(value, list):
            return any(map(has_value, value))
        return isinstance(value, str) and bool(value.strip())

    def has_gap(value):
        if isinstance(value, dict):
            return any(has_gap(child) for name, child in value.items()
                       if name not in {"title", "documentType", "label", "fieldKey", "policyCaptions"})
        if isinstance(value, list):
            return any(map(has_gap, value))
        return value is None or value == ""

    if unknown_type:
        return "unknown_type"
    if has_value(extracted):
        return "partial" if has_gap(extracted) else "complete"
    return "partial" if extras else "empty"
