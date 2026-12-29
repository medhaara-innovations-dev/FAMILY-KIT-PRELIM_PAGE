import { useEffect, useState } from "react";
import { scannerRequest } from "../api/documentScannerApi.js";
import { registrationKey } from "./VehicleOriginals.jsx";
import { namedMemberIds } from "./insuranceMembers.mjs";

/*
 * Documents → Vehicle & Travel → Vehicle: one row per vehicle (its RC, insurance, PUC… grouped by registration number)
 * and one per driving licence, listed under the owner / holder named on the document.
 */
/*
 * Vehicle categories in display order. `match` reads the RC's vehicle class, a motor policy's plan / coverage type or the
 * document's names; categories are tried in `MATCH_ORDER`. `subtypes` name a vehicle inside its category (e.g. Truck).
 * To add a category, add it here and give it an icon and accent in VehicleList.jsx. "Other Vehicle" holds vehicles whose
 * class could not be read; like every category it is shown only when it has vehicles.
 */
export const VEHICLE_CATEGORIES = [
  { type: "Bike", one: "Bike", many: "Bikes",
    match: /\bm[\s./-]*cycle\b|motor\s*cycle|scooter|moped|two[\s-]*wheeler|\bmcw(?:o)?g\b|\b2wn?\b|\bbikes?\b/i },
  { type: "Car", one: "Car", many: "Cars",
    match: /motor\s*car|motor\s*cab|\blmv\b|\bcars?\b|four[\s-]*wheeler|\bjeep\b|\bsuv\b|sedan|hatchback/i },
  { type: "Auto Rickshaw", one: "Auto Rickshaw", many: "Auto Rickshaws",
    match: /three[\s-]*wheeler|\b3[\s-]*w(?:heeler|[ntgp])?\b|auto[\s-]*rickshaw|autorickshaw|\be[\s-]*rickshaw|\brickshaw/i },
  { type: "Commercial Vehicle", one: "Commercial Vehicle", many: "Commercial Vehicles",
    match: /goods|lorry|lorries|truck|tractor|trailer|tipper|tanker|dumper|pick[\s-]*up|\bbus(?:es)?\b|omni\s*bus|maxi\s*cab|\bh[gmpt]v\b|\bhpmv\b|\bmgv\b|\blgv\b|\blcv\b|\bgcv\b|commercial|ambulance|excavator|\bcrane\b/i,
    subtypes: [["Tractor", "Tractors", /tractor/i], ["Bus", "Buses", /\bbus(?:es)?\b|omni\s*bus/i], ["Pickup", "Pickups", /pick[\s-]*up/i],
      ["Lorry", "Lorries", /lorry|lorries/i], ["Truck", "Trucks", /truck/i]] },
  { type: "Other Vehicle", one: "Vehicle", many: "Other Vehicles" },
];
// Autos first ("Three Wheeler (Goods)" is an auto), then commercial ("Goods Carrier (LMV)" is not a car).
const MATCH_ORDER = ["Auto Rickshaw", "Bike", "Commercial Vehicle", "Car"];
export const VEHICLE_TYPES = [...VEHICLE_CATEGORIES.map(({ type }) => type), "Driving Licence"];
export const vehicleCategory = (type) => VEHICLE_CATEGORIES.find((item) => item.type === type);
export const vehicleTypeLabel = (type) => type === "Driving Licence" ? "Driving Licences" : vehicleCategory(type)?.many || type;
export const orderVehicleTypes = (types) => VEHICLE_TYPES.filter((type) => types.has(type));

// "AP26BX1234" → "AP 26 XX 1234": state and RTO stay readable, the series is hidden. Anything else shows its last 4 only.
export function maskedPlate(number) {
  const value = String(number || "").toUpperCase().replace(/[\s-]+/g, "");
  const plate = value.match(/^([A-Z]{2})(\d{1,2})([A-Z]{0,3})(\d{1,4})$/);
  if (plate) return [plate[1], plate[2], plate[3] && "XX", plate[4]].filter(Boolean).join(" ");
  return value ? `•••• ${value.slice(-4)}` : "";
}

