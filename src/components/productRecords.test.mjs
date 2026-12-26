import assert from "node:assert/strict";
import test from "node:test";
import { productRows, warrantyState } from "./productRecords.mjs";

const profiles = [{ memberId: "PROFILE#SELF", name: "Me", matchName: "Ravi Kumar" }, { memberId: "m1", name: "Sita Devi" }];
const doc = (documentId, subcategory, memberId = "PROFILE#SELF") => ({ documentId, subcategory, memberId, title: subcategory, scanStatus: "READY" });
const today = "2026-12-26";

test("an invoice, its warranties and a service receipt form one product per device", () => {
  const details = new Map([
    ["inv", { documentType: "Purchase Invoice", invoice: { purchaseDate: "2025-03-10", sellerName: "CROMA RETAIL", buyerName: "Ravi Kumar" },
      products: [
        { productName: "SAMSUNG 55 INCH CRYSTAL 4K UHD SMART LED TV UA55", productSummary: "Samsung 55\" 4K Smart TV", brand: "SAMSUNG",
          modelNumber: "UA55CU8000", serialNumber: "0B4H3CAW500123", finalPayable: "₹ 45,990" },
        { productName: "LG Front Load Washing Machine", brand: "LG", modelNumber: "FHM1408BDL", finalPayable: "₹ 32,490" },
      ] }],
    ["war", { documentType: "Manufacturer Warranty", products: [{ productName: "Samsung TV", brand: "Samsung", serialNumber: "0B4H-3CAW-500123",
      warranties: [{ type: "Manufacturer Warranty", duration: "1 year", expiryDate: "2026-03-09" }] }] }],
    ["ext", { documentType: "Extended Warranty", products: [{ brand: "Samsung", modelNumber: "UA55CU8000", serialNumber: "0B4H3CAW500123",
      warranties: [{ type: "Extended Warranty", duration: "2 years", expiryDate: "2028-03-09" }] }] }],
    ["svc", { documentType: "Service Receipt", details: [{ fieldKey: "productName", value: "Washing machine" },
      { fieldKey: "brand", value: "LG" }, { fieldKey: "modelNumber", value: "FHM 1408 BDL" }, { fieldKey: "customerName", value: "Sita Devi" }] }],
    ["lg-war", { documentType: "Manufacturer Warranty", products: [{ brand: "LG", modelNumber: "FHM1408BDL",
      warranties: [{ type: "Manufacturer Warranty", expiryDate: "2027-01-20" }] }] }],
  ]);
  const rows = productRows([doc("war", "Manufacturer Warranty"), doc("inv", "Purchase Invoice"), doc("ext", "Extended Warranty"),
    doc("svc", "Service Receipt", "m1"), doc("lg-war", "Manufacturer Warranty")], details, profiles, today);
  assert.equal(rows.length, 2);
  const tv = rows.find(({ model }) => model === "UA55CU8000");
  assert.equal(tv.title, "Samsung 55\" 4K Smart TV");
  assert.deepEqual(tv.documents.map(({ documentId }) => documentId), ["inv", "war", "ext"]);
  assert.equal(tv.expiry, "2028-03-09");
  assert.equal(tv.state, "Under Warranty");
  assert.equal(tv.purchaseDate, "2025-03-10");
  assert.equal(tv.seller, "Croma Retail");
  assert.equal(tv.price, "₹ 45,990");
  assert.deepEqual(tv.warranty, ["Manufacturer Warranty (1 year)", "Extended Warranty (2 years)"]);
  const lg = rows.find(({ brand }) => brand === "LG");
  assert.deepEqual(lg.documents.map(({ documentId }) => documentId), ["inv", "lg-war", "svc"]);
  assert.equal(lg.state, "Expiring Soon");
  assert.deepEqual(lg.members.sort(), ["PROFILE#SELF", "m1"]);
});

test("serials and brands keep different devices apart; saved device links join them", () => {
  const war = (serial, brand = "Sony", model = "X1") => ({ documentType: "Manufacturer Warranty",
    products: [{ brand, modelNumber: model, serialNumber: serial, warranties: [{ expiryDate: "2024-01-01" }] }] });
  const details = new Map([["a", war("S1")], ["b", war("S2")], ["c", war("", "LG")],
    ["d", { ...war(""), householdLinks: [{ productIndex: 0, assetId: "asset-9" }] }],
    ["e", { ...war("", "Other", "Z9"), householdLinks: [{ productIndex: 0, assetId: "asset-9" }] }]]);
  const rows = productRows(["a", "b", "c", "d", "e"].map((id) => doc(id, "Manufacturer Warranty")), details, profiles, today);
  const ids = rows.map(({ documents }) => documents.map(({ documentId }) => documentId).join(","));
  assert.deepEqual(ids, ["a", "b", "c", "d,e"]);
  assert.ok(rows.every(({ state }) => state === "Expired"));
});

test("a serial printed beside a batch code still joins the invoice and the warranty card", () => {
  const details = new Map([
    ["war", { documentType: "Manufacturer Warranty", products: [{ productName: "FXL4-XLTZ4A", productSummary: "Exide battery",
      brand: "Exide", modelNumber: "FXL4-XLTZ4A", serialNumber: "M6G4Z140675 6H41" }] }],
    ["inv", { documentType: "Purchase Invoice", products: [{ productName: "Exide Battery-xLTZ 4", productSummary: "Battery xLTZ 4",
      serialNumber: "M6G4Z140675" }] }],
    // Another battery from the same batch: only the short batch code is shared, so it stays separate.
    ["other", { documentType: "Manufacturer Warranty", products: [{ brand: "Exide", serialNumber: "K7H2Y550912 6H41" }] }],
  ]);
  const rows = productRows([doc("war", "Manufacturer Warranty"), doc("inv", "Purchase Invoice"), doc("other", "Manufacturer Warranty")],
    details, profiles, today);
  assert.equal(rows.length, 2);
  const battery = rows.find(({ documents }) => documents.length === 2);
  assert.deepEqual(battery.documents.map(({ documentId }) => documentId), ["inv", "war"]);
  assert.equal(battery.title, "Battery xLTZ 4");
  assert.equal(battery.brand, "Exide");
  assert.equal(battery.model, "FXL4-XLTZ4A");
});

test("papers without product details and pending reviews", () => {
  const rows = productRows([doc("x", "Invoice"), { ...doc("y", "Purchase Invoice"), reviewPending: true }], new Map(), profiles, today);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].title, "Invoice");
  assert.equal(rows[0].state, "No Warranty Info");
});

test("warranty states", () => {
  assert.equal(warrantyState("", today), "No Warranty Info");
  assert.equal(warrantyState("2026-12-25", today), "Expired");
  assert.equal(warrantyState("2026-12-26", today), "Expiring Soon");
  assert.equal(warrantyState("2027-02-24", today), "Expiring Soon");
  assert.equal(warrantyState("2027-02-25", today), "Under Warranty");
});
