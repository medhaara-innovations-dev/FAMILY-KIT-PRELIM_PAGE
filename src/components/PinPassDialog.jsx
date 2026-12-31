import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Fingerprint, ShieldCheck, X } from "lucide-react";
import { authenticatedFetch, getAccessTokenSubject, getStoredSessionSubject } from "../auth/sessionManager.js";
import { biometricErrorMessage, getBiometricDevice } from "../auth/biometricLogin.js";
import useBiometricLogin from "../auth/useBiometricLogin.js";
import { PIN_REQUIRED_EVENT, setPinPass } from "../auth/pinPass.js";
import UnlockPinBoxes, { emptyPin } from "../auth/UnlockPinBoxes.jsx";
import "./DocumentUploadDialog.css";
import { RETURN_BACK } from "./documentReturn.js";

const STEP_UP_URL = "https://ephbw57m20.execute-api.ap-south-1.amazonaws.com/pin/step-up";
const PAUSED_MESSAGE = "Too many wrong attempts. PIN entry is paused for 15 minutes.";
// When PIN entry is paused (milliseconds), in memory only; the PIN service enforces it.
let pausedUntil = 0;
const pausedNow = () => pausedUntil > Date.now();
const pausedText = (until) => `${PAUSED_MESSAGE} Try again after ${new Date(until).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}.`;

/**
 * Asks for the FamilyKit PIN before a Protected original (bank, saving scheme
 * or identity document) opens. Mounted once at the app root. The PIN is typed into
 * four digit boxes, the same as the lock screen; a wrong PIN clears them. The PIN service
 * pauses PIN entry for 15 minutes after 5 wrong PINs (PIN_LOCKED with lockedUntil); the
 * boxes stay disabled until then, also when the dialog is opened again. Forgot PIN?
 * cancels the document and opens the Forgot PIN page, like Change PIN does.
 *
 * When fingerprint login is on for the signed-in account on this device, the dialog opens
 * fingerprint first (Use fingerprint, OR, Use PIN instead). Fingerprint signs in again with the
 * device passkey and sends that fresh token to the same step-up route ({"method": "fingerprint"});
 * the PIN service only accepts a FamilyKit sign-in from the last two minutes.
 */
