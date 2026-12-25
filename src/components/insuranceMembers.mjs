import { profileNameCandidates, sameNameSpelling } from "./documentNameMatching.mjs";

// Policies that cover an asset rather than a person stay with their policyholder.
const ASSET_TYPES = new Set(["Vehicle Insurance", "Property Insurance"]);

const words = (value) => typeof value === "string" ? value.normalize("NFKC").toLowerCase().match(/[\p{L}\p{M}]+/gu) || [] : [];

// True when the names share a full word and the words one name spells out are written as initials in the other,
// e.g. "Noti Venkata Aarya Vardhan" and "Aarya Vardhan NV" (or "N V Aarya Vardhan").
function initialsStandIn(first, second) {
  const left = words(first);
  const right = words(second);
  const rest = (tokens, other) => {
    const pool = [...other];
    return tokens.filter((token) => {
      const index = pool.indexOf(token);
      if (index < 0) return true;
      pool.splice(index, 1);
      return false;
    });
  };
  const leftRest = rest(left, right);
  const rightRest = rest(right, left);
  const shared = left.length - leftRest.length;
  if (!shared || !left.some((token) => token.length > 1 && right.includes(token))) return false;
  const spelledOut = (full, initials) => full.length > 0 && initials.length > 0 &&
    full.every((token) => Array.from(token).length > 1) &&
    initials.join("") === full.map((token) => Array.from(token)[0]).join("");
  return spelledOut(leftRest, rightRest) || spelledOut(rightRest, leftRest);
}

// The family member an insured name refers to, or null when no single profile clearly matches.
// Initials and partial names ("N. Sai Charan" for "Noti Sai Charan", "N. Varalakshmi") are accepted when exactly
// one family member is the best match, because this only decides where a policy is listed; a conflicting birth
// date always rules a profile out, and a tie (a shared surname) matches nobody.
function insuredProfile(name, people, profiles) {
  const dates = new Set(people.filter((person) => person?.dateOfBirth && sameNameSpelling(name, person.name))
    .map((person) => person.dateOfBirth));
  const [dateOfBirth] = dates.size === 1 ? dates : [];
  const candidates = profileNameCandidates({ name, dateOfBirth }, profiles);
  const conflicts = new Set(candidates.filter((match) => match.birthDateConflict).map((match) => match.profile.memberId));
  const matches = candidates.filter((match) => !match.birthDateConflict && match.score >= 0.25);
  for (const profile of profiles) {
    if (!profile.memberId || conflicts.has(profile.memberId) || !initialsStandIn(name, profile.matchName ?? profile.name)) continue;
    const match = matches.find((candidate) => candidate.profile.memberId === profile.memberId);
    if (match) match.score = Math.max(match.score, 2);
    else matches.push({ profile, score: 2 });
  }
  matches.sort((a, b) => b.score - a.score);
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
  if (ASSET_TYPES.has(type)) return namedMemberIds(item, [], [], profiles);
  const people = Array.isArray(extracted?.insuredPeople) ? extracted.insuredPeople : [];
  return namedMemberIds(item, Array.isArray(extracted?.coveredMembers) ? extracted.coveredMembers : [], people, profiles);
}

/**
 * Family members a record is listed under from the people it names (insured members, a vehicle's owner, a licence holder).
 * Same rules as insurance: every name must match one family member, otherwise the saved member (and links) are kept too.
 */
export function namedMemberIds(item, nameList, people, profiles) {
  const linked = !item.sharedSource && Array.isArray(item.linkedMemberIds) ? item.linkedMemberIds : [];
  const saved = [item.memberId, ...linked].filter(Boolean);
  const names = [...new Set(nameList.filter((name) => typeof name === "string" && name.trim()))];
  if (!names.length) return [...new Set(saved)];
  const matched = names.map((name) => insuredProfile(name, people, profiles));
  const insured = [...matched.filter(Boolean), ...linked];
  // Every insured name resolved: list the policy under exactly those people.
  if (matched.every(Boolean)) return [...new Set(insured)];
  return [...new Set([...insured, ...saved])];
}
