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

test("PAN rows: family order, masked number; shared rows reveal through the sharing service", () => {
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
  assert.equal(rows[3].reveal, "shared");
  assert.equal(rows[2].pending, true);
  assert.equal(rows[2].reveal, null);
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

test("bank rows: the account's last four digits only, and the kind of proof for the viewer title", () => {
  const extracted = new Map([["chq", details({ ifsc: "SBIN0001234" })]]);
  const [row] = identityRows([{ documentId: "chq", memberId: "PROFILE#SELF", scanStatus: "READY", subcategory: "Cancelled Cheque",
    bankSummary: { bankName: "State Bank of India", suffix: "4521", documentKind: "Cancelled Cheque" } }], profiles, "Bank Accounts", extracted, today);
  assert.equal(row.masked, "XXXX4521");
  assert.equal(row.numberLabel, "Account Number");
  assert.equal(row.shortLabel, "A/c No");
  assert.deepEqual(row.bank, { paper: "Cancelled Cheque" });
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
    [["s1", "XXXXXX234F", "shared"], ["s2", "", "shared"], ["s3", "", "shared"]]);
  const aadhaar = identityRows([shared("s4", { aadhaar: { lastFourDigits: "4321" } })], profiles, "Aadhaar Card", null, "2026-12-28");
  assert.equal(aadhaar[0].masked, "XXXX XXXX 4321");
});

test("the eye reveals numbers the saved details carry in full, on own and shared documents", () => {
  const licence = (value) => ({ documentType: "Driving Licence", details: [{ fieldKey: "licence number", label: "Licence number", value }] });
  const own = { documentId: "d1", memberId: "PROFILE#SELF", scanStatus: "READY", identitySummary: { identifierSuffix: "5659" } };
  const shared = { documentId: "d2", memberId: "shared:PROFILE#SELF", sharedSource: { memberId: "PROFILE#SELF", documentId: "d2" },
    sharedDetails: { scanStatus: "READY", extracted: licence("AP03 2019 0045659") } };
  const pending = { ...own, documentId: "d3", reviewPending: true };
  const details = new Map([["d1", licence("AP03 2019 0045659")], ["d3", licence("AP03 2019 0045659")]]);
  const rows = identityRows([own, shared, pending], profiles, "Driving Licence", details, "2026-12-28");
  assert.deepEqual(rows.map(({ id, masked, reveal, fullNumber }) => [id, masked, reveal, fullNumber]).sort(), [
    ["d1", "XXXX5659", "saved", "AP03 2019 0045659"],
    ["d2", "XXXX5659", "saved", "AP03 2019 0045659"],
    ["d3", "XXXX5659", null, ""],
  ]);
  // Until the owner's details load there is nothing to reveal.
  assert.equal(identityRows([own], profiles, "Driving Licence", null, "2026-12-28")[0].reveal, null);
});

test("passport numbers saved under the passport key give the masked number and the eye", () => {
  const passport = { documentType: "Passport", details: [{ fieldKey: "passportNumber", label: "Passport number", value: "K1234567" }] };
  const [row] = identityRows([{ documentId: "p1", memberId: "PROFILE#SELF", scanStatus: "READY" }], profiles, "Passport",
    new Map([["p1", passport]]), "2026-12-28");
  assert.deepEqual([row.masked, row.reveal, row.fullNumber], ["XXXX4567", "saved", "K1234567"]);
});

test("masked shared numbers and the owner's numbers use server reveals, not the details", () => {
  const pan = { documentType: "PAN Card", details: [{ fieldKey: "pan number", label: "PAN number", value: "ABCDE1234F" }] };
  const [own] = identityRows([{ documentId: "o1", memberId: "PROFILE#SELF", scanStatus: "READY" }], profiles, "PAN Card",
    new Map([["o1", pan]]), "2026-12-28");
  assert.deepEqual([own.reveal, own.fullNumber], ["revealPan", ""]);
  const voter = { documentType: "Voter ID", details: [{ fieldKey: "voter card number", label: "Voter card number", value: "7413" }] };
  const [shared] = identityRows([{ documentId: "s1", memberId: "shared:x", sharedSource: { memberId: "x", documentId: "s1" },
    sharedDetails: { scanStatus: "READY", extracted: voter } }], profiles, "Voter Card", null, "2026-12-28");
  assert.deepEqual([shared.masked, shared.reveal, shared.fullNumber], ["XXXXXX7413", "shared", ""]);
});
