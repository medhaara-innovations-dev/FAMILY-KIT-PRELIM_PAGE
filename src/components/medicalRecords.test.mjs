import assert from "node:assert/strict";
import test from "node:test";
import { bloodDonationRows, bloodHistoryRows, donationDate, medicalKindOf, medicalRows, readableName } from "./medicalRecords.mjs";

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

test("blood donation certificates are their own type, not lab reports", () => {
  assert.equal(medicalKindOf({ subcategory: "Blood Donation Certificate" }), "blood");
  assert.equal(medicalKindOf({ subcategory: "Medical Report", title: "Voluntary Blood Donor Certificate" }), "blood");
  assert.equal(medicalKindOf({ subcategory: "Medical Report", fileName: "blood_donation_2026.jpg" }), "blood");
  assert.equal(medicalKindOf({ subcategory: "Blood Test Report" }), "labs");
  assert.equal(medicalKindOf({ subcategory: "Complete Blood Count (CBC)" }), "labs");
});

test("blood donation rows: donor, date, blood bank, newest first", () => {
  const extracted = new Map([
    ["d1", details({ patientName: "Sita Devi", facility: "Red Cross Blood Centre, Nellore", reportDate: "12/08/2026" }, "Medical Report")],
    ["d2", details({ donorName: "SITA DEVI", bloodBank: "INDIAN RED CROSS SOCIETY BLOOD CENTER", bloodBankCity: "NELLORE",
      donationDate: "2025-08-20", donationType: "voluntary" }, "Blood Donation Certificate")],
    ["d3", details({}, "Medical Report")],
  ]);
  const rows = bloodDonationRows([doc("d1", "Blood Donation Certificate", "PROFILE#SELF"), doc("d2", "Blood Donation Certificate", "PROFILE#SELF"),
    doc("d3", "Blood Donation Certificate", "m1"), doc("rx", "Prescription", "m1")], extracted, profiles);
  assert.deepEqual(rows.map(({ id, memberId, date, place, city, purpose }) => [id, memberId, date, place, city, purpose]), [
    ["d1", "m1", "2026-08-12", "Red Cross Blood Centre, Nellore", "", ""],
    ["d2", "m1", "2025-08-20", "Indian Red Cross Society Blood Center", "Nellore", "Voluntary"],
    // Without a readable donor or date it stays under the profile it was saved under, after the dated ones.
    ["d3", "m1", "", "", "", ""],
  ]);
});

test("names printed in capitals read in title case", () => {
  assert.equal(readableName("INDIAN RED CROSS SOCIETY BLOOD CENTER"), "Indian Red Cross Society Blood Center");
  assert.equal(readableName("NTR TRUST BLOOD BANK"), "NTR Trust Blood Bank");
  assert.equal(readableName("AIIMS BLOOD BANK, NEW DELHI"), "AIIMS Blood Bank, New Delhi");
  assert.equal(readableName("ST. JOHN'S HOSPITAL OF THE SACRED HEART"), "St. John's Hospital of the Sacred Heart");
  assert.equal(readableName("Narayana Blood Bank"), "Narayana Blood Bank");
  assert.equal(readableName("KIMS-ICON"), "KIMS-Icon");
  assert.equal(readableName(""), "");
});

test("blood donation history merges donations added by hand with certificates", () => {
  const certificates = [
    { id: "c1", memberId: "PROFILE#SELF", item: { documentId: "c1" }, date: "2026-05-01", place: "Certificate bank", city: "Nellore", purpose: "" },
    { id: "c2", memberId: "m1", item: { documentId: "c2" }, date: "", place: "", purpose: "" },
    { id: "c3", memberId: "m1", item: { documentId: "c3" }, date: "2026-07-01", place: "", purpose: "", pending: true },
  ];
  const donations = [
    { donationId: "_donation#a", memberId: "PROFILE#SELF", donationDate: "2026-05-02", donatedFor: "Voluntary", certificateId: "c1" },
    { donationId: "_donation#b", memberId: "m1", donationDate: "2026-09-10", place: "Camp", donatedFor: "For a Friend", certificateId: "gone" },
    { donationId: "_donation#c", memberId: "removed", donationDate: "2026-10-01", donatedFor: "Voluntary" },
    { donationId: "_donation#d", memberId: "m1", donationDate: "2026-06-01", donatedFor: "For a Patient", certificateId: "c3" },
  ];
  const rows = bloodHistoryRows(certificates, donations, new Set(["PROFILE#SELF", "m1"]));
  assert.deepEqual(rows.map(({ id, date, place, city, purpose, item }) => [id, date, place, city ?? "", purpose, item?.documentId ?? null]), [
    ["_donation#b", "2026-09-10", "Camp", "", "For a Friend", null],
    ["c3", "2026-07-01", "", "", "", "c3"],
    ["_donation#d", "2026-06-01", "", "", "For a Patient", null],
    ["_donation#a", "2026-05-02", "Certificate bank", "Nellore", "Voluntary", "c1"],
    ["c2", "", "", "", "", "c2"],
  ]);
});

test("printed donation dates", () => {
  for (const printed of ["14/06/2026", "14-06-2026", "14.06.2026", "14 Jun 2026", "14-Jun-2026", "14th June, 2026", "June 14, 2026", "2026-06-14"]) {
    assert.equal(donationDate(printed), "2026-06-14", printed);
  }
  assert.equal(donationDate("Sept 3 2026"), "2026-09-03");
  for (const unread of ["", "2026", "31/02/2026", "14 Junk 2026", "14/6/26", "Voluntary"]) assert.equal(donationDate(unread), "", unread);
  assert.equal(medicalKindOf({ subcategory: "Blood Donation Certificate" }), "blood");
});
