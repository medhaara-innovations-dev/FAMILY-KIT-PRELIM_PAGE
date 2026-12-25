import { profileNameCandidates, sameNameSpelling } from "./documentNameMatching.mjs";

// Policies that cover an asset rather than a person stay with their policyholder.
const ASSET_TYPES = new Set(["Vehicle Insurance", "Property Insurance"]);

// The family member an insured name refers to, or null when no single profile clearly matches.
// Initials and partial names ("N. Sai Charan" for "Noti Sai Charan", "N. Varalakshmi") are accepted when exactly
// one family member is the best match, because this only decides where a policy is listed; a conflicting birth
// date always rules a profile out, and a tie (a shared surname) matches nobody.
function insuredProfile(name, people, profiles) {
  const dates = new Set(people.filter((person) => person?.dateOfBirth && sameNameSpelling(name, person.name))
    .map((person) => person.dateOfBirth));
  const [dateOfBirth] = dates.size === 1 ? dates : [];
  const matches = profileNameCandidates({ name, dateOfBirth }, profiles)
    .filter((match) => !match.birthDateConflict && match.score >= 0.25);
  if (!matches.length || (matches[1] && matches[1].score === matches[0].score)) return null;
  return matches[0].profile.memberId;
}

/**
 * Family members a policy file is listed under: the people it insures, not its proposer.
 * Falls back to the member it was saved under (plus any linked members) when the insured names are missing
 * or not all of them match a family member, so a policy never disappears from the family view.
 * profiles are every family profile the viewer sees, including profiles shared from another account; a policy
 * shared from another account is matched the same way (its linked members belong to that account, so are ignored).
 */
export function insuranceMemberIds(item, extracted, type, profiles) {
  const linked = !item.sharedSource && Array.isArray(item.linkedMemberIds) ? item.linkedMemberIds : [];
  const saved = [item.memberId, ...linked].filter(Boolean);
  if (ASSET_TYPES.has(type)) return [...new Set(saved)];
  const names = [...new Set((Array.isArray(extracted?.coveredMembers) ? extracted.coveredMembers : [])
    .filter((name) => typeof name === "string" && name.trim()))];
  if (!names.length) return [...new Set(saved)];
  const people = Array.isArray(extracted?.insuredPeople) ? extracted.insuredPeople : [];
  const matched = names.map((name) => insuredProfile(name, people, profiles));
  const insured = [...matched.filter(Boolean), ...linked];
  // Every insured name resolved: list the policy under exactly those people.
  if (matched.every(Boolean)) return [...new Set(insured)];
  return [...new Set([...insured, ...saved])];
}
