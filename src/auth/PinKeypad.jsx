import { Delete, Fingerprint } from "lucide-react";

// onFingerprint: shows a fingerprint key in the empty cell left of 0 (fingerprint login switched on).
export default function PinKeypad({ digits, onChange, disabled, onFingerprint }) {
  function pressKey(key) {
    if (disabled) return;
    const removing = key === "Backspace";
    const index = removing ? digits.findLastIndex(Boolean) : digits.indexOf("");
    if (index < 0) return;
    const next = [...digits];
    next[index] = removing ? "" : key;
    onChange(next);
  }

  return <div className="fk-pwa-lock-keypad" role="group" aria-label="Numeric keypad" onKeyDown={(event) => {
    if (event.altKey || event.ctrlKey || event.metaKey || !/^(?:[0-9]|Backspace)$/.test(event.key)) return;
    event.preventDefault();
    pressKey(event.key);
  }}>
    {["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"].map((digit) =>
      <button key={digit} type="button" disabled={disabled} onClick={() => pressKey(digit)}>{digit}</button>)}
    <button type="button" aria-label="Delete last digit" disabled={disabled || !digits.some(Boolean)} onClick={() => pressKey("Backspace")}>
      <Delete size={21} aria-hidden="true" />
    </button>
    {onFingerprint && <button type="button" className="fk-pwa-lock-keypad-fingerprint" aria-label="Use fingerprint"
      disabled={disabled} onClick={onFingerprint}>
      <Fingerprint size={24} aria-hidden="true" />
    </button>}
  </div>;
}
