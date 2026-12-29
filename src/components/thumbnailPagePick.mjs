/*
 * Which page a Money thumbnail shows (trial in Documents → Money, not the Card Wallet). A PDF whose first page is only a
 * letterhead or blank shows the first page with content instead, and some papers show their key page when the PDF has
 * text: an income tax return's acknowledgement, or a bank statement's page with the account number.
 * Modes: "blank" skips empty pages only; "tax" and "bank" look for their key page first.
 */
export const PAGE_TEXT = {
  tax: /income\s+tax\s+return\s+acknowledge?ment|\bITR[\s-]?V\b|acknowledge?ment\s+of\s+(?:filing|income\s+tax\s+return)/i,
  bank: /statement\s+of\s+(?:your\s+)?account|\baccount\s*(?:no|number)\b|\ba\/c\.?\s*(?:no|number)\b/i,
};
export const TEXT_PAGES = 10; // pages searched for the key page
export const INK_PAGES = 3; // pages tried when skipping empty ones
export const MIN_INK = 0.015; // share of the page body that must be ink for the page to count as content

/**
 * Share of a rendered page's body (below the top fifth, where a letterhead sits) that is ink: pixels clearly darker than
 * the paper. The paper level is read from the page itself, so grey camera scans are judged like white PDFs.
 * data: RGBA pixels (canvas ImageData.data); width, height: their size.
 */
export function inkRatio(data, width, height) {
  const histogram = new Uint32Array(256);
  let total = 0;
  for (let y = Math.floor(height / 5); y < height; y += 2) {
    for (let x = 0; x < width; x += 2) {
      const i = (y * width + x) * 4;
      const light = data[i + 3] < 128 ? 255 : Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
      histogram[light] += 1;
      total += 1;
    }
  }
  if (!total) return 0;
  let paper = 255;
  for (let seen = 0, level = 255; level >= 0; level -= 1) {
    seen += histogram[level];
    if (seen >= total * 0.1) { paper = level; break; }
  }
  let ink = 0;
  for (let level = 0; level < Math.max(0, paper - 64); level += 1) ink += histogram[level];
  return ink / total;
}
