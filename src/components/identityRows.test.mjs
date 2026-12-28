import assert from "node:assert/strict";
import test from "node:test";
import { identityRows, maskedNumber, pluralType } from "./identityRows.mjs";

const profiles = [{ id: "all-family", label: "All Family" }, { id: "PROFILE#SELF", name: "Ravi Kumar", label: "Me" },
  { id: "m1", name: "Sita Devi", label: "Spouse" }];
const today = "2026-12-26";
const details = (fields) => ({ details: Object.entries(fields).map(([fieldKey, value]) => ({ fieldKey, value })) });

test("masked numbers read like the real ones", () => {
  assert.equal(maskedNumber("PAN Card", "450E"), "XXXXXX450E");
  assert.equal(maskedNumber("Aadhaar Card", "1234"), "XXXX XXXX 1234");
  assert.equal(maskedNumber("Passport", "4567"), "XXXX4567");
  assert.equal(maskedNumber("Driving Licence", "1234"), "XXXX1234");
  assert.equal(maskedNumber("PAN Card", ""), "");
  assert.equal(pluralType("PAN Card"), "PAN Cards");
  assert.equal(pluralType("Bank Accounts"), "Bank Accounts");
});

test("PAN rows: family order, masked number, reveal only for the owner's ready scans", () => {
  const rows = identityRows([
    { documentId: "p2", memberId: "m1", scanStatus: "READY", identitySummary: { identifierSuffix: "980N" } },
    { documentId: "p1", memberId: "PROFILE#SELF", scanStatus: "READY", identitySummary: { identifierSuffix: "450E" } },
    { documentId: "p3", memberId: "shared:x", scanStatus: "READY", sharedSource: { id: "s" }, identitySummary: { holderName: "Lakshmi", identifierSuffix: "111A" } },
    { documentId: "p4", memberId: "m1", reviewPending: true },
  ], profiles, "PAN Card", null, today);
  assert.deepEqual(rows.map(({ id }) => id), ["p1", "p2", "p4", "p3"]);
  assert.equal(rows[0].name, "Ravi Kumar");
  assert.equal(rows[0].relation, "Me");
  assert.equal(rows[0].masked, "XXXXXX450E");
  assert.equal(rows[0].reveal, "revealPan");
  assert.equal(rows[3].name, "Lakshmi");
  assert.equal(rows[3].relation, "Shared");
  assert.equal(rows[3].reveal, null);
  assert.equal(rows[2].pending, true);
});

test("passport and licence expiry; Aadhaar reveal asks for the PIN", () => {
  const extracted = new Map([["pp", details({ expiryDate: "12/03/2029" })],
    ["dl", details({ nonTransportValidity: "2025-06-30", transportValidity: "" })]]);
  const [passport] = identityRows([{ documentId: "pp", memberId: "m1", scanStatus: "READY" }], profiles, "Passport", extracted, today);
  assert.deepEqual(passport.expiry, { date: "2029-03-12", expired: false });
  const [licence] = identityRows([{ documentId: "dl", memberId: "m1", scanStatus: "READY" }], profiles, "Driving Licence", extracted, today);
  assert.deepEqual(licence.expiry, { date: "2025-06-30", expired: true });
  const [aadhaar] = identityRows([{ documentId: "a", memberId: "m1", scanStatus: "READY", identitySummary: { identifierSuffix: "1234" } }],
    profiles, "Aadhaar Card", null, today);
  assert.equal(aadhaar.reveal, "aadhaar");
  assert.equal(aadhaar.expiry, null);
});

test("bank rows: bank, IFSC, the kind of proof and the account's last four digits", () => {
  const extracted = new Map([["chq", details({ ifsc: "SBIN0001234" })]]);
  const [row] = identityRows([{ documentId: "chq", memberId: "PROFILE#SELF", scanStatus: "READY", subcategory: "Cancelled Cheque",
    bankSummary: { bankName: "State Bank of India", suffix: "4521", documentKind: "Cancelled Cheque" } }], profiles, "Bank Accounts", extracted, today);
  assert.equal(row.masked, "XXXX4521");
  assert.equal(row.numberLabel, "Account Number");
  assert.deepEqual(row.bank, { name: "State Bank of India", ifsc: "SBIN0001234", paper: "Cancelled Cheque" });
  assert.equal(row.reveal, "revealBankAccount");
});

test("shared identity documents show the masked number from their shared details", () => {
  const shared = (documentId, extracted) => ({ documentId, memberId: "shared:PROFILE#SELF", scanStatus: "READY",
    sharedSource: { memberId: "PROFILE#SELF", documentId }, sharedDetails: { scanStatus: "READY", extracted } });
  const pan = (value) => ({ documentType: "PAN Card", details: [{ label: "Name", value: "Ravi" }, { label: "PAN Number", value }] });
  // The sharing service sends the scanner's masked PAN ("•••• 234F"), never the full number.
  const rows = identityRows([shared("s1", pan("•••• 234F")), shared("s2", pan("AB 1")), shared("s3", { details: [] })],
    profiles, "PAN Card", null, "2026-12-28");
  assert.deepEqual(rows.map(({ id, masked, reveal }) => [id, masked, reveal]),
    [["s1", "XXXXXX234F", null], ["s2", "", null], ["s3", "", null]]);
  const aadhaar = identityRows([shared("s4", { aadhaar: { lastFourDigits: "4321" } })], profiles, "Aadhaar Card", null, "2026-12-28");
  assert.equal(aadhaar[0].masked, "XXXX XXXX 4321");
});
