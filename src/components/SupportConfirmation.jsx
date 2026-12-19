import { useEffect, useId, useRef, useState } from "react";
import { CircleCheck } from "lucide-react";

export default function SupportConfirmation({ open, title, message, onClose }) {
  const dialog = useRef(null);
  const titleId = useId();
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    if (open && !dialog.current.open) dialog.current.showModal();
  }, [open]);

  useEffect(() => {
    if (!closing) return;
    const timer = window.setTimeout(() => dialog.current?.close(), 200);
    return () => window.clearTimeout(timer);
  }, [closing]);

  function dismiss() {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) dialog.current?.close();
    else setClosing(true);
  }

  return <dialog ref={dialog} className="fk-feedback-confirmation" aria-labelledby={titleId}
    data-closing={closing} onCancel={(event) => { event.preventDefault(); dismiss(); }}
    onClose={() => { setClosing(false); onClose(); }}>
    <div>
      <span className="fk-feedback-confirmation-icon"><CircleCheck size={30} aria-hidden="true" /></span>
      <h2 id={titleId}>{title}</h2>
      {message && <p>{message}</p>}
      <button type="button" className="fk-feedback-send" autoFocus onClick={dismiss}>OK</button>
    </div>
  </dialog>;
}
