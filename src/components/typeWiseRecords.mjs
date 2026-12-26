import { namedMemberIds } from "./insuranceMembers.mjs";

/*
 * Documents sections shown type-wise (Legal, Medical Records): each document is a row with its type, listed under every
 * family member named on it as a party or patient — as joint insurance policies list under everyone covered — and under
 * the profile it was saved under when no one named is in the family.
 */

// kinds: [id, full name, short name, pattern]; the last kind (pattern null) catches the rest.
export function kindOf(item, kinds) {
  for (const value of [item.subcategory, item.documentType, item.title, item.fileName]) {
    if (!value) continue;
    const kind = kinds.find(([, , , pattern]) => pattern?.test(value.replace(/[_-]+/g, " ")));
    if (kind) return kind[0];
  }
  return kinds[kinds.length - 1][0];
}

const clean = (value) => String(value ?? "").trim();
// "A. Kumar and S. Kumar" / "A. Kumar & S. Kumar" / "A. Kumar, S. Kumar" → each name.
export const splitNames = (value) => clean(value).split(/\s+(?:and|&)\s+|\s*[;,]\s*(?=\p{Lu})/u).map(clean).filter(Boolean);
const documentName = (item, fallback) => clean(item.title) || clean(item.subcategory) || clean(item.fileName) || fallback;

/**
 * records: the section's documents; details: Map(documentId → extracted) (shared documents carry their own);
 * profiles: name-matching profiles; section: { kinds, names(valueOf) → people named, date(valueOf), place(valueOf), fallback }.
 * Returns rows in the shape the insurance screens use: [{ id, type, company, plan, number, date, members, memberId,
 * documents, items, pending }].
 */
export function typeWiseRows(records, details, profiles, section) {
  return records.map((item) => {
    const extracted = item.sharedDetails?.extracted || details.get(item.documentId);
    const valueOf = (key) => clean(extracted?.details?.find(({ fieldKey }) => fieldKey === key)?.value);
    const members = item.reviewPending ? [item.memberId].filter(Boolean)
      : namedMemberIds(item, section.names(valueOf).filter(Boolean), [], profiles);
    const name = documentName(item, section.fallback);
    const type = clean(extracted?.documentType) || clean(item.subcategory);
    const plan = item.reviewPending ? "Review pending"
      : [type && type.toLowerCase() !== name.toLowerCase() && type, section.place?.(valueOf)].filter(Boolean).join(" • ");
    return {
      id: item.documentId, type: kindOf(item, section.kinds), company: name, plan,
      number: valueOf("referenceNumber"), date: section.date(valueOf), members, memberId: members[0] || item.memberId,
      documents: item.reviewPending ? [] : [item], items: [item], pending: Boolean(item.reviewPending),
    };
  });
}
