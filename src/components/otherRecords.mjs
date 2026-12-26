import { kindOf, typeWiseRows } from "./typeWiseRecords.mjs";

/*
 * Documents → Other Documents: what is left after the named sections (plain uploads, identity documents outside the
 * Identity & Personal list, letters, certificates). One row per document, listed under the person named on it, or the
 * profile it was saved under.
 */
// [id, full name (group headers, type list), short name (tiles, chips), how it is recognised]; "other" catches the rest.
export const OTHER_KINDS = [
  ["ids", "ID & Membership Cards", "ID Cards",
    /\b(?:id(?:entity)?(?: cards?)?|identification|membership|member cards?|employee id|student id|library cards?|aadhaa?r|pan card|voter|passport)\b/i],
  ["certificates", "Certificates", "Certificates", /\b(?:certificates?|certification|awards?|diplomas?)\b/i],
  ["letters", "Letters & Notices", "Letters", /\b(?:letters?|notices?|memos?|circulars?|correspondence|intimations?)\b/i],
  ["receipts", "Receipts & Acknowledgements", "Receipts", /\b(?:receipts?|acknowledge?ments?|challans?|vouchers?)\b/i],
  ["forms", "Forms & Applications", "Forms", /\b(?:forms?|applications?)\b/i],
  ["other", "Other Documents", "Other", null],
];
export const OTHER_ALWAYS = ["ids", "certificates", "letters"];
export const otherKindOf = (item) => kindOf(item, OTHER_KINDS);

export const otherRows = (records, details, profiles) => typeWiseRows(records, details, profiles, {
  kinds: OTHER_KINDS, fallback: "Document",
  names: (valueOf) => [valueOf("holderName") || valueOf("name") || valueOf("fullName") || valueOf("recipientName") || valueOf("customerName")],
  date: (valueOf) => valueOf("issueDate") || valueOf("documentDate") || valueOf("date"),
  place: (valueOf) => valueOf("issuer") || valueOf("issuingAuthority") || valueOf("organisation") || valueOf("organization"),
});
