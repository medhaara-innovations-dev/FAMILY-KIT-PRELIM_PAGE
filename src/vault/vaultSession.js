/*
 * In-memory vault session. The vault key is a non-extractable CryptoKey held
 * only in this module: never in localStorage, sessionStorage or IndexedDB.
 * A reload, sign-out, 5 minutes of inactivity or 60 seconds in the
 * background locks the vault.
 */
const IDLE_MS = 5 * 60 * 1000;
const HIDDEN_MS = 60 * 1000;
export const REAUTH_MS = 60 * 1000;

let key = null;
let lastAuth = 0;
let lastActivity = 0;
let hiddenAt = 0;
const listeners = new Set();

const notify = () => listeners.forEach(listener => listener(Boolean(key)));

export function unlockSession(cryptoKey) {
  key = cryptoKey;
  lastAuth = lastActivity = Date.now();
  notify();
}

export function lockSession() {
  if (!key) return;
  key = null;
  lastAuth = 0;
  notify();
}

/** Returns the key, or null if the session has expired. Counts as activity. */
export function sessionKey() {
  if (key && Date.now() - lastActivity > IDLE_MS) lockSession();
  if (key) lastActivity = Date.now();
  return key;
}

export const recentlyAuthenticated = () => Boolean(key) && Date.now() - lastAuth < REAUTH_MS;
export const markAuthenticated = () => { lastAuth = lastActivity = Date.now(); };

export function onSessionChange(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) hiddenAt = Date.now();
    else if (hiddenAt && Date.now() - hiddenAt > HIDDEN_MS) lockSession();
  });
  setInterval(() => sessionKey(), 15 * 1000);
  window.addEventListener("familykit:signout", lockSession);
}

/** Resize a photo in the browser and return JPEG bytes (longest edge 1600 px). */
export async function prepareCardImage(file, maxEdge = 1600) {
  if (!file?.type?.startsWith("image/")) throw new Error("Choose a photo of the card.");
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", 0.85));
  if (!blob) throw new Error("This photo could not be read.");
  return new Uint8Array(await blob.arrayBuffer());
}
