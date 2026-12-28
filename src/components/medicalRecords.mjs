import { normalizedBirthDate } from "./extractedFieldDisplay.mjs";
import { kindOf, typeWiseRows } from "./typeWiseRecords.mjs";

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

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
/**
 * A printed donation date as "YYYY-MM-DD", or "" when it is not a full, real date. Indian certificates print the day first
 * (14/06/2026, 14.06.2026, 14-Jun-2026, 14th June 2026); June 14, 2026 and 2026-06-14 are read too.
 */
export function donationDate(value) {
  const text = String(value ?? "").trim().replace(/(\d)(?:st|nd|rd|th)\b/gi, "$1").replace(/,/g, " ").replace(/\s+/g, " ");
  const iso = normalizedBirthDate(text.replace(/\./g, "/"));
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const named = text.match(/^(\d{1,2})[ -]([a-z]{3,9})\.?[ -](\d{4})$/i) || text.match(/^([a-z]{3,9})\.? (\d{1,2}) (\d{4})$/i);
  if (!named) return "";
  const [day, name, year] = /^\d/.test(named[1]) ? named.slice(1) : [named[2], named[1], named[3]];
  const month = MONTHS.findIndex((full) => full.startsWith(name.toLowerCase())) + 1; // Jun, June, Sept, September
  const result = normalizedBirthDate(`${year}-${month}-${day}`);
  return /^\d{4}-\d{2}-\d{2}$/.test(result) ? result : "";
}

/**
 * Documents → Medical Records → Blood Donations: one row per donation certificate, under its donor (the name on the
 * certificate, or the profile it was saved under), with the donation date ("YYYY-MM-DD" when it reads as a date), the blood
 * bank or camp, and the kind of donation when the certificate says (Voluntary, Replacement).
 */
export function bloodDonationRows(records, details, profiles) {
  const donations = records.filter((item) => medicalKindOf(item) === "blood");
  return medicalRows(donations, details, profiles).map((row) => {
    const item = row.items[0];
    const extracted = item.sharedDetails?.extracted || details.get(item.documentId);
    const valueOf = (key) => String(extracted?.details?.find(({ fieldKey }) => fieldKey === key)?.value ?? "").trim();
    return {
      ...row, item, date: donationDate(row.date),
      place: valueOf("bloodBank") || valueOf("facility") || valueOf("organisation") || "",
      purpose: valueOf("donationType") || "",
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
      date: donation.donationDate, place: donation.place || certificate?.place || "", purpose: donation.donatedFor || "",
    };
  });
  return [...added, ...certificateRows.filter(({ id }) => !linked.has(id))].sort((a, b) => b.date.localeCompare(a.date));
}
