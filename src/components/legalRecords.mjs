import { namedMemberIds } from "./insuranceMembers.mjs";

/*
 * Documents → Legal: document types and one row per document, listed under every family member who is a party to it
 * (the deponent of an affidavit, the parties to an agreement), as joint insurance policies list under everyone covered.
 */
// [id, full name (group headers, type list), short name (tiles, chips), how it is recognised]; "other" catches the rest.
export const LEGAL_KINDS = [
  ["estate", "Wills & Estate", "Wills & Estate", /\b(?:wills?|testament|estate|succession|probate|legal heir)\b/i],
  ["attorney", "Powers of Attorney", "Power of Attorney", /\b(?:powers? of attorney|poa|authori[sz]ations?)\b/i],
  ["agreements", "Agreements & Affidavits", "Agreements", /\b(?:agreements?|affidavits?|family settlements?)\b/i],
  ["notices", "Legal Notices & Orders", "Notices & Orders", /\b(?:legal notices?|court orders?|summons|court judgments?)\b/i],
  ["guardianship", "Guardianship & Family Legal", "Family Legal",
    /\b(?:guardianship|consent|adoption|custody|birth certificate|ration card|marriage certificate|divorce)\b/i],
  ["other", "Other Legal Documents", "Other", null],
];
export const LEGAL_ALWAYS = ["estate", "attorney", "agreements"];

export function legalKindOf(item) {
  for (const value of [item.subcategory, item.documentType, item.title, item.fileName]) {
    if (!value) continue;
    const kind = LEGAL_KINDS.find(([, , , pattern]) => pattern?.test(value.replace(/[_-]+/g, " ")));
    if (kind) return kind[0];
  }
  return "other";
}

const clean = (value) => String(value ?? "").trim();
// "A. Kumar and S. Kumar" / "A. Kumar & S. Kumar" / "A. Kumar, S. Kumar" → each party.
const parties = (value) => clean(value).split(/\s+(?:and|&)\s+|\s*[;,]\s*(?=\p{Lu})/u).map(clean).filter(Boolean);
const documentName = (item) => clean(item.title) || clean(item.subcategory) || clean(item.fileName) || "Legal document";

/**
 * records: the Legal section's documents; details: Map(documentId → extracted) (shared documents carry their own);
 * profiles: name-matching profiles ({ memberId, name, matchName?, dateOfBirth? }).
 * Returns rows in the shape the insurance screens use: [{ id, type, company, plan, number, date, members, memberId, documents,
 * items, pending }].
 */
export function legalRows(records, details, profiles) {
  return records.map((item) => {
    const extracted = item.sharedDetails?.extracted || details.get(item.documentId);
    const valueOf = (key) => clean(extracted?.details?.find(({ fieldKey }) => fieldKey === key)?.value);
    const names = [valueOf("deponentName"), valueOf("firstParty"), ...parties(valueOf("otherParties"))].filter(Boolean);
    const members = item.reviewPending ? [item.memberId].filter(Boolean) : namedMemberIds(item, names, [], profiles);
    const name = documentName(item);
    const type = clean(extracted?.documentType) || clean(item.subcategory);
    return {
      id: item.documentId, type: legalKindOf(item), company: name,
      plan: type && type.toLowerCase() !== name.toLowerCase() ? type : "",
      number: valueOf("referenceNumber"), date: valueOf("executionDate"), members, memberId: members[0] || item.memberId,
      documents: item.reviewPending ? [] : [item], items: [item], pending: Boolean(item.reviewPending),
      ...(item.reviewPending ? { plan: "Review pending" } : {}),
    };
  });
}
