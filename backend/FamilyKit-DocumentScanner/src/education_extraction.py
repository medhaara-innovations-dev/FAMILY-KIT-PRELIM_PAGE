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
    ("passingYear", ""),
)
AGGREGATE_FIELDS = (("marksObtained", "Marks obtained"), ("marksInWords", "Marks in words"))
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
documentType, fields, fieldLabels, memoType, memoPeriod, totals, and subjects. If you cannot confirm an academic
record, return documentType null. Use one of these exact document types: """ + ", ".join(TYPES) + """.
The only fields allowed are studentName, fatherName, qualification, rollNumber, dateOfBirth,
percentage, institution, board, institutionCity, passingYear. Extract qualification dynamically from printed
evidence regardless of country or education system. Keep the student's school/institute separate
from the board or awarding authority. Return only the institution's city, never its full address.
Identify the actual student or award recipient, including names printed in a sentence or without a label.
Do not substitute a parent, signatory or institution. Use the student's exam roll, hall-ticket or
exam registration number, not certificate serial or admission numbers.
For passingYear, prefer the printed passing, completion or graduation year. If none is given,
use the year of the examination recorded on this certificate or results document. Return only
the four-digit year, even if the source includes a month or day. Never use the issue date or
date of birth. Preserve the actual caption of whichever source supplies the year.
For each value, return its exact printed caption in fieldLabels using the same semantic key.
Use a shared printed caption when both numeric and written totals appear under it. Leave captions
absent when there is no printed label. Never invent a printed caption.
Return printed percentage only and do not convert grades or CGPA. In totals, return the printed
aggregate marks obtained in digits as marksObtained, printed maximum marks as maximumMarks, and
the aggregate printed in words as marksInWords. Return each independently. Distinguish obtained
marks from maximum marks, individual subjects and grading thresholds. Never sum subject marks
or convert words into digits to fill a missing printed total.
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


def project(kind, fields, metadata, labels=None):
    details = []
    for key, label in FIELDS + AGGREGATE_FIELDS:
        value = text(fields.get(key))
        if key == "dateOfBirth":
            value = printed_date(value)
        elif key == "passingYear":
            years = set(re.findall(r"(?<!\d)(?:18|19|20|21)\d{2}(?!\d)", value or ""))
            value = next(iter(years)) if len(years) == 1 else None
        if value:
            printed_label = text((labels or {}).get(key))
            if labels is not None and key in {"studentName", "rollNumber", "marksObtained", "marksInWords"}:
                label = ""
            details.append({"fieldKey": key, "label": printed_label or label, "value": value})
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
    totals = totals if isinstance(totals, dict) else {}
    labels = payload.get("fieldLabels")
    labels = labels if isinstance(labels, dict) else {}
    math = percentage(fields, totals)
    fields["percentage"] = math.get("value")
    fields["marksObtained"] = text(totals.get("marksObtained")) if number(totals.get("marksObtained")) is not None else None
    words = text(totals.get("marksInWords"))
    fields["marksInWords"] = words if words and any(character.isalpha() for character in words) else None
    metadata = {"schema": "education-v1", **({"percentage": math} if math else {})}
    if kind == MARKS:
        memo = normalized(text(payload.get("memoType")))
        metadata["memoType"] = next((entry for entry in MEMO_TYPES if normalized(entry) == memo), "Type Unclassified")
        if period := text(payload.get("memoPeriod")):
            metadata["memoPeriod"] = period
            if not text(fields.get("passingYear")):
                fields["passingYear"] = period
        if subjects := subjects_from(payload.get("subjects")):
            metadata["subjects"] = subjects
    extracted = project(kind, fields, metadata, labels)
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
