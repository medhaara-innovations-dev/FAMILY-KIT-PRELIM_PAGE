import assert from "node:assert/strict";
import test from "node:test";
import { billKindOf, billRows } from "./billRecords.mjs";

test("bills are grouped by type", () => {
  const kind = (subcategory) => billKindOf({ subcategory });
  assert.equal(kind("Electricity Bill"), "power");
  assert.equal(kind("Water Bill"), "water");
  assert.equal(kind("LPG Cylinder Receipt"), "gas");
  assert.equal(kind("Broadband Bill"), "internet");
  assert.equal(kind("DTH Recharge"), "tv");
  assert.equal(kind("Mobile Postpaid Bill"), "mobile");
  assert.equal(kind("House Rent Receipt"), "home");
  assert.equal(kind("Society Maintenance Bill"), "home");
  assert.equal(kind("Utility Bill"), "other");
});

test("a bill lists under the family member named on it, else the profile it was saved under", () => {
  const profiles = [{ memberId: "self", name: "Krishna Mohan" }, { memberId: "m1", name: "Varalakshmi Neelam" }];
  const item = { documentId: "b1", memberId: "self", subcategory: "Electricity Bill", title: "Electricity Bill" };
  const named = new Map([["b1", { details: [{ fieldKey: "consumerName", value: "Varalakshmi Neelam" }] }]]);
  assert.deepEqual(billRows([item], named, profiles)[0].members, ["m1"]);
  assert.equal(billRows([item], new Map(), profiles)[0].memberId, "self");
});
