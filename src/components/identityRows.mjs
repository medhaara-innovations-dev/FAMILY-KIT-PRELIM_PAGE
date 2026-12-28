import { bankDocumentLabel } from "./bankAccounts.mjs";
import { normalizedBirthDate } from "./extractedFieldDisplay.mjs";

/*
 * Documents → Identity & Personal → one type (PAN Card, Aadhaar Card, Bank Accounts…): one row per document, with the
 * family member it belongs to, its masked number, and the expiry (Passport, Driving Licence) or bank and IFSC (Bank
 * Accounts) when the saved details have them.
 */
export const NUMBER_LABELS = {
  "Aadhaar Card": "Aadhaar Number", "PAN Card": "PAN Number", "Driving Licence": "Licence Number", Passport: "Passport Number",
  "Voter Card": "Voter ID Number", "Ration Card": "Ration Card Number", "Birth Certificate": "Registration Number",
  "Caste Certificate": "Certificate Number", "Income Certificate": "Certificate Number", "EWS Certificate": "Certificate Number",
  "Bank Accounts": "Account Number",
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
// The number fields the scanner reads its list summary from (identity_list_summary), in the same order.
const NUMBER_KEYS = ["pan number", "licence number", "voter card number", "passport number", "registration number",
  "caste certificate number", "certificate number", "account number", "rice card number",
  "pan last four", "licence last four", "passport last four"];
// A shared document has no list summary, so take the last four characters from its shared details.
function sharedSuffix(extracted) {
  const values = new Map((Array.isArray(extracted?.details) ? extracted.details : [])
    .filter((row) => row && typeof row.label === "string")
    .map((row) => [row.fieldKey || row.label.toLowerCase(), clean(row.value)]));
  const number = clean(extracted?.aadhaar?.lastFourDigits) || NUMBER_KEYS.map((key) => values.get(key)).find(Boolean) || "";
  const identifier = number.replace(/[^A-Za-z0-9]/g, "");
  return identifier.length >= 4 ? identifier.slice(-4) : "";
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
    const suffix = (bank ? item.bankSummary?.suffix : "") || item.identitySummary?.identifierSuffix ||
      (item.sharedDetails ? sharedSuffix(item.sharedDetails.extracted) : "");
    const expiries = type === "Passport" ? [valueOf("expiryDate")]
      : type === "Driving Licence" ? [valueOf("nonTransportValidity"), valueOf("transportValidity")] : [];
    const expiry = expiries.map((value) => normalizedBirthDate(value)).filter((value) => value.length === 10).sort().pop() || "";
    return {
      id: item.documentId, item, memberId: item.memberId,
      name: profile?.name || clean(item.identitySummary?.holderName) || clean(item.bankSummary?.holders) || item.fileName || "Family member",
      relation: profile?.label || (item.sharedSource ? "Shared" : ""),
      profile,
      numberLabel: NUMBER_LABELS[type] || "Number",
      masked: maskedNumber(type, suffix),
      // Only the owner's ready scans can be read back in full.
      reveal: item.scanStatus === "READY" && !item.sharedSource && !item.reviewPending ? REVEAL_ACTIONS[type] || null : null,
      expiry: expiry ? { date: expiry, expired: expiry < today } : null,
      bank: bank ? { name: clean(item.bankSummary?.bankName) || valueOf("bankName"), ifsc: valueOf("ifsc"), paper: paperName(item) } : null,
      // A document still waiting for review reopens the review instead of the viewer.
      pending: Boolean(item.reviewPending),
    };
  }).sort((a, b) => order(a.memberId) - order(b.memberId) || a.name.localeCompare(b.name));
}
