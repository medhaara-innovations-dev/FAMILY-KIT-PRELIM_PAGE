import { normalizedBirthDate } from "./extractedFieldDisplay.mjs";
import { documentSection, identityType, savedDocumentRoute } from "./savedDocumentRoute.mjs";
import { insurancePolicyType, unknownPolicyType } from "./insurancePolicyTypes.mjs";

const clean = value => typeof value === "string" && !/^(?:n\/?a|unknown|not available|null|[-–—]+)$/i.test(value.trim()) ? value.trim() : "";
const key = text => text.toLowerCase().replace(/[^a-z0-9]/g, "");
const fullDate = value => {
  const iso = normalizedBirthDate(value);
  return iso.length === 10 ? iso : "";
};
const dateLabel = iso => iso.split("-").reverse().join("/");
const safeLink = source => ({ label: source.label || "View record", path: source.path || "/documents" });
const words = name => name.normalize("NFKC").toLowerCase().replace(/^(?:mr|mrs|ms|dr|sri|smt)\.?\s+/, "")
  .match(/[\p{L}\p{M}]+/gu) || [];

// Allow reordered names and initials, but don't guess that different spellings are equivalent.
function namesMatch(a, b) {
  const left = words(a), right = words(b);
  if (left.length !== right.length) return false;
  const unmatched = left.filter(word => {
    const i = right.indexOf(word);
    if (i < 0) return true;
    right.splice(i, 1);
    return false;
  });
  return unmatched.every(word => {
    const i = right.findIndex(other => (word.length === 1 || other.length === 1) && word[0] === other[0]);
    if (i < 0) return false;
    right.splice(i, 1);
    return true;
  });
}

function readFields(item) {
  const extracted = item.extracted || {};
  const fields = new Map();
  for (const field of extracted.details || []) {
    const value = clean(field.value);
    if (!value) continue;
    const fieldKey = key(field.fieldKey || field.label || "");
    fields.set(fieldKey, value);
    if (["relationshipandrelativesname", "relativename"].includes(fieldKey)) {
      const caption = key(field.label || "");
      if (/^(father|mother)s?name$/.test(caption)) fields.set(caption, value);
    }
  }
  const get = (...keys) => keys.map(k => fields.get(k)).find(Boolean) || "";
  const type = identityType({ ...item, subcategory: extracted.documentType || item.subcategory });
  const policy = extracted.policy || {};
  const aadhaar = extracted.aadhaar || {};
  const passportName = [get("givennames"), get("surname")].filter(Boolean).join(" ");
  const name = clean(aadhaar.fullName) || clean(policy.policyholder) ||
    get("studentname", "candidatename", "childname", "holdername", "fullname", "ownername",
      "applicantname", "cardholdername", "licenceholdername", "name") ||
    (type === "Passport" ? passportName : "") || clean(extracted.subject?.name);
  const number = {
    "Aadhaar Card": clean(aadhaar.lastFourDigits),
    "PAN Card": get("pannumber", "panlastfour"),
    "Driving Licence": get("licencenumber", "licensenumber"),
    "Voter Card": get("epicnumber", "voteridnumber", "votercardnumber"),
  }[type];
  const expiry = fullDate(policy.expiryDate || get("expirydate", "validitydate", "validuntil", "validupto", "registrationvalidity"));
  const transport = fullDate(get("transportvaliditydate", "transportvalidity"));
  return {
    item, type, name, policy, expiry, transport,
    dob: fullDate(aadhaar.dateOfBirth || get("dateofbirth", "dob", "birthdate") || extracted.subject?.dateOfBirth),
    father: clean(aadhaar.fatherName) || get("fathername", "fathersname", "nameoffather"),
    mother: get("mothername", "mothersname", "nameofmother"),
    suffix: number?.toUpperCase().match(/[A-Z0-9]{4}$/)?.[0],
    registration: get("registrationnumber"),
    label: item.subcategory || extracted.documentType || "Document",
    path: savedDocumentRoute(item),
  };
}

