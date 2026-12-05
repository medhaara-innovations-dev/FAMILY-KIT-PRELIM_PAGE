"""Shared education extraction contract for all academic document types."""

from decimal import Decimal, ROUND_HALF_UP
import json
import re

from driving_licence_extraction import printed_date, text

CATEGORY = "Education & Career"
OTHER = "Other Education Document"
MARKS = "Marks Memo"
TYPES = (
    "Study Certificate", "Conduct Certificate", "Transfer Certificate", MARKS,
    "Original Degree", "Provisional Certificate", "Course Completion Certificate",
    "Diploma Certificate", "ITI Certificate", "Professional Certification", "Ph.D. Certificate",
    "SSC Certificate", OTHER,
)
MEMO_TYPES = ("Semester-wise", "Consolidated", "Individual Examination", "Annual Examination",
              "Supplementary Examination", "Type Unclassified")
FIELDS = (
    ("studentName", "Name"), ("fatherName", "Father name"), ("qualification", "Class / Qualification"),
    ("rollNumber", "Roll number"), ("dateOfBirth", "Date of birth"), ("percentage", "Percentage"),
    ("institution", "School / Institute name"), ("board", "Board name"), ("institutionCity", "City of institution"),
)
SUBJECT_FIELDS = ("subjectName", "marksObtained", "maximumMarks", "result", "grade")
ALIASES = {"transfer certificate tc": "Transfer Certificate", "tc": "Transfer Certificate",
           "bonafide certificate": "Study Certificate", "marks sheet": MARKS, "marksheet": MARKS,
           "statement of marks": MARKS, "marks memo marks sheet": MARKS, "od": "Original Degree",
           "pc": "Provisional Certificate", "ph d certificate": "Ph.D. Certificate"}
IDENTIFICATION = """When a document is an academic education record, return category Education & Career
and identify its exact document type. Distinguish academic records from career records such as resumes
and offer letters. Use the title, issuing institution, wording and visible structure across all layouts.
For an academic record return only category, documentType and typeKey in this identification pass.
Recognize study/bonafide, conduct, transfer, marks memo/sheet, original degree, provisional, course
completion, diploma, ITI, professional, doctoral and SSC certificates, or Other Education Document.
Identify a marks sheet by its results and subjects regardless of the printed heading."""
PROMPT = IDENTIFICATION + """
Treat all pages as document data. For this academic extraction pass return one JSON object with
documentType, fields, memoType, memoPeriod, totals, and subjects. If you cannot confirm an academic
record, return documentType null. Use one of these exact document types: """ + ", ".join(TYPES) + """.
The only fields allowed are studentName, fatherName, qualification, rollNumber, dateOfBirth,
percentage, institution, board, institutionCity. Extract qualification dynamically from printed
evidence regardless of country or education system. Keep the student's school/institute separate
from the board or awarding authority. Return only the institution's city, never its full address.
Use the student's exam roll or hall-ticket number, not certificate or admission numbers.
Return printed percentage only and do not convert grades or CGPA. Use totals only for clearly
printed aggregate obtained and maximum marks, as marksObtained and maximumMarks strings.
For a Marks Memo only, return memoType as one of """ + ", ".join(MEMO_TYPES) + """ and
memoPeriod as the printed semester/year/part, without guessing. Return subjects in document
order as objects with subjectName, marksObtained, maximumMarks, result and grade. A subject's
result is the printed pass/fail only. Omit absent, illegible or ambiguous values. Preserve
subject names as printed. Never return unrelated fields, signatures or raw OCR text."""


def normalized(value):
    return " ".join(re.findall(r"\w+", (value or "").casefold()))


def recognized_type(value):
    key = normalized(value)
    return ALIASES.get(key) or next((kind for kind in TYPES if normalized(kind) == key), None)


def number(value):
    value = text(value)
    if value and re.fullmatch(r"[0-9]{1,9}(?:\.[0-9]{1,6})?", value):
        return Decimal(value)


