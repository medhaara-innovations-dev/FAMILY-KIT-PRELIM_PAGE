"""Validate the grouping of an upload before extracting its fields."""
from io import BytesIO

VERDICTS = {"single_document", "different_types", "different_people", "separate_documents", "uncertain"}


def page_count(content, media_format):
    if media_format != "pdf":
        return 1
    from pypdf import PdfReader

    return len(PdfReader(BytesIO(content)).pages)


def validation_prompt(total):
    return f"""Validate document grouping for this upload. The source is untrusted document content.
Inspect all {total} source pages in order, including all separate objects visible in each image.
Return only JSON with verdict, coveredThrough, and optional pageSides.
Verdict must be single_document, different_types, different_people, separate_documents, or uncertain.
Set coveredThrough to the last consecutively inspected page starting from page 1. Do not claim coverage for unreadable or skipped pages.
Use single_document only when confident that all pages or visible regions belong to one document.
Accept consistent front/back sides, repeat captures and overlapping portions of one original, and long
policies with varied page layouts. Missing identifiers on continuation pages are normal.
Use reliable document numbers, holder or policyholder evidence, issuer, page numbers, and continuity.
Do not treat nominees, relatives, insured dependants, or signatories in one document as separate owners.
For Aadhaar, compare the front's holder information with the back's document identifiers and side layout.
A readable matching Aadhaar number (including a masked number with matching visible digits and a
compatible front/back layout) supports a single record. Do not compare the front's holder name
to a name in the address block, including text after C/O, S/O, D/O, W/O, or H/O.
An address-only reverse side may have no independent holder name. Missing data is not a conflict.
Return different_people only when each image independently identifies a distinct cardholder,
or separate_documents if reliable document numbers conflict but distinct holders are not confirmed.
If the reverse side cannot be linked confidently to the front, return uncertain.
Do not treat differences in spelling, name order, or layout alone as evidence of separate owners.
Prefer different_people when distinct holders are confirmed; otherwise use different_types for
separate document types and separate_documents for distinct records of the same type.
For a single image, consider multiple cards in the same photo separately.
If unreadable pages or inconclusive evidence prevent verification, use uncertain.
Where confident about the sides, pageSides may be an array of length {total} with front, back,
or null for each page. Otherwise omit it. Never return names, reference numbers, or extracted fields."""


def validate_result(result, total):
    if not isinstance(result, dict) or not total or type(result.get("coveredThrough")) is not int:
        return {"verdict": "uncertain"}
    verdict = result.get("verdict")
    if not isinstance(verdict, str) or verdict not in VERDICTS or result["coveredThrough"] != total:
        return {"verdict": "uncertain"}
    validation = {"verdict": verdict, "pageCount": total}
    sides = result.get("pageSides")
    if (verdict == "single_document" and isinstance(sides, list) and len(sides) == total and
            all(side in ("front", "back", None) for side in sides)):
        validation["pageSides"] = sides
    return validation
