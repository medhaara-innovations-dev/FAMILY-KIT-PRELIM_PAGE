import test from "node:test";
import assert from "node:assert/strict";
import { insuranceMemberIds } from "./insuranceMembers.mjs";

const profiles = [
  { memberId: "PROFILE#SELF", name: "Me", matchName: "Krishna Mohan Noti", dateOfBirth: "1975-04-10" },
  { memberId: "spouse", name: "Varalakshmi Neelam", dateOfBirth: "1980-06-01" },
  { memberId: "son", name: "Noti Sai Charan", dateOfBirth: "2008-02-02" },
];
const ids = (item, extracted, type) => insuranceMemberIds(item, extracted, type, profiles).sort();

test("a life policy is listed under the life assured, not the proposer", () => {
  assert.deepEqual(ids({ memberId: "PROFILE#SELF" }, { coveredMembers: ["VARALAKSHMI NEELAM"] }, "Life Insurance"), ["spouse"]);
});

test("a floater is listed under every insured member, including initials", () => {
  assert.deepEqual(ids({ memberId: "PROFILE#SELF" }, { coveredMembers: ["NOTI KRISHNA MOHAN", "N. VARALAKSHMI", "N. Sai Charan"] },
    "Health Insurance"), ["PROFILE#SELF", "son", "spouse"]);
});

test("unmatched or missing insured names keep the member it was saved under", () => {
  assert.deepEqual(ids({ memberId: "PROFILE#SELF" }, { coveredMembers: ["Ramesh Kumar"] }, "Life Insurance"), ["PROFILE#SELF"]);
  assert.deepEqual(ids({ memberId: "spouse" }, {}, "Life Insurance"), ["spouse"]);
});

test("a conflicting birth date never matches", () => {
  assert.deepEqual(ids({ memberId: "PROFILE#SELF" }, { coveredMembers: ["Varalakshmi Neelam"],
    insuredPeople: [{ name: "Varalakshmi Neelam", dateOfBirth: "1990-01-01" }] }, "Life Insurance"), ["PROFILE#SELF"]);
});

test("motor and property policies stay with the policyholder", () => {
  assert.deepEqual(ids({ memberId: "PROFILE#SELF" }, { coveredMembers: ["Varalakshmi Neelam"] }, "Vehicle Insurance"), ["PROFILE#SELF"]);
  assert.deepEqual(ids({ memberId: "spouse", linkedMemberIds: ["son"] }, {}, "Property Insurance"), ["son", "spouse"]);
});

test("a shared surname alone matches nobody", () => {
  assert.deepEqual(ids({ memberId: "spouse" }, { coveredMembers: ["Ravi Noti"] }, "Life Insurance"), ["spouse"]);
});
