import { kindOf, splitNames, typeWiseRows } from "./typeWiseRecords.mjs";

/*
 * Documents → Legal: document types, and one row per document listed under every family member who is a party to it
 * (the deponent of an affidavit, the parties to an agreement).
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
export const legalKindOf = (item) => kindOf(item, LEGAL_KINDS);

export const legalRows = (records, details, profiles) => typeWiseRows(records, details, profiles, {
  kinds: LEGAL_KINDS, fallback: "Legal document",
  names: (valueOf) => [valueOf("deponentName"), valueOf("firstParty"), ...splitNames(valueOf("otherParties"))],
  date: (valueOf) => valueOf("executionDate"),
});
