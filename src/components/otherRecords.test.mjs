import assert from "node:assert/strict";
import test from "node:test";
import { otherKindOf, otherRows } from "./otherRecords.mjs";

const profiles = [{ memberId: "PROFILE#SELF", name: "Me", matchName: "Ravi Kumar" }, { memberId: "m1", name: "Sita Devi" }];
const details = (fields, documentType) => ({ documentType, details: Object.entries(fields).map(([fieldKey, value]) => ({ fieldKey, value })) });

test("other document types", () => {
  assert.equal(otherKindOf({ subcategory: "Employee ID Card" }), "ids");
  assert.equal(otherKindOf({ subcategory: "PAN Card" }), "ids");
  assert.equal(otherKindOf({ title: "Gym Membership" }), "ids");
  assert.equal(otherKindOf({ subcategory: "Experience Certificate" }), "certificates");
  assert.equal(otherKindOf({ title: "Offer Letter" }), "letters");
  assert.equal(otherKindOf({ title: "Passport application acknowledgement" }), "ids");
  assert.equal(otherKindOf({ title: "Fee receipt" }), "receipts");
  assert.equal(otherKindOf({ title: "Bank KYC Form" }), "forms");
  // A plain upload without a type.
  assert.equal(otherKindOf({ fileName: "IMG_2041.jpg" }), "other");
  assert.equal(otherKindOf({ title: "Unconfirmed document" }), "other");
});

test("a document is listed under the person named on it, or the profile it was saved under", () => {
  const extracted = new Map([["cert", details({ name: "SITA DEVI", issuer: "Rotary Club", issueDate: "2025-08-15" }, "Appreciation Certificate")]]);
  const rows = otherRows([
    { documentId: "cert", subcategory: "Appreciation Certificate", title: "Appreciation Certificate", memberId: "PROFILE#SELF", scanStatus: "READY" },
    { documentId: "upload", title: "Unconfirmed document", fileName: "scan.pdf", memberId: "m1" },
    { documentId: "new", fileName: "letter.jpg", memberId: "PROFILE#SELF", reviewPending: true },
  ], extracted, profiles);
  const row = (id) => rows.find((item) => item.id === id);
  assert.deepEqual(row("cert").members, ["m1"]);
  assert.equal(row("cert").type, "certificates");
  assert.equal(row("cert").plan, "Rotary Club");
  assert.equal(row("cert").date, "2025-08-15");
  assert.deepEqual(row("upload").members, ["m1"]);
  assert.equal(row("upload").type, "other");
  assert.equal(row("new").pending, true);
  assert.equal(row("new").plan, "Review pending");
});
