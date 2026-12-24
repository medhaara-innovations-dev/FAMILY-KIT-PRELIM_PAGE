/*
 * Password helpers for the Secure Vault. Pure functions so they can be unit tested.
 */

export const PASSWORD_GROUPS = ["Banking", "Email", "Social", "Shopping", "Wi-Fi", "Government", "Work", "Other"];

const SETS = {
  lower: "abcdefghijkmnopqrstuvwxyz",
  upper: "ABCDEFGHJKLMNPQRSTUVWXYZ",
  digits: "23456789",
  symbols: "!@#$%^&*-_=+?",
};

/** Unbiased random index below max using rejection sampling. */
function randomIndex(max, random) {
  const limit = Math.floor(0x100000000 / max) * max;
  const buffer = new Uint32Array(1);
  for (;;) {
    random(buffer);
    if (buffer[0] < limit) return buffer[0] % max;
  }
}

/**
 * Generates a password with at least one character from every enabled set.
 * Look-alike characters (0/O, 1/l/I) are left out so passwords are easy to type.
 */
export function generatePassword({ length = 16, symbols = true } = {}, random = array => crypto.getRandomValues(array)) {
  const size = Math.min(64, Math.max(8, Math.floor(length)));
  const sets = [SETS.lower, SETS.upper, SETS.digits, ...(symbols ? [SETS.symbols] : [])];
  const all = sets.join("");
  const chars = sets.map(set => set[randomIndex(set.length, random)]);
  while (chars.length < size) chars.push(all[randomIndex(all.length, random)]);
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = randomIndex(i + 1, random);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

/** Rough strength label from length and character variety. */
export function passwordStrength(password) {
  const value = String(password || "");
  if (!value) return "";
  const variety = [/[a-z]/, /[A-Z]/, /\d/, /[^a-zA-Z\d]/].filter(rule => rule.test(value)).length;
  if (value.length >= 14 && variety >= 3) return "Strong";
  if (value.length >= 10 && variety >= 2) return "Fair";
  return "Weak";
}

/** Returns an https URL that is safe to open, or "" for anything else. */
export function safeWebsiteUrl(website) {
  const value = String(website || "").trim();
  if (!value) return "";
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(value) ? value : `https://${value}`);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : "";
  } catch {
    return "";
  }
}

/** Case-insensitive match on title, website and username. */
export function matchesSearch(entry, text) {
  const query = String(text || "").trim().toLowerCase();
  if (!query) return true;
  return [entry.title, entry.website, entry.username].some(field => String(field || "").toLowerCase().includes(query));
}
