import assert from "node:assert/strict";
import test from "node:test";
import { medicalKindOf, medicalRows } from "./medicalRecords.mjs";

const profiles = [{ memberId: "PROFILE#SELF", name: "Me", matchName: "Ravi Kumar" }, { memberId: "m1", name: "Sita Devi" }];
const doc = (documentId, subcategory, memberId = "PROFILE#SELF", extra = {}) => ({ documentId, subcategory, memberId, title: subcategory, ...extra });
const details = (fields, documentType) => ({ documentType, details: Object.entries(fields).map(([fieldKey, value]) => ({ fieldKey, value })) });

test("medical record types", () => {
  assert.equal(medicalKindOf({ subcategory: "Prescription" }), "prescriptions");
  assert.equal(medicalKindOf({ subcategory: "Lab Report" }), "labs");
  assert.equal(medicalKindOf({ subcategory: "Complete Blood Count (CBC)" }), "labs");
  assert.equal(medicalKindOf({ subcategory: "MRI Brain Report" }), "imaging");
  assert.equal(medicalKindOf({ subcategory: "Chest X-Ray" }), "imaging");
  assert.equal(medicalKindOf({ subcategory: "Discharge Summary" }), "discharge");
  assert.equal(medicalKindOf({ subcategory: "Vaccination Certificate" }), "vaccination");
  assert.equal(medicalKindOf({ subcategory: "Medical Report", title: "Medical Report" }), "other");
});

test("a record is listed under its patient, with its facility and date", () => {
  const extracted = new Map([
    ["rx", details({ patientName: "SITA DEVI", prescriber: "Dr. A Rao", facility: "Apollo Clinic", prescriptionDate: "2026-11-02" }, "Prescription")],
    ["lab", details({ patientName: "Ravi Kumar", laboratory: "Vijaya Diagnostics", reportDate: "2026-10-15" }, "Lab Report")],
    ["unknown", details({ patientName: "Someone Else" }, "Medical Report")],
  ]);
  const rows = medicalRows([doc("rx", "Prescription", "PROFILE#SELF"), doc("lab", "Lab Report", "m1"), doc("unknown", "Medical Report", "m1"),
    doc("new", "Discharge Summary", "m1", { reviewPending: true })], extracted, profiles);
  const row = (id) => rows.find((item) => item.id === id);
  // The patient decides, not the uploader.
  assert.deepEqual(row("rx").members, ["m1"]);
  assert.equal(row("rx").plan, "Apollo Clinic");
  assert.equal(row("rx").date, "2026-11-02");
  assert.deepEqual(row("lab").members, ["PROFILE#SELF"]);
  assert.equal(row("lab").plan, "Vijaya Diagnostics");
  // A patient who is not in the family leaves the record under the profile it was saved under.
  assert.deepEqual(row("unknown").members, ["m1"]);
  assert.equal(row("new").pending, true);
  assert.equal(row("new").plan, "Review pending");
});
