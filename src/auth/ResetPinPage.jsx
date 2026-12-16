import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Check, ChevronLeft, Eye, EyeOff } from "lucide-react";
import { getFamilyKitProfile, updateSignedInPin } from "./authService.js";
import { getStoredSessionSubject, getValidAccessToken, getVerifiedAccountContacts } from "./sessionManager.js";
import PinKeypad from "./PinKeypad.jsx";
import UnlockPinBoxes, { emptyPin } from "./UnlockPinBoxes.jsx";
import "../InstalledAppLaunch.css";

const demoVerification = import.meta.env.DEV || import.meta.env.MODE === "test";
const screens = {
  current: ["Enter your PIN", "Enter your current four-digit PIN.", "Your PIN", "Confirm"],
  otp: ["Verification", "", "Enter code", "Verify"],
  new: ["Create new PIN", "Enter a new four-digit PIN.", "Your PIN", "Continue"],
  confirm: ["Confirm your PIN", "Enter your new PIN again.", "Your PIN", "Update PIN"],
};

export default function ResetPinPage() {
  const navigate = useNavigate();
  const [step, setStep] = useState("current");
  const [digits, setDigits] = useState(emptyPin);
  const [visible, setVisible] = useState(false);
  const [currentPin, setCurrentPin] = useState("");
  const [newPin, setNewPin] = useState("");
  const [mobile, setMobile] = useState(() => getVerifiedAccountContacts().mobile || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef(false);
  const signedIn = Boolean(getStoredSessionSubject());

  useEffect(() => {
    if (!demoVerification || !signedIn || mobile) return;
    let active = true;
    getValidAccessToken().then(getFamilyKitProfile).then((profile) => {
      if (active && profile.mobile) setMobile(profile.mobile);
    }).catch(() => {});
    return () => { active = false; };
  }, [signedIn, mobile]);

  useEffect(() => {
    if (step !== "verified" && step !== "done") return;
    const timer = window.setTimeout(() => {
      if (step === "verified") setStep("new");
      else navigate("/my-profile", { replace: true });
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [navigate, step]);

  function show(next) {
    setDigits(emptyPin());
    setVisible(false);
    setError("");
    setStep(next);
  }

  function changeDigits(next) {
    setDigits(next);
    setError("");
  }

  async function submit(event) {
    event.preventDefault();
    const value = digits.join("");
    if (pending.current || !signedIn || !/^[0-9]{4}$/.test(value)) return;

    if (step === "otp") {
      if (!demoVerification || value !== "7721") {
        setError("That code is incorrect. Try again.");
        return;
      }
      show("verified");
      return;
    }
    if (step === "new") {
      if (value === currentPin) {
        setError("Choose a PIN different from your current PIN.");
        return;
      }
      setNewPin(value);
      show("confirm");
      return;
    }
    if (step === "confirm" && value !== newPin) {
      setError("The new PINs do not match. Try again.");
      return;
    }

    pending.current = true;
    setBusy(true);
    setError("");
    try {
      if (step === "current") {
        await updateSignedInPin({ action: "verifyCurrentPin", currentPin: value });
        setCurrentPin(value);
        show(demoVerification ? "otp" : "continue");
      } else if (step === "confirm") {
        await updateSignedInPin({ action: "changePin", currentPin, newPin, confirmPin: value });
        setCurrentPin("");
        setNewPin("");
        show("done");
      }
    } catch (failure) {
      setError(failure.message);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  const success = step === "verified" || step === "done";
  const screen = screens[step];

  return <main className={`fk-pwa-launch fk-pwa-lock${success ? " fk-reset-pin-success" : ""}`}>
    {success ? <section className="fk-pwa-access fk-reset-pin-result" role="status">
      <div className="fk-reset-pin-success-center">
        <div className="fk-reset-pin-check-art" aria-hidden="true">
          <i /><i /><i /><i />
          <span className="fk-reset-pin-check"><Check size={39} strokeWidth={2.5} /></span>
        </div>
        <h1>{step === "done" ? "PIN updated" : "Verification Successful"}</h1>
      </div>
    </section> : <section className="fk-pwa-access fk-reset-pin">
      <button type="button" className="fk-reset-pin-back" aria-label={step === "confirm" ? "Back to Create new PIN" : "Back to Profile & Settings"}
        disabled={busy} onClick={() => step === "confirm" ? show("new") : navigate("/my-profile")}>
        <ChevronLeft size={20} aria-hidden="true" />
      </button>
      <h1 id="fk-reset-pin-heading">{signedIn && screen ? screen[0] : "Reset PIN"}</h1>
      {!signedIn ? <button type="button" className="fk-pwa-primary" onClick={() => navigate("/login")}>Sign in</button>
        : step === "continue" ? <>
          <p>Phone OTP verification is currently unavailable.</p>
          <button type="button" className="fk-pwa-primary" onClick={() => show("verified")}>Continue</button>
        </> : <>
          <p className="fk-pwa-lock-description">{step === "otp"
            ? (mobile ? `Demo verification for ${mobile}. No SMS was sent.` : "Demo verification. No mobile number is saved.")
            : screen[1]}</p>
          <form className="fk-pwa-lock-form fk-reset-pin-form" onSubmit={submit}>
            <div className="fk-reset-pin-entry">
              <span id="fk-reset-pin-entry-label">{screen[2]}</span>
              {step !== "otp" && <button type="button" className="fk-reset-pin-text" aria-pressed={visible}
                onClick={() => setVisible(!visible)}>
                {visible ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
                {visible ? "Hide PIN" : "Show PIN"}
              </button>}
            </div>
            <UnlockPinBoxes key={step} id="fk-reset-pin-entry-label" digits={digits} inputMode="none"
              visible={visible || step === "otp"} label={step === "otp" ? "Code" : "PIN"} onChange={changeDigits} disabled={busy} />
            {step === "current" && <button type="button" className="fk-reset-pin-text fk-reset-pin-forgot"
              disabled={busy} onClick={() => navigate("/forgot-pin")}>Forgot PIN?</button>}
            {step === "new" && <p className="fk-reset-pin-hint">Choose a PIN that’s hard to guess.</p>}
            {error && <p role="alert">{error}</p>}
            <button type="submit" className="fk-pwa-primary" disabled={busy || !digits.every(Boolean)}>
              {busy ? "Please wait…" : screen[3]}
            </button>
            <PinKeypad digits={digits} onChange={changeDigits} disabled={busy} />
          </form>
        </>}
    </section>}
  </main>;
}
