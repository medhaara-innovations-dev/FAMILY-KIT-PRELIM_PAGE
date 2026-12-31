import { getFamilyKitProfile } from "../auth/authService.js";
import { getStoredSessionIdentity, getValidAccessToken } from "../auth/sessionManager.js";
import { SELF_PROFILE_ID } from "../api/profilePicturesApi.js";
import { getFamilyMembersWithInsights } from "../api/familyMembersApi.js";
import { listDocuments } from "../api/documentsApi.js";
import { scannerRequest } from "../api/documentScannerApi.js";
import { getImportantContacts } from "../api/importantContactsApi.js";
import { familyConnection } from "../api/familyConnectionsApi.js";
import { isVehicleRegistration, vehicleRecordTitle } from "./VehicleRecordCard.jsx";
import { isPucDocument } from "./VehicleOriginals.jsx";
import { maskedPlate, vehicleRows } from "./vehicleRecords.mjs";
import { classifyVehicleTravelDocument } from "./vehicleTravelDocuments.mjs";
import { insurancePolicyType } from "./insurancePolicyTypes.mjs";
import { savedRecords } from "./smartInsights.mjs";
import { documentSection, identityType } from "./savedDocumentRoute.mjs";

const sections = new Set(["Identity & Personal", "Education & Work", "Insurance", "Vehicle & Travel", "Legal"]);
const CHOICE_ATTRIBUTES = { sameName: "insightSameName", sameFather: "insightSameFather", sameMother: "insightSameMother",
  healthCovered: "insightHealthCovered", inviteLater: "insightInviteLater" };
const memberChoices = member => Object.fromEntries(Object.entries(CHOICE_ATTRIBUTES)
  .filter(([, attribute]) => member[attribute] !== undefined).map(([field, attribute]) => [field, member[attribute]]));

// Each vehicle (grouped by registration number, as in Documents → Vehicle) with the document ids of its papers.
function vehiclePapers(documents, people) {
  const inputs = documents.flatMap(document => {
    const classification = classifyVehicleTravelDocument(document, documentSection(document));
    return classification?.group === "vehicle" ? [{ document, type: classification.type }] : [];
  });
  const motorPolicies = documents.filter(item => documentSection(item) === "Insurance" &&
    !inputs.some(({ document }) => document === item) && insurancePolicyType(item, item.extracted) === "Vehicle Insurance")
    .map(document => ({ document, type: "Vehicle Insurance" }));
  const details = new Map(documents.filter(item => item.extracted).map(item => [item.documentId, item.extracted]));
  const profiles = people.filter(({ name }) => name).map(({ memberId, name, dateOfBirth }) => ({ memberId, name, dateOfBirth }));
  return vehicleRows([...inputs, ...motorPolicies], details, profiles).filter(row => row.type !== "Driving Licence").map(row => {
    const ids = test => row.documents.filter(test).map(({ documentId }) => documentId);
    return { name: row.company, plate: maskedPlate(row.number), members: row.members,
      rc: ids(item => item.originalTitle === "Registration Certificate" || isVehicleRegistration(item)),
      insurance: ids(item => item.originalTitle === "Vehicle Insurance"),
      puc: ids(item => item.originalTitle === "PUC Certificate" || isPucDocument(item)) };
  });
}

/** Everything buildInsights() reads, so the page can apply a saved choice without loading again. */
export async function loadSmartInsights(signal) {
  const token = await getValidAccessToken();
  signal.throwIfAborted();
  const identity = getStoredSessionIdentity();
  const unavailable = new Set();
  async function read(label, operation) {
    signal.throwIfAborted();
    try {
      return await operation();
    } catch (error) {
      if (signal.aborted || error.name === "SessionExpiredError") throw error;
      unavailable.add(label);
      return null;
    }
  }
  const [profile, members, family, originals, scans, contacts] = await Promise.all([
    read("your profile", () => getFamilyKitProfile(token)),
    read("family profiles", () => getFamilyMembersWithInsights(signal)),
    read("family connections", () => familyConnection(signal)),
    read("uploads", () => listDocuments(signal)),
    read("scans", async () => (await scannerRequest("", { signal })).documents),
    read("important contacts", () => getImportantContacts()),
  ]);
  const connected = family?.connection;
  const people = (members?.members || []).map(member => ({
    memberId: member.memberId, name: member.name, dateOfBirth: member.dateOfBirth,
    connected: connected?.linkedMemberId === member.memberId, choices: memberChoices(member),
    label: "Profile", path: "/family/profile?memberId=" + encodeURIComponent(member.memberId),
  }));
  if (profile) people.unshift({ memberId: SELF_PROFILE_ID, self: true, name: profile.yourName,
    dateOfBirth: profile.dateOfBirth, mobile: profile.mobile, choices: members?.selfInsights || {},
    label: "My profile", path: "/my-profile" });

  const documents = savedRecords([...(originals || []), ...(scans || [])]);
  const jobs = [];
  const registrations = documents.filter(isVehicleRegistration);
  for (const item of documents) {
    if (!item.scanStatus || (!sections.has(documentSection(item)) &&
        identityType(item) === "Other identity documents" && !registrations.includes(item))) continue;
    jobs.push(async () => {
      // One retry: a dropped request would otherwise hide the "not saved yet" suggestions.
      const fetchDetails = () => scannerRequest("/" + encodeURIComponent(item.documentId), { signal });
      const details = await read("some scanned details", () => fetchDetails().catch(error => {
        if (signal.aborted || error.name === "SessionExpiredError") throw error;
        return fetchDetails();
      }));
      if (details) item.extracted = details.extracted;
    });
  }
  // Limit concurrent requests on mobile. Stop scheduling work on navigation or sign-out.
  const queue = jobs.values();
  async function worker() {
    for (const job of queue) {
      signal.throwIfAborted();
      if (identity !== getStoredSessionIdentity()) throw new Error("Session changed");
      await job();
    }
  }
  await Promise.all(Array.from({ length: Math.min(jobs.length, 4) }, worker));
  signal.throwIfAborted();
  if (identity !== getStoredSessionIdentity()) throw new Error("Session changed");
  for (const item of registrations) item.vehicle = vehicleRecordTitle(item, item.extracted);
  return { inputs: { people, documents, contacts, vehicles: vehiclePapers(documents, people),
    complete: Boolean(originals && scans && family), detailsComplete: !unavailable.size }, unavailable: [...unavailable] };
}
