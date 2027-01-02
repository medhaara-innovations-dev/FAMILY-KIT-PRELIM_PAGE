import { canonicalCategory } from "./documentCategoryLabels.mjs";

export const identitySection = "Identity & Personal";
// The order of the Identity & Personal tiles: the six main documents as the owner listed them, then A to Z.
// Bank Passbook and EWS Certificate have no tile of their own.
export const identityTypes = ["Aadhaar Card", "PAN Card", "Bank Accounts", "Driving Licence", "Passport", "Voter Card",
  "Bank Passbook", "Birth Certificate", "Caste Certificate", "EWS Certificate", "Income Certificate", "Ration Card"];

const identityAliases = new Map([
  ["aadhar card", "aadhaar card"], ["aadhar", "aadhaar card"], ["aadhaar", "aadhaar card"],
  ["driving license", "driving licence"], ["rice card", "ration card"], ["pan", "pan card"],
  ["voter id", "voter card"], ["voter id card", "voter card"],
]);

export function identityType(document) {
  const label = document.subcategory || document.identitySummary?.documentType;
  const key = label?.trim().toLowerCase();
  return identityTypes.find((name) => name.toLowerCase() === (identityAliases.get(key) || key)) || "Other identity documents";
}

const sections = new Set([identitySection, "Education & Work", "Money", "Insurance", "Bills & Renewals",
  "Invoice & Warranties", "Property", "Medical Records", "Legal", "Vehicle & Travel", "Other Documents"]);

/*
 * Bills & Renewals holds recurring payments (electricity, water, gas, internet, mobile, recharges, DTH, subscriptions,
 * society maintenance); Invoice & Warranties holds one-time purchases (invoices, warranties, AMCs, service records).
 * Both were filed together before, so a document in Invoice & Warranties whose type names a bill is a bill.
 * The same rule runs in the Connections service (dependent_sharing.py) and the scanner (category_names.py).
 */
const purchaseType = /\b(?:warrant(?:y|ies)|guarantee|amc|annual maintenance contract|tax invoice|purchase|service (?:receipt|record|report)|repair|job card)\b/i;
const billType = /\b(?:bills?|electricity|power|water|gas|lpg|broadband|internet|wi[ -]?fi|fib(?:er|re)|mobile|postpaid|prepaid|recharge|dth|cable tv|subscriptions?|society maintenance|maintenance charges?|utility)\b/i;
export function isRecurringBill(document) {
  const category = canonicalCategory(document.category);
  if (category === "Bills & Renewals") return true;
  const type = String(document.subcategory || "");
  return category === "Invoice & Warranties" && !purchaseType.test(type) && billType.test(type);
}

export function documentSection(document) {
  if (document.category === "Vehicles") return "Vehicle & Travel";
  // Birth Certificates and Ration Cards filed under "Family" (the scanner's suggestion) show with their Identity type.
  if (document.category === "Family" && ["Ration Card", "Birth Certificate"].includes(identityType(document))) return identitySection;
  if ((!document.category || document.category === "Other Documents") &&
      document.subcategory?.trim().toLowerCase() === "vehicle registration") return "Vehicle & Travel";
  if (document.category === identitySection && identityType(document) === "Other identity documents") return "Other Documents";
  const category = canonicalCategory(document.category);
  if (isRecurringBill(document)) return "Bills & Renewals";
  return sections.has(category) ? category : "Other Documents";
}

/**
 * Where "View record" after a scan goes: the section's own screen (the thumbnail card lists), not the single-record
 * page. Identity types open their type list, Money its group (moneyGroup: MoneyGrid's moneyGroupOf), and bills their
 * Bill details screen (which is the record page of the Bills & Renewals category).
 */
export function savedDocumentListRoute(document, moneyGroup) {
  const section = documentSection(document);
  if (section === "Bills & Renewals") {
    return `/documents?${new URLSearchParams({ section, category: "1", record: document.documentId })}`;
  }
  const params = new URLSearchParams({ section });
  const type = identityType(document);
  if (section === identitySection) params.set("type", type);
  else if (section === "Money" && type === "Bank Accounts") params.set("type", type);
  else if (section === "Money" && moneyGroup && moneyGroup !== "Cards") params.set("group", moneyGroup);
  return `/documents?${params}`;
}

export function savedDocumentRoute(document) {
  const section = documentSection(document);
  const params = new URLSearchParams({ section, record: document.documentId });
  const type = identityType(document);
  if (section === identitySection || (section === "Money" && type === "Bank Accounts")) {
    params.set("type", type);
  }
  return `/documents?${params}`;
}
