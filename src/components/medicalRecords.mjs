import { kindOf, printedDate, typeWiseRows } from "./typeWiseRecords.mjs";

/*
 * Documents → Medical Records: record types, and one row per record listed under its patient (the name on the
 * prescription, report or discharge summary), or the profile it was saved under.
 */
// [id, full name (group headers, type list), short name (tiles, chips), how it is recognised]; "other" catches the rest.
export const MEDICAL_KINDS = [
  ["discharge", "Discharge Summaries", "Discharge", /\b(?:discharge|admission|hospitali[sz]ation|case sheet)\b/i],
  ["prescriptions", "Prescriptions", "Prescriptions", /\b(?:prescriptions?|rx)\b/i],
  ["vaccination", "Vaccinations", "Vaccination", /\b(?:vaccin\w*|immuni[sz]ation)\b/i],
  ["blood", "Blood Donations", "Blood Donation", /\bblood\s*donat\w*|\b(?:blood\s*)?donor\s*(?:card|certificate)\b/i],
  ["imaging", "Scans & Imaging", "Scans", /\b(?:x[- ]?rays?|mri|ct|scans?|ultrasound|sonography|usg|ecg|ekg|echo\w*|radiology|mammogra\w*|doppler)\b/i],
  ["labs", "Lab Reports", "Lab Reports",
    /\b(?:lab(?:oratory)?|blood|test reports?|pathology|cbc|lipid|thyroid|urine|sugar|glucose|hba1c|haemogram|hemogram)\b/i],
  ["other", "Other Medical Records", "Other", null],
];
// Blood Donations always has a tile, so its history is easy to find before the first certificate.
export const MEDICAL_ALWAYS = ["prescriptions", "labs", "imaging", "blood"];
export const medicalKindOf = (item) => kindOf(item, MEDICAL_KINDS);

// Page kinds of a medical bundle (the scanner's medical_bundles.py) → Medical Records types. Hospital bill pages stay
// inside the bundle without an entry of their own.
const SECTION_TYPES = { "Discharge Summary": "discharge", Prescription: "prescriptions", "Lab Report": "labs", "Scan Report": "imaging",
  "Medical Report": "other" };
const typeOrder = MEDICAL_KINDS.map(([id]) => id);
const shortName = (type) => MEDICAL_KINDS.find(([id]) => id === type)?.[2] || "Other";

// [[3, 6], [9, 9]] → "Pages 3–6, 9"; [[7, 7]] → "Page 7".
export const pagesText = (ranges) => `${ranges.length === 1 && ranges[0][0] === ranges[0][1] ? "Page" : "Pages"} ${
  ranges.map(([from, to]) => from === to ? `${from}` : `${from}–${to}`).join(", ")}`;

/**
 * One patient's hospital papers saved together (validation.medicalBundle): its parts by Medical Records type, in
 * type order — [{ type, name (the printed kind), ranges: [[from, to]], date }] — and its page count; null otherwise.
 */
export function bundleParts(item) {
  const validation = item?.validation;
  if (!validation?.medicalBundle || !Array.isArray(validation.medicalSections)) return null;
  const parts = new Map();
  for (const { kind, from, to, date } of validation.medicalSections) {
    const type = SECTION_TYPES[kind];
    if (!type || !(from >= 1) || !(to >= from)) continue;
    const part = parts.get(type) || { type, name: kind, ranges: [], date: "" };
    part.ranges.push([from, to]);
    if (!part.date && date) part.date = date;
    parts.set(type, part);
  }
  if (!parts.size) return null;
  return { parts: [...parts.values()].sort((a, b) => typeOrder.indexOf(a.type) - typeOrder.indexOf(b.type)), pageCount: validation.pageCount };
}

// Everything in a bundle by printed kind, in page order (hospital bills included): [{ name, ranges }].
export function bundleContents(item) {
  const contents = new Map();
  for (const { kind, from, to } of item?.validation?.medicalBundle && Array.isArray(item.validation.medicalSections)
    ? item.validation.medicalSections : []) {
    if (!kind || !(from >= 1) || !(to >= from)) continue;
    if (!contents.has(kind)) contents.set(kind, { name: kind, ranges: [] });
    contents.get(kind).ranges.push([from, to]);
  }
  return [...contents.values()];
}

/*
 * A bundle is one row under its main type: "Hospital stay" when it has a discharge summary, listing its parts; else its
 * largest part (as the scanner reads it), described like every other part ("Pages 1–4 of 6 • hospital", with that
 * part's printed date). Each other part also lists under its own type ("Pages 3–6 of hospital stay", or "Page 2 of 3"
 * without a discharge summary), opening the same document at that page; part rows are marked part so totals count the
 * document once. A row without its own printed date uses the record's date, else the first part date read.
 */
function withBundleParts(row) {
  const bundle = !row.pending && bundleParts(row.items[0]);
  if (!bundle) return [row];
  const pages = (part) => part.ranges.reduce((total, [from, to]) => total + to - from + 1, 0);
  const stay = bundle.parts.some(({ type }) => type === "discharge");
  const main = stay ? bundle.parts.find(({ type }) => type === "discharge")
    : bundle.parts.reduce((best, part) => pages(part) > pages(best) ? part : best);
  const of = stay ? "hospital stay" : bundle.pageCount;
  const bundleDate = row.date || bundle.parts.find(({ date }) => date)?.date || "";
  return [
    { ...row, type: main.type, company: stay ? "Hospital stay" : row.company,
      plan: [stay ? bundle.parts.map(({ type }) => shortName(type)).join(" · ") : `${pagesText(main.ranges)} of ${of}`, row.place]
        .filter(Boolean).join(" • "),
      date: main.date || bundleDate,
      bundle: { pageCount: bundle.pageCount, types: bundle.parts.map(({ type }) => type) } },
    ...bundle.parts.filter((part) => part !== main).map((part) => ({
      ...row, id: `${row.id}#${part.type}`, type: part.type, company: part.name,
      plan: [`${pagesText(part.ranges)} of ${of}`, row.place].filter(Boolean).join(" • "),
      date: part.date || bundleDate, page: part.ranges[0][0], part: true,
    })),
  ];
}

