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

export const medicalRows = (records, details, profiles) => typeWiseRows(records, details, profiles, {
  kinds: MEDICAL_KINDS, fallback: "Medical record",
  names: (valueOf) => [valueOf("patientName"), valueOf("donorName")],
  date: (valueOf) => valueOf("donationDate") || valueOf("prescriptionDate") || valueOf("reportDate") || valueOf("dischargeDate")
    || valueOf("sampleDate"),
  place: (valueOf) => valueOf("bloodBank") || valueOf("facility") || valueOf("laboratory") || valueOf("prescriber"),
});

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