function compareRecords(person, records, add) {
  const evidence = new Map();
  function observe(label, value, source) {
    if (!value) return;
    if (!evidence.has(label)) evidence.set(label, []);
    evidence.get(label).push({ value, source });
  }
  if (person?.path) {
    observe("Name", clean(person.name), person);
    observe("Date of birth", fullDate(person.dateOfBirth), person);
  }
  for (const record of records) {
    const { item, name, dob, father, mother, suffix, type, policy } = record;
    // A policy can cover someone other than its holder. Never treat the insured's
    // birth date, a nominee, or an unspecified relative as the profile subject.
    if (item.vehicle || policy.policyholder) {
      if (name && person?.name && !namesMatch(person.name, name)) {
        add("compare", (item.vehicle ? "Vehicle owner" : "Policyholder") + " differs from the filing profile",
          name + " is listed on the record filed under " + person.name + ". Check whether this is intentional.", [record, person]);
      }
      continue;
    }
    if (!["Identity & Personal", "Education & Career"].includes(documentSection(item)) &&
        type !== "Birth Certificate" && type !== "Driving Licence") continue;
    if (["Bank Accounts", "Bank Passbook", "Ration Card"].includes(type)) continue;
    observe("Name", name, record);
    observe("Date of birth", dob, record);
    observe("Father’s name", father, record);
    observe("Mother’s name", mother, record);
    if (suffix) observe(type + " number", suffix, record);
  }
  for (const [label, entries] of evidence) {
    const distinct = [];
    for (const entry of entries) {
      if (!distinct.some(other => label.toLowerCase().endsWith("name")
        ? namesMatch(entry.value, other.value) : entry.value === other.value)) distinct.push(entry);
    }
    if (distinct.length < 2) continue;
    const examples = distinct.map(({ source, value }) => {
      const display = label === "Date of birth" ? dateLabel(value) : label.endsWith(" number") ? "•••• " + value : value;
      return source.label + " shows “" + display + "”";
    });
    add("compare", label + " differs across records", examples.join(". ") + ". Check the originals before correcting a record.",
      distinct.map(entry => safeLink(entry.source)));
  }
}

function duplicateKey({ item, type, policy, suffix, registration, name, dob, expiry }) {
  if (policy.policyNumber && policy.insurer && !/receipt|claim|endorsement/i.test(item.subcategory)) {
    const start = fullDate(policy.startDate);
    if (start || expiry) return JSON.stringify([item.subcategory, policy.insurer, policy.policyNumber, start, expiry]);
  }
  if (item.vehicle && registration) return JSON.stringify(["RC", key(registration), expiry]);
  // A masked ending alone is insufficient evidence of a duplicate.
  if (suffix && name && dob) return JSON.stringify([type, suffix, words(name).sort(), dob, expiry]);
  return null;
}

function serviceSummary(entries) {
  if (!entries.length) return "No services saved yet. Add the last service to start tracking costs and mileage.";
  const history = entries.map(entry => entry.values).sort((a,b) => a["Service date"].localeCompare(b["Service date"]));
  const readings = history.filter(row => row["Odometer (km)"]);
  const reversed = readings.some((row, i) => i > 0 && row["Service date"] !== readings[i-1]["Service date"] &&
    Number(row["Odometer (km)"]) < Number(readings[i-1]["Odometer (km)"]));
  const costs = history.map(row => row["Service cost (₹)"]).filter(Boolean).map(Number).filter(Number.isFinite);
  return [history.length + (history.length === 1 ? " service" : " services"),
    costs.length && "₹" + costs.reduce((sum, cost) => sum + cost, 0).toLocaleString("en-IN") + " recorded cost",
    reversed && "Check the mileage. A later reading is lower than an earlier one."].filter(Boolean).join(" · ");
}

export function savedRecords(items) {
  return items.filter(item => !item.sharedSource && !item.shared && !item.reviewPending &&
    (!item.scanStatus || item.scanStatus === "READY"));
}

