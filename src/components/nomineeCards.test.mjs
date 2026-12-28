import assert from "node:assert/strict";
import test from "node:test";
import { buildNomineeCards, nomineeProfiles } from "./nomineeCards.mjs";

const policy = (documentId) => ({ documentId, title: documentId });
const profiles = nomineeProfiles({
  selfId: "PROFILE#SELF", selfName: "Ravi Kumar Rao", connectedMember: null, sharedMembers: [],
  members: [{ memberId: "m1", name: "Asha Devi", relationship: "Spouse" }, { memberId: "m2", name: "Kamala Rao", relationship: "Mother" }],
});

test("name spellings of one family member make one nominee card", () => {
  const cards = buildNomineeCards([
    { name: "Ms. Asha Devi", policies: [policy("p2")] },
    { name: "ASHA DEVI", policies: [policy("p1"), policy("p2"), policy("p3")] },
    { name: "RAO KAMALA", policies: [policy("p3")] },
    // Shared from a spouse's account: the same person with the name in a different order.
    { name: "RAO RAVI KUMAR", policies: [policy("s1")] },
    { name: "RAVI KUMAR RAO", policies: [policy("s2"), policy("s3")] },
  ], profiles);
  assert.deepEqual(cards.map(({ displayName, policies }) => [displayName, policies.length]),
    [["Asha Devi", 3], ["Kamala Rao", 1], ["Ravi Kumar Rao", 3]]);
});

test("nominees who match no family profile keep their own cards", () => {
  const cards = buildNomineeCards([{ name: "Sunil Verma", policies: [policy("p1")] },
    { name: "Meena Iyer", policies: [policy("p2")] }], profiles);
  assert.equal(cards.length, 2);
});
