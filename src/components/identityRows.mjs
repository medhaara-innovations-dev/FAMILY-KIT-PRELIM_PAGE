import { bankDocumentLabel } from "./bankAccounts.mjs";
import { normalizedBirthDate } from "./extractedFieldDisplay.mjs";

/*
 * Documents → Identity & Personal → one type (PAN Card, Aadhaar Card, Bank Accounts…): one row per document, with the
 * family member it belongs to, its masked number, and the expiry (Passport, Driving Licence) when the saved details
 * have it. Bank Accounts rows show the account number only, like the other types; the kind of proof titles the viewer.
 */
export const NUMBER_LABELS = {
  "Aadhaar Card": "Aadhaar Number", "PAN Card": "PAN Number", "Driving Licence": "Licence Number", Passport: "Passport Number",
  "Voter Card": "Voter ID Number", "Ration Card": "Ration Card Number", "Birth Certificate": "Registration Number",
  "Caste Certificate": "Certificate Number", "Income Certificate": "Certificate Number", "EWS Certificate": "Certificate Number",
  "Bank Accounts": "Account Number",
};
// The row's one-line label ("A/c No: XXXX6102"); the full label above names it for the eye button and the viewer.
export const SHORT_LABELS = {
  "Aadhaar Card": "Aadhaar", "PAN Card": "PAN", "Driving Licence": "DL No", Passport: "Passport No", "Voter Card": "Voter ID",
  "Ration Card": "Ration No", "Birth Certificate": "Reg. No", "Caste Certificate": "Cert. No", "Income Certificate": "Cert. No",
  "EWS Certificate": "Cert. No", "Bank Accounts": "A/c No",
};
// How the full number is read back: a review action, or the PIN-checked Aadhaar reveal.
export const REVEAL_ACTIONS = {
  "Aadhaar Card": "aadhaar", "PAN Card": "revealPan", "Voter Card": "revealVoterId", "Ration Card": "revealRationCard",
  "Caste Certificate": "revealCasteCertificate", "Bank Accounts": "revealBankAccount",
};
// Full lengths, so the masked number reads like the real one (XXXXXX450E for a 10-character PAN).
const LENGTHS = { "PAN Card": 10, "Voter Card": 10, Passport: 8 };

export const pluralType = (type) => /s$/.test(type) ? type : `${type}s`;

export function maskedNumber(type, suffix) {
  const last = String(suffix || "").trim();
  if (!last) return "";
  if (type === "Aadhaar Card") return `XXXX XXXX ${last}`;
  return `${"X".repeat(Math.max(4, (LENGTHS[type] || 0) - last.length))}${last}`;
}

export const formatRevealed = (type, number) => type === "Aadhaar Card" ? number.replace(/(\d{4})(?=\d)/g, "$1 ") : number;

const clean = (value) => String(value ?? "").trim();
// The number fields the scanner reads its list summary from (identity_list_summary), in the same order, plus the
// passport extraction's own key.
const NUMBER_KEYS = ["pan number", "licence number", "voter card number", "passport number", "passportNumber", "registration number",
  "caste certificate number", "certificate number", "account number", "rice card number",
  "pan last four", "licence last four", "passport last four"];
function savedNumber(extracted) {
  const values = new Map((Array.isArray(extracted?.details) ? extracted.details : [])
    .filter((row) => row && typeof row.label === "string")
    .map((row) => [row.fieldKey || row.label.toLowerCase(), clean(row.value)]));
  return clean(extracted?.aadhaar?.lastFourDigits) || NUMBER_KEYS.map((key) => values.get(key)).find(Boolean) || "";
}
// The last four characters of the saved number (a shared document has no list summary). The scanner masks some numbers
// before they leave it ("•••• 234F", or just the last four), so this works on masked values too.
function savedSuffix(extracted) {
  const identifier = savedNumber(extracted).replace(/[^A-Za-z0-9]/g, "");
  return identifier.length >= 4 ? identifier.slice(-4) : "";
}
// The full number, when the saved details carry it unmasked (Driving Licence, Passport, certificates).
function fullSavedNumber(extracted) {
  const number = savedNumber(extracted);
  const identifier = number.replace(/[^A-Za-z0-9]/g, "");
  return !/[*•]/.test(number) && !/^[Xx]{4,}/.test(identifier) && identifier.length > 4 ? number : "";
}
const paperName = (item) => ({ "Bank Account": "Passbook" })[bankDocumentLabel(item)] || bankDocumentLabel(item);

/**
 * records: the type's documents; profiles: family strip profiles ({ id, name, label, connectedPhotoUrl }), in strip order;
 * type: the identity type; details: Map(documentId → extracted) or null while loading; today: "YYYY-MM-DD".
 */
export function identityRows(records, profiles, type, details, today) {
  const order = (memberId) => { const index = profiles.findIndex(({ id }) => id === memberId); return index < 0 ? profiles.length : index; };
  return records.map((item) => {
    const extracted = item.sharedDetails?.extracted || details?.get(item.documentId);
    const valueOf = (key) => clean(extracted?.details?.find(({ fieldKey }) => fieldKey === key)?.value);
    const profile = profiles.find(({ id }) => id === item.memberId);
    const bank = type === "Bank Accounts";
    const suffix = (bank ? item.bankSummary?.suffix : "") || item.identitySummary?.identifierSuffix || savedSuffix(extracted);
    const own = !item.sharedSource;
    const ready = item.scanStatus === "READY" || item.sharedDetails?.scanStatus === "READY";
    // The eye reads the full number: the owner's numbers the scanner masks come from its reveal actions; numbers the
    // saved details already carry in full (also on shared documents) are shown from those.
    const fullNumber = ready && !item.reviewPending && !(own && REVEAL_ACTIONS[type]) ? fullSavedNumber(extracted) : "";
    const expiries = type === "Passport" ? [valueOf("expiryDate")]
      : type === "Driving Licence" ? [valueOf("nonTransportValidity"), valueOf("transportValidity")] : [];
    const expiry = expiries.map((value) => normalizedBirthDate(value)).filter((value) => value.length === 10).sort().pop() || "";
    return {
      id: item.documentId, item, memberId: item.memberId,
      name: profile?.name || clean(item.identitySummary?.holderName) || clean(item.bankSummary?.holders) || item.fileName || "Family member",
      relation: profile?.label || (item.sharedSource ? "Shared" : ""),
      profile,
      numberLabel: NUMBER_LABELS[type] || "Number",
      shortLabel: SHORT_LABELS[type] || "No",
      masked: maskedNumber(type, suffix),
      // Shared documents of those types ask the sharing service, which checks the document is still shared (and, for
      // Aadhaar, the viewer's own PIN).
      reveal: ready && !item.reviewPending && REVEAL_ACTIONS[type] ? own ? REVEAL_ACTIONS[type] : "shared"
        : fullNumber ? "saved" : null,
      fullNumber,
      expiry: expiry ? { date: expiry, expired: expiry < today } : null,
      bank: bank ? { paper: paperName(item) } : null,
      // A document still waiting for review reopens the review instead of the viewer.
      pending: Boolean(item.reviewPending),
    };
  }).sort((a, b) => order(a.memberId) - order(b.memberId) || a.name.localeCompare(b.name));
}
