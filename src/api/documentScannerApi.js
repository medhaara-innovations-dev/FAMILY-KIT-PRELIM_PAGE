import { authenticatedFetch } from "../auth/sessionManager.js";
import { retryBusy } from "./retryBusy.mjs";

const base = (import.meta.env.VITE_SCANNER_API_URL || "https://czguffedj3.execute-api.ap-south-1.amazonaws.com").replace(/\/$/, "");
export const scannerAvailable = Boolean(base);

export async function scannerRequest(path, { data, signal, method = data ? "POST" : "GET" } = {}) {
  const response = await retryBusy(() => authenticatedFetch(`${base}/scans${path}`, {
    signal,
    method,
    cache: "no-store",
    ...(data && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) }),
  }), { signal, readOnly: method === "GET" });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(payload.message || "The document scanner is unavailable.");
    if (response.status === 409 && payload.duplicate) error.duplicate = payload.duplicate;
    throw error;
  }
  return payload;
}

export async function listPolicyNominees(signal) {
  if (!scannerAvailable) return [];
  const { nominees } = await scannerRequest("?nominees=1", { signal });
  if (!Array.isArray(nominees)) throw new Error("Policy nominees are unavailable.");
  return nominees;
}

// Blood donations recorded without a certificate. Kept in the scanner service as small internal records;
// a certificate added later stays a normal scan and is linked by its documentId.
export async function listBloodDonations(signal) {
  if (!scannerAvailable) return [];
  const { donations } = await scannerRequest("?donations=1", { signal });
  if (!Array.isArray(donations)) throw new Error("Blood donations are unavailable.");
  return donations;
}

function newUuid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  // randomUUID needs HTTPS; getRandomValues also works when testing over the local network.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function bloodDonationAction(donationId, data) {
  return scannerRequest(`/${encodeURIComponent(donationId)}/review`, { data });
}

export function saveBloodDonation(donation) {
  const donationId = donation.donationId || `_donation#${newUuid()}`;
  const { memberId, donationDate, place = "", donatedFor, notes = "", revision } = donation;
  return bloodDonationAction(donationId, {
    action: "saveBloodDonation", memberId, donationDate, place, donatedFor, notes,
    ...(donation.donationId && { expectedRevision: revision }),
  });
}

export function deleteBloodDonation({ donationId, revision }) {
  return bloodDonationAction(donationId, { action: "deleteBloodDonation", expectedRevision: revision });
}

export function linkBloodDonationCertificate({ donationId }, certificateId) {
  return bloodDonationAction(donationId, { action: "linkBloodDonationCertificate", certificateId });
}

export async function stageScan(file, mime, reviewRequired = false) {
  const { documentId, upload, reviewSupported, autoAssignSupported } = await scannerRequest("/upload", { data: { mime } });
  if (reviewRequired && (!reviewSupported || !autoAssignSupported)) throw new Error("The document review service needs an update before this flow can be used.");
  const form = new FormData();
  Object.entries(upload.fields).forEach(([key, value]) => form.append(key, value));
  form.append("file", file);
  const response = await fetch(upload.url, { method: "POST", body: form });
  if (!response.ok) throw new Error("The document upload failed. Please try again.");
  return documentId;
}

const scanFormats = {
  pdf: ["application/pdf", 10 * 1024 ** 2],
  jpg: ["image/jpeg", 3_750_000],
  jpeg: ["image/jpeg", 3_750_000],
  png: ["image/png", 3_750_000],
};

export function scanFileMime(file) {
  const format = scanFormats[file.name.split(".").pop()?.toLowerCase()];
  if (!format || !file.size || file.size > format[1]) {
    throw new Error("Choose a PDF up to 10 MiB, or a JPG or PNG up to 3.75 MB.");
  }
  return format[0];
}

export function completeScan(id, fileName, mime, memberId, reviewPending = false) {
  return scannerRequest(`/${encodeURIComponent(id)}/complete`, { data: { fileName, mime, memberId, reviewPending } });
}

export function deleteScan(documentId) {
  return scannerRequest(`/${encodeURIComponent(documentId)}`, { method: "DELETE" });
}

export async function downloadScan(documentId) {
  return (await scannerRequest(`/${encodeURIComponent(documentId)}/original`)).url;
}

export function saveScanReview(id, details) {
  return scannerRequest(`/${encodeURIComponent(id)}/review`, { data: details });
}

let pendingProfileFiling;

export function stageProfileFiling(documentId, details) {
  pendingProfileFiling = { documentId, details };
}

export function takeProfileFiling(documentId) {
  if (pendingProfileFiling?.documentId !== documentId) return null;
  const { details } = pendingProfileFiling;
  pendingProfileFiling = undefined;
  return details;
}
