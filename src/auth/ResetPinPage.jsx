import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronLeft, CircleCheck } from "lucide-react";
import { updateSignedInPin } from "./authService.js";
import { getStoredSessionSubject } from "./sessionManager.js";
import "../InstalledAppLaunch.css";

export default function ResetPinPage() {
  const navigate = useNavigate();
  const [step, setStep] = useState("current");
  const [currentPin, setCurrentPin] = useState("");
  const [newPin, setNewPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const signedIn = Boolean(getStoredSessionSubject());

  async function submit(event) {
    event.preventDefault();
    if (busy || !signedIn) return;
    setError("");
    if (step === "new" && (newPin !== confirmPin || newPin === currentPin)) {
      setError(newPin !== confirmPin ? "The new PINs do not match." : "Choose a PIN different from your current PIN.");
      return;
    }
    setBusy(true);
    try {
      if (step === "current") {
        await updateSignedInPin({ action: "verifyCurrentPin", currentPin });
        setStep("continue");
      } else {
        await updateSignedInPin({ action: "changePin", currentPin, newPin, confirmPin });
        setCurrentPin("");
        setNewPin("");
        setConfirmPin("");
        setStep("done");
      }
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  function pinField(label, value, onChange) {
    return <label>{label}
      <input type="password" inputMode="numeric" autoComplete="off" pattern="[0-9]{4}" maxLength={4}
        disabled={busy} required value={value} onChange={(event) => onChange(event.target.value.replace(/[^0-9]/g, ""))} />
    </label>;
  }

  return <main className={`fk-pwa-launch fk-pwa-lock${step === "done" ? " fk-reset-pin-success" : ""}`}>
    <section className="fk-pwa-access fk-reset-pin">
      <button type="button" className="fk-pwa-secondary" disabled={busy} onClick={() => navigate("/my-profile")}>
        <ChevronLeft size={18} aria-hidden="true" /> Profile &amp; Settings
      </button>
      <h1>{step === "done" ? "PIN updated" : "Reset PIN"}</h1>
      {!signedIn ? <button type="button" className="fk-pwa-primary" onClick={() => navigate("/login")}>Sign in</button>
        : step === "done" ? <>
          <CircleCheck size={48} aria-hidden="true" />
          <p role="status">Use your new PIN the next time you sign in.</p>
          <button type="button" className="fk-pwa-primary" onClick={() => navigate("/my-profile", { replace: true })}>Done</button>
        </> : step === "continue" ? <>
          <p>Phone OTP verification is currently unavailable.</p>
          <button type="button" className="fk-pwa-primary" onClick={() => setStep("new")}>Continue</button>
        </> : <form className="fk-pwa-pin-form" onSubmit={submit}>
          {step === "current" ? pinField("Current PIN", currentPin, setCurrentPin) : <>
            <p role="status"><CircleCheck size={18} aria-hidden="true" /> Current PIN verified</p>
            {pinField("New PIN", newPin, setNewPin)}
            {pinField("Confirm new PIN", confirmPin, setConfirmPin)}
          </>}
          {error && <p role="alert">{error}</p>}
          <button type="submit" className="fk-pwa-primary" disabled={busy}>
            {busy ? "Please wait…" : step === "current" ? "Verify current PIN" : "Update PIN"}
          </button>
        </form>}
    </section>
  </main>;
}