const shortName = { "Registration Certificate": "RC", "Vehicle Insurance": "Insurance", "PUC Certificate": "PUC",
  "Vehicle Fitness Certificate": "Fitness", "Vehicle Permit": "Permit" };
const docRank = (type) => { const index = Object.keys(shortName).indexOf(type); return index < 0 ? 9 : index; };
const title = (value) => value.toLowerCase().replace(/\b\p{L}/gu, (letter) => letter.toUpperCase());
// "MARUTI SUZUKI BALENO ZETA" → "Maruti Suzuki Baleno Zeta"; short codes such as "SX", "6G" or "MT-15" stay as printed.
const modelName = (value) => value === value.toUpperCase()
  ? value.replace(/\p{L}{4,}/gu, (word) => word.charAt(0) + word.slice(1).toLowerCase()) : value;

// The vehicle category named in text ("Motor Car(LMV)" → "Car"), or "" when none is.
export function vehicleKind(text) {
  return MATCH_ORDER.find((type) => vehicleCategory(type).match.test(text || "")) || "";
}

// The subtype named in text within a category ("Tractor (Commercial)" → "Tractor"), or "".
export function vehicleSubtype(type, text) {
  return vehicleCategory(type)?.subtypes?.find(([, , pattern]) => pattern.test(text || ""))?.[0] || "";
}

// Extracted details of the owner's scanned documents (shared documents carry their own). pick(response) chooses what is
// kept per document; Vehicles and Property keep the extracted details.
const extractedOf = (response) => response.extracted;
export function useVehicleDetails(records, pick = extractedOf) {
  const key = JSON.stringify((records || []).filter(({ document }) => document.scanStatus === "READY" &&
    !document.sharedSource && !document.reviewPending).map(({ document }) => [document.documentId, document.updatedAt]));
  const [loaded, setLoaded] = useState(null);
  useEffect(() => {
    const controller = new AbortController();
    const ids = JSON.parse(key);
    const details = new Map();
    let index = 0;
    async function load() {
      while (index < ids.length && !controller.signal.aborted) {
        const [id] = ids[index++];
        try {
          details.set(id, pick(await scannerRequest(`/${encodeURIComponent(id)}`, { signal: controller.signal })));
        } catch {
          // The original stays available when its extracted details cannot be loaded.
        }
      }
    }
    Promise.all(Array.from({ length: Math.min(4, ids.length) }, load)).then(() => {
      if (!controller.signal.aborted) setLoaded({ key, details });
    });
    return () => controller.abort();
  }, [key]);
  return loaded?.key === key ? loaded.details : null;
}

// A policy's vehicle number as printed ("AP 26 AT 9411") in the same form registrationKey() returns ("AP26AT9411").
const plateKey = (value) => {
  const plate = String(value || "").toUpperCase().replace(/[\s.-]+/g, "");
  return /^(?=.*[A-Z])(?=.*\d)[A-Z0-9]{6,14}$/.test(plate) ? plate : "";
};

/**
 * records: [{ document, type }] classified vehicle documents (motor policies filed under Insurance arrive as
 * "Vehicle Insurance"); details: Map(documentId → extracted);
 * profiles: name-matching profiles ({ memberId, name, matchName?, dateOfBirth? }).
 * Returns [{ id, type, company, plan, number, members, documents }] — the row shape the insurance screens use.
 */
