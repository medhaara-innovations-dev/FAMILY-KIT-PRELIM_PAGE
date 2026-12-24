/*
 * FamilyKit PIN pass (Secure Vault Phase 3, Protected tier).
 *
 * Bank Accounts, Saving Schemes and identity originals need a recent FamilyKit
 * PIN. The PIN service returns a 5-minute pass, kept only in memory, which is
 * sent as a header to the document and connections APIs. When a request is
 * refused with PIN_REQUIRED, authenticatedFetch asks for the PIN through
 * PinPassDialog and retries once.
 */
export const PIN_PASS_HEADER = "X-FamilyKit-Step-Up";
export const PIN_REQUIRED_EVENT = "familykit:pin-required";

// Only these APIs accept the header (their CORS allows it); never send it elsewhere.
const PASS_HOSTS = new Set([
  "czguffedj3.execute-api.ap-south-1.amazonaws.com",
  "kjfkkqpnk7.execute-api.ap-south-1.amazonaws.com",
  ...[import.meta.env?.VITE_SCANNER_API_URL, import.meta.env?.VITE_DOCUMENTS_API_URL]
    .filter(Boolean).map(url => { try { return new URL(url).host; } catch { return ""; } }),
]);

let pass = null;
let pending = null;

export function usesPinPass(url) {
  try { return PASS_HOSTS.has(new URL(url, "https://familykit.invalid").host); } catch { return false; }
}

export function currentPinPass() {
  if (pass && pass.expiresAt * 1000 > Date.now() + 5000) return pass.token;
  pass = null;
  return null;
}

export function setPinPass(next) { pass = next?.token ? { token: next.token, expiresAt: next.expiresAt } : null; }

export function clearPinPass() { pass = null; }

/** Resolves true once the user enters a correct PIN, false if they cancel. One prompt at a time. */
export function requestPinPass() {
  if (!pending) {
    pending = new Promise(resolve => {
      const finish = ok => { pending = null; resolve(ok); };
      if (typeof window === "undefined" || !window.dispatchEvent(new CustomEvent(PIN_REQUIRED_EVENT, { detail: { finish }, cancelable: true }))
        || !window.__familykitPinDialogMounted) finish(false);
    });
  }
  return pending;
}

if (typeof window !== "undefined") window.addEventListener("familykit:signout", clearPinPass);
