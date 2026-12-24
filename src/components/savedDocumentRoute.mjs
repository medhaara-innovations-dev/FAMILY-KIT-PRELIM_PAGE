import { moneySection } from "./documentCategoryLabels.mjs";

export const identitySection = "Identity & Personal";
export const identityTypes = ["Aadhaar Card", "Birth Certificate", "Caste Certificate", "Driving Licence",
  "Income Certificate", "EWS Certificate", "PAN Card", "Ration Card", "Voter Card", "Bank Passbook", "Passport", "Bank Accounts"];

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

const sections = new Set([identitySection, "Education & Career", "Money", "Insurance",
  "Bills & Warranties", "Property & Home", "Health & Records", "Legal & Family", "Vehicle & Travel", "Other Documents"]);

export function documentSection(document) {
  if (document.category === "Vehicles") return "Vehicle & Travel";
  if (document.category === "Family" && ["Ration Card", "Birth Certificate"].includes(identityType(document))) return "Legal & Family";
  if ((!document.category || document.category === "Other Documents") &&
      document.subcategory?.trim().toLowerCase() === "vehicle registration") return "Vehicle & Travel";
  if (document.category === identitySection && identityType(document) === "Other identity documents") return "Other Documents";
  const category = moneySection(document.category);
  return sections.has(category) ? category : "Other Documents";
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