export function vehicleRows(records, details, profiles) {
  const groups = new Map();
  for (const { document, type } of records) {
    if (document.reviewPending) continue;
    const extracted = document.sharedDetails?.extracted || details.get(document.documentId);
    const policy = extracted?.policy || {};
    const valueOf = (key) => String(extracted?.details?.find(({ fieldKey }) => fieldKey === key)?.value ?? "").trim();
    const licence = type === "Driving Licence";
    const number = licence ? valueOf("licenceNumber") || valueOf("licenseNumber") || valueOf("dlNumber")
      : registrationKey(extracted) || plateKey(policy.vehicleRegistrationNumber);
    const key = number ? `${licence ? "dl" : "rc"}:${number.toUpperCase()}` : document.documentId;
    const group = groups.get(key) || { key, licence, number, documents: [], fields: {}, policyText: "" };
    // A motor policy names the policyholder, make and model; the RC's own values win when both are present.
    const values = { ownerName: policy.policyholder, manufacturer: policy.vehicleMake, model: policy.vehicleModel };
    for (const field of ["ownerName", "holderName", "name", "model", "manufacturer", "vehicleClass", "fuelType", "registrationDate"]) {
      const value = valueOf(field) || String(values[field] || "").trim();
      if (value && (!group.fields[field] || type === "Registration Certificate")) group.fields[field] = value;
    }
    if (extracted?.policy) group.policyText += ` ${policy.planName || ""} ${policy.coverageType || ""}`;
    group.documents.push({ ...document, originalTitle: type || extracted?.documentType || document.documentType || "Vehicle document" });
    groups.set(key, group);
  }
  const rows = [...groups.values()].map((group) => {
    const { licence, fields, documents } = group;
    const person = licence ? fields.holderName || fields.name : fields.ownerName;
    const members = [...new Set(documents.flatMap((item) => namedMemberIds(item, person ? [person] : [], [], profiles)))];
    const names = documents.map((item) => [item.documentType, item.title, item.fileName].join(" ")).join(" ");
    const kind = licence ? "Driving Licence" : vehicleKind(fields.vehicleClass || "") || vehicleKind(group.policyText) ||
      vehicleKind(names) || "Other Vehicle";
    const subtype = licence ? "" : vehicleSubtype(kind, fields.vehicleClass || "") || vehicleSubtype(kind, group.policyText) ||
      vehicleSubtype(kind, names);
    return { ...group, person, members, kind, subtype };
  });
  // A motor policy without a vehicle number joins the policyholder's only vehicle of that type; otherwise it stays on its own.
  for (const row of rows.filter((item) => !item.number && !item.licence &&
    item.documents.every(({ originalTitle }) => originalTitle === "Vehicle Insurance"))) {
    const matches = rows.filter((other) => other !== row && other.number && !other.licence && !other.merged &&
      (row.kind === "Other Vehicle" || other.kind === row.kind) && other.members.some((id) => row.members.includes(id)));
    if (matches.length !== 1) continue;
    matches[0].documents.push(...row.documents);
    row.merged = true;
  }
  return rows.filter(({ merged }) => !merged).map(({ licence, number, documents, fields, person, members, kind, subtype }) => {
    documents.sort((a, b) => docRank(a.originalTitle) - docRank(b.originalTitle));
    if (licence) {
      return { id: documents[0].documentId, type: "Driving Licence", company: "Driving Licence", plan: person ? title(person) : "",
        owner: person ? title(person) : "", number, members, documents };
    }
    const { model = "", manufacturer = "" } = fields;
    const name = model ? [!model.toLowerCase().startsWith(manufacturer.toLowerCase()) && manufacturer, model].filter(Boolean).join(" ") : "";
    const papers = [...new Set(documents.map(({ originalTitle }) => shortName[originalTitle] || originalTitle))];
    return { id: documents[0].documentId, type: kind, subtype, company: modelName(name) || documents[0].title || documents[0].originalTitle,
      plan: [fields.fuelType && title(fields.fuelType), papers.join(" · ")].filter(Boolean).join(" • "),
      owner: person ? title(person) : "", fuel: fields.fuelType ? title(fields.fuelType) : "", registrationDate: fields.registrationDate || "",
      number, members, documents };
  });
}
