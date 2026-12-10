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
    ("studentName", "Student name"), ("fatherName", "Father Name"), ("qualification", "Class / Qualification"),
    ("specialization", "Specialization / Branch"), ("rollNumber", "Roll number"),
    ("dateOfBirth", "Date of birth"), ("percentage", "Percentage"),
    ("institution", "School / College name"), ("institutionCity", "Institution location"),
    ("institutionDistrict", "District"), ("board", "Board / University"),
    ("classesAttended", "Classes attended"), ("studyPeriod", "Period of study"),
    ("passingYear", "Passing year"), ("grade", "Division / Grade"),
)
AGGREGATE_FIELDS = (("marksObtained", "Marks obtained"), ("marksInWords", "Marks in words"))
ATTENDANCE_TYPES = {"Study Certificate", "Transfer Certificate", "Conduct Certificate"}
RESULT_TYPES = {MARKS, "SSC Certificate"}
INTERMEDIATE_STREAMS = {
    frozenset(("mathematics", "physics", "chemistry")): "MPC",
    frozenset(("biology", "physics", "chemistry")): "BiPC",
    frozenset(("botany", "zoology", "physics", "chemistry")): "BiPC",
    frozenset(("history", "economics", "civics")): "HEC",
    frozenset(("history", "economics", "commerce")): "HEC",
    frozenset(("civics", "economics", "commerce")): "CEC",
    frozenset(("mathematics", "economics", "commerce")): "MEC",
}
ALIASES = {"transfer certificate tc": "Transfer Certificate", "tc": "Transfer Certificate",
           "bonafide certificate": "Study Certificate", "marks sheet": MARKS, "marksheet": MARKS,
           "statement of marks": MARKS, "marks memo marks sheet": MARKS, "od": "Original Degree",
           "original degree certificate": "Original Degree", "degree certificate": "Original Degree",
           "consolidated marks memo": MARKS, "transcript": MARKS,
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
documentType, fields, fieldLabels, memoType, memoPeriod, and totals. You may also return streamSubjects
as described below. If you cannot confirm an academic
record, return documentType null. Use one of these exact document types: """ + ", ".join(TYPES) + """.
The only fields allowed are studentName, fatherName, qualification, specialization, rollNumber,
percentage, institution, board, institutionCity, institutionDistrict, classesAttended, studyPeriod,
passingYear and grade. Use this shared set for every academic document. Read facts from this document
only. Extract qualification dynamically from printed
evidence regardless of country or education system. Keep the student's school/institute separate
from the board, university or awarding authority. Put the attending college in institution and the
examining board or awarding university in board. Omit either when absent. Copy a separate printed
city, town or locality into institutionCity, even when it follows the college name on the same line.
Do not repeat the college name in that field or borrow the college caption for the location.
Never copy the full address or use the university's location as the college's location.
Use institutionDistrict for an explicitly printed district. Keep it separate from institutionCity.
Put only the class or course name in qualification. If a degree is followed by a printed branch
in parentheses or elsewhere, put that branch in specialization. B.Sc., M.Sc. and B.Ed. are
qualifications. When the document identifies the
qualification as Intermediate, retain that level in qualification and preserve the printed
group in specialization only if it appears on the document. Also return printedStreamEvidence
with the full printed group or branch line. A subject list, prose, or a partial code like HE
is not a printed group. When no complete group is printed, omit specialization.
Always read the subject table and return the explicitly printed core stream subjects as a list
of names in streamSubjects. Exclude languages and general or optional papers.
Do not return subject marks or guess the group.
For a Study Certificate or Transfer Certificate, read classesAttended as the printed class range,
such as V to X. Keep the printed attendance dates or academic years in studyPeriod. Attendance
alone does not show graduation, marks, or passing. Extract a hall ticket or exam registration
identifier only when printed and identified as such. Keep qualifications separate from classes
attended. For a Marks Memo omit classesAttended and studyPeriod.
Identify the actual student or award recipient, including names printed in a sentence or without a label.
Identify fatherName from explicit context such as Son of or Daughter of. An honorific alone supplies
no relationship. Do not substitute a parent, signatory or institution for the student. Use the student's exam roll, hall-ticket or
exam registration number, not certificate serial or admission numbers.
For passingYear, prefer the printed passing, completion or graduation year. If none is given,
use the exam year when the document records a pass, awarded qualification, or examination result. Return only
the four-digit year, even if the source includes a month or day. Never use the issue date or
date of birth. Set passingYearSource to exam or passing when known. Preserve the actual caption.
A printed date or year is a value, not a caption.
For each value, return its exact printed caption in fieldLabels using the same semantic key.
Use only actual captions, never a sentence fragment containing the value or a neighbouring field's caption.
Leave captions absent when there is no printed label. Never invent a printed caption or use a
value, honorific or prose fragment as a caption.
Return printed percentage only and do not convert grades or CGPA. Return the printed overall
division, grade, class, CGPA or SGPA in grade when available. For any type other than Marks Memo
or SSC Certificate, provide marksObtainedEvidence and percentageEvidence in totals for those
values when present, quoting the printed value and its meaning on this document.
Exclude individual subject marks, grades and results. In totals, return the printed
aggregate marks obtained in digits as marksObtained and printed overall maximum as maximumMarks.
Return each independently. Distinguish obtained
marks from maximum marks, individual subjects and grading thresholds. Never sum subject marks
or convert words into digits to fill a missing printed total. For maximumMarks also supply
totals.maximumMarksEvidence by quoting the explicitly printed overall maximum and its context.
If the overall maximum is absent, return totals.subjectMaximums only when every subject or
non-overlapping component included in the printed aggregate obtained has an explicitly printed
maximum. Each entry must contain subject, maximumMarks, and evidence quoting that printed maximum.
Set totals.subjectMaximumsComplete true only when the entries cover exactly that aggregate's scope.
Include repeated subject names with distinct year/paper qualifiers as needed. Exclude alternate
papers, repeated columns, subtotals, internal/external marks already included in a subject total,
and subjects excluded from the obtained aggregate. Never assume a maximum or return subject scores.
For a Marks Memo only, return memoType as one of """ + ", ".join(MEMO_TYPES) + """ and
memoPeriod as the printed semester/year/part, without guessing. Omit absent, illegible or
ambiguous values. Never return unrelated fields, signatures or raw OCR text."""


def normalized(value):
    return " ".join(re.findall(r"\w+", (value or "").casefold()))


def recognized_type(value):
    key = normalized(value)
    return ALIASES.get(key) or next((kind for kind in TYPES if normalized(kind) == key), None)


def intermediate_stream(qualification, subjects):
    if not is_intermediate(qualification) or not isinstance(subjects, list):
        return None
    aliases = {"maths": "mathematics", "math": "mathematics", "political science": "civics"}
    names = set()
    for subject in subjects:
        name = re.sub(r"\s+(?:paper\s+)?(?:[12]|i{1,2})(?:\s*[ab])?$", "", normalized(text(subject)))
        names.add(aliases.get(name, name))
    return INTERMEDIATE_STREAMS.get(frozenset(names))


def is_intermediate(qualification):
    return bool(re.search(r"\bintermediate\b", normalized(qualification)))


def printed_intermediate_stream(value, evidence):
    group = normalized(value)
    if not group:
        return None
    printed = normalized(text(evidence))
    prefix = r"(?:(?:subject )?group|stream|specialization|branch|course group)\s+"
    explicit = re.sub(rf"^{prefix}", "", printed)
    standard = {code.casefold(): code for code in INTERMEDIATE_STREAMS.values()}
    code = standard.get(group.replace(" ", ""))
    if code:
        return code if explicit.replace(" ", "") == code.casefold() else None
    # A custom stream requires a complete, labelled name, not a short OCR fragment.
    if explicit == group and explicit != printed and len(group.replace(" ", "")) >= 3:
        return value
    return None


def number(value):
    value = marks_text(value)
    if value and re.fullmatch(r"\d{1,3}(?:,\d{3})+(?:\.\d+)?", value):
        value = value.replace(",", "")
    if value and re.fullmatch(r"[0-9]{1,9}(?:\.[0-9]{1,6})?", value):
        return Decimal(value)


def marks_text(value):
    return str(value) if type(value) in (int, float) else text(value)


MARKS_RECOVERY_PROMPT = """Read the uploaded academic record and look for the explicitly printed
overall marks obtained and maximum marks. Inspect every page, including the results summary and total row.
Return JSON with totals.marksObtained, fieldLabels.marksObtained if captioned, and totals.maximumMarks
with totals.maximumMarksEvidence quoting the printed overall maximum in context.
When the overall maximum is absent, return totals.subjectMaximums with subject, maximumMarks and
evidence for each printed maximum and totals.subjectMaximumsComplete true only when those entries
cover exactly the printed obtained total. Give repeated subjects distinct printed year or paper
qualifiers. Exclude duplicate coverage, electives outside that total and intermediate subtotals.
Never sum obtained marks, convert words to digits, report subject scores, or guess a maximum."""

STREAM_RECOVERY_PROMPT = """Inspect the Intermediate certificate, especially the subject table.
Return a JSON object. If a group or branch is explicitly named, put it in fields.specialization,
quote the full printed group line in printedStreamEvidence, and use fieldLabels.specialization only
for its actual caption. Ignore partial group codes and sentence fragments. Always return the
explicitly printed core subject names in streamSubjects. Read all pages, including subject tables
split by year or paper. Exclude languages, optional papers and subject marks.
Do not guess or infer a group."""

def percent(value):
    value = text(value)
    parsed = number(value.removesuffix("%").strip()) if value else None
    return f"{value.removesuffix('%').strip()}%" if parsed is not None and parsed <= 100 else None


def numeric_evidence(evidence, value):
    return value is not None and any(number(token.replace(",", "")) == value
        for token in re.findall(r"\d[\d,]*(?:\.\d+)?", text(evidence) or ""))


def maximum_marks(totals):
    maximum = number(totals.get("maximumMarks"))
    if maximum and numeric_evidence(totals.get("maximumMarksEvidence"), maximum):
        return maximum, "printed"
    items = totals.get("subjectMaximums")
    if totals.get("subjectMaximumsComplete") is not True or not isinstance(items, list) or not 1 <= len(items) <= 100:
        return None, None
    names, maximum = set(), Decimal(0)
    for item in items:
        if not isinstance(item, dict):
            return None, None
        subject = normalized(text(item.get("subject")))
        marks = number(item.get("maximumMarks"))
        if not subject or subject in names or not marks or not numeric_evidence(item.get("evidence"), marks):
            return None, None
        names.add(subject)
        maximum += marks
    return maximum, "subjectMaximums"


def percentage(fields, totals, maximum, maximum_source):
    printed = percent(fields.get("percentage"))
    if printed:
        return {"source": "printed", "value": printed}
    obtained = number(totals.get("marksObtained"))
    if obtained is not None and maximum and obtained <= maximum:
        value = (obtained * 100 / maximum).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        formatted = format(value.normalize(), "f")
        return {"source": "calculated", "value": f"{formatted}%",
                "marksObtained": marks_text(totals["marksObtained"]), "maximumMarks": format(maximum, "f"),
                "maximumSource": maximum_source}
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
            caption = normalized(printed_label)
            if (key == "fatherName" or caption == normalized(value) or caption in
                    {"mr", "mrs", "ms", "shri", "smt", "passed", "placed in", "certified that",
                     "this is to certify that", "held in"} or
                    (key == "passingYear" and re.search(r"\bmonth\b", caption))):
                printed_label = None
            details.append({"fieldKey": key, "label": printed_label or label, "value": value})
    return {"documentType": kind, "title": title_for(kind, text(fields.get("qualification")), metadata),
            "details": details, "education": metadata}


def extract(payload):
    kind = recognized_type(text(payload.get("documentType")))
    if not kind:
        return None
    fields = payload.get("fields")
    fields = dict(fields) if isinstance(fields, dict) else {}
    fields.pop("dateOfBirth", None)
    totals = payload.get("totals")
    totals = dict(totals) if isinstance(totals, dict) else {}
    if number(totals.get("marksObtained")) is None and number(fields.get("marksObtained")) is not None:
        totals["marksObtained"] = fields["marksObtained"]
    labels = payload.get("fieldLabels")
    labels = dict(labels) if isinstance(labels, dict) else {}
    if kind in ATTENDANCE_TYPES:
        qualification = text(fields.get("qualification")) or ""
        if re.fullmatch(r"(?:classes?\s+)?(?:[IVXLCDM]+|\d+)(?:st|nd|rd|th)?\s*(?:\bto\b|\bthrough\b|[-–])\s*(?:[IVXLCDM]+|\d+)(?:st|nd|rd|th)?(?:\s+classes?)?", qualification, re.I):
            if not text(fields.get("classesAttended")):
                fields["classesAttended"] = qualification
            fields.pop("qualification", None)
        if payload.get("passingYearSource") != "passing":
            fields.pop("passingYear", None)
    if re.search(r"\bdistrict\b", normalized(text(labels.get("institutionCity")))):
        if not text(fields.get("institutionDistrict")):
            fields["institutionDistrict"] = fields.get("institutionCity")
            labels["institutionDistrict"] = labels.get("institutionCity")
        fields.pop("institutionCity", None)
        labels.pop("institutionCity", None)
    qualification = text(fields.get("qualification"))
    specialization = text(fields.get("specialization"))
    if qualification and (branch := re.fullmatch(
        r"((?:[BM][. ]?\s*(?:Tech|E|Sc|Com)|MBA|MCA)\.?)\s*\(([^()]+)\)", qualification, re.I
    )) and not re.fullmatch(r"hons?\.?|honou?rs|general", branch[2].strip(), re.I):
        fields["qualification"] = qualification = branch[1]
        fields["specialization"] = specialization = specialization or branch[2].strip()
    if is_intermediate(qualification):
        if printed_stream := printed_intermediate_stream(specialization, payload.get("printedStreamEvidence")):
            fields["specialization"] = printed_stream
        else:
            fields.pop("specialization", None)
            labels.pop("specialization", None)
        if kind not in ATTENDANCE_TYPES and not fields.get("specialization") and (
            stream := intermediate_stream(qualification, payload.get("streamSubjects"))
        ):
            fields["specialization"] = stream
            labels["specialization"] = "Stream (inferred)"
    if normalized(text(fields.get("institutionCity"))) == normalized(text(fields.get("institution"))):
        fields.pop("institutionCity", None)
    if normalized(text(labels.get("institutionCity"))) == normalized(text(labels.get("institution"))):
        labels.pop("institutionCity", None)
    for key in ("qualification", "specialization", "institution", "institutionCity", "institutionDistrict", "board"):
        value, caption = normalized(text(fields.get(key))), normalized(text(labels.get(key)))
        if value and re.search(rf"(?<!\w){re.escape(value)}(?!\w)", caption):
            labels.pop(key, None)
    if re.fullmatch(r"(?:this is to )?(?:certify|certified)(?: that)?", normalized(text(labels.get("studentName")))):
        labels.pop("studentName", None)
    if re.search(r"\b(?:principal|headmaster|headmistress|signatory)\b", normalized(text(labels.get("institution")))) or (
        normalized(text(labels.get("institution"))) == "belonging to"
    ):
        labels.pop("institution", None)
    if roll_label := text(labels.get("rollNumber")):
        labels["rollNumber"] = re.sub(r"^bearing\s+", "", roll_label, flags=re.I)
    if re.search(r"(?<!\d)(?:18|19|20|21)\d{2}(?!\d)", text(labels.get("passingYear")) or ""):
        labels.pop("passingYear", None)
    if kind not in RESULT_TYPES:
        if not numeric_evidence(totals.get("marksObtainedEvidence"), number(totals.get("marksObtained"))):
            totals.pop("marksObtained", None)
        printed = percent(fields.get("percentage"))
        if not printed or not numeric_evidence(totals.get("percentageEvidence"), number(printed.removesuffix("%"))):
            fields.pop("percentage", None)
    maximum, maximum_source = maximum_marks(totals)
    obtained = number(totals.get("marksObtained"))
    if obtained is None or (maximum and obtained > maximum):
        maximum = maximum_source = None
    math = percentage(fields, totals, maximum, maximum_source)
    fields["percentage"] = math.get("value")
    fields["marksObtained"] = marks_text(totals.get("marksObtained")) if number(totals.get("marksObtained")) is not None else None
    fields.pop("marksInWords", None)
    if (fields.get("percentage") or fields.get("marksObtained")) and not re.search(
            r"\b(?:class|division|distinction)\b", normalized(text(fields.get("grade")))):
        fields.pop("grade", None)
    metadata = {"schema": "education-v1", **({"percentage": math} if math else {})}
    if maximum is not None:
        metadata["maximumMarks"] = format(maximum, "f")
    if kind == MARKS:
        fields.pop("studyPeriod", None)
        fields.pop("classesAttended", None)
        memo = normalized(text(payload.get("memoType")))
        metadata["memoType"] = next((entry for entry in MEMO_TYPES if normalized(entry) == memo), "Type Unclassified")
        if period := text(payload.get("memoPeriod")):
            metadata["memoPeriod"] = period
            if metadata["memoType"] != "Semester-wise" and not text(fields.get("passingYear")):
                fields["passingYear"] = period
                labels["passingYear"] = "Exam year"
    if payload.get("passingYearSource") == "exam" and not text(labels.get("passingYear")):
        labels["passingYear"] = "Exam year"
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
