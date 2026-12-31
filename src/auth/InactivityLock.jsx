import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { loginWithFamilyKitPin } from "./authService";
import {
  clearFamilyKitSession,
  getAccessTokenSubject,
  getStoredRefreshToken,
  getStoredSessionIdentity,
  getStoredSessionSubject,
  getValidAccessToken,
  getVerifiedAccountContacts,
  saveSessionTokens,
} from "./sessionManager";
import { getInstalledAccount, isInstalledFamilyKit } from "./installedAccount.js";
import UnlockPinBoxes, { emptyPin } from "./UnlockPinBoxes.jsx";
import { Fingerprint } from "lucide-react";
import { biometricErrorMessage, getBiometricDevice } from "./biometricLogin.js";
import useBiometricLogin from "./useBiometricLogin.js";
import familyKitLogo from "../assets/images/familykit-logo.svg";
import "./InactivityLock.css";

const IDLE_LIMIT_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const PUBLIC_PATHS = new Set(["/", "/login", "/signup", "/forgot-pin"]);
const ACTIVITY_EVENTS = ["pointerdown", "pointermove", "keydown", "scroll"];

export default function InactivityLock() {
  const { pathname, state } = useLocation();
  const path = pathname.toLowerCase().replace(/\/+$/, "") || "/";
  const fromSettings = path === "/forgot-pin" && state?.fromProfileSettings === true;
  const identity = getStoredSessionIdentity();

  if (!identity || (PUBLIC_PATHS.has(path) && !fromSettings)) {
    return null;
  }

  return <SessionLock key={identity} storageKey={`familykit_idle:${identity}`} />;
}