export default function PinPassDialog() {
  const navigate = useNavigate();
  const dialog = useRef(null);
  const finish = useRef(null);
  const [digits, setDigits] = useState(emptyPin);
  // A new key remounts the boxes, which focuses the first one (on opening and after a wrong PIN).
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [paused, setPaused] = useState(false);
  const [open, setOpen] = useState(false);
  // Fingerprint first: the email of this device's fingerprint account when it is the signed-in one.
  const [fingerprintEmail, setFingerprintEmail] = useState("");
  const [usePin, setUsePin] = useState(false);
  const biometric = useBiometricLogin(fingerprintEmail, { prefetch: false });
  const fingerprintView = Boolean(fingerprintEmail) && !usePin && (!biometric.checked || biometric.available);
  const pin = digits.join("");

  // Fetch the Cognito challenge when the dialog opens, so the tap opens the fingerprint prompt at once.
  const { available: fingerprintAvailable, prepare: prepareFingerprint } = biometric;
  useEffect(() => {
    if (open && fingerprintAvailable) prepareFingerprint();
  }, [open, fingerprintAvailable, prepareFingerprint]);

  // Enable the boxes again when the pause ends.
  useEffect(() => {
    if (!paused) return undefined;
    const timer = window.setTimeout(() => { setPaused(false); setError(""); setAttempt(value => value + 1); },
      Math.max(0, pausedUntil - Date.now()));
    return () => window.clearTimeout(timer);
  }, [paused]);

  useEffect(() => {
    window.__familykitPinDialogMounted = true;
    const open = event => {
      finish.current = event.detail.finish;
      const device = getBiometricDevice();
      setFingerprintEmail(device && device.subject === getStoredSessionSubject() ? device.email : "");
      setUsePin(false);
      setOpen(true);
      setDigits(emptyPin());
      setPaused(pausedNow()); setError(pausedNow() ? pausedText(pausedUntil) : "");
      if (!dialog.current.open) dialog.current.showModal();
      setAttempt(value => value + 1);
    };
    window.addEventListener(PIN_REQUIRED_EVENT, open);
    return () => { window.removeEventListener(PIN_REQUIRED_EVENT, open); window.__familykitPinDialogMounted = false; };
  }, []);

  function close(ok) {
    if (dialog.current?.open) dialog.current.close();
    setOpen(false);
    setDigits(emptyPin());
    const done = finish.current;
    finish.current = null;
    done?.(ok);
  }

  async function submit(event) {
    event.preventDefault();
    if (!/^\d{4}$/.test(pin)) return setError("Enter your 4-digit FamilyKit PIN.");
    setBusy(true); setError("");
    try {
      const response = await authenticatedFetch(STEP_UP_URL, {
        method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pin }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setDigits(emptyPin()); setAttempt(value => value + 1);
        if (data.code === "PIN_LOCKED" && Number(data.lockedUntil) * 1000 > Date.now()) {
          pausedUntil = Number(data.lockedUntil) * 1000;
          setPaused(true);
          setError(pausedText(pausedUntil));
        } else if (response.status === 403) setError("Incorrect PIN.");
        else setError("Could not check your PIN. Please try again.");
        return;
      }
      pausedUntil = 0;
      setPinPass(data);
      close(true);
    } catch {
      setError("Could not check your PIN. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function confirmWithFingerprint() {
    if (busy) return;
    setBusy(true); setError("");
    try {
      const tokens = await biometric.login();
      if (getAccessTokenSubject(tokens.accessToken) !== getStoredSessionSubject()) {
        setError("Sign in again to confirm your account.");
        return;
      }
      // The fresh token is used for this one check only, then dropped.
      const response = await fetch(STEP_UP_URL, {
        method: "POST", cache: "no-store",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokens.accessToken}` },
        body: JSON.stringify({ method: "fingerprint" }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError("Fingerprint couldn’t be confirmed. Try again or use your PIN.");
        return;
      }
      setPinPass(data);
      close(true);
    } catch (failure) {
      setError(biometricErrorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  function showPin() {
    setUsePin(true);
    setError(pausedNow() ? pausedText(pausedUntil) : "");
    setAttempt(value => value + 1);
  }

  function showFingerprint() {
    setUsePin(false);
    setDigits(emptyPin());
    setError("");
  }

  const forgotPin = <button type="button" className="fk-pin-pass-forgot" disabled={busy}
    onClick={() => { close(false); navigate("/forgot-pin", { state: { fromProfileSettings: true, [RETURN_BACK]: true } }); }}>Forgot PIN?</button>;

  return <dialog ref={dialog} className="fk-document-dialog" aria-labelledby="fk-pin-pass-title"
    onCancel={event => { event.preventDefault(); close(false); }}>
    <button type="button" className="fk-document-close" aria-label="Close" onClick={() => close(false)}><X size={20} aria-hidden="true" /></button>
    <h2 id="fk-pin-pass-title"><ShieldCheck size={20} aria-hidden="true" /> {fingerprintView ? "Confirm it’s you" : "Enter your FamilyKit PIN"}</h2>
    {fingerprintView ? <div className="fk-pin-pass-choice">
      <button type="button" className="fk-pin-pass-fingerprint" onClick={confirmWithFingerprint}
        disabled={busy || !biometric.available}>
        <Fingerprint size={40} strokeWidth={1.6} aria-hidden="true" />
        <span>{busy ? "Checking…" : "Use fingerprint"}</span>
      </button>
      {error && <p role="alert">{error}</p>}
      <div className="fk-pin-pass-or" aria-hidden="true"><span>OR</span></div>
      <button type="button" className="fk-pin-pass-use-pin" disabled={busy} onClick={showPin}>Use PIN instead</button>
      {forgotPin}
    </div> :
    <form onSubmit={submit}>
      <div className="fk-pin-pass-boxes">
        <UnlockPinBoxes key={attempt} id="fk-pin-pass-title" digits={digits} disabled={busy || paused} label="FamilyKit PIN"
          onChange={next => { setDigits(next); setError(""); }} />
      </div>
      {error && <p role="alert">{error}</p>}
      <button className="fk-document-primary" disabled={busy || paused || pin.length !== 4}>{busy ? "Checking…" : "Open document"}</button>
      {fingerprintEmail && biometric.available ? <div className="fk-pin-pass-links">
        <button type="button" className="fk-pin-pass-forgot" disabled={busy} onClick={showFingerprint}>
          <Fingerprint size={16} aria-hidden="true" /> Use fingerprint
        </button>
        {forgotPin}
      </div> : forgotPin}
    </form>}
  </dialog>;
}
