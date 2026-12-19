"""Extract a single complete PDF from common download wrappers."""

import base64
import binascii
import re

HEADER = re.compile(rb"%PDF-\d\.\d")
EOF = re.compile(rb"(?:^|(?<=[\r\n]))%%EOF(?=[ \t\r\n{\[]|$)")
CONCATENATED = re.compile(rb"\s*%PDF-\d\.\d")
BOUNDARY = re.compile(rb"^--([^\r\n]{1,70})\r?\n", re.M)
PDF_PART = re.compile(rb"^(?:content-type:\s*application/pdf\b|content-disposition:.*filename\*?=.*\.pdf\b)", re.I | re.M)
ENCODING = re.compile(rb"^content-transfer-encoding:\s*([^\s;]+)", re.I | re.M)
INVALID = "This PDF is incomplete or contains more than one PDF. Choose a fresh copy of a single PDF."


def pdf_payload(raw):
    header = HEADER.search(raw)
    if not header:
        raise ValueError(INVALID)
    first_end = last_end = None
    for marker in EOF.finditer(raw, header.end()):
        if CONCATENATED.match(raw, marker.end()):
            raise ValueError(INVALID)
        if first_end is None:
            first_end = marker.end()
        last_end = marker.end()
    if last_end is None:
        raise ValueError(INVALID)
    if header.start() == 0 and not raw[last_end:].strip(b"\x00\t\n\f\r "):
        return raw
    if HEADER.search(raw, first_end):
        raise ValueError(INVALID)
    return raw[header.start():last_end]


def sanitize_pdf_bytes(raw):
    if raw.startswith(b"%PDF-"):
        return pdf_payload(raw)
    match = BOUNDARY.search(raw, 0, min(len(raw), 2048))
    if not match:
        return pdf_payload(raw)
    boundary = re.compile(rb"^--" + re.escape(match[1]) + rb"(--)?[ \t]*(?:\r?\n|$)", re.M)
    parts = list(boundary.finditer(raw))
    if len(parts) < 2 or not parts[-1][1]:
        raise ValueError(INVALID)
    result = None
    for left, right in zip(parts, parts[1:]):
        part = raw[left.end():right.start()].removesuffix(b"\n").removesuffix(b"\r")
        split = re.search(rb"\r?\n\r?\n", part)
        if not split:
            continue
        headers, body = part[:split.start()], part[split.end():]
        pdf_part = PDF_PART.search(headers)
        encoding = ENCODING.search(headers)
        if pdf_part and encoding and encoding[1].lower() == b"base64":
            try:
                body = base64.b64decode(re.sub(rb"\s+", b"", body), validate=True)
            except binascii.Error as exc:
                raise ValueError(INVALID) from exc
        elif not pdf_part and not body.startswith(b"%PDF-"):
            continue
        if result is not None:
            raise ValueError(INVALID)
        result = pdf_payload(body)
    if result is None:
        raise ValueError(INVALID)
    return result
