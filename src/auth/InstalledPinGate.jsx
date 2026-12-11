import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { loginWithFamilyKitPin } from "./authService.js";
import { clearFamilyKitSession, getAccessTokenSubject, getStoredSessionSubject, getStoredAccessToken, getStoredRefreshToken, isAccessTokenExpired,
  saveSessionTokens } from "./sessionManager.js";
import { getInstalledAccount, isInstalledFamilyKit, rememberInstalledAccount } from "./installedAccount.js";
import { invitationReturnPath } from "../api/familyConnectionsApi.js";
import "../InstalledAppLaunch.css";
import UnlockPinBoxes, { emptyPin } from "./UnlockPinBoxes.jsx";
import pinIntroUrl from "../assets/images/familykit-pin-intro.mp4";

export default function InstalledPinGate({ children }) {
  const location = useLocation();
  const navigate = useNavigate();
  const [account, setAccount] = useState(() => {
    if (!isInstalledFamilyKit()) return null;
    if (["/login", "/signup", "/forgot-pin", "/invite"].includes(location.pathname) ||
        new URLSearchParams(location.search).get("invite") === "1") return null;
    const access = getStoredAccessToken();
    if (getStoredSessionSubject() && (getStoredRefreshToken() || !isAccessTokenExpired(access, 0))) return null;
    return getInstalledAccount();
  });
  const [digits, setDigits] = useState(emptyPin);
  const pin = digits.join("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [showIntro, setShowIntro] = useState(
    () => Boolean(account) && !window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const introVideo = useRef(null);

  useEffect(() => {
    if (!showIntro) return;
    let active = true;
    const showPin = () => { if (active) setShowIntro(false); };
    const startupTimeout = window.setTimeout(showPin, 4000);
    introVideo.current.play().then(
      () => window.clearTimeout(startupTimeout),
      showPin,
    );
    return () => {
      active = false;
      window.clearTimeout(startupTimeout);
    };
  }, [showIntro]);

  if (!account) return children;

  if (showIntro) return <main className="fk-pwa-launch fk-pwa-pin-intro">
    <video ref={introVideo} src={pinIntroUrl} muted playsInline disablePictureInPicture
      aria-hidden="true" onEnded={() => setShowIntro(false)} onError={() => setShowIntro(false)} />
    <button type="button" className="fk-pwa-secondary" onClick={() => setShowIntro(false)}>Skip intro</button>
  </main>;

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
      setDigits(emptyPin());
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
        <span id="fk-pwa-pin-label">Enter your 4-digit PIN</span>
        <UnlockPinBoxes id="fk-pwa-pin-label" digits={digits} disabled={busy}
          onChange={(next) => { setDigits(next); setError(""); }} />
        {error && <p role="alert">{error}</p>}
        <button type="submit" className="fk-pwa-primary" disabled={busy || pin.length !== 4}>
          {busy ? "Unlocking..." : "Unlock"}
        </button>
      </form>
      <button type="button" className="fk-pwa-secondary" onClick={useAnotherAccount} disabled={busy}>Use another account</button>
    </section>
  </main>;
}
