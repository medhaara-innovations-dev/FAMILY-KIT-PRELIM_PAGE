// Nominee cards: one card per person, shared by the Nominees page and its category tile count.
// Policy nominee names are matched to family profiles (ignoring titles, word order and initials),
// so "Ms. Neelam Varalakshmi" and "NEELAM VARALAKSHMI" count as one nominee.
import { sameNameSpelling } from "./documentNameMatching.mjs";

const normalizeName = (name) => (name || "").normalize("NFKC").toLowerCase()
  .replace(/[^\p{L}\p{N}\p{M}]+/gu, " ").trim();

const honorifics = new Set(["mr", "mrs", "ms", "miss", "mx", "dr", "shri", "sri", "smt", "kumari"]);

export function nomineeNameKey(name) {
  const parts = normalizeName(name).split(" ").filter(Boolean);
  while (honorifics.has(parts[0])) parts.shift();
  return parts.sort().join(" ");
}

function nameKeysMatch(left, right) {
  if (!left || !right) return false;
  if (sameNameSpelling(left, right)) return true;
  const first = left.split(" ");
  const second = right.split(" ");
  if (first.length !== second.length) return false;

  const initial = /^\p{L}$/u;
  const hasSharedFullWord = first.some((word) => !initial.test(word) && second.includes(word));
  if (!hasSharedFullWord) return false;

  const unmatched = first.filter((word) => {
    const index = second.indexOf(word);
    if (index === -1) return true;
    second.splice(index, 1);
    return false;
  });
  return unmatched.every((word, index) => {
    const other = second[index];
    return (initial.test(word) && other.startsWith(word)) || (initial.test(other) && word.startsWith(other));
  });
}

export function buildNomineeCards(groups, profiles) {
  const cards = new Map();
  const profilesByName = new Map();
  for (const profile of profiles) {
    const aliases = Array.isArray(profile.confirmedAliases) ? profile.confirmedAliases : [];
    const keys = new Set([profile.name, profile.matchName, ...aliases].map(nomineeNameKey).filter(Boolean));
    for (const key of keys) {
      profilesByName.set(key, [...(profilesByName.get(key) || []), profile]);
    }
  }
  groups.forEach((group, index) => {
    const groupName = nomineeNameKey(group.name);
    const matches = new Set([...profilesByName].flatMap(([key, candidates]) =>
      nameKeysMatch(groupName, key) ? candidates : []));
    const profile = matches.size === 1 ? matches.values().next().value : null;
    const id = profile ? `${profile.isShared ? "shared" : "profile"}:${profile.memberId}` : `group:${index}`;
    const card = cards.get(id) || {
      name: group.name, displayName: profile?.name || group.name, profile,
      names: new Set(), records: new Map(),
    };
    card.names.add(groupName);
    for (const policy of group.policies) {
      if (!card.records.has(policy.documentId)) {
        card.records.set(policy.documentId, { ...policy, nomineeNames: new Set() });
      }
      card.records.get(policy.documentId).nomineeNames.add(groupName);
    }
    cards.set(id, card);
  });
  return [...cards.values()].map(({ records, ...card }) => {
    const policies = [...records.values()];
    const printedRelationships = new Map();
    for (const { relationship } of policies) {
      const label = relationship?.trim();
      if (label) printedRelationships.set(label.toLowerCase(), label);
    }
    const profileRelationship = card.profile?.relationship?.trim();
    const relationship = profileRelationship
      || (printedRelationships.size === 1 ? printedRelationships.values().next().value : null);
    return { ...card, policies, relationship, relationshipFromPolicy: Boolean(relationship && !profileRelationship) };
  });
}

// The profiles nominee names are matched against: me, my connected account, profiles shared with me
// and the family members I manage.
export function nomineeProfiles({ selfId, selfName, connectedMember, sharedMembers, members }) {
  return [{ memberId: selfId, name: selfName, relationship: "Me" },
    ...(connectedMember ? [connectedMember] : []),
    ...sharedMembers.filter(member => member.memberId !== selfId && !member.isRecipientProfile).map((member) => ({ ...member, isShared: true })),
    ...members.filter(({ memberId }) => memberId && memberId !== selfId
      && memberId !== connectedMember?.linkedMemberId)];
}
