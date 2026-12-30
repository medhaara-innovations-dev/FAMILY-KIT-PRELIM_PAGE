import { useEffect, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { scannerRequest } from "../api/documentScannerApi.js";
import { dependentProfileAction } from "../api/familyConnectionsApi.js";
import { formatRevealed } from "./identityRows.mjs";

// A revealed number hides itself again after this long, and when the app goes to the background, so it is not left
// showing on an unattended phone.
export const REVEAL_SECONDS = 30;

/**
 * The eye button's full number for one document. row: { id, item, reveal, fullNumber }, where reveal is "saved" (the
 * saved details carry the full number), "shared" (the sharing service checks the document is still shared), "aadhaar"
 * (asks for the PIN first) or the owner's review action ("revealPan", "revealBankAccount"…); type: the identity type.
 */
export function useNumberReveal(row, type) {
  const [number, setNumber] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!number) return undefined;
    const timer = setTimeout(() => setNumber(""), REVEAL_SECONDS * 1000);
    const onVisibility = () => { if (document.visibilityState === "hidden") setNumber(""); };
    document.addEventListener("visibilitychange", onVisibility);
    return () => { clearTimeout(timer); document.removeEventListener("visibilitychange", onVisibility); };
  }, [number]);
  async function toggle() {
    if (number) { setNumber(""); return; }
    if (row.reveal === "saved") { setNumber(row.fullNumber); return; }
    setBusy(true);
    setError("");
    try {
      const path = `/${encodeURIComponent(row.id)}`;
      // Aadhaar asks for the PIN first; the other numbers come from the owner's saved review. A shared document asks
      // the sharing service (Aadhaar there asks for the viewer's own PIN).
      const result = row.reveal === "shared"
        ? await dependentProfileAction("document", { ...row.item.sharedSource, action: "revealNumber" })
        : row.reveal === "aadhaar" ? await scannerRequest(`${path}/aadhaar/reveal`, { method: "POST" })
        : await scannerRequest(`${path}/review`, { data: { action: row.reveal } });
      if (typeof result?.number !== "string" || !result.number || /[*•]/.test(result.number)) throw new Error("The full number is unavailable.");
      setNumber(formatRevealed(type, result.number));
    } catch (failure) {
      if (failure.name !== "AbortError") setError(failure.message || "The full number is unavailable.");
    } finally { setBusy(false); }
  }
  return { number, busy, error, toggle };
}

/** The show / hide button; label: what the number is ("PAN number", "account number"). */
export function EyeButton({ shown, busy, label, onClick }) {
  return <button type="button" className="fk-idt-eye" disabled={busy} aria-label={shown ? `Hide ${label}` : `Show ${label}`} onClick={onClick}>
    {shown ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}</button>;
}