export const medicalRows = (records, details, profiles) => typeWiseRows(records, details, profiles, {
  kinds: MEDICAL_KINDS, fallback: "Medical record",
  names: (valueOf) => [valueOf("patientName"), valueOf("donorName")],
  date: (valueOf) => valueOf("donationDate") || valueOf("prescriptionDate") || valueOf("reportDate") || valueOf("dischargeDate")
    || valueOf("sampleDate"),
  place: (valueOf) => valueOf("bloodBank") || valueOf("facility") || valueOf("laboratory") || valueOf("prescriber"),
}).flatMap(withBundleParts);

// Printed donation dates are read like every other printed date in these sections.
export const donationDate = printedDate;

// Well-known hospital names that stay in capitals.
const ACRONYMS = new Set(["AIIMS", "KIMS", "NIMS", "ESI", "ESIC", "CMC", "AIG", "PGI", "PGIMER", "JIPMER", "IMA", "SVIMS", "MGM"]);
const SMALL_WORDS = new Set(["of", "and", "the", "for", "in", "at", "by", "on"]);
// Short words without vowels that are not acronyms.
const PLAIN_WORDS = new Set(["ST", "DR", "MR", "MRS", "MS", "SMT"]);
/**
 * A name printed in capitals ("INDIAN RED CROSS SOCIETY BLOOD CENTER") reads in title case ("Indian Red Cross Society
 * Blood Center"); short words without vowels ("NTR") and well-known names ("AIIMS") stay in capitals. Mixed case is kept.
 */
export function readableName(value) {
  const name = String(value ?? "").trim();
  if (!/[A-Z]/.test(name) || /[a-z]/.test(name)) return name;
  let first = true;
  return name.replace(/(['’]?)([A-Z]+)/g, (_, apostrophe, word) => {
    const start = first;
    first = false;
    if (apostrophe) return apostrophe + word.toLowerCase();
    if (ACRONYMS.has(word) || (word.length <= 5 && !/[AEIOUY]/.test(word) && !PLAIN_WORDS.has(word))) return word;
    const lower = word.toLowerCase();
    return !start && SMALL_WORDS.has(lower) ? lower : lower[0].toUpperCase() + lower.slice(1);
  });
}
// "voluntary" / "VOLUNTARY" → "Voluntary".
const capitalised = (value) => { const text = readableName(value); return text && text[0].toUpperCase() + text.slice(1); };

/**
 * Documents → Medical Records → Blood Donations: one row per donation certificate, under its donor (the name on the
 * certificate, or the profile it was saved under), with the donation date ("YYYY-MM-DD" when it reads as a date), the blood
 * bank or camp and its city, and the kind of donation when the certificate says (Voluntary, Replacement).
 */
export function bloodDonationRows(records, details, profiles) {
  const donations = records.filter((item) => medicalKindOf(item) === "blood");
  return medicalRows(donations, details, profiles).map((row) => {
    const item = row.items[0];
    const extracted = item.sharedDetails?.extracted || details.get(item.documentId);
    const valueOf = (key) => String(extracted?.details?.find(({ fieldKey }) => fieldKey === key)?.value ?? "").trim();
    return {
      ...row, item, date: donationDate(row.date),
      place: readableName(valueOf("bloodBank") || valueOf("facility") || valueOf("organisation")),
      city: readableName(valueOf("bloodBankCity")),
      purpose: capitalised(valueOf("donationType")),
    };
  }).sort((a, b) => b.date.localeCompare(a.date));
}

/**
 * The Blood Donations history: certificate rows (bloodDonationRows) and donations added without a certificate
 * (listBloodDonations). A donation keeps what was typed in, and shows its linked certificate when the certificate is still
 * listed (it stays one row). Donations of profiles no longer in the family are left out. Newest first.
 * ownIds: the profiles whose donations are listed (Me and the family members the account manages).
 */
export function bloodHistoryRows(certificateRows, donations, ownIds) {
  const certificates = new Map(certificateRows.filter(({ pending }) => !pending).map((row) => [row.item.documentId, row]));
  const linked = new Set();
  const added = donations.filter(({ memberId }) => ownIds.has(memberId)).map((donation) => {
    const certificate = donation.certificateId ? certificates.get(donation.certificateId) : null;
    if (certificate) linked.add(certificate.id);
    return {
      id: donation.donationId, memberId: donation.memberId, donation, item: certificate?.item || null,
      date: donation.donationDate, place: readableName(donation.place) || certificate?.place || "",
      // The certificate's city goes with the certificate's blood bank, not a place typed in by hand.
      city: donation.place ? "" : certificate?.city || "", purpose: donation.donatedFor || "",
    };
  });
  return [...added, ...certificateRows.filter(({ id }) => !linked.has(id))].sort((a, b) => b.date.localeCompare(a.date));
}
