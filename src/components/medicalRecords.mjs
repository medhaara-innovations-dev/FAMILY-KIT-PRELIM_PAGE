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
  ["imaging", "Scans & Imaging", "Scans", /\b(?:x[- ]?rays?|mri|ct|scans?|ultrasound|sonography|usg|ecg|ekg|echo\w*|radiology|mammogra\w*|doppler)\b/i],
  ["labs", "Lab Reports", "Lab Reports",
    /\b(?:lab(?:oratory)?|blood|test reports?|pathology|cbc|lipid|thyroid|urine|sugar|glucose|hba1c|haemogram|hemogram)\b/i],
  ["other", "Other Medical Records", "Other", null],
];
export const MEDICAL_ALWAYS = ["prescriptions", "labs", "imaging"];
export const medicalKindOf = (item) => kindOf(item, MEDICAL_KINDS);

export const medicalRows = (records, details, profiles) => typeWiseRows(records, details, profiles, {
  kinds: MEDICAL_KINDS, fallback: "Medical record",
  names: (valueOf) => [valueOf("patientName")],
  date: (valueOf) => valueOf("prescriptionDate") || valueOf("reportDate") || valueOf("dischargeDate") || valueOf("sampleDate"),
  place: (valueOf) => valueOf("facility") || valueOf("laboratory") || valueOf("prescriber"),
});