export function buildInsights({ people, documents, contacts, access, complete, now = new Date() }) {
  const today = new Date(now.getTime() + 330 * 60000).toISOString().slice(0, 10); // India calendar day
  const records = savedRecords(documents);
  const recent = records.filter(item => {
    const age = now.getTime() - Date.parse(item.createdAt);
    return age >= 0 && age < 7 * 86400000;
  }).length;
  const findings = [], overview = [];
  const byPerson = new Map(people.map(person => [person.memberId, []]));
  for (const item of records) {
    if (!item.memberId) continue;
    if (!byPerson.has(item.memberId)) byPerson.set(item.memberId, []);
    byPerson.get(item.memberId).push(readFields(item));
  }
  for (const [id, rows] of byPerson) {
    const person = people.find(p => p.memberId === id);
    const who = person?.name || "Family profile";
    const add = (kind, title, text, links, info = false) =>
      (info ? overview : findings).push({ kind, who, title, text, links });
    if (person && !person.connected) {
      const missing = [!clean(person.name) && "name", !person.dateOfBirth && "date of birth",
        person.self && !person.mobile && "mobile number"].filter(Boolean);
      if (missing.length) add("profile", "Incomplete profile", "Missing " + missing.join(", ") + ".", [person]);
      if (complete && !rows.length) add("missing", "No documents saved", "Add a record for this profile when available.",
        [{ label: "Documents", path: "/documents" }]);
      else if (complete && rows.length && !rows.some(r => documentSection(r.item) === "Identity & Personal" ||
          r.type === "Birth Certificate") && rows.every(r => r.item.category)) {
        add("missing", "No identity record on file", "Check whether an identity document should be added for this profile.",
          [{ label: "Documents", path: "/documents" }]);
      }
    }
    compareRecords(person, rows, add);
    const duplicates = new Map();
    for (const row of rows) {
      const { item, expiry, transport, policy, label } = row;
      const group = duplicateKey(row);
      if (group) {
        if (!duplicates.has(group)) duplicates.set(group, []);
        duplicates.get(group).push(row);
      }
      const expired = expiry && expiry < today;
      if (expired || (transport && transport < today)) {
        add("expired", expired ? label + " · Past expiry" : "Transport validity has ended",
          "The saved copy shows " + dateLabel(expired ? expiry : transport) + ". Check for a newer copy.", [row]);
      }
      if (documentSection(item) === "Insurance" && (policy.insurer || policy.planName || policy.sumInsured || policy.coverageType)) {
        const category = insurancePolicyType(item, item.extracted);
        add("insurance", category === unknownPolicyType ? label : category,
          [policy.insurer, policy.planName, policy.sumInsured && "Sum insured " + policy.sumInsured,
            expired && "Past printed expiry"].filter(Boolean).join(" · ") || "Check the policy for coverage details.", [row], true);
      }
      if (item.vehicle && item.services) {
        add("vehicle", item.vehicle, serviceSummary(item.services),
          [{ label: "Service history", path: "/documents?section=Vehicle+%26+Travel&category=1" }], true);
      }
    }
    for (const copies of duplicates.values()) {
      if (copies.length > 1) add("duplicate", "Possible duplicate · " + copies[0].label,
        copies.length + " records have matching details. Compare the originals to check whether they are separate copies.", copies.map(safeLink));
    }
  }
  if (contacts && !contacts.some(c => !c.shared && ["Emergency", "Emergency & Safety"].includes(c.category) && c.mobileNumber)) {
    findings.push({ kind: "contacts", title: "No emergency number saved", text: "Add someone you can call in an emergency.",
      links: [{ label: "Important contacts", path: "/important-contacts" }] });
  }
  if (access?.length) overview.push({ kind: "access", title: "Family document access", text: access.join(" · "),
    links: [{ label: "Access & Permissions", path: "/access-permissions" }] });
  return { recent, total: records.length, findings, overview };
}
