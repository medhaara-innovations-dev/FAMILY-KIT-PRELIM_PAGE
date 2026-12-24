/*
 * FamilyKit Secure Vault cryptography (end-to-end encryption).
 *
 * Everything here runs in the browser with the standard Web Crypto API.
 * The server only ever receives salts, IVs, wrapped keys and ciphertext.
 * See docs/16-SECURE-VAULT.md.
 */

const subtle = () => globalThis.crypto.subtle;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

export const VAULT_VERSION = 1;
export const PBKDF2_ITERATIONS = 600_000;
export const MIN_PASSPHRASE_LENGTH = 8;
const RECOVERY_INFO = encoder.encode("familykit-vault-recovery-v1");
const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

// ------------------------------------------------------------------ encoding

export function toBase64(bytes) {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = "";
  for (let i = 0; i < view.length; i += 0x8000) binary += String.fromCharCode(...view.subarray(i, i + 0x8000));
  return btoa(binary);
}

export function fromBase64(text) {
  if (typeof text !== "string") throw new Error("Invalid vault data.");
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

const random = length => globalThis.crypto.getRandomValues(new Uint8Array(length));

export function formatRecoveryKey(bytes) {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += CROCKFORD[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits) out += CROCKFORD[(value << (5 - bits)) & 31];
  return out.match(/.{1,4}/g).join("-");
}

export function parseRecoveryKey(text) {
  const clean = String(text || "").toUpperCase().replace(/[\s-]/g, "")
    .replace(/O/g, "0").replace(/[IL]/g, "1");
  if (!/^[0-9A-HJKMNP-TV-Z]{32}$/.test(clean)) throw new Error("Enter the 32-character recovery key.");
  const bytes = [];
  let bits = 0;
  let value = 0;
  for (const char of clean) {
    value = (value << 5) | CROCKFORD.indexOf(char);
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return new Uint8Array(bytes);
}

// --------------------------------------------------------------- key helpers

async function passphraseKey(passphrase, salt, iterations) {
  const material = await subtle().importKey("raw", encoder.encode(passphrase.normalize("NFKC")), "PBKDF2", false, ["deriveKey"]);
  return subtle().deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, material,
    { name: "AES-GCM", length: 256 }, false, ["wrapKey", "unwrapKey"]);
}

async function recoveryKeyKek(recoveryBytes, salt) {
  const material = await subtle().importKey("raw", recoveryBytes, "HKDF", false, ["deriveKey"]);
  return subtle().deriveKey({ name: "HKDF", hash: "SHA-256", salt, info: RECOVERY_INFO }, material,
    { name: "AES-GCM", length: 256 }, false, ["wrapKey", "unwrapKey"]);
}

async function wrap(vaultKey, kek) {
  const iv = random(12);
  const key = await subtle().wrapKey("raw", vaultKey, kek, { name: "AES-GCM", iv });
  return { iv: toBase64(iv), key: toBase64(key) };
}

async function unwrap(wrapped, kek, extractable = false) {
  try {
    return await subtle().unwrapKey("raw", fromBase64(wrapped.key), kek,
      { name: "AES-GCM", iv: fromBase64(wrapped.iv) }, { name: "AES-GCM", length: 256 },
      extractable, ["encrypt", "decrypt"]);
  } catch {
    throw new Error("That passphrase or recovery key is not correct.");
  }
}

function checkHeader(header) {
  if (header?.version !== VAULT_VERSION || header.kdf?.name !== "PBKDF2-SHA256"
      || !Number.isInteger(header.kdf.iterations) || header.kdf.iterations < 100_000) {
    throw new Error("This vault was created by a newer version of FamilyKit. Please update the app.");
  }
}

export function checkPassphrase(passphrase) {
  if (typeof passphrase !== "string" || passphrase.normalize("NFKC").length < MIN_PASSPHRASE_LENGTH) {
    throw new Error(`Use at least ${MIN_PASSPHRASE_LENGTH} characters for your vault passphrase.`);
  }
}

// -------------------------------------------------------------- vault setup

/**
 * Create a new vault. Returns the header to store on the server, the session
 * key (non-extractable) and the recovery key to show the user exactly once.
 */
export async function createVault(passphrase, { iterations = PBKDF2_ITERATIONS } = {}) {
  checkPassphrase(passphrase);
  const vaultKey = await subtle().generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
  const salt = random(16);
  const recoveryBytes = random(20);
  const recoverySalt = random(16);
  const header = {
    version: VAULT_VERSION,
    kdf: { name: "PBKDF2-SHA256", iterations, salt: toBase64(salt) },
    passphrase: await wrap(vaultKey, await passphraseKey(passphrase, salt, iterations)),
    recovery: { salt: toBase64(recoverySalt), ...(await wrap(vaultKey, await recoveryKeyKek(recoveryBytes, recoverySalt))) },
  };
  const raw = await subtle().exportKey("raw", vaultKey);
  const sessionKey = await subtle().importKey("raw", raw, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
  return { header, key: sessionKey, recoveryKey: formatRecoveryKey(recoveryBytes) };
}

export async function unlockWithPassphrase(header, passphrase) {
  checkHeader(header);
  const kek = await passphraseKey(passphrase, fromBase64(header.kdf.salt), header.kdf.iterations);
  return unwrap(header.passphrase, kek);
}

export async function unlockWithRecoveryKey(header, recoveryKey) {
  checkHeader(header);
  const kek = await recoveryKeyKek(parseRecoveryKey(recoveryKey), fromBase64(header.recovery.salt));
  return unwrap(header.recovery, kek);
}

/**
 * Set a new passphrase, proving knowledge of either the current passphrase
 * or the recovery key. The recovery wrap is kept unchanged.
 */
export async function changePassphrase(header, { passphrase, recoveryKey }, newPassphrase, { iterations = PBKDF2_ITERATIONS } = {}) {
  checkHeader(header);
  checkPassphrase(newPassphrase);
  const kek = recoveryKey
    ? await recoveryKeyKek(parseRecoveryKey(recoveryKey), fromBase64(header.recovery.salt))
    : await passphraseKey(passphrase, fromBase64(header.kdf.salt), header.kdf.iterations);
  const vaultKey = await unwrap(recoveryKey ? header.recovery : header.passphrase, kek, true);
  const salt = random(16);
  const next = {
    ...header,
    kdf: { name: "PBKDF2-SHA256", iterations, salt: toBase64(salt) },
    passphrase: await wrap(vaultKey, await passphraseKey(newPassphrase, salt, iterations)),
  };
  const raw = await subtle().exportKey("raw", vaultKey);
  return { header: next, key: await subtle().importKey("raw", raw, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]) };
}

// ---------------------------------------------------------- item encryption

export async function encryptBytes(key, bytes, context) {
  const iv = random(12);
  const data = await subtle().encrypt({ name: "AES-GCM", iv, additionalData: encoder.encode(context) }, key, bytes);
  const out = new Uint8Array(12 + data.byteLength);
  out.set(iv);
  out.set(new Uint8Array(data), 12);
  return out;
}

export async function decryptBytes(key, sealed, context) {
  const bytes = sealed instanceof Uint8Array ? sealed : new Uint8Array(sealed);
  if (bytes.length < 29) throw new Error("This vault item is damaged.");
  try {
    return new Uint8Array(await subtle().decrypt(
      { name: "AES-GCM", iv: bytes.subarray(0, 12), additionalData: encoder.encode(context) }, key, bytes.subarray(12)));
  } catch {
    throw new Error("This vault item could not be opened. It may be damaged.");
  }
}

export const itemContext = itemId => `familykit-vault-item:v1:${itemId}`;
export const blobContext = (itemId, side) => `familykit-vault-blob:v1:${itemId}:${side}`;

export async function encryptItem(key, itemId, value) {
  return toBase64(await encryptBytes(key, encoder.encode(JSON.stringify(value)), itemContext(itemId)));
}

export async function decryptItem(key, itemId, ciphertext) {
  return JSON.parse(decoder.decode(await decryptBytes(key, fromBase64(ciphertext), itemContext(itemId))));
}

/**
 * Raw vault key bytes, for sealing a copy to an emergency contact (Phase 4).
 * Needs the passphrase again; the session key itself is never extractable.
 */
export async function exportVaultKeyBytes(header, passphrase) {
  checkHeader(header);
  const kek = await passphraseKey(passphrase, fromBase64(header.kdf.salt), header.kdf.iterations);
  const vaultKey = await unwrap(header.passphrase, kek, true);
  return new Uint8Array(await subtle().exportKey("raw", vaultKey));
}
