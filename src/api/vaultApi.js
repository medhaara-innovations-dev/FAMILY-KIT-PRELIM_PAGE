/*
 * FamilyKit Secure Vault API client.
 * Sends and receives only encrypted data; see src/vault/vaultCrypto.js.
 */
import { authenticatedFetch } from "../auth/sessionManager.js";

const VAULT_API_URL = "https://u3ikvf75o4.execute-api.ap-south-1.amazonaws.com";

async function vaultRequest(path, { method = "GET", body } = {}) {
  const response = await authenticatedFetch(`${VAULT_API_URL}${path}`, {
    method,
    cache: "no-store",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.message || "Your vault is unavailable. Please try again.");
    error.status = response.status;
    throw error;
  }
  return data;
}

/** Returns { header, revision } or null when the user has no vault yet. */
export async function getVaultHeader() {
  try {
    return await vaultRequest("/vault");
  } catch (error) {
    if (error.status === 404) return null;
    throw error;
  }
}

export const createVaultHeader = header => vaultRequest("/vault", { method: "PUT", body: { header } });

export const replaceVaultHeader = (header, expectedRevision) =>
  vaultRequest("/vault", { method: "PUT", body: { header, expectedRevision } });

export const resetVault = () => vaultRequest("/vault", { method: "DELETE" });

export const listVaultItems = async () => (await vaultRequest("/vault/items")).items;

/**
 * Save an encrypted item. Cards may pass labels { kind: "card", memberId } that are stored in
 * plain text so the Money page can count cards and show owners; passwords never pass labels.
 */
export const saveVaultItem = (itemId, { ciphertext, blobs, expectedRevision, labels }) =>
  vaultRequest(`/vault/items/${encodeURIComponent(itemId)}`, {
    method: "PUT",
    body: {
      ciphertext, blobs, ...(expectedRevision ? { expectedRevision } : {}),
      ...(labels?.kind ? { kind: labels.kind, ...(labels.memberId ? { memberId: labels.memberId } : {}) } : {}),
    },
  });

export const deleteVaultItem = itemId =>
  vaultRequest(`/vault/items/${encodeURIComponent(itemId)}`, { method: "DELETE" });

/** Upload already-encrypted bytes for one side of a card. */
export async function uploadVaultBlob(itemId, side, sealedBytes) {
  const { url, fields } = await vaultRequest(`/vault/items/${encodeURIComponent(itemId)}/blobs`, {
    method: "POST", body: { side },
  });
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.append(name, value);
  form.append("file", new Blob([sealedBytes], { type: "application/octet-stream" }));
  const response = await fetch(url, { method: "POST", body: form });
  if (!response.ok) throw new Error("The card image could not be uploaded. Please try again.");
}

/** Download encrypted bytes for one side of a card. */
export async function downloadVaultBlob(itemId, side) {
  const { url } = await vaultRequest(`/vault/items/${encodeURIComponent(itemId)}/blobs/${side}`);
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) throw new Error("The card image could not be loaded.");
  return new Uint8Array(await response.arrayBuffer());
}

// ------------------------------------------------ emergency access (Phase 4)

export const getEmergency = () => vaultRequest("/vault/emergency");
export const putEmergencyIdentity = publicKey => vaultRequest("/vault/emergency/identity", { method: "PUT", body: { publicKey } });
export const putEmergencyGrant = grant => vaultRequest("/vault/emergency/grant", { method: "PUT", body: grant });
export const deleteEmergencyGrant = () => vaultRequest("/vault/emergency/grant", { method: "DELETE" });
export const declineEmergency = () => vaultRequest("/vault/emergency/decline", { method: "POST" });
export const requestEmergency = () => vaultRequest("/vault/emergency/request", { method: "POST" });
export const cancelEmergency = () => vaultRequest("/vault/emergency/cancel", { method: "POST" });
export const openEmergencyAccess = () => vaultRequest("/vault/emergency/access");

export async function downloadEmergencyBlob(itemId, side) {
  const { url } = await vaultRequest(`/vault/emergency/items/${encodeURIComponent(itemId)}/blobs/${side}`);
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) throw new Error("The card image could not be loaded.");
  return new Uint8Array(await response.arrayBuffer());
}
