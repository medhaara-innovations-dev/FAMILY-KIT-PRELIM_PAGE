const accountKey = "familykit_pwa_account";

export function isInstalledFamilyKit() {
  return window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
}

export function getInstalledAccount() {
  if (!isInstalledFamilyKit()) return null;
  try {
    const account = JSON.parse(localStorage.getItem(accountKey));
    return typeof account?.email === "string" && typeof account?.subject === "string" ? account : null;
  } catch {
    return null;
  }
}

export function rememberInstalledAccount(email, subject) {
  if (!isInstalledFamilyKit() || !email || !subject) return;
  try {
    localStorage.setItem(accountKey, JSON.stringify({ email, subject }));
  } catch {
    // Sign-in still works when persistent storage is unavailable.
  }
}

export function forgetInstalledAccount() {
  if (!isInstalledFamilyKit()) return;
  try {
    localStorage.removeItem(accountKey);
  } catch {
    // Session tokens are cleared separately.
  }
}
