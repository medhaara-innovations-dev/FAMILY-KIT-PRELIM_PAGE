import { kindOf, typeWiseRows } from "./typeWiseRecords.mjs";

/*
 * Documents → Bills: the stored bill papers (electricity, water, gas, internet, mobile, DTH, rent, society maintenance…).
 * The live view of the same records — what is due, Pay Now, reminders — is the main Bills & Renewals category. One row
 * per bill, listed under the family member named on it, or the profile it was saved under.
 */
// [id, full name (group headers, type list), short name (tiles, chips), how it is recognised]; "other" catches the rest.
// TV comes before Mobile so a DTH recharge is a TV bill, not a mobile recharge.
export const BILL_KINDS = [
  ["power", "Electricity Bills", "Electricity", /\b(?:power|electricity|electric|energy)\b/i],
  ["water", "Water Bills", "Water", /\bwater\b/i],
  ["gas", "Gas Bills", "Gas", /\b(?:gas|lpg|png|cylinder)\b/i],
  ["internet", "Internet & Broadband", "Internet", /\b(?:internet|broadband|wi[ -]?fi|fib(?:er|re))\b/i],
  ["tv", "TV & Subscriptions", "TV & OTT", /\b(?:dth|cable(?: tv)?|subscriptions?|ott)\b/i],
  ["mobile", "Mobile & Recharges", "Mobile", /\b(?:mobile|postpaid|prepaid|recharge|top[ -]?up|landline|telephone)\b/i],
  ["home", "Rent & Maintenance", "Rent", /\b(?:rent|rental|society|maintenance)\b/i],
  ["other", "Other Bills", "Other", null],
];
export const BILL_ALWAYS = ["power", "water", "internet"];
export const billKindOf = (item) => kindOf(item, BILL_KINDS);

export const billRows = (records, details, profiles) => typeWiseRows(records, details, profiles, {
  kinds: BILL_KINDS, fallback: "Bill",
  names: (valueOf) => [valueOf("consumerName") || valueOf("customerName") || valueOf("accountHolderName")
    || valueOf("subscriberName") || valueOf("tenantName") || valueOf("name")],
  date: (valueOf) => valueOf("billDate") || valueOf("dueDate") || valueOf("receiptDate") || valueOf("paymentDate") || valueOf("issueDate"),
  place: (valueOf) => valueOf("providerName") || valueOf("billerName") || valueOf("serviceProvider") || valueOf("supplierName"),
});
