import { namedMemberIds } from "./insuranceMembers.mjs";
import { printedDate } from "./typeWiseRecords.mjs";

/*
 * Documents → Property: one row per property. A property's papers (sale deed, tax receipts, EC…) are joined by any
 * identifier they share — property ID, khata number, assessment number or the same address — and listed under the
 * owners named on them (the buyer on a deed, the owner on a tax receipt), as Vehicles lists a vehicle under its owner.
 */
export const PROPERTY_TYPES = ["House", "Apartment", "Plot & Land", "Commercial", "Other Property"];

export function propertyKind(text) {
  const value = String(text || "");
  if (/\b(?:flat|apartment|apartments|condo|penthouse)\b/i.test(value)) return "Apartment";
  if (/\b(?:plot|land|site|agricultural|farm|acre|acres|survey)\b/i.test(value)) return "Plot & Land";
  if (/\b(?:shop|office|commercial|showroom|warehouse|godown|industrial)\b/i.test(value)) return "Commercial";
  if (/\b(?:house|home|villa|bungalow|residen(?:ce|tial)|independent|duplex|building)\b/i.test(value)) return "House";
  return "";
}

// The Family Properties Summary categories, in tile order; a category shows only when a property belongs to it. To add a
// category, add it here and return its id from propertyGroup(). "Other" holds properties whose papers name no category.
export const PROPERTY_GROUPS = [["residential", "Residential"], ["commercial", "Commercial"], ["agricultural", "Agricultural Land"],
  ["plots", "Open Plots / Land"], ["other", "Other"]];
const agricultural = /\b(?:agricultur\w*|farm\w*|orchards?|plantations?|acres?|cents|cultivat\w*|wet\s*land|dry\s*land|patta\w*|adangal|pahani|khasra|khatauni|ror[\s-]*1b)\b/i;
/** A property's summary group: houses and apartments are Residential; land is Agricultural when its papers say so. */
export function propertyGroup(type, text) {
  if (type === "House" || type === "Apartment") return "residential";
  if (type === "Commercial") return "commercial";
  if (agricultural.test(String(text || ""))) return "agricultural";
  return type === "Plot & Land" ? "plots" : "other";
}

// "123456789012" → "•••• 9012"; an identifier stays hidden until the user asks to see it.
// State and country names add nothing to a card's location line.
const REGIONS = new Set(["india", "andhra pradesh", "arunachal pradesh", "assam", "bihar", "chhattisgarh", "goa", "gujarat", "haryana",
  "himachal pradesh", "jharkhand", "karnataka", "kerala", "madhya pradesh", "maharashtra", "manipur", "meghalaya", "mizoram", "nagaland",
  "odisha", "orissa", "punjab", "rajasthan", "sikkim", "tamil nadu", "telangana", "tripura", "uttar pradesh", "uttarakhand",
  "west bengal", "delhi", "new delhi", "jammu and kashmir", "ladakh", "puducherry", "chandigarh", "ap", "ts"]);
/** "Flat 302, Sai Residency, Madhapur, Hyderabad 500081, Telangana" → "Madhapur, Hyderabad": the address's last two places. */
export function shortLocation(address) {
  const parts = String(address || "").replace(/\b(?:pin(?:\s*code)?\s*[:.-]?\s*)?\d{3}\s?\d{3}\b/gi, "")
    .split(/[,\n]/).map((part) => part.replace(/[\s.-]+$/, "").replace(/^[\s-]+/, "").trim())
    .filter((part) => /\p{L}/u.test(part) && !REGIONS.has(part.toLowerCase().replace(/\./g, "")));
  return parts.slice(-2).join(", ");
}

// The date each paper is known by, in order; any other saved "…date" field (not a birth, expiry or validity date) comes after.
const DATE_FIELDS = [["registrationDate", "Registration Date"], ["paymentDate", "Receipt Date"], ["receiptDate", "Receipt Date"],
  ["approvalDate", "Approval Date"], ["issueDate", "Issue Date"], ["certificateDate", "Certificate Date"], ["executionDate", "Execution Date"]];
/**
 * A paper's own saved date and its label ({ date: "YYYY-MM-DD", label: "Registration Date" }), or null when none reads as a
 * date — a date is never guessed.
 */
export function documentDate(details) {
  const rows = (details || []).filter(({ fieldKey, value }) => fieldKey && typeof value === "string" && printedDate(value));
  for (const [key, label] of DATE_FIELDS) {
    const row = rows.find(({ fieldKey }) => fieldKey === key);
    if (row) return { date: printedDate(row.value), label };
  }
  const other = rows.find(({ fieldKey }) => /date/i.test(fieldKey) && !/birth|expir|valid|from|to$|till/i.test(fieldKey));
  // Another date keeps its printed caption ("Date of issue").
  const label = other && String(other.label || other.fieldKey.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase()).trim();
  return other ? { date: printedDate(other.value), label: label.replace(/^./, (letter) => letter.toUpperCase()) } : null;
}

export const maskedId = (value) => { const text = String(value || "").trim(); return text ? `•••• ${text.slice(-4)}` : ""; };

