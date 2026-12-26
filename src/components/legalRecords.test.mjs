import assert from "node:assert/strict";
import test from "node:test";
import { legalKindOf, legalRows } from "./legalRecords.mjs";

const profiles = [{ memberId: "PROFILE#SELF", name: "Me", matchName: "Ravi Kumar" }, { memberId: "m1", name: "Sita Devi" }];
const doc = (documentId, subcategory, memberId = "PROFILE#SELF", extra = {}) => ({ documentId, subcategory, memberId, title: subcategory, ...extra });
const details = (fields, documentType) => ({ documentType, details: Object.entries(fields).map(([fieldKey, value]) => ({ fieldKey, value })) });

test("legal types", () => {
  assert.equal(legalKindOf({ subcategory: "Last Will and Testament" }), "estate");
  assert.equal(legalKindOf({ subcategory: "General Power of Attorney" }), "attorney");
  assert.equal(legalKindOf({ subcategory: "Rental Agreement" }), "agreements");
  assert.equal(legalKindOf({ subcategory: "Affidavit" }), "agreements");
  assert.equal(legalKindOf({ subcategory: "Court Order" }), "notices");
  assert.equal(legalKindOf({ subcategory: "Ration Card" }), "guardianship");
  assert.equal(legalKindOf({ subcategory: "Gazette Notification", title: "" }), "other");
});

test("a document is listed under every family member who is a party to it", () => {
  const extracted = new Map([
    ["agr", details({ firstParty: "RAVI KUMAR", otherParties: "Sita Devi and A Landlord", executionDate: "2024-03-12",
      referenceNumber: "REG/2024/00981" }, "Agreement")],
    ["aff", details({ deponentName: "Sita Devi" }, "Affidavit")],
    ["will", details({}, "Will")],
  ]);
  const rows = legalRows([doc("agr", "Rental Agreement"), doc("aff", "Affidavit", "PROFILE#SELF"), doc("will", "Will", "m1"),
    doc("new", "Power of Attorney", "m1", { reviewPending: true })], extracted, profiles);
  const row = (id) => rows.find((item) => item.id === id);
  assert.deepEqual(row("agr").members.sort(), ["PROFILE#SELF", "m1"]);
  assert.equal(row("agr").type, "agreements");
  assert.equal(row("agr").plan, "Agreement");
  assert.equal(row("agr").date, "2024-03-12");
  assert.equal(row("agr").number, "REG/2024/00981");
  // The deponent decides, not the uploader.
  assert.deepEqual(row("aff").members, ["m1"]);
  assert.deepEqual(row("will").members, ["m1"]);
  assert.equal(row("will").plan, "");
  assert.equal(row("new").pending, true);
  assert.equal(row("new").plan, "Review pending");
  assert.deepEqual(row("new").documents, []);
  assert.deepEqual(row("new").members, ["m1"]);
});
