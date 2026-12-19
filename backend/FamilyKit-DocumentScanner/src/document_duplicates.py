"""Conservative, category-independent comparison of stored scanner evidence."""
import re
import unicodedata
from datetime import date


def normalize(value):
    return " ".join(re.findall(r"[^\W_]+", unicodedata.normalize("NFKC", value).casefold())) if isinstance(value, str) else ""


def identifier(value):
    normalized = normalize(value).replace(" ", "")
    return normalized if len(normalized) >= 5 and any(char.isdigit() for char in normalized) else ""


def period(value):
    if not isinstance(value, str):
        return ""
    value = value.strip()
    if parts := re.fullmatch(r"(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})", value):
        try:
            return date(*map(int, parts.groups())).isoformat()
        except ValueError:
            pass
    return normalize(value)


REFERENCE_LABELS = {"pan number", "licence number", "policy number", "record reference",
                    "bill number", "invoice number", "acknowledgment reference"}
IDENTITY_REFERENCES = {"pan number", "licence number", "private identifier"}
MASKED_IDENTITY_TYPES = {"passport", "voter card", "voter id", "birth certificate", "caste certificate",
                         "income certificate", "bank passbook", "ration card"}
PERIOD_LABELS = {"billing period", "statement period", "report date", "filing date",
                 "invoice date", "prescription date"}


def evidence(item):
    extracted = item.get("extracted") or {}
    fields = {normalize(entry.get("fieldKey") or entry.get("label")): entry.get("value")
              for entry in extracted.get("details", []) if isinstance(entry, dict)}
    policy = extracted.get("policy") or {}
    invoice = extracted.get("invoice") or {}
    if (extracted.get("documentType") == "Purchase Invoice" and isinstance(invoice, dict)
            and invoice.get("invoiceNumber") and invoice.get("sellerName")):
        fields["invoice number"] = invoice["invoiceNumber"]
        fields["issuer"] = invoice["sellerName"]
        fields["invoice date"] = invoice.get("purchaseDate")
    if policy.get("policyNumber"):
        fields["policy number"] = policy["policyNumber"]
        fields["issuer"] = policy.get("insurer")
    if item.get("aadhaarNumber"):
        fields["private identifier"] = item["aadhaarNumber"]
    refs = {label: identifier(value) for label, value in fields.items()
            if label in REFERENCE_LABELS or label == "private identifier"}
    if not re.fullmatch(r"[a-z]{5}[0-9]{4}[a-z]", refs.get("pan number", "")):
        refs.pop("pan number", None)
    if not re.fullmatch(r"[0-9]{12}", refs.get("private identifier", "")):
        refs.pop("private identifier", None)
    periods = {label: period(value) for label, value in fields.items() if label in PERIOD_LABELS}
    issuer = next((normalize(fields.get(label)) for label in ("issuer", "provider", "institution", "bank")
                   if fields.get(label)), "")
    return refs, {label: value for label, value in periods.items() if value}, issuer


def needs_verification(item):
    extracted = item.get("extracted") or {}
    kind = normalize(extracted.get("documentType"))
    refs, _, _ = evidence(item)
    required = {"pan card": "pan number", "aadhaar card": "private identifier", "driving licence": "licence number"}
    return (not kind or kind in MASKED_IDENTITY_TYPES or
            (kind in required and not refs.get(required[kind])))


def match(incoming, saved, *, across_profiles=False):
    if not across_profiles and incoming.get("memberId") != saved.get("memberId"):
        return None
    fingerprint = incoming.get("fileSha256")
    if fingerprint and fingerprint == saved.get("fileSha256"):
        return "exact"
    kind = normalize((incoming.get("extracted") or {}).get("documentType") or incoming.get("subcategory"))
    other_kind = normalize((saved.get("extracted") or {}).get("documentType") or saved.get("subcategory"))
    if not kind or (kind != other_kind and {kind, other_kind} != {"voter id", "voter card"}):
        return None
    if kind == "bank details":
        def account(item):
            values = {row.get("fieldKey"): row.get("value") for row in item["extracted"].get("details", [])}
            return identifier(values.get("account number")), normalize(values.get("bankName"))
        left, bank = account(incoming)
        right, other_bank = account(saved)
        return "identity" if left and left == right and (not bank or not other_bank or bank == other_bank) else None
    incoming_refs, incoming_periods, incoming_issuer = evidence(incoming)
    saved_refs, saved_periods, saved_issuer = evidence(saved)
    if incoming_issuer and saved_issuer and incoming_issuer != saved_issuer:
        return None
    if any(label in saved_periods and value != saved_periods[label] for label, value in incoming_periods.items()):
        return None
    if across_profiles and any(incoming_refs.get(label) and incoming_refs[label] == saved_refs.get(label)
                               for label in IDENTITY_REFERENCES):
        return "identity"
    if any(value and saved_refs.get(label) == value for label, value in incoming_refs.items()):
        return "possible"
    if across_profiles and kind in MASKED_IDENTITY_TYPES:
        old = saved.get("extracted") or {}
        new = incoming.get("extracted") or {}
        old_fields, new_fields = (
            {normalize(entry.get("fieldKey") or entry.get("label")): normalize(entry.get("value"))
             for entry in record.get("details", []) if isinstance(entry, dict)}
            for record in (old, new)
        )
        if kind in {"voter id", "voter card"}:
            old_epic = identifier(old_fields.get("voter card number"))[-4:]
            new_epic = identifier(new_fields.get("voter card number"))[-4:]
            old_fields["voter card number"], new_fields["voter card number"] = old_epic, new_epic
        old_holder = next((value for label, value in old_fields.items() if label.endswith("name") and value), "")
        new_holder = next((value for label, value in new_fields.items() if label.endswith("name") and value), "")
        if old_holder and old_holder == new_holder and any(
                label.endswith("number") and len(value) == 4 and any(char.isdigit() for char in value) and
                old_fields.get(label) == value for label, value in new_fields.items()):
            return "possible"
    return None
