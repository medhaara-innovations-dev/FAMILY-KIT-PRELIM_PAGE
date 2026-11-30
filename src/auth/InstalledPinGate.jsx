import { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { loginWithFamilyKitPin } from "./authService.js";
import { clearFamilyKitSession, getAccessTokenSubject, getStoredSessionSubject, getVerifiedAccountContacts,
  saveSessionTokens } from "./sessionManager.js";
import { getInstalledAccount, isInstalledFamilyKit, rememberInstalledAccount } from "./installedAccount.js";
import { invitationReturnPath } from "../api/familyConnectionsApi.js";
import "../InstalledAppLaunch.css";

export default function InstalledPinGate({ children }) {
  const location = useLocation();
  const navigate = useNavigate();
  const [account, setAccount] = useState(() => {
    if (!isInstalledFamilyKit()) return null;
    if (["/login", "/signup", "/forgot-pin", "/invite"].includes(location.pathname) ||
        new URLSearchParams(location.search).get("invite") === "1") return null;
    const currentEmail = getVerifiedAccountContacts().email;
    const currentSubject = getStoredSessionSubject();
    if (currentEmail && currentSubject) {
      return { email: currentEmail, subject: currentSubject };
    }
    return getInstalledAccount();
  });
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  if (!account) return children;

  async function unlock(event) {
    event.preventDefault();
    if (busy || !/^[0-9]{4}$/.test(pin)) return;
    setBusy(true);
    setError("");
    try {
      const tokens = await loginWithFamilyKitPin(account.email, pin);
      if (getAccessTokenSubject(tokens.accessToken) !== account.subject) {
        throw new Error("Sign in again to confirm your account.");
      }
      clearFamilyKitSession();
      saveSessionTokens(tokens);
      rememberInstalledAccount(account.email, account.subject);
      setAccount(null);
      navigate(invitationReturnPath(), { replace: true });
    } catch (failure) {
      setError(failure.message || "Unable to unlock FamilyKit. Try again.");
    } finally {
      setPin("");
      setBusy(false);
    }
  }

  function useAnotherAccount() {
    clearFamilyKitSession();
    setAccount(null);
    navigate("/login", { replace: true });
  }

  return <main className="fk-pwa-launch">
    <section className="fk-pwa-access">
      <img src="/icons/familykit-192.png" alt="" width="64" height="64" />
      <h1>Unlock FamilyKit</h1>
      <form className="fk-pwa-pin-form" onSubmit={unlock}>
        <label htmlFor="fk-pwa-pin">Enter your 4-digit PIN</label>
        <input id="fk-pwa-pin" type="password" inputMode="numeric" maxLength={4} pattern="[0-9]{4}"
          value={pin} autoComplete="current-password" disabled={busy}
          onChange={(event) => { setPin(event.target.value.replace(/[^0-9]/g, "")); setError(""); }} />
        {error && <p role="alert">{error}</p>}
        <button type="submit" className="fk-pwa-primary" disabled={busy || pin.length !== 4}>
          {busy ? "Unlocking..." : "Unlock"}
        </button>
      </form>
      <button type="button" className="fk-pwa-secondary" onClick={useAnotherAccount} disabled={busy}>Use another account</button>
    </section>
  </main>;
}
