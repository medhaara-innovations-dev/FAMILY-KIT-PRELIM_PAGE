import assert from "node:assert/strict";
import test from "node:test";
import { chosenItems, kycSections, kycText, maskEmail, maskMobile, nomineeItems, shareKycPath } from "./shareKyc.mjs";

const id = (documentId, subcategory, more = {}) => ({ documentId, subcategory, category: "Identity & Personal", fileName: `${documentId}.pdf`, scanStatus: "READY", ...more });
const profile = { mobile: "+919876543210", email: "ravi@example.com", height: "166", weight: "" };
const flat = (sections) => sections.flatMap(({ items }) => items);
const build = (documents, more = {}) => kycSections({ profile, documents, isBankDocument: (item) => item.category === "Money", ...more });

test("every listed KYC item appears, and missing ones cannot be chosen", () => {
  const items = flat(build([]));
  assert.deepEqual(items.map(({ label }) => label), ["Aadhaar Card", "PAN Card", "Passport", "Driving Licence", "Voter ID",
    "Other identity documents", "Cancelled cheque", "Bank passbook", "Bank account details", "Mobile number", "Email ID", "Height", "Weight"]);
  assert.deepEqual(items.filter(({ available }) => available).map(({ id }) => id), ["mobile", "email", "height"]);
  assert.deepEqual(chosenItems(items, items.map((item) => item.id)).map((item) => item.id), ["mobile", "email", "height"]);
});

test("nothing is chosen until it is selected, and selection keeps to the chosen ids", () => {
  const items = flat(build([id("a", "Aadhaar Card"), id("p", "PAN Card")]));
  assert.deepEqual(chosenItems(items, []), []);
  assert.deepEqual(chosenItems(items, ["email", "doc:p", "nominee:x:0"]).map((item) => item.id), ["doc:p", "email"]);
});

test("the list hides full numbers and file names", () => {
  const list = JSON.stringify(flat(build([id("a", "Aadhaar", { fileName: "123412341234.pdf", identitySummary: { identifierSuffix: "1234" } })]))
    .map(({ label, detail }) => [label, detail]));
  assert.match(list, /XXXX XXXX 1234/);
  assert.doesNotMatch(list, /123412341234|9876543210|ravi@/);
  assert.equal(maskMobile("+919876543210"), "•••••• 3210");
  assert.equal(maskEmail("ravi@example.com"), "r•••@example.com");
});

test("bank proofs: cheque, passbook and details; statements and deposits are left out", () => {
  const money = (documentId, subcategory, more) => id(documentId, subcategory, { category: "Money", ...more });
  const bank = build([money("c", "Cancelled Cheque", { bankSummary: { documentKind: "Cancelled Cheque", bankName: "HDFC Bank", suffix: "6102" } }),
    money("s", "Bank Statement", { bankSummary: { documentKind: "Bank Statement" } }), money("f", "Fixed Deposit"),
    id("b", "Bank Passbook", { bankSummary: { documentKind: "Bank Passbook" } })])[1].items;
  assert.deepEqual(bank.map((item) => item.id), ["doc:c", "doc:b", "bank:c", "bank:b"]);
  assert.equal(bank[2].detail, "HDFC Bank •••• 6102");
});

test("received documents need the owner's share permission, and never give account details", () => {
  const shared = (documentId, permissions) => id(documentId, "PAN Card", { sharedSource: { memberId: "m" }, permissions, scanStatus: undefined });
  const items = build([shared("x", ["download"]), shared("y", ["share"]),
    id("z", "Bank Passbook", { sharedSource: { memberId: "m" }, permissions: ["share"] })]);
  assert.deepEqual(items[0].items.filter(({ label }) => label === "PAN Card").map(({ available }) => available), [false, true]);
  assert.equal(items[1].items.at(-1).available, false);
});

test("other identity documents are listed under their own names", () => {
  const labels = build([id("r", "Ration Card", { category: "Family" }), id("o", ""), id("m", "Marksheet", { category: "Education & Work" })])[0].items.slice(5).map(({ label }) => label);
  assert.deepEqual(labels, ["Ration Card", "Identity document"]);
});

test("shared text has only the chosen details", () => {
  const items = flat(build([id("a", "Aadhaar Card")]));
  assert.equal(kycText("Ravi", chosenItems(items, ["doc:a"])), "");
  assert.equal(kycText("Ravi", chosenItems(items, ["doc:a", "mobile", "height"])), "KYC details – Ravi\n\nMobile number: +919876543210\nHeight: 166 cm");
  const bank = { id: "bank:b", kind: "bank", label: "Bank account details" };
  assert.equal(kycText("Ravi", [bank], new Map([["bank:b", [["Bank", "SBI"], ["IFSC", "SBIN0001234"]]]])),
    "KYC details – Ravi\n\nBank account details\nBank: SBI\nIFSC: SBIN0001234");
});

test("nominees come only from the member's own policies", () => {
  const groups = [{ name: "Sita", policies: [{ documentId: "p1", insurer: "LIC", title: "Jeevan Anand", relationship: "Spouse" }, { documentId: "other", title: "X" }] }];
  assert.deepEqual(nomineeItems(groups, [id("p1", "Life Insurance")]).map(({ label, value }) => [label, value]), [["Nominee – LIC Jeevan Anand", "Sita (Spouse)"]]);
  assert.equal(shareKycPath("PROFILE#SELF"), "/family/share-kyc?memberId=PROFILE%23SELF");
  assert.match(shareKycPath("m1", true), /shared=1$/);
});
