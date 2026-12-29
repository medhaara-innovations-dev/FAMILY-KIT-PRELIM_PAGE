import assert from "node:assert/strict";
import test from "node:test";
import { documentDate, maskedId, propertyGroup, propertyKind, propertyRows, shortLocation } from "./propertyRecords.mjs";

const profiles = [{ memberId: "PROFILE#SELF", name: "Me", matchName: "Ravi Kumar" }, { memberId: "m1", name: "Sita Devi" }];
const doc = (documentId, subcategory, memberId = "PROFILE#SELF") => ({ documentId, subcategory, memberId, title: subcategory, scanStatus: "READY" });
const extracted = (documentType, fields) => ({ documentType, details: Object.entries(fields).map(([fieldKey, value]) => ({ fieldKey, value })) });

test("a property's deed and tax receipts form one property listed under its owners", () => {
  const details = new Map([
    ["deed", extracted("Sale Deed", { buyerName: "RAVI KUMAR and SITA DEVI", sellerName: "A Seller", propertyName: "Flat 302, Sai Residency",
      propertyType: "Apartment", propertyId: "PID-0045-7781", propertyArea: "1,200 sq ft", registrationDate: "2019-04-12" })],
    ["tax-24", extracted("Property Tax Receipt", { ownerName: "Ravi Kumar", propertyId: "pid 0045 7781", taxPeriod: "2024-25", paymentDate: "05/04/2024" })],
    ["tax-25", extracted("Property Tax Receipt", { ownerName: "Ravi Kumar", assessmentNumber: "AS-99", propertyId: "PID00457781", taxPeriod: "2025-26" })],
    ["plot", extracted("Sale Deed", { buyerName: "Sita Devi", propertyType: "Residential plot", khataNumber: "KH-12" })],
    ["ec", extracted("Encumbrance Certificate", {})],
  ]);
  const rows = propertyRows([doc("tax-24", "Property Tax Receipt"), doc("deed", "Sale Deed"), doc("tax-25", "Property Tax Receipt"),
    doc("plot", "Sale Deed", "m1"), doc("ec", "Encumbrance Certificate", "m1")], details, profiles);
  assert.equal(rows.length, 3);
  const flat = rows.find(({ type }) => type === "Apartment");
  assert.equal(flat.title, "Flat 302, Sai Residency");
  assert.deepEqual(flat.documents.map(({ documentId }) => documentId), ["deed", "tax-25", "tax-24"]);
  assert.deepEqual(flat.members.sort(), ["PROFILE#SELF", "m1"]);
  assert.equal(flat.owner, "Ravi Kumar & Sita Devi");
  assert.equal(flat.propertyId, "PID-0045-7781");
  assert.equal(flat.area, "1,200 sq ft");
  // Each paper keeps its own saved date; a paper without one has none.
  assert.deepEqual(flat.documents.map(({ documentDate: date, dateLabel }) => [date, dateLabel]),
    [["2019-04-12", "Registration Date"], ["", ""], ["2024-04-05", "Receipt Date"]]);
  const plot = rows.find(({ type }) => type === "Plot & Land");
  assert.deepEqual(plot.documents.map(({ documentId }) => documentId), ["plot"]);
  // The EC names no property and Sita owns two, so it is not guessed onto either.
  const ec = rows.find(({ type }) => type === "Other Property");
  assert.deepEqual(ec.documents.map(({ documentId }) => documentId), ["ec"]);
});

test("a paper without property details joins its owner's only property", () => {
  const details = new Map([["deed", extracted("Sale Deed", { buyerName: "Sita Devi", propertyType: "House", propertyId: "H1" })],
    ["ec", extracted("Encumbrance Certificate", {})]]);
  const rows = propertyRows([doc("deed", "Sale Deed", "m1"), doc("ec", "Encumbrance Certificate", "m1")], details, profiles);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].type, "House");
  assert.equal(rows[0].title, "House");
  assert.deepEqual(rows[0].members, ["m1"]);
});

test("unidentified documents and pending reviews", () => {
  const rows = propertyRows([doc("a", "Rental Agreement"), { ...doc("b", "Sale Deed"), reviewPending: true }], new Map(), profiles);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].type, "Other Property");
  assert.equal(rows[0].title, "Rental Agreement");
  assert.deepEqual(rows[0].members, ["PROFILE#SELF"]);
});

test("property types and masked identifiers", () => {
  assert.equal(propertyKind("2BHK Flat"), "Apartment");
  assert.equal(propertyKind("Agricultural land"), "Plot & Land");
  assert.equal(propertyKind("Independent House"), "House");
  assert.equal(propertyKind("Shop"), "Commercial");
  assert.equal(propertyKind(""), "");
  assert.equal(maskedId("PID-0045-7781"), "•••• 7781");
});

test("property cards show the address's last two places as the location", () => {
  assert.equal(shortLocation("Flat 302, Sai Residency, Madhapur, Hyderabad 500081"), "Madhapur, Hyderabad");
  assert.equal(shortLocation("Plot 14, Survey No. 221/3, Kavali Road, Nellore, Andhra Pradesh - 524001, India"), "Kavali Road, Nellore");
  assert.equal(shortLocation("H.No 4-12, Gandhi Nagar, Nellore, PIN: 524 003, A.P."), "Gandhi Nagar, Nellore");
  assert.equal(shortLocation("Kavali"), "Kavali");
  assert.equal(shortLocation(""), "");
});

test("a property paper's date is its own saved date, never a guess", () => {
  const rows = (fields) => Object.entries(fields).map(([fieldKey, value]) => ({ fieldKey, value }));
  assert.deepEqual(documentDate(rows({ executionDate: "10/08/2018", registrationDate: "12 Aug 2018" })), { date: "2018-08-12", label: "Registration Date" });
  assert.deepEqual(documentDate(rows({ paymentDate: "05-04-2026" })), { date: "2026-04-05", label: "Receipt Date" });
  assert.deepEqual(documentDate([{ fieldKey: "dateOfIssue", label: "Date of issue", value: "20/07/2018" }]), { date: "2018-07-20", label: "Date of issue" });
  assert.equal(documentDate(rows({ dateOfBirth: "01/01/1980", validTill: "01/01/2030" })), null);
  assert.equal(documentDate(rows({ registrationDate: "2018" })), null);
  assert.equal(documentDate(undefined), null);
});

test("property summary groups: residential, commercial, agricultural land, open plots and other", () => {
  assert.equal(propertyGroup("House", ""), "residential");
  assert.equal(propertyGroup("Apartment", "Flat 302"), "residential");
  assert.equal(propertyGroup("Commercial", "Shop No. 4"), "commercial");
  assert.equal(propertyGroup("Plot & Land", "Agricultural land, Sy. No. 221, 2.5 acres"), "agricultural");
  assert.equal(propertyGroup("Plot & Land", "Residential plot 240 sq yd"), "plots");
  assert.equal(propertyGroup("Other Property", "Pattadar Passbook"), "agricultural");
  assert.equal(propertyGroup("Other Property", "Mango orchard"), "agricultural");
  assert.equal(propertyGroup("Plot & Land", "Vacant plot"), "plots");
  assert.equal(propertyGroup("Commercial", "Office space"), "commercial");
  assert.equal(propertyGroup("Other Property", "Encumbrance Certificate"), "other");
  const details = new Map([["deed", extracted("Sale Deed", { buyerName: "Sita Devi", propertyType: "Agricultural land", propertyArea: "2 acres", khataNumber: "KH-7" })]]);
  assert.equal(propertyRows([doc("deed", "Sale Deed", "m1")], details, profiles)[0].group, "agricultural");
});
