import test from "node:test";
import assert from "node:assert/strict";
import { buildInsights } from "../src/components/smartInsights.mjs";

const person = { memberId: "self", self: true, name: "Riya Rao", dateOfBirth: "2001-10-02", mobile: "sample", label: "My profile", path: "/my-profile" };
const scan = (id, subcategory, values, extra = {}) => ({
  documentId: id, memberId: person.memberId, scanStatus: "READY", category: "Identity & Personal", subcategory,
  extracted: { documentType: subcategory, details: Object.entries(values).map(([fieldKey, value]) => ({ fieldKey, value })) },
  ...extra,
});
function check(documents, options = {}) {
  return buildInsights({ people: [person], now: new Date("2026-12-23T12:00Z"), documents, ...options });
}

test("flag name, DOB and parent differences with links to the correct records", () => {
  const education = scan("marks", "SSC", { studentName: "Riya Roy", dateOfBirth: "02/11/2001", fatherName: "John", motherName: "Jane" },
    { category: "Education & Career" });
  const licence = scan("licence", "Driving Licence", { name: "Riya Rao", "date of birth": "2001-10-02" });
  licence.extracted.details.push({ fieldKey: "relationship and relative's name", label: "Father’s name", value: "Jay" });
  const birth = scan("birth", "Birth Certificate", { childName: "Riya Rao", motherName: "Julie" });
  const { findings } = check([education, licence, birth]);
  assert.deepEqual(findings.map(f => f.title.split(" differs")[0]), ["Name", "Date of birth", "Father’s name", "Mother’s name"]);
  assert.ok(findings.every(f => f.links.some(link => link.path.includes("record=marks"))));
  assert.ok(findings[2].links.some(link => link.path.includes("record=licence")));
});

test("ignore addresses, partial dates, initials, name order and ambiguous relatives", () => {
  const a = scan("a", "Aadhaar Card", {}, { extracted: { aadhaar: { fullName: "RAO RIYA", dateOfBirth: "2001", address: "Old address", fatherName: "A" } } });
  const b = scan("b", "Driving Licence", { holderName: "R. Rao", "date of birth": "02/10/2001", "relative name": "Other", address: "New address" });
  const result = check([a, b]);
  assert.deepEqual(result.findings, []);
  assert.ok(!JSON.stringify(result).includes("address"));
});

test("separate primary profiles and exclude shared, unreviewed and pending records", () => {
  const other = scan("other", "PAN Card", { name: "Another Person" }, { memberId: "child", linkedMemberIds: ["self"] });
  const { total, findings } = check([other, ...[{ sharedSource: {} }, { shared: true }, { reviewPending: true }, { scanStatus: "SCANNING" }]
    .map((props, i) => scan("test" + i, "Passport", { name: "Wrong" }, props))]);
  assert.equal(total, 1);
  assert.deepEqual(findings, []);
});

test("compare masked numbers only within type, require corroboration for duplicates", () => {
  const pan = id => scan(id, "PAN Card", { name: "Riya Rao", "date of birth": "2001-10-02", "pan number": "ABCDE1234X" });
  const masked = scan("x", "PAN Card", { "pan number": "•••• 234X" });
  assert.deepEqual(check([pan("a"), masked]).findings, []);
  const { findings } = check([pan("a"), pan("b"), scan("c", "PAN Card", { "pan number": "•••• 567Y" })]);
  assert.deepEqual(findings.map(f => f.kind), ["compare", "duplicate"]);
  assert.equal(findings[1].links.length, 2);
  assert.ok(!JSON.stringify(findings).includes("ABCDE"));
});

test("only expired copies generate findings, never premium deadlines or current-day expiries", () => {
  const policy = { insurer: "Example Co", coverageType: "Health", sumInsured: "₹50,000", nextPremiumDueDate: "2020-01-01",
    renewalDate: "2026-12-24", expiryDate: "2026-12-23", policyholder: person.name };
  const doc = scan("p", "Health Insurance", {}, { category: "Insurance", extracted: { policy } });
  const result = check([doc]);
  assert.equal(result.findings.length, 0);
  assert.match(result.overview[0].text, /₹50,000/);
  const expired = check([doc], { now: new Date("2026-12-23T19:00Z") });
  assert.equal(expired.findings[0].kind, "expired");
  assert.equal(expired.overview.length, 1);
});

test("distinguish renewals and separate the policyholder from the insured person", () => {
  const policy = { insurer: "Example Co", policyNumber: "SAMPLE", policyholder: "Parent Rao", startDate: "2025-12-01" };
  const doc = scan("p", "Life Insurance", {}, { category: "Insurance", extracted: { policy } });
  const renewal = { ...doc, documentId: "r", extracted: { policy: { ...policy, startDate: "2026-12-01" } } };
  assert.deepEqual(check([doc, renewal]).findings.map(f => f.kind), ["compare", "compare"]);
  assert.ok(check([doc, { ...doc, documentId: "copy" }]).findings.some(f => f.kind === "duplicate"));
});

test("service insights compare mileage, summarise cost and exclude reminders", () => {
  const services = [1200, 1100].map((km, i) => ({ values: { "Service date": "2026-10-0" + (i+1), "Service cost (₹)": "100", "Odometer (km)": String(km), "Next service date": "2026-12-27" } }));
  const record = scan("rc", "RC Book", { ownerName: "Riya Rao" }, { category: "Vehicles", vehicle: "Car", services });
  const { overview } = check([record]);
  assert.match(overview[0].text, /₹200.*mileage/);
  assert.doesNotMatch(overview[0].text, /2026-12-27/);
});

test("only claim gaps for available sources, report profile and emergency contact gaps", () => {
  assert.deepEqual(check([], { complete: false, contacts: null }).findings, []);
  const { findings } = check([], { complete: true, contacts: [], people: [{ ...person, dateOfBirth: "" }] });
  assert.deepEqual(findings.map(f => f.kind), ["profile", "missing", "contacts"]);
  for (const category of ["Emergency", "Emergency & Safety"]) {
    assert.deepEqual(check([], { contacts: [{ category, mobileNumber: "sample" }] }).findings, []);
  }
});

test("weekly activity excludes future and older uploads", () => {
  const { total, recent } = check(["2026-12-16T12:00Z", "2026-12-17T08:00Z", "2026-12-24T08:00Z"]
    .map((createdAt, i) => ({ memberId: "self", documentId: "doc" + i, createdAt })));
  assert.equal(total, 3);
  assert.equal(recent, 1);
});
