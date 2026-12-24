/*
 * Emergency access crypto (Secure Vault Phase 4).
 *
 * The trusted contact's device creates an RSA-OAEP 3072 key pair. The private key is
 * kept only inside the contact's own vault (as an encrypted vault item). The owner's
 * device seals the raw vault key to the contact's public key; the label binds the
 * envelope to that exact key. Both people compare a 6-digit safety code derived from
 * the public key, so a swapped key would be noticed.
 */
import { fromBase64, toBase64 } from "./vaultCrypto.js";

const subtle = () => globalThis.crypto.subtle;
const RSA = { name: "RSA-OAEP", hash: "SHA-256" };
const label = fingerprint => new TextEncoder().encode(`familykit-emergency:v1:${fingerprint}`);

export async function createIdentity() {
  const pair = await subtle().generateKey({ ...RSA, modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]) },
    true, ["encrypt", "decrypt"]);
  return {
    publicKey: toBase64(new Uint8Array(await subtle().exportKey("spki", pair.publicKey))),
    privateKey: toBase64(new Uint8Array(await subtle().exportKey("pkcs8", pair.privateKey))),
  };
}

/** Hex SHA-256 of the public key; matches the server's fingerprint. */
export async function fingerprintOf(publicKey) {
  const digest = new Uint8Array(await subtle().digest("SHA-256", fromBase64(publicKey)));
  return [...digest].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

/** Six digits shown on both phones, e.g. "482 913". */
export function safetyCode(fingerprint) {
  const value = parseInt(String(fingerprint).slice(0, 12), 16) % 1_000_000;
  const digits = String(value).padStart(6, "0");
  return `${digits.slice(0, 3)} ${digits.slice(3)}`;
}

export async function sealVaultKey(rawVaultKey, publicKey, fingerprint) {
  if (await fingerprintOf(publicKey) !== fingerprint) throw new Error("The contact's key does not match. Reload and check the safety code again.");
  const key = await subtle().importKey("spki", fromBase64(publicKey), RSA, false, ["encrypt"]);
  return toBase64(new Uint8Array(await subtle().encrypt({ name: "RSA-OAEP", label: label(fingerprint) }, key, rawVaultKey)));
}

/** Opens the owner's vault key with the contact's private key. Returns a non-extractable AES key. */
export async function openVaultKey(envelope, privateKey, fingerprint) {
  try {
    const key = await subtle().importKey("pkcs8", fromBase64(privateKey), RSA, false, ["decrypt"]);
    const raw = await subtle().decrypt({ name: "RSA-OAEP", label: label(fingerprint) }, key, fromBase64(envelope));
    return await subtle().importKey("raw", raw, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
  } catch {
    throw new Error("This emergency access could not be opened on this device.");
  }
}
