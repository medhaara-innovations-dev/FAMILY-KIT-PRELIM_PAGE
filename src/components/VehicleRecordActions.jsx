import { useEffect, useRef, useState } from "react";
import { Download, Lock, Share2, Trash2, X } from "lucide-react";
import { deleteScan, downloadScan } from "../api/documentScannerApi.js";
import { DOCUMENT_SAVED } from "../api/documentsApi.js";
import { originalShareFile } from "./originalShareFile.mjs";
import "./VehicleRecordCard.css";

export default function VehicleRecordActions({ item, onClose, onRemoved }) {
  const dialog = useRef(null);
  const [original, setOriginal] = useState(null);
  const [shareLoadFailed, setShareLoadFailed] = useState(false);
  const [waitingToShare, setWaitingToShare] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const nativeShare = typeof navigator.share === "function" && typeof navigator.canShare === "function";

  useEffect(() => {
    if (!dialog.current.open) dialog.current.showModal();
  }, []);

  useEffect(() => {
    if (!nativeShare) return;
    const request = new AbortController();
    async function prepare() {
      const response = await fetch(await downloadScan(item.documentId), { signal: request.signal, cache: "no-store" });
      if (!response.ok) throw new Error("Could not load the original.");
      const blob = await response.blob();
      if (request.signal.aborted) return;
      setOriginal(originalShareFile(blob, item, "Vehicle registration"));
    }
    prepare().catch(() => { if (!request.signal.aborted) setShareLoadFailed(true); });
    return () => request.abort();
  }, [item, nativeShare]);

  async function share() {
    setMessage("");
    if (!nativeShare || (original && !navigator.canShare({ files: [original] }))) {
      setMessage("Download the file to attach it in WhatsApp, Mail, or another app.");
      return;
    }
    if (!original) {
      setWaitingToShare(true);
      return;
    }
    setWaitingToShare(false);
    try {
      await navigator.share({ files: [original] });
      dialog.current?.close();
    } catch (error) {
      if (error.name !== "AbortError") setMessage("Could not share the file. You can download it instead.");
    }
  }

  async function run(action) {
    if (busy) return;
    if (action === "remove" && !window.confirm(`Permanently remove "${item.fileName || "this vehicle document"}"?`)) return;
    setBusy(true);
    setMessage("");
    try {
      if (action === "download") {
        window.location.assign(await downloadScan(item.documentId));
        dialog.current?.close();
      } else {
        await deleteScan(item.documentId);
        dialog.current?.close();
        window.dispatchEvent(new Event(DOCUMENT_SAVED));
        onRemoved(item.documentId);
      }
    } catch (error) {
      setMessage(error.message || "Unable to complete this action.");
    } finally {
      setBusy(false);
    }
  }

  const shareStatus = waitingToShare && (shareLoadFailed ? "Could not prepare the file. You can download it instead."
    : original ? "File ready. Tap Share to choose an app." : "Preparing the file…");

  return <dialog ref={dialog} className="fk-document-dialog fk-vehicle-actions" aria-labelledby="fk-vehicle-actions-title"
    onClose={onClose}>
    <h2 id="fk-vehicle-actions-title">More Actions</h2>
    <button type="button" className="fk-document-close" aria-label="Close actions" onClick={() => dialog.current.close()}><X size={17} /></button>
    <button type="button" className="fk-vehicle-actions-share" onClick={share} disabled={busy}><Share2 size={16} /> Share</button>
    <button type="button" onClick={() => run("download")} disabled={busy}><Download size={16} /> Download</button>
    <button type="button" disabled><Lock size={16} /> Manage access</button>
    <button type="button" className="fk-vehicle-actions-remove" onClick={() => run("remove")} disabled={busy}><Trash2 size={16} /> Remove</button>
    {(message || shareStatus) && <p role="status">{message || shareStatus}</p>}
  </dialog>;
}
