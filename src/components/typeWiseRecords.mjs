import { normalizedBirthDate } from "./extractedFieldDisplay.mjs";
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

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
/**
 * A printed date as "YYYY-MM-DD", or "" when it is not a full, real date. Indian documents print the day first
 * (14/06/2026, 14.06.2026, 14-Jun-2026, 14th June 2026); June 14, 2026 and 2026-06-14 are read too.
 */
export function printedDate(value) {
  const text = String(value ?? "").trim().replace(/(\d)(?:st|nd|rd|th)\b/gi, "$1").replace(/,/g, " ").replace(/\s+/g, " ");
  const iso = normalizedBirthDate(text.replace(/\./g, "/"));
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const named = text.match(/^(\d{1,2})[ -]([a-z]{3,9})\.?[ -](\d{4})$/i) || text.match(/^([a-z]{3,9})\.? (\d{1,2}) (\d{4})$/i);
  if (!named) return "";
  const [day, name, year] = /^\d/.test(named[1]) ? named.slice(1) : [named[2], named[1], named[3]];
  const month = MONTHS.findIndex((full) => full.startsWith(name.toLowerCase())) + 1; // Jun, June, Sept, September
  const result = normalizedBirthDate(`${year}-${month}-${day}`);
  return /^\d{4}-\d{2}-\d{2}$/.test(result) ? result : "";
}

const clean = (value) => String(value ?? "").trim();
// "A. Kumar and S. Kumar" / "A. Kumar & S. Kumar" / "A. Kumar, S. Kumar" → each name.
export const splitNames = (value) => clean(value).split(/\s+(?:and|&)\s+|\s*[;,]\s*(?=\p{Lu})/u).map(clean).filter(Boolean);
const documentName = (item, fallback) => clean(item.title) || clean(item.subcategory) || clean(item.fileName) || fallback;

/**
 * records: the section's documents; details: Map(documentId → extracted) (shared documents carry their own);
 * profiles: name-matching profiles; section: { kinds, names(valueOf) → people named, date(valueOf), place(valueOf), fallback }.
 * Returns rows in the shape the insurance screens use: [{ id, type, company, plan, number, date, place, members, memberId,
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
      number: valueOf("referenceNumber"), date: section.date(valueOf), place: section.place?.(valueOf) || "", members,
      memberId: members[0] || item.memberId,
      documents: item.reviewPending ? [] : [item], items: [item], pending: Boolean(item.reviewPending),
    };
  });
}
