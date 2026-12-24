import { useEffect, useRef, useState } from "react";
import { ShieldCheck, X } from "lucide-react";
import { authenticatedFetch } from "../auth/sessionManager.js";
import { PIN_REQUIRED_EVENT, setPinPass } from "../auth/pinPass.js";
import "./DocumentUploadDialog.css";

const STEP_UP_URL = "https://ephbw57m20.execute-api.ap-south-1.amazonaws.com/pin/step-up";

/**
 * Asks for the FamilyKit PIN before a Protected original (bank, saving scheme
 * or identity document) opens. Mounted once at the app root.
 */
export default function PinPassDialog() {
  const dialog = useRef(null);
  const finish = useRef(null);
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    window.__familykitPinDialogMounted = true;
    const open = event => {
      finish.current = event.detail.finish;
      setPin(""); setError("");
      if (!dialog.current.open) dialog.current.showModal();
    };
    window.addEventListener(PIN_REQUIRED_EVENT, open);
    return () => { window.removeEventListener(PIN_REQUIRED_EVENT, open); window.__familykitPinDialogMounted = false; };
  }, []);

  function close(ok) {
    if (dialog.current?.open) dialog.current.close();
    setPin("");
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
      if (!response.ok) { setPin(""); setError(data.message || "Incorrect FamilyKit PIN."); return; }
      setPinPass(data);
      close(true);
    } catch {
      setError("Could not check your PIN. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return <dialog ref={dialog} className="fk-document-dialog" aria-labelledby="fk-pin-pass-title"
    onCancel={event => { event.preventDefault(); close(false); }}>
    <button type="button" className="fk-document-close" aria-label="Close" onClick={() => close(false)}><X size={20} aria-hidden="true" /></button>
    <h2 id="fk-pin-pass-title"><ShieldCheck size={20} aria-hidden="true" /> Enter your FamilyKit PIN</h2>
    <p>This is a protected document. Enter your PIN to open it. You won’t be asked again for 5 minutes.</p>
    <form onSubmit={submit}>
      <input type="password" inputMode="numeric" autoComplete="off" maxLength={4} aria-label="FamilyKit PIN" autoFocus
        value={pin} onChange={event => setPin(event.target.value.replace(/\D/g, "").slice(0, 4))}
        style={{ padding: 10, border: "1px solid #e0d3fa", borderRadius: 10, font: "600 20px/1.2 Poppins, sans-serif", letterSpacing: ".5em", textAlign: "center" }} />
      {error && <p role="alert">{error}</p>}
      <button className="fk-document-primary" disabled={busy || pin.length !== 4}>{busy ? "Checking…" : "Open document"}</button>
    </form>
  </dialog>;
}
