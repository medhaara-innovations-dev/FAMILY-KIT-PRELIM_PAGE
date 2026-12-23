import { getFamilyKitProfile } from "../auth/authService.js";
import { getStoredSessionIdentity, getValidAccessToken } from "../auth/sessionManager.js";
import { SELF_PROFILE_ID } from "../api/profilePicturesApi.js";
import { getFamilyMembers } from "../api/familyMembersApi.js";
import { listDocuments } from "../api/documentsApi.js";
import { scannerRequest } from "../api/documentScannerApi.js";
import { getImportantContacts } from "../api/importantContactsApi.js";
import { listEvents } from "../api/eventsApi.js";
import { familyConnection, dependentProfileAction, CONNECTED_PROFILE_ID } from "../api/familyConnectionsApi.js";
import { accessLabel } from "./documentAccess.js";
import { isVehicleRegistration, vehicleRecordTitle } from "./VehicleRecordCard.jsx";
import { readEntry } from "./VehicleServiceHistory.jsx";
import { buildInsights, savedRecords } from "./smartInsights.mjs";
import { documentSection, identityType } from "./savedDocumentRoute.mjs";

const sections = new Set(["Identity & Personal", "Education & Career", "Insurance", "Vehicle & Travel", "Legal & Family"]);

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
    read("family profiles", () => getFamilyMembers(signal)),
    read("family connections", () => familyConnection(signal)),
    read("uploads", () => listDocuments(signal)),
    read("scans", async () => (await scannerRequest("", { signal })).documents),
    read("important contacts", () => getImportantContacts()),
  ]);
  const connected = family?.connection;
  const people = (members || []).map(member => ({
    memberId: member.memberId, name: member.name, dateOfBirth: member.dateOfBirth,
    connected: connected?.linkedMemberId === member.memberId,
    label: "Profile", path: "/family/profile?memberId=" + encodeURIComponent(member.memberId),
  }));
  if (profile) people.unshift({ memberId: SELF_PROFILE_ID, self: true, name: profile.yourName,
    dateOfBirth: profile.dateOfBirth, mobile: profile.mobile, label: "My profile", path: "/my-profile" });

  const documents = savedRecords([...(originals || []), ...(scans || [])]);
  const jobs = [];
  const access = [];
  if (connected) people.forEach((person, index) => {
    jobs.push(async () => {
      const permissions = await read("sharing settings", () =>
        dependentProfileAction("permissions", { memberId: person.memberId }, signal));
      const grant = permissions?.recipients.find(recipient => recipient.id === CONNECTED_PROFILE_ID);
      if (grant && permissions.documents.length) {
        access[index] = (person.name || "Family profile") + " → " + connected.name + " (" + accessLabel(grant, permissions.documents) + ")";
      }
    });
  });
  const vehicles = documents.filter(isVehicleRegistration);
  if (vehicles.length) jobs.push(async () => {
    const events = await read("service history", () => listEvents(signal));
    if (events) for (const item of vehicles) {
      item.services = events.flatMap(event => readEntry(event, "Vehicle record " + item.documentId + "\n"));
    }
  });
  for (const item of documents) {
    if (!item.scanStatus || (!sections.has(documentSection(item)) &&
        identityType(item) === "Other identity documents" && !vehicles.includes(item))) continue;
    jobs.push(async () => {
      const details = await read("some scanned details", () => scannerRequest("/" + encodeURIComponent(item.documentId), { signal }));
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
  for (const item of vehicles) item.vehicle = vehicleRecordTitle(item, item.extracted);
  return { ...buildInsights({ people, documents, contacts, access: access.filter(Boolean),
    complete: Boolean(originals && scans && family) }), unavailable: [...unavailable] };
}
