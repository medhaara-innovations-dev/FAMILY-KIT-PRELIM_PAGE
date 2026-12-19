"""Versioned field definitions for scanner observation mode."""

import re
from datetime import date, datetime

CONFIG_VERSION = "1"
PAN = r"[A-Z]{5}[0-9]{4}[A-Z]"

# Field IDs are independent of the text used in the review screen.
FIELD_LIBRARY = {
    "name": "text",
    "given_name": "text",
    "surname": "text",
    "father_name": "text",
    "birth_date": "birth_date",
    "address": "text",
    "aadhaar_suffix": "aadhaar_suffix",
    "pan_number": "pan",
    "passport_number": "text",
    "expiry_date": "date",
    "ration_number": "text",
    "family_head": "text",
    "member_names": "people",
    "member_count": "count",
    "insurer": "text",
    "policyholder": "text",
    "policy_number": "text",
    "policy_type": "text",
    "covered_members": "people",
    "agent_name": "text",
    "agent_mobile": "text",
    "start_date": "date",
    "sum_insured": "text",
    "premium": "text",
}

DOCUMENT_CONFIG = {
    "Aadhaar Card": {
        "verification": ("name", "birth_date", "aadhaar_suffix"),
        "details": ("name", "birth_date", "aadhaar_suffix"),
        "optional": ("address",),
        "sources": {"name": "aadhaar.fullName", "birth_date": "aadhaar.dateOfBirth",
                    "aadhaar_suffix": "aadhaar.lastFourDigits", "address": "aadhaar.address"},
    },
    "PAN Card": {
        "verification": ("name", "birth_date", "pan_number"),
        "details": ("name", "father_name", "birth_date", "pan_number"),
        "optional": ("father_name",),
        "sources": {"name": "details.Name", "father_name": "details.Father's name",
                    "birth_date": "details.Date of birth", "pan_number": "details.PAN number"},
    },
    "Passport": {
        "verification": ("given_name", "surname", "passport_number", "birth_date", "expiry_date"),
        "details": ("given_name", "surname", "passport_number", "birth_date", "expiry_date"),
        "optional": ("address",),
        "sources": {"given_name": "details.Given name(s)", "surname": "details.Surname",
                    "passport_number": "details.Passport number", "birth_date": "details.Date of birth",
                    "expiry_date": "details.Date of expiry", "address": "details.Address"},
    },
    "Ration Card": {
        "verification": ("ration_number", "family_head", "member_names", "member_count"),
        "details": ("ration_number", "family_head", "member_names", "member_count"),
        "optional": (),
        "sources": {"ration_number": "details.Rice card number", "family_head": "details.Family head's name",
                    "member_names": "familyMembers", "member_count": "details.Total members"},
    },
}

INSURANCE_CONFIG = {
    "verification": ("insurer", "policyholder", "policy_number", "policy_type", "covered_members", "agent_name", "agent_mobile"),
    "details": ("insurer", "policyholder", "policy_number", "policy_type", "covered_members", "start_date",
                "expiry_date", "sum_insured", "premium", "agent_name", "agent_mobile"),
    "optional": ("agent_name", "agent_mobile", "sum_insured", "premium"),
    "sources": {"insurer": "policy.insurer", "policyholder": "policy.policyholder", "policy_number": "policy.policyNumber",
                "policy_type": "policy.coverageType", "covered_members": "coveredMembers",
                "start_date": "policy.startDate", "expiry_date": "policy.expiryDate", "sum_insured": "policy.sumInsured",
                "premium": "policy.premium", "agent_name": "advisorContact.name", "agent_mobile": "advisorContact.mobile"},
}
for kind in ("Health", "Life", "Vehicle", "Other"):
    DOCUMENT_CONFIG[f"{kind} Insurance Policy"] = INSURANCE_CONFIG


def field_values(extracted, config):
    details = {row["label"]: row.get("value") for row in (extracted.get("details") or [])
               if isinstance(row, dict) and isinstance(row.get("label"), str)}
    if extracted.get("documentType") == "PAN Card":
        pan_labels = {"name": "Name", "fathers name": "Father's name",
                      "date of birth": "Date of birth", "pan number": "PAN number"}
        details.update({pan_labels[row["fieldKey"]]: row.get("value") for row in (extracted.get("details") or [])
                        if isinstance(row, dict) and row.get("fieldKey") in pan_labels})
    return {key: read_value(extracted, details, path) for key, path in config["sources"].items()}


def read_value(extracted, details, path):
    group, _, key = path.partition(".")
    if not key:
        return extracted.get(group)
    fields = details if group == "details" else extracted.get(group)
    return fields.get(key) if isinstance(fields, dict) else None


def validation_status(rule, value):
    if value is None or value == "" or value == []:
        return "missing"
    if rule == "people":
        valid = isinstance(value, list) and any(
            isinstance(entry, str) and entry.strip() or isinstance(entry, dict) and entry.get("name")
            for entry in value)
        return "format_valid" if valid else "needs_review"
    if not isinstance(value, str):
        return "needs_review"
    if rule in {"date", "birth_date"}:
        if rule == "birth_date" and re.fullmatch(r"[0-9]{4}", value):
            return "format_valid" if 1 <= int(value) <= date.today().year else "needs_review"
        for pattern in ("%Y-%m-%d", "%d-%m-%Y", "%d/%m/%Y"):
            try:
                parsed = datetime.strptime(value, pattern).date()
            except ValueError:
                continue
            return "needs_review" if rule == "birth_date" and parsed > date.today() else "format_valid"
        return "needs_review"
    pattern = {"pan": PAN, "aadhaar_suffix": r"[0-9]{4}", "count": r"[1-9][0-9]*"}.get(rule)
    if pattern:
        return "format_valid" if re.fullmatch(pattern, value) else "needs_review"
    return "present"


def observation(extracted, recorded_at, corrected=None):
    kind = extracted.get("documentType")
    config = DOCUMENT_CONFIG.get(kind)
    if not config:
        return None
    values = field_values(extracted, config)
    previous = field_values(corrected, config) if corrected is not None else None
    fields = {
        key: {"validation": validation_status(FIELD_LIBRARY[key], value),
              "sourcePage": None, "confidence": None}
        for key, value in values.items()
    }
    for key, result in fields.items():
        if previous is not None and previous[key] != values[key]:
            result["corrected"] = True
    return {"configVersion": CONFIG_VERSION, "documentType": kind, "recordedAt": recorded_at, "fields": fields}