const deedType = /\b(?:sale|gift|conveyance|title|partition|settlement)\s+deed\b/i;
const rank = (name) => deedType.test(name) ? 0 : /\btax\b/i.test(name) ? 2 : 1;
const capitalised = (value) => value === value.toUpperCase()
  ? value.toLowerCase().replace(/\b\p{L}/gu, (letter) => letter.toUpperCase()) : value;
const identifier = (value) => String(value || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const addressKey = (value) => { const text = String(value || "").toLowerCase().replace(/[^a-z0-9]/g, ""); return text.length >= 12 ? text : ""; };
// "A. Kumar and S. Kumar" / "A. Kumar & S. Kumar" / "A. Kumar, S. Kumar" → each owner.
const ownerNames = (value) => String(value || "").split(/\s+(?:and|&)\s+|\s*[;,]\s*(?=\p{Lu})/u).map((name) => name.trim()).filter(Boolean);

/**
 * records: the Property section's documents; details: Map(documentId → extracted) (shared documents carry their own);
 * profiles: name-matching profiles ({ memberId, name, matchName?, dateOfBirth? }).
 * Returns [{ id, type, group, title, owner, members, area, propertyId, address, location, registrationDate, documents }].
 */
export function propertyRows(records, details, profiles) {
  const entries = records.filter((item) => !item.reviewPending).map((item) => {
    const extracted = item.sharedDetails?.extracted || details.get(item.documentId);
    const valueOf = (key) => String(extracted?.details?.find(({ fieldKey }) => fieldKey === key)?.value ?? "").trim();
    const name = extracted?.documentType || item.subcategory || item.title || item.fileName || "Property document";
    const keys = [["id", valueOf("propertyId")], ["id", valueOf("khataNumber")], ["id", valueOf("assessmentNumber")],
      ["address", valueOf("propertyAddress")]]
      .map(([kind, value]) => kind === "id" ? identifier(value) && `id:${identifier(value)}` : addressKey(value) && `address:${addressKey(value)}`)
      .filter(Boolean);
    const owners = ownerNames(valueOf("buyerName") || valueOf("ownerName"));
    return { item, name, keys, owners, dated: documentDate(extracted?.details), members: namedMemberIds(item, owners, [], profiles),
      fields: Object.fromEntries(["propertyName", "propertyType", "propertyId", "khataNumber", "assessmentNumber",
        "propertyArea", "propertyAddress", "registrationDate", "taxPeriod"].map((key) => [key, valueOf(key)])) };
  });

  // Documents sharing any identifier belong to one property.
  const groups = [];
  for (const entry of entries) {
    const joined = groups.filter((group) => entry.keys.some((key) => group.keys.has(key)));
    const group = joined[0] || { keys: new Set(), entries: [] };
    for (const other of joined.slice(1)) {
      other.keys.forEach((key) => group.keys.add(key));
      group.entries.push(...other.entries);
      groups.splice(groups.indexOf(other), 1);
    }
    entry.keys.forEach((key) => group.keys.add(key));
    group.entries.push(entry);
    if (!joined.length) groups.push(group);
  }
  // A paper that names no property (an EC or receipt without details) joins its owner's only property, if there is one.
  for (const group of groups.filter((item) => !item.keys.size)) {
    const members = new Set(group.entries.flatMap((entry) => entry.members));
    const matches = groups.filter((other) => other.keys.size && other.entries.some((entry) => entry.members.some((id) => members.has(id))));
    if (matches.length !== 1) continue;
    matches[0].entries.push(...group.entries);
    group.merged = true;
  }

  return groups.filter(({ merged }) => !merged).map(({ entries: papers }) => {
    papers.sort((a, b) => rank(a.name) - rank(b.name) || String(b.fields.taxPeriod).localeCompare(String(a.fields.taxPeriod)));
    // The deed's own values win; otherwise the first paper that has the value.
    const field = (key) => papers.find((entry) => entry.fields[key])?.fields[key] || "";
    const owners = [...new Map(papers.flatMap((entry) => entry.owners).map((name) => [name.toLowerCase().replace(/\s+/g, " "), capitalised(name)])).values()];
    const type = propertyKind(field("propertyType")) || propertyKind(field("propertyName")) || propertyKind(field("propertyAddress")) || "Other Property";
    const documents = papers.map(({ item, name, fields, dated }) => ({ ...item, originalTitle: name, period: fields.taxPeriod,
      documentDate: dated?.date || "", dateLabel: dated?.label || "" }));
    return {
      id: documents[0].documentId, type,
      group: propertyGroup(type, [field("propertyType"), field("propertyName"), field("propertyAddress"), field("propertyArea"),
        ...papers.map(({ name }) => name)].join(" ")),
      title: capitalised(field("propertyName")) || (type === "Other Property" ? documents[0].originalTitle : type),
      owner: owners.slice(0, 2).join(" & ") + (owners.length > 2 ? ` +${owners.length - 2}` : ""),
      members: [...new Set(papers.flatMap((entry) => entry.members))],
      area: field("propertyArea"), propertyId: field("propertyId") || field("khataNumber") || field("assessmentNumber"),
      idLabel: field("propertyId") ? "Property ID" : field("khataNumber") ? "Khata No." : "Assessment No.",
      address: capitalised(field("propertyAddress")), location: shortLocation(capitalised(field("propertyAddress"))),
      registrationDate: field("registrationDate"), documents,
    };
  });
}
