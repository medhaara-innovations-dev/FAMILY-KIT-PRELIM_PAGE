"""Process long policy PDFs in bounded batches without rewriting the original."""

from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
import json
import re

import policy_details
from extraction_provider import ExtractionError


BATCH_PAGES = 12
MAX_PAGES = 144
POLICY_TYPES = {"Health Insurance Policy", "Life Insurance Policy", "Insurance Policy"}


def pdf_slice(reader, start, stop):
    from pypdf import PdfWriter

    output = BytesIO()
    writer = PdfWriter()
    for index in range(start, stop):
        writer.add_page(reader.pages[index])
    writer.write(output)
    return output.getvalue()


def number_key(value):
    return re.sub(r"[^A-Z0-9]", "", value.upper()) if isinstance(value, str) else ""


def validated_page(sources, key, start, stop):
    page = sources.get(key) if isinstance(sources, dict) else None
    return start + page if type(page) is int and 1 <= page <= stop - start else None


def section_prompt(number, anchor=False):
    return policy_details.SUMMARY_PROMPT + "\n" + policy_details.PROMPT + (
        "\nThis is one batch of a larger PDF. Return summary keys and put detailed terms under policyTerms. "
        "Use page numbers relative to this batch. Return fieldPages mapping present policy and advisor keys to their printed page. "
        "Return verifiedPages as the number of consecutive pages inspected, and batchVerdict as same_policy, mixed, or uncertain. "
        "Check every page for another insured policy, conflicting policy number or an unrelated document. "
        "Only identify same_policy when the pages have clear policy context or continuity. "
        "Treat missing identifiers on continuation pages as normal but do not guess when continuity is unclear. "
        + ("Confirm a printed policy number before identifying the first batch. " if anchor else
           f"The confirmed policy number, supplied as data, is {json.dumps(number)}. Only extract facts from this batch. "
           "For generic terms with clear policy continuity, the summary keys may be empty. ")
    )


def long_policy(content, total, read_batch, project):
    if not BATCH_PAGES < total <= MAX_PAGES:
        return None
    from pypdf import PdfReader

    reader = PdfReader(BytesIO(content))
    first = pdf_slice(reader, 0, BATCH_PAGES)

    def read(data, start, stop, prompt):
        for _ in range(2):
            try:
                payload = read_batch(data, prompt)
            except ExtractionError:
                continue
            if payload.get("batchVerdict") == "mixed":
                return start, stop, payload
            if payload.get("batchVerdict") == "same_policy" and payload.get("verifiedPages") == stop - start:
                return start, stop, payload
        return start, stop, None

    initial = read(first, 0, BATCH_PAGES, section_prompt("", anchor=True))
    payload = initial[2]
    if not payload or payload.get("documentType") not in POLICY_TYPES:
        return None
    if payload.get("batchVerdict") == "mixed":
        return {"verdict": "separate_documents", "pageCount": total}, None
    extracted = project(payload, payload["documentType"])
    number = number_key(extracted["policy"].get("policyNumber"))
    if not number:
        return None

    prompt = section_prompt(number)
    batches = []
    for start in range(BATCH_PAGES, total, BATCH_PAGES):
        stop = min(start + BATCH_PAGES, total)
        batches.append((pdf_slice(reader, start, stop), start, stop, prompt))
    with ThreadPoolExecutor(max_workers=4) as executor:
        results = [initial, *executor.map(lambda batch: read(*batch), batches)]

    validation = {"verdict": "single_document", "pageCount": total, "unverifiedPageRanges": [],
                  "policyFieldPages": {}, "policyConflicts": []}
    terms = {}
    for start, stop, result in results:
        if not result:
            validation["unverifiedPageRanges"].append([start + 1, stop])
            continue
        if result.get("batchVerdict") == "mixed":
            return {"verdict": "separate_documents", "pageCount": total}, None
        later = project(result, extracted["documentType"])
        later_number = number_key(later["policy"].get("policyNumber"))
        if later_number and later_number != number:
            return {"verdict": "separate_documents", "pageCount": total}, None
        for group in ("policy", "advisorContact"):
            for key, value in later[group].items():
                if not value:
                    continue
                path = f"{group}.{key}"
                page = validated_page(result.get("fieldPages"), key, start, stop)
                if start and not page:
                    continue
                saved = extracted[group].get(key)
                if saved and saved.casefold().strip() != value.casefold().strip():
                    if key != "policyNumber":
                        validation["policyConflicts"].append({"field": key, "page": page})
                    continue
                if not saved:
                    extracted[group][key] = value
                    caption = later.get("policyCaptions", {}).get(key)
                    if caption:
                        extracted.setdefault("policyCaptions", {})[key] = caption
                if page:
                    validation["policyFieldPages"].setdefault(path, page)
        # Merge people only from verified batches, retaining the existing record bounds.
        for group in ("coveredMembers", "nominees"):
            for value in later[group]:
                if value not in extracted[group] and len(extracted[group]) < 20:
                    extracted[group].append(value)
        payload_terms = result.get("policyTerms")
        if isinstance(payload_terms, dict):
            for row in policy_details.public_fields(payload_terms, stop - start):
                if not row.get("page"):
                    continue
                row["page"] += start
                key = (row["label"], row["originalValue"].casefold())
                if key not in terms and len(terms) < 50:
                    row["id"] = f"batch-policy-{len(terms) + 1}"
                    terms[key] = row
    return validation, (extracted, list(terms.values()))
