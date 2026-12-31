import { normalizedBirthDate } from "./extractedFieldDisplay.mjs";
import { documentSection, identityType, savedDocumentRoute } from "./savedDocumentRoute.mjs";
import { insurancePolicyType } from "./insurancePolicyTypes.mjs";
import { insuranceMemberIds } from "./insuranceMembers.mjs";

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

// The same words in any order ("Noti Krishna Mohan" = "Krishna Mohan Noti"). Capitals, dots and titles are ignored;
// initials, missing words and spelling differences are not, because certificates are checked word for word.
export const nameKey = name => words(name).sort().join(" ");
const titleWord = word => word.charAt(0).toUpperCase() + word.slice(1);
const without = (list, other) => {
  const pool = [...other];
  return list.filter(word => {
    const i = pool.indexOf(word);
    if (i < 0) return true;
    pool.splice(i, 1);
    return false;
  });
};
function editDistance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

// How `other` is written differently from `reference`, in words a person can check against the paper; "" when mixed.
export function nameDifference(reference, other) {
  const a = words(reference), b = words(other);
  const missing = without(a, b), added = without(b, a);
  const show = list => list.map(titleWord).join(" ");
  if (!added.length && missing.length) return "“" + show(missing) + "” is missing";
  if (!missing.length && added.length) return "it adds “" + show(added) + "”";
  const letters = added.join("");
  if (added.every(word => word.length <= 2 || !/[aeiou]/.test(word)) &&
      [...letters].sort().join("") === missing.map(word => word[0]).sort().join("")) {
    return "“" + show(missing) + "” is written as " + (letters.length > 1 ? "initials" : "the initial") + " “" + letters.toUpperCase() + "”";
  }
  if (missing.length === added.length) {
    const pool = [...missing];
    const pairs = added.map(word => {
      const close = pool.map(candidate => [candidate, editDistance(word, candidate)])
        .filter(([candidate, distance]) => distance <= (Math.min(word.length, candidate.length) >= 6 ? 2 : 1))
        .sort((x, y) => x[1] - y[1])[0];
      if (!close) return null;
      pool.splice(pool.indexOf(close[0]), 1);
      return [close[0], word];
    });
    if (pairs.every(Boolean)) {
      return "the spelling differs (" + pairs.map(([from, to]) => "“" + titleWord(to) + "” for “" + titleWord(from) + "”").join(", ") + ")";
    }
  }
  return "";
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

const CONFIRMABLE = {
  "Name": ["sameName", "Same person"],
  "Father’s name": ["sameFather", "Same father"],
  "Mother’s name": ["sameMother", "Same mother"],
};
const HOOKS = {
  name: "Passport, bank and visa checks often compare names across documents, so it helps to know early.",
  parent: "Passport and bank forms often ask for parents’ names, so it helps when your records agree.",
  date: "Official forms check dates of birth closely. Check the originals before correcting a record.",
  other: "Check the originals before correcting a record.",
};
const joinList = list => list.length < 2 ? list.join("") : list.slice(0, -1).join(", ") + " and " + list.at(-1);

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
    if (!["Identity & Personal", "Education & Work"].includes(documentSection(item)) &&
        type !== "Birth Certificate" && type !== "Driving Licence") continue;
    if (["Bank Accounts", "Bank Passbook", "Ration Card"].includes(type)) continue;
    observe("Name", name, record);
    observe("Date of birth", dob, record);
    observe("Father’s name", father, record);
    observe("Mother’s name", mother, record);
    if (suffix) observe(type + " number", suffix, record);
  }
  for (const [label, entries] of evidence) {
    const isName = label.toLowerCase().endsWith("name");
    const [choiceField, choiceLabel] = CONFIRMABLE[label] || [];
    const confirmedList = (choiceField && person?.choices?.[choiceField]) || [];
    const confirmed = new Set(confirmedList.map(nameKey));
    const same = (a, b) => isName
      ? nameKey(a) === nameKey(b) || (confirmed.has(nameKey(a)) && confirmed.has(nameKey(b))) : a === b;
    const groups = [];
    entries.forEach(({ value, source }, order) => {
      const group = groups.find(other => same(other.value, value));
      if (group) group.sources.push(source);
      else groups.push({ value, order, sources: [source] });
    });
    if (groups.length < 2) continue;
    // The spelling most records agree on is the reference; on a tie, documents outrank the profile, Aadhaar first.
    const rank = group => [group.sources.length, group.sources.some(source => source !== person),
      group.sources.some(source => source.type === "Aadhaar Card"), -group.order];
    const [reference, ...others] = [...groups].sort((x, y) => {
      const a = rank(x), b = rank(y);
      for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return Number(b[i]) - Number(a[i]);
      return 0;
    });
    const display = value => label === "Date of birth" ? dateLabel(value) : label.endsWith(" number") ? "•••• " + value : value;
    const labels = sources => joinList([...new Set(sources.map(source => source.label))]);
    const says = sources => labels(sources) + (new Set(sources.map(source => source.label)).size > 1 ? " say" : " says");
    const sentences = [says(reference.sources) + " “" + display(reference.value) + "”.",
      ...others.map(group => {
        const reason = isName ? nameDifference(reference.value, group.value) : "";
        return says(group.sources) + " “" + display(group.value) + "”" + (reason ? ": " + reason : "") + ".";
      })];
    const hook = isName ? (label === "Name" ? HOOKS.name : HOOKS.parent) : label === "Date of birth" ? HOOKS.date : HOOKS.other;
    const lone = others.length === 1 && others[0].sources.length === 1 ? others[0].sources[0] : null;
    const field = label === "Name" ? "the name" : isName ? "the " + label.toLowerCase() : "";
    const title = !lone ? label + " differs across records"
      : lone === person ? (label === "Name" ? "Name on profile is written differently" : label + " on profile differs")
      : field ? lone.label + " shows " + field + " differently"
      : label === "Date of birth" ? lone.label + " shows a different date of birth"
      : label + " differs across records";
    const links = [...others.flatMap(group => group.sources), reference.sources[0]].slice(0, 3).map(safeLink);
    const actions = choiceField && person?.memberId ? [{ label: choiceLabel, check: true, choice: { memberId: person.memberId, field: choiceField,
      value: [...new Set([...confirmedList, ...groups.map(group => group.value)])] } }] : [];
    add("compare", title, sentences.join(" ") + " " + hook, links, false, actions);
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

export function savedRecords(items) {
  return items.filter(item => !item.sharedSource && !item.shared && !item.reviewPending &&
    (!item.scanStatus || item.scanStatus === "READY"));
}

const PAPERS = [["rc", "RC"], ["insurance", "insurance"], ["puc", "PUC certificate"]];
const VEHICLE_LINK = { label: "Vehicle papers", path: "/documents?section=Vehicle+%26+Travel&category=1" };
const INSURANCE_LINK = { label: "Add policy", path: "/documents?section=Insurance" };
const capital = text => text.charAt(0).toUpperCase() + text.slice(1);
const addDays = (iso, days) => new Date(Date.parse(iso + "T00:00:00Z") + days * 86400000).toISOString().slice(0, 10);
function ageOn(birth, today) {
  const iso = fullDate(birth);
  if (!iso) return -1;
  return Number(today.slice(0, 4)) - Number(iso.slice(0, 4)) - (today.slice(5) < iso.slice(5) ? 1 : 0);
}

/**
 * people: [{ memberId, name, dateOfBirth, self?, connected?, label, path, choices }] where choices are the person's
 * saved Smart Insights choices ({ sameName, sameFather, sameMother, healthCovered, inviteLater }).
 * vehicles: [{ name, plate, members, rc, insurance, puc }] — document ids of each vehicle's papers (from vehicleRows()).
 * complete: every list loaded; detailsComplete: every source and scanned detail loaded (gaps are only reported then).
 * Findings are worth reviewing; the overview suggests what is not saved yet. Each card may carry actions
 * ({ label, choice: { memberId, field, value } }) that save a choice; `confirmed` lists saved choices with their undo.
 */
export function buildInsights({ people, documents, contacts, vehicles = [], complete, detailsComplete, now = new Date() }) {
  const today = new Date(now.getTime() + 330 * 60000).toISOString().slice(0, 10); // India calendar day
  const records = savedRecords(documents);
  const recent = records.filter(item => {
    const age = now.getTime() - Date.parse(item.createdAt);
    return age >= 0 && age < 7 * 86400000;
  }).length;
  const findings = [], overview = [], confirmed = [];
  const byPerson = new Map(people.map(person => [person.memberId, []]));
  for (const item of records) {
    if (!item.memberId) continue;
    if (!byPerson.has(item.memberId)) byPerson.set(item.memberId, []);
    byPerson.get(item.memberId).push(readFields(item));
  }
  const allRows = [...byPerson.values()].flat();
  for (const [id, rows] of byPerson) {
    const person = people.find(p => p.memberId === id);
    const who = person?.name || "Family profile";
    const add = (kind, title, text, links, info = false, actions = []) =>
      (info ? overview : findings).push({ kind, who, title, text, links, actions });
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
      const { expiry, transport, label } = row;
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
    }
    for (const copies of duplicates.values()) {
      if (copies.length > 1) add("duplicate", "Possible duplicate · " + copies[0].label,
        copies.length + " records have matching details. Compare the originals to check whether they are separate copies.", copies.map(safeLink));
    }
  }
  if (contacts && !contacts.some(c => !c.shared && ["Emergency", "Emergency & Safety"].includes(c.category) && c.mobileNumber)) {
    findings.push({ kind: "contacts", title: "No emergency number saved", text: "Add someone you can call in an emergency.",
      links: [{ label: "Important contacts", path: "/important-contacts" }], actions: [] });
  }

  // What is not saved yet. Only said when every record and its details could be read, so nothing is reported missing by mistake.
  const self = people.find(person => person.self);
  const named = people.filter(person => clean(person.name));
  if (complete && detailsComplete) {
    const policies = records.filter(item => documentSection(item) === "Insurance" &&
      insurancePolicyType(item, item.extracted) === "Health Insurance");
    if (!policies.length) {
      if (!self?.choices?.healthCovered) overview.push({ kind: "insurance", title: "Health cover for your family",
        text: "No health insurance is saved yet. If you have a policy, add it so it’s at hand when a hospital asks.",
        links: [INSURANCE_LINK], actions: self ? [{ label: "We’re covered", check: true, choice: { memberId: self.memberId, field: "healthCovered", value: true } }] : [] });
    } else {
      const profiles = named.map(({ memberId, name, dateOfBirth }) => ({ memberId, name, dateOfBirth }));
      const covered = new Set(policies.flatMap(item => insuranceMemberIds(item, item.extracted, "Health Insurance", profiles)));
      for (const person of named) {
        if (person.connected || covered.has(person.memberId) || person.choices?.healthCovered) continue;
        overview.push({ kind: "insurance", who: person.name, title: "Health cover",
          text: "No health policy is saved for " + person.name + " yet. Covered under a family or work policy? Tap Already covered and we won’t ask again.",
          links: [INSURANCE_LINK], actions: [{ label: "Already covered", check: true, choice: { memberId: person.memberId, field: "healthCovered", value: true } }] });
      }
    }

    const expiryOf = new Map(allRows.map(row => [row.item.documentId, row.expiry]));
    const soon = addDays(today, 30);
    for (const vehicle of vehicles) {
      const saved = PAPERS.filter(([paper]) => vehicle[paper]?.length).map(([, name]) => name);
      const missing = PAPERS.filter(([paper]) => !vehicle[paper]?.length).map(([, name]) => name);
      const renewals = PAPERS.slice(1).flatMap(([paper, name]) => {
        const latest = (vehicle[paper] || []).map(id => expiryOf.get(id)).filter(Boolean).sort().at(-1);
        return latest && latest >= today && latest <= soon ? [capital(name) + " renews on " + dateLabel(latest) + "."] : [];
      });
      if (!missing.length && !renewals.length) continue;
      const owners = vehicle.members.map(memberId => people.find(person => person.memberId === memberId)?.name).filter(Boolean);
      const text = [missing.length && "Keep the papers you need on the road in one place." +
        (saved.length ? " " + capital(joinList(saved)) + (saved.length > 1 ? " are" : " is") + " saved." : "") +
        " " + capital(joinList(missing)) + (missing.length > 1 ? " aren’t" : " isn’t") + " saved yet.", ...renewals].filter(Boolean).join(" ");
      overview.push({ kind: "vehicle", who: owners.length ? joinList(owners) : "Family vehicle",
        title: [vehicle.name || "Vehicle", vehicle.plate].filter(Boolean).join(" · "), text, links: [VEHICLE_LINK], actions: [] });
    }
    if (vehicles.length && !allRows.some(row => row.type === "Driving Licence")) {
      overview.push({ kind: "missing", title: "Driving licence",
        text: "Your vehicle papers are here, but no driving licence is saved yet. Add it to keep your road papers together.",
        links: [VEHICLE_LINK], actions: [] });
    }
  }

  // Adults on a profile you manage can keep their own FamilyKit. Never for you or your connected family member.
  for (const person of named) {
    if (person.self || person.connected || ageOn(person.dateOfBirth, today) < 18 ||
        (person.choices?.inviteLater && person.choices.inviteLater >= today)) continue;
    overview.push({ kind: "invite", who: person.name, title: "A FamilyKit of their own",
      text: person.name + "’s documents are safe here with you. If " + person.name +
        " would like to open and add records on their own phone, you can send an invitation.",
      links: [{ label: "Invite", path: "/refer-family" }],
      actions: [{ label: "Not now", choice: { memberId: person.memberId, field: "inviteLater", value: addDays(today, 90) } }] });
  }

  for (const person of people) {
    const choices = person.choices || {};
    const undo = (text, field, value) => confirmed.push({ who: person.name || "Family profile", text,
      choice: { memberId: person.memberId, field, value } });
    for (const [label, [field]] of Object.entries(CONFIRMABLE)) {
      if (choices[field]?.length) undo(label + " written as " + joinList(choices[field].map(name => "“" + name + "”")) + " is the same", field, []);
    }
    if (choices.healthCovered) undo("Has health cover that isn’t saved here", "healthCovered", false);
    if (choices.inviteLater && choices.inviteLater >= today) undo("Invitation suggestion hidden until " + dateLabel(choices.inviteLater), "inviteLater", "");
  }
  return { recent, total: records.length, findings, overview, confirmed };
}
