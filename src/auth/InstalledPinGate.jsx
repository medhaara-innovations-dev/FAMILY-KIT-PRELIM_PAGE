import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { CircleCheck, Fingerprint } from "lucide-react";
import PinKeypad from "./PinKeypad.jsx";
import { loginWithFamilyKitPin } from "./authService.js";
import { clearFamilyKitSession, getAccessTokenSubject, getStoredSessionSubject, getStoredAccessToken, getStoredRefreshToken, isAccessTokenExpired,
  saveSessionTokens } from "./sessionManager.js";
import { getInstalledAccount, isInstalledFamilyKit, rememberInstalledAccount } from "./installedAccount.js";
import { invitationReturnPath } from "../api/familyConnectionsApi.js";
import { biometricErrorMessage, getBiometricDevice } from "./biometricLogin.js";
import useBiometricLogin from "./useBiometricLogin.js";
import "../InstalledAppLaunch.css";
import UnlockPinBoxes, { emptyPin } from "./UnlockPinBoxes.jsx";
import pinIntroUrl from "../assets/images/familykit-pin-intro.mp4";
import familyKitLogo from "../assets/images/familykit-logo.svg";

export default function InstalledPinGate({ children }) {
  const location = useLocation();
  const navigate = useNavigate();
  const [account, setAccount] = useState(() => {
    if (!isInstalledFamilyKit()) return null;
    if (["/login", "/signup", "/forgot-pin", "/invite"].includes(location.pathname) || location.pathname.startsWith("/legal/") ||
        new URLSearchParams(location.search).get("invite") === "1") return null;
    const access = getStoredAccessToken();
    if (getStoredSessionSubject() && (getStoredRefreshToken() || !isAccessTokenExpired(access, 0))) return null;
    return getInstalledAccount();
  });
  const [digits, setDigits] = useState(emptyPin);
  const pin = digits.join("");
  const [busy, setBusy] = useState(false);
  const [usingFingerprint, setUsingFingerprint] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [error, setError] = useState("");
  const [showIntro, setShowIntro] = useState(
    () => Boolean(account) && !window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const introVideo = useRef(null);
  const unlockPending = useRef(false);
  // Fingerprint unlock, when this account switched it on on this device.
  const [biometricDevice] = useState(getBiometricDevice);
  const fingerprintAccount = Boolean(account && biometricDevice?.subject === account.subject);
  const biometric = useBiometricLogin(fingerprintAccount ? biometricDevice.email : "");
  // Fingerprint first: the PIN boxes and keypad show after "Use PIN instead", or straight away
  // when this account has no fingerprint login on this device.
  const [usePin, setUsePin] = useState(false);
  const fingerprintView = fingerprintAccount && !usePin && (!biometric.checked || biometric.available);

  useEffect(() => {
    if (!account || !unlocked) return;
    const delay = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 650;
    const timer = window.setTimeout(() => {
      setUnlocked(false);
      setAccount(null);
      navigate(location.pathname === "/notifications" ? location.pathname + location.search : invitationReturnPath(), { replace: true });
    }, delay);
    return () => window.clearTimeout(timer);
  }, [account, navigate, unlocked, location.pathname, location.search]);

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

  function acceptTokens(tokens) {
    if (getAccessTokenSubject(tokens.accessToken) !== account.subject) {
      throw new Error("Sign in again to confirm your account.");
    }
    clearFamilyKitSession();
    saveSessionTokens(tokens);
    rememberInstalledAccount(account.email, account.subject);
    setUnlocked(true);
  }

  async function unlock(value) {
    if (unlockPending.current || !/^[0-9]{4}$/.test(value)) return;
    unlockPending.current = true;
    setBusy(true);
    setError("");
    try {
      acceptTokens(await loginWithFamilyKitPin(account.email, value));
    } catch (failure) {
      setError(failure.message || "Unable to unlock FamilyKit. Try again.");
      setDigits(emptyPin());
      setFailedAttempts((count) => count + 1);
      setBusy(false);
      unlockPending.current = false;
    }
  }

  async function unlockWithFingerprint() {
    if (unlockPending.current) return;
    unlockPending.current = true;
    setBusy(true);
    setUsingFingerprint(true);
    setError("");
    try {
      acceptTokens(await biometric.login());
    } catch (failure) {
      setError(failure.message === "Sign in again to confirm your account." ? failure.message : biometricErrorMessage(failure));
      setBusy(false);
      setUsingFingerprint(false);
      unlockPending.current = false;
    }
  }

  function useAnotherAccount() {
    clearFamilyKitSession();
    setAccount(null);
    navigate("/login", { replace: true });
  }

  function changePin(next) {
    setDigits(next);
    setError("");
    void unlock(next.join(""));
  }

  const status = <div className="fk-pwa-lock-status">
    {error && <p role="alert">{error}</p>}
    {busy && <p role="status">{unlocked
      ? <><CircleCheck aria-hidden="true" size={20} /> Unlocked. Welcome back</>
      : usingFingerprint ? "Checking your fingerprint…" : "Checking your PIN…"}</p>}
  </div>;

  const forgotPin = <button type="button" onClick={() => {
    setAccount(null);
    navigate("/forgot-pin", { replace: true });
  }} disabled={busy}>Forgot PIN?</button>;

  const anotherAccount = <button type="button" className="fk-pwa-lock-switch" onClick={useAnotherAccount} disabled={busy}>
    Use another account
  </button>;

  if (fingerprintView) return <main className="fk-pwa-launch fk-pwa-lock">
    <section className="fk-pwa-lock-content">
      <div className="fk-pwa-lock-brand"><img src={familyKitLogo} alt="" />Family<span>Kit</span></div>
      <h1>Welcome back</h1>
      <p className="fk-pwa-lock-description">Unlock FamilyKit using</p>
      <button type="button" className="fk-pwa-lock-fingerprint" data-unlocked={unlocked}
        onClick={unlockWithFingerprint} disabled={busy || !biometric.available}>
        <Fingerprint aria-hidden="true" size={44} strokeWidth={1.6} />
        <span>Use fingerprint</span>
      </button>
      {status}
      <div className="fk-pwa-lock-or" aria-hidden="true"><span>OR</span></div>
      <button type="button" className="fk-pwa-lock-use-pin" disabled={busy}
        onClick={() => { setError(""); setUsePin(true); }}>Use PIN instead</button>
      {forgotPin}
      {anotherAccount}
    </section>
  </main>;

  return <main className="fk-pwa-launch fk-pwa-lock">
    <section className="fk-pwa-lock-content">
      <div className="fk-pwa-lock-brand"><img src={familyKitLogo} alt="" />Family<span>Kit</span></div>
      <h1 id="fk-pwa-pin-label">Enter your PIN to unlock</h1>
      <p className="fk-pwa-lock-description">Welcome back. Enter your 4-digit app PIN.</p>
      <form className="fk-pwa-lock-form" data-unlocked={unlocked} onSubmit={(event) => {
        event.preventDefault();
        unlock(pin);
      }}>
        <UnlockPinBoxes key={failedAttempts} id="fk-pwa-pin-label" digits={digits} disabled={busy}
          inputMode="none" onChange={changePin} />
        {status}
      </form>
      {fingerprintAccount && biometric.available ? <div className="fk-pwa-lock-links">
        <button type="button" onClick={() => { setError(""); setDigits(emptyPin()); setUsePin(false); }} disabled={busy}>
          <Fingerprint aria-hidden="true" size={18} /> Use fingerprint
        </button>
        {forgotPin}
      </div> : forgotPin}
      {anotherAccount}
      <PinKeypad digits={digits} onChange={changePin} disabled={busy} />
    </section>
  </main>;
}
