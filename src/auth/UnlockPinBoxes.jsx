import { useRef } from "react";
import "./LoginPage.css";

export const emptyPin = () => ["", "", "", ""];

export default function UnlockPinBoxes({ id, digits, onChange, disabled, inputMode = "numeric", visible = false, label = "PIN" }) {
  const inputs = useRef([]);
  function enter(index, value) {
    const incoming = value.replace(/[^0-9]/g, "").slice(0, 4 - index);
    const next = [...digits];
    if (!incoming) next[index] = "";
    else incoming.split("").forEach((digit, offset) => { next[index + offset] = digit; });
    onChange(next);
    if (incoming) inputs.current[Math.min(index + incoming.length, 3)]?.focus();
  }

  return <div className="login-pin-boxes fk-unlock-pin-boxes" role="group" aria-labelledby={id}>
    {digits.map((digit, index) => <input key={index} ref={(input) => { inputs.current[index] = input; }}
      className="login-pin-box" aria-label={`${label} digit ${index + 1} of 4`}
      type={visible ? "text" : "password"} inputMode={inputMode} autoComplete="off" disabled={disabled}
      value={digit} autoFocus={index === 0} onFocus={(event) => event.target.select()}
      onChange={(event) => enter(index, event.target.value)}
      onPaste={(event) => { event.preventDefault(); enter(index, event.clipboardData.getData("text")); }}
      onKeyDown={(event) => {
        if (event.key === "Backspace" && !digit && index > 0) {
          event.preventDefault();
          enter(index - 1, "");
          inputs.current[index - 1]?.focus();
        }
      }} />)}
  </div>;
}
