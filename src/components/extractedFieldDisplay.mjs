export function normalizedBirthDate(value) {
  if (typeof value !== "string") return "";
  const text = value.trim();
  if (/^\d{4}$/.test(text)) return text;
  const yearFirst = text.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:T\d.*)?$/);
  const dayFirst = text.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (!yearFirst && !dayFirst) return "";
  const [year, month, day] = yearFirst ? yearFirst.slice(1) : dayFirst.slice(1).reverse();
  const iso = [year, month.padStart(2, "0"), day.padStart(2, "0")].join("-");
  const date = new Date(iso + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === iso ? iso : "";
}

export function extractedFieldRank(key, label = "") {
  const normalized = (value) => String(value).replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[^a-z0-9]+/gi, " ").trim().toLowerCase();
  const labels = [key, label].map(normalized);
  if (labels.some((value) => /^(name|full name|holder name|cardholder name|student name|candidate name|applicant(?: s)?(?: full)? name|account holder(?: s)? name|family head(?: s)? name|licen[cs]e holder name|policy ?holder(?: name)?|insured name|primary insured(?: name)?)$/.test(value))) return 0;
  if (labels.some((value) => /^(date of birth|birth date|d o b|dob|year of birth)$/.test(value))) return 1;
  return 2;
}

export function displayExtractedField(value, key, label) {
  if (typeof value !== "string") return value;
  const field = [key, label].filter(Boolean).join(" ").replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[^\p{L}\p{N}]+/gu, " ");
  if (extractedFieldRank(key, label) !== 1 && !/\b(?:date|validity|valid (?:until|upto|up to|till))\b/i.test(field)) return value;
  const monthOnly = value.trim().match(/^(\d{4})[-/](0[1-9]|1[0-2])$/);
  if (monthOnly) return `${monthOnly[2]}-${monthOnly[1]}`;
  const iso = normalizedBirthDate(value);
  return iso.length === 10 && new Date(iso + "T00:00:00Z").toISOString().startsWith(iso)
    ? iso.split("-").reverse().join("-") : value;
}