function SessionLock({ storageKey }) {
  const navigate = useNavigate();
  const lastActivity = useRef(Number(sessionStorage.getItem(storageKey)) || Date.now());
  const failures = useRef(Number(sessionStorage.getItem(`${storageKey}:failures`)) || 0);
  const [locked, setLocked] = useState(() => Date.now() - lastActivity.current >= IDLE_LIMIT_MS);
  const [digits, setDigits] = useState(emptyPin);
  const pin = digits.join("");
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");
  const dialog = useRef(null);
  const installed = isInstalledFamilyKit();
  const remembered = getInstalledAccount();
  const email = getVerifiedAccountContacts().email ||
    (remembered?.subject === getStoredSessionSubject() ? remembered?.email : undefined);
  const canVerify = Boolean(email) && failures.current < MAX_ATTEMPTS;
  // Fingerprint first when this device's fingerprint account is the signed-in one.
  // Read each render so switching fingerprint on during the session is picked up.
  const biometricDevice = getBiometricDevice();
  const fingerprintEmail = biometricDevice && biometricDevice.subject === getStoredSessionSubject()
    ? biometricDevice.email : "";
  const biometric = useBiometricLogin(fingerprintEmail, { prefetch: false });
  const [usePin, setUsePin] = useState(false);
  const fingerprintView = canVerify && Boolean(fingerprintEmail) && !usePin &&
    (!biometric.checked || biometric.available);
  const { available: fingerprintAvailable, prepare: prepareFingerprint } = biometric;

  // Fetch the Cognito challenge when the lock appears, so the tap opens the prompt at once.
  useEffect(() => {
    if (locked && fingerprintAvailable) prepareFingerprint();
  }, [locked, fingerprintAvailable, prepareFingerprint]);

  useLayoutEffect(() => {
    if (locked && !dialog.current.open) dialog.current.showModal();
  }, [locked]);

  useEffect(() => {
    if (locked) return;
    let timer;

    function checkIdle() {
      window.clearTimeout(timer);
      const remaining = IDLE_LIMIT_MS - (Date.now() - lastActivity.current);
      if (remaining <= 0) setLocked(true);
      else timer = window.setTimeout(checkIdle, remaining);
    }

    function recordActivity() {
      const now = Date.now();
      if (document.hidden || now - lastActivity.current >= IDLE_LIMIT_MS) {
        checkIdle();
        return;
      }
      if (now - lastActivity.current < 500) return;
      lastActivity.current = now;
      sessionStorage.setItem(storageKey, String(now));
    }

    sessionStorage.setItem(storageKey, String(lastActivity.current));
    checkIdle();
    for (const event of ACTIVITY_EVENTS) {
      window.addEventListener(event, recordActivity, { capture: true, passive: true });
    }
    document.addEventListener("visibilitychange", checkIdle);
    window.addEventListener("pageshow", checkIdle);
    return () => {
      window.clearTimeout(timer);
      for (const event of ACTIVITY_EVENTS) window.removeEventListener(event, recordActivity, true);
      document.removeEventListener("visibilitychange", checkIdle);
      window.removeEventListener("pageshow", checkIdle);
    };
  }, [locked, storageKey]);

  function signInAgain() {
    sessionStorage.removeItem(storageKey);
    sessionStorage.removeItem(`${storageKey}:failures`);
    clearFamilyKitSession();
    navigate("/login", { replace: true });
  }

  // Shared by PIN and fingerprint: check the session, get Cognito proof, then unlock.
  async function verifyAndUnlock(getProof, onFailure) {
    const identity = getStoredSessionIdentity();
    const subject = getStoredSessionSubject();
    const sessionMatches = () => dialog.current && identity && identity === getStoredSessionIdentity();
    setChecking(true);
    setError("");
    try {
      try {
        if (!installed) await getValidAccessToken();
      } catch (failure) {
        if (sessionMatches() && (failure.name === "SessionExpiredError" || !getStoredRefreshToken())) {
          signInAgain();
          return;
        }
        throw failure;
      }
      if (!sessionMatches()) return;

      const proof = await getProof();
      if (!sessionMatches()) return;
      if (getAccessTokenSubject(proof.accessToken) !== subject) {
        throw new Error("Authentication session changed.");
      }

      lastActivity.current = Date.now();
      sessionStorage.setItem(storageKey, String(lastActivity.current));
      sessionStorage.removeItem(`${storageKey}:failures`);
      failures.current = 0;
      if (installed) {
        saveSessionTokens(proof);
        const newIdentity = getStoredSessionIdentity();
        if (newIdentity) sessionStorage.setItem(`familykit_idle:${newIdentity}`, String(lastActivity.current));
      }
      dialog.current?.close();
      setUsePin(false);
      setLocked(false);
    } catch (failure) {
      if (!sessionMatches()) return;
      onFailure(failure);
    } finally {
      setDigits(emptyPin());
      setChecking(false);
    }
  }

  async function unlock(event) {
    event.preventDefault();
    if (checking || !canVerify || !/^\d{4}$/.test(pin)) return;
    await verifyAndUnlock(() => loginWithFamilyKitPin(email, pin), (failure) => {
      if (failure.message === "Incorrect email address or FamilyKit PIN.") {
        failures.current += 1;
        sessionStorage.setItem(`${storageKey}:failures`, String(failures.current));
        setError("That PIN didn’t match. Try again.");
      } else {
        setError("FamilyKit couldn’t verify your PIN. Please try again.");
      }
    });
  }

  async function unlockWithFingerprint() {
    if (checking || !fingerprintAvailable) return;
    await verifyAndUnlock(() => biometric.login(), (failure) => setError(
      failure.message === "Authentication session changed."
        ? "FamilyKit couldn’t verify your fingerprint. Please try again."
        : biometricErrorMessage(failure)));
  }

  if (!locked) return null;

  return (
    <dialog
      ref={dialog}
      className="fk-inactivity-lock"
      aria-labelledby="fk-lock-title"
      aria-describedby="fk-lock-description"
      onCancel={(event) => event.preventDefault()}
    >
      <form onSubmit={unlock}>
        {/* The FamilyKit brand, as on the app's PIN unlock screen. */}
        <div className="fk-inactivity-lock-brand"><img src={familyKitLogo} alt="" />Family<span>Kit</span></div>
        <h1 id="fk-lock-title">FamilyKit is locked</h1>
        <p id="fk-lock-description">
          {fingerprintView ? "Unlock FamilyKit using"
            : canVerify ? "Enter your 4-digit PIN to continue."
            : failures.current >= MAX_ATTEMPTS ? "Too many attempts. Sign in again to continue."
            : "Sign in again to continue."}
        </p>
        {fingerprintView && (
          <>
            <button type="button" className="fk-inactivity-lock-fingerprint" onClick={unlockWithFingerprint}
              disabled={checking || !fingerprintAvailable}>
              <Fingerprint size={44} strokeWidth={1.6} aria-hidden="true" />
              <span>{checking ? "Checking fingerprint…" : "Use fingerprint"}</span>
            </button>
            {error && <p role="alert">{error}</p>}
            <div className="fk-inactivity-lock-or" aria-hidden="true"><span>OR</span></div>
            <button type="button" className="fk-inactivity-lock-use-pin" disabled={checking}
              onClick={() => { setError(""); setUsePin(true); }}>Use PIN instead</button>
          </>
        )}
        {canVerify && !fingerprintView && (
          <>
            <span id="fk-unlock-pin-label">FamilyKit PIN</span>
            <UnlockPinBoxes id="fk-unlock-pin-label" digits={digits} onChange={setDigits} disabled={checking} />
            {error && <p role="alert">{error}</p>}
            <button type="submit" disabled={checking || pin.length !== 4}>
              {checking ? "Checking PIN…" : "Unlock"}
            </button>
            {fingerprintEmail && fingerprintAvailable && (
              <button type="button" className="fk-inactivity-lock-link" disabled={checking}
                onClick={() => { setError(""); setDigits(emptyPin()); setUsePin(false); }}>
                <Fingerprint size={18} aria-hidden="true" /> Use fingerprint
              </button>
            )}
          </>
        )}
        {!canVerify && <button type="button" onClick={signInAgain}>Sign in again</button>}
      </form>
    </dialog>
  );
}
