import assert from "node:assert/strict";
import test from "node:test";
import { documentGrantActions } from "./documentAccess.js";
import { homeSchedule } from "./homeSchedule.mjs";
import { documentSection, isRecurringBill, savedDocumentRoute } from "./savedDocumentRoute.mjs";

const bills = ["Electricity Bill", "Water Bill", "Gas Bill", "LPG Bill", "Broadband Bill", "Mobile Postpaid Bill",
  "Prepaid Recharge", "DTH Recharge", "OTT Subscription", "Society Maintenance", "Utility Bill", "Electricity Bill Receipt"];
const purchases = ["Purchase Invoice", "Tax Invoice", "Manufacturer Warranty", "Extended Warranty", "AMC Contract",
  "Service Receipt", "Repair Job Card", "Invoice", "Warranty", "Mobile Phone Purchase Invoice", "Water Purifier Warranty"];

test("recurring bills open in Bills & Renewals, purchases stay in Invoice & Warranties", () => {
  for (const category of ["Bills & Warranties", "Invoice & Warranties"]) {
    for (const subcategory of bills) {
      assert.equal(isRecurringBill({ category, subcategory }), true, subcategory);
      assert.equal(documentSection({ category, subcategory }), "Bills & Renewals", subcategory);
    }
    for (const subcategory of purchases) {
      assert.equal(isRecurringBill({ category, subcategory }), false, subcategory);
      assert.equal(documentSection({ category, subcategory }), "Invoice & Warranties", subcategory);
    }
  }
  assert.equal(documentSection({ category: "Bills & Renewals", subcategory: "Anything" }), "Bills & Renewals");
  // Bill words in another folder do not move a document.
  assert.equal(documentSection({ category: "Property", subcategory: "Water Bill" }), "Property");
  assert.equal(new URL(savedDocumentRoute({ documentId: "d", category: "Bills & Warranties", subcategory: "Electricity Bill" }),
    "https://x").searchParams.get("section"), "Bills & Renewals");
});

const grant = (categoryPermissions) => ({ profileAccess: "view", documentAccess: "categories", categoryPermissions });
const bill = { id: "b", category: "Bills & Warranties", subcategory: "Electricity Bill" };
const invoice = { id: "i", category: "Invoice & Warranties", subcategory: "Purchase Invoice" };

test("bills have their own sharing scope and permissions saved before the split still cover them", () => {
  assert.deepEqual(documentGrantActions(grant({ "Bills & Warranties": ["download"] }), bill), ["download"]);
  assert.deepEqual(documentGrantActions(grant({ "Invoice & Warranties": ["share"] }), bill), ["share"]);
  assert.deepEqual(documentGrantActions(grant({ "Bills & Renewals": [], "Invoice & Warranties": ["share"] }), bill), []);
  assert.equal(documentGrantActions(grant({ Warranties: ["download"] }), bill), null);
  assert.deepEqual(documentGrantActions(grant({ Warranties: ["download"] }), invoice), ["download"]);
  assert.equal(documentGrantActions(grant({ "Bills & Renewals": ["download"] }), invoice), null);
});

test("a bill's due date opens it in Bills & Renewals and an invoice's opens its own folder", () => {
  const today = new Date().toISOString().slice(0, 10);
  const due = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
  const doc = (documentId, subcategory) => ({ documentId, category: "Bills & Warranties", subcategory, title: subcategory,
    extracted: { documentType: subcategory, details: [{ label: "Due date", value: due }] } });
  const items = homeSchedule([], [doc("e1", "Electricity Bill"), doc("p1", "Purchase Invoice")], today);
  const section = id => new URL(items.find(item => item.eventId.startsWith("due-" + id)).route, "https://x").searchParams;
  assert.equal(section("e1").get("section"), "Bills & Renewals");
  assert.equal(section("e1").get("category"), "1");
  assert.equal(section("p1").get("section"), "Invoice & Warranties");
});
