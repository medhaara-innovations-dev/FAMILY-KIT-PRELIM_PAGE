import { authenticatedFetch } from "../auth/sessionManager.js";
import { saveDocumentFile } from "./documentsApi.js";
import { SELF_PROFILE_ID } from "./profilePicturesApi.js";

const base = "https://kjfkkqpnk7.execute-api.ap-south-1.amazonaws.com";
export const CONNECTED_PROFILE_ID = "connected";
export const connectionsEnabled = Boolean(base);
const inviteStorage = "familykit_pending_invite";

export function rememberInvitation(token) {
  if (/^[A-Za-z0-9_-]{43}$/.test(token || "")) sessionStorage.setItem(inviteStorage, token);
}

export function pendingInvitation() {
  return sessionStorage.getItem(inviteStorage);
}

export function forgetInvitation() {
  sessionStorage.removeItem(inviteStorage);
}

async function request(path, { data, publicRoute, token, signal } = {}) {
  const options = {
    cache: "no-store",
    signal,
    ...(data && { method: "POST", body: JSON.stringify(data), headers: { "Content-Type": "application/json" } }),
  };
  if (token) options.headers = { ...options.headers, Authorization: `Bearer ${token}` };
  const response = await (publicRoute || token ? fetch : authenticatedFetch)(`${base}${path}`, options);
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(body.message || "Family connections are unavailable. Try again.");
    error.status = response.status;
    throw error;
  }
  return body;
}

export const foundingStatus = () => request("/founding", { publicRoute: true });
export const sendContactMessage = (data) => request("/contact", { data, publicRoute: true });
export const sendProblemReport = (data) => request("/support/report", { data });
export const sendFeedback = (data) => request("/support/feedback", { data });
export const listConnectedEvents = (signal) => request("/family-connection/events", { signal });
export const listConnectedContacts = (signal) => request("/family-connection/contacts", { signal });
export const familyConnection = (signal) => request("/family-connection", { signal });
export function invitationShareUrl(token, previewId, origin = window.location.origin) {
  const fragment = `#token=${encodeURIComponent(token)}`;
  if (!import.meta.env.DEV && base && /^[a-f0-9]{64}$/.test(previewId || "")) {
    return `${base}/invite-card/${previewId}${fragment}`;
  }
  return `${origin}/?invite=1${fragment}`;
}

export const createInvitation = (data) => request("/invitations", { data });
export async function createReferral() {
  const result = await request("/referrals", { data: {} });
  if (!/^[a-f0-9]{64}$/.test(result.previewId || "")) throw new Error("Referral link is unavailable.");
  return { ...result, url: `${base}/referral-card/${result.previewId}` };
}
export const previewInvitation = (token) => request("/invitations/preview", { data: { token }, publicRoute: true });
export const updateInvitation = (action, token, details) => request(`/invitations/${action}`, { data: { token, ...details } });
export const updateConnectionProfileSharing = (fields) => request("/family-connection/profile-sharing", { data: { fields } });
export const linkConnectionProfile = (memberId) => request("/family-connection/link-profile", { data: { memberId } });
export const prepareConnectedDocumentProfile = (signal) => request("/family-connection/link-profile", { data: { createForDocuments: true }, signal });
export const disconnectFamilyMember = (connectionId) => request("/family-connection/disconnect", { data: { connectionId } });

export async function checkSignupAccess() {
  if (!connectionsEnabled) return null;
  const invitation = pendingInvitation();
  if (invitation) {
    await previewInvitation(invitation);
    return "invited";
  }
  const status = await foundingStatus();
  if (!status.newFamiliesOpen) throw new Error("New FamilyKit registration is currently closed.");
  return status.mode;
}

export function invitationReturnPath() {
  if (connectionsEnabled && pendingInvitation()) return "/?invite=1";
  const target = sessionStorage.getItem("familykit_pending_notice");
  sessionStorage.removeItem("familykit_pending_notice");
  return target ? "/notifications?open=" + encodeURIComponent(target) : "/my-family";
}

export const listDependentProfiles = (signal) => request("/dependent-profiles", { signal });
// The peer's self entry represents document access on their existing connection.
// Document queries still need the full list, including this entry.
export async function listSharedDependents(signal) {
  const { members } = await listDependentProfiles(signal);
  return members.filter(member => member.memberId !== SELF_PROFILE_ID && !member.isRecipientProfile);
}
export const dependentProfileAction = (action, data, signal) => request(`/dependent-profiles/${action}`, { data, signal });

export const canUseDocumentAction = (item, action) => !item.sharedSource || item.permissions?.includes(action) === true;

export async function sharedDocumentActionUrl(source, action) {
  const { url } = await dependentProfileAction("document", { ...source, action });
  return url;
}

export async function downloadSharedDocument(source, fileName) {
  const signedUrl = await sharedDocumentActionUrl(source, "download");
  const response = await fetch(signedUrl, { cache: "no-store" }).catch(() => null);
  if (!response?.ok) {
    throw new Error(response?.status === 403
      ? "Storage denied this download. Try again, or ask the owner to check your access."
      : "Could not download the original. Please try again.");
  }
  saveDocumentFile(await response.blob(), fileName);
}
