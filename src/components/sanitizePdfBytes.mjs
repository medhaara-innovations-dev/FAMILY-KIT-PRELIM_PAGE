const pdfHeader = /%PDF-\d\.\d/;
const pdfEnd = /^%%EOF(?=[ \t\r\n{\[]|$)/gm;
const pdfWhitespace = /^[\x00\t\n\f\r ]*$/;
const malformed = () => new Error("This PDF is incomplete or contains more than one PDF. Choose a fresh copy of a single PDF.");
const latin = new TextDecoder("latin1");

function trimPdf(bytes, source) {
  const start = source.search(pdfHeader);
  if (start < 0) throw malformed();
  const ends = [...source.matchAll(pdfEnd)].filter(({ index }) => index > start);
  if (!ends.length) throw malformed();
  if (ends.some(({ index }) => /^\s*%PDF-\d\.\d/.test(source.slice(index + 5)))) throw malformed();
  const end = ends.at(-1).index + 5;
  if (start === 0 && pdfWhitespace.test(source.slice(end))) return bytes;
  if (source.slice(ends[0].index + 5).search(pdfHeader) >= 0) throw malformed();
  return bytes.subarray(start, end);
}

export function sanitizePdfBytes(bytes) {
  const source = latin.decode(bytes);
  if (source.startsWith("%PDF-")) return trimPdf(bytes, source);
  const firstBoundary = /^--([^\r\n]{1,70})\r?\n/m.exec(source.slice(0, 2048));
  if (!firstBoundary) return trimPdf(bytes, source);
  const boundary = firstBoundary[1].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const lines = [...source.matchAll(new RegExp(`^--${boundary}(--)?[ \\t]*(?:\\r?\\n|$)`, "gm"))];
  if (lines.length < 2 || !lines.at(-1)[1]) throw malformed();
  const pdfs = [];
  for (let index = 0; index < lines.length - 1; index += 1) {
    const start = lines[index].index + lines[index][0].length;
    const boundaryStart = lines[index + 1].index;
    const separator = source.slice(boundaryStart - 2, boundaryStart);
    const end = boundaryStart - (separator === "\r\n" ? 2 : separator.endsWith("\n") ? 1 : 0);
    const part = source.slice(start, end);
    const split = /\r?\n\r?\n/.exec(part);
    if (!split) continue;
    const headers = part.slice(0, split.index);
    const bodyStart = start + split.index + split[0].length;
    const body = source.slice(bodyStart, end);
    const pdfPart = /^(?:content-type:\s*application\/pdf\b|content-disposition:.*filename\*?=.*\.pdf\b)/im.test(headers);
    const transferEncoding = headers.match(/^content-transfer-encoding:\s*([^\s;]+)/im)?.[1].toLowerCase();
    if (pdfPart && transferEncoding === "base64") {
      let decoded;
      try { decoded = Uint8Array.from(atob(body.replace(/\s/g, "")), char => char.charCodeAt(0)); }
      catch { throw malformed(); }
      pdfs.push(trimPdf(decoded, latin.decode(decoded)));
    } else if (pdfPart || body.startsWith("%PDF-")) {
      pdfs.push(trimPdf(bytes.subarray(bodyStart, end), body));
    }
  }
  if (pdfs.length !== 1) throw malformed();
  return pdfs[0];
}