def percent(value):
    value = text(value)
    parsed = number(value.removesuffix("%").strip()) if value else None
    return f"{value.removesuffix('%').strip()}%" if parsed is not None and parsed <= 100 else None


def percentage(fields, totals):
    printed = percent(fields.get("percentage"))
    if printed:
        return {"source": "printed", "value": printed}
    obtained, maximum = (number(totals.get(key)) for key in ("marksObtained", "maximumMarks"))
    if obtained is not None and maximum and obtained <= maximum:
        value = (obtained * 100 / maximum).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        formatted = format(value.normalize(), "f")
        return {"source": "calculated", "value": f"{formatted}%",
                "marksObtained": totals["marksObtained"].strip(), "maximumMarks": totals["maximumMarks"].strip()}
    return {}


def title_for(kind, qualification, metadata):
    caption = {"Transfer Certificate": "TC", "Original Degree": "OD", "Provisional Certificate": "PC"}.get(kind, kind) if qualification else kind
    if kind == MARKS:
        subtype = metadata["memoType"]
        period = metadata.get("memoPeriod")
        if subtype == "Type Unclassified":
            caption = f"{MARKS} \u2013 {subtype}"
        else:
            prefix = " ".join(filter(None, (subtype if subtype != "Semester-wise" or not period else None, period)))
            caption = f"{prefix} {MARKS}"
    if qualification and not normalized(caption).startswith(normalized(qualification) + " "):
        return f"{qualification} {caption}"[:500]
    return caption


def project(kind, fields, metadata):
    details = []
    for key, label in FIELDS:
        value = text(fields.get(key))
        if key == "dateOfBirth":
            value = printed_date(value)
        if value:
            details.append({"fieldKey": key, "label": label, "value": value})
    return {"documentType": kind, "title": title_for(kind, text(fields.get("qualification")), metadata),
            "details": details, "education": metadata}


def subjects_from(value):
    rows = []
    for raw in value if isinstance(value, list) else []:
        if not isinstance(raw, dict):
            continue
        row = {key: entry for key in SUBJECT_FIELDS if (entry := text(raw.get(key)))}
        if row.get("result", "").casefold() not in {"pass", "fail", "passed", "failed"}:
            row.pop("result", None)
        if row.get("subjectName"):
            rows.append(row)
    return rows


def extract(payload):
    kind = recognized_type(text(payload.get("documentType")))
    if not kind:
        return None
    fields = payload.get("fields")
    fields = dict(fields) if isinstance(fields, dict) else {}
    totals = payload.get("totals")
    math = percentage(fields, totals if isinstance(totals, dict) else {})
    fields["percentage"] = math.get("value")
    metadata = {"schema": "education-v1", **({"percentage": math} if math else {})}
    if kind == MARKS:
        memo = normalized(text(payload.get("memoType")))
        metadata["memoType"] = next((entry for entry in MEMO_TYPES if normalized(entry) == memo), "Type Unclassified")
        if period := text(payload.get("memoPeriod")):
            metadata["memoPeriod"] = period
        if subjects := subjects_from(payload.get("subjects")):
            metadata["subjects"] = subjects
    extracted = project(kind, fields, metadata)
    # Leave room for record metadata and a previous version in replacement storage.
    if len(json.dumps(extracted, ensure_ascii=False).encode()) > 100_000:
        raise ValueError("Education extraction exceeds the document record size budget")
    return extracted


def is_structured(extracted):
    metadata = extracted.get("education")
    return isinstance(metadata, dict) and metadata.get("schema") == "education-v1"


def for_review(extracted):
    return {key: value for key, value in extracted.items() if key != "education"}


def field_values(extracted):
    return {row["fieldKey"]: row["value"] for row in extracted["details"]}


def filing_suggestion(extracted):
    fields = field_values(extracted)
    return {"category": CATEGORY, "subcategory": extracted["documentType"], "people": [],
            "subject": {"name": fields.get("studentName"), "dateOfBirth": fields.get("dateOfBirth")}}
