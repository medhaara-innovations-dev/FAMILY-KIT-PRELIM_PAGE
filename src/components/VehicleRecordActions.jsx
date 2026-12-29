import { useEffect, useRef, useState } from "react";
import { Download, Lock, Share2, Trash2, UserRound, X } from "lucide-react";
import { deleteScan, downloadScan } from "../api/documentScannerApi.js";
import { deleteDocument, DOCUMENT_SAVED, downloadDocument } from "../api/documentsApi.js";
import { originalShareFile } from "./originalShareFile.mjs";
import "./VehicleRecordCard.css";
import { downloadOriginals } from "./downloadOriginals.mjs";

export default function VehicleRecordActions({ item: initialItem, records, onClose, onRemoved, onManage, onProfile,
  documentLabel = records ? "Health record" : "Vehicle registration" }) {
  const dialog = useRef(null);
  const [selectedId, setSelectedId] = useState("");
  const item = initialItem || records?.find(({ documentId }) => documentId === selectedId);
  const originalUrl = item?.scanStatus ? downloadScan : downloadDocument;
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
    if (!nativeShare || !item || onProfile) return;
    const request = new AbortController();
    async function prepare() {
      const response = await fetch(await originalUrl(item.documentId), { signal: request.signal, cache: "no-store" });
      if (!response.ok) throw new Error("Could not load the original.");
      const blob = await response.blob();
      if (request.signal.aborted) return;
      setOriginal({ documentId: item.documentId, file: originalShareFile(blob, item, documentLabel) });
    }
    prepare().catch(() => { if (!request.signal.aborted) setShareLoadFailed(true); });
    return () => request.abort();
  }, [item, nativeShare, records, onProfile, originalUrl, documentLabel]);

  const shareFile = original?.documentId === item?.documentId ? original?.file : null;

  async function share() {
    setMessage("");
    if (!nativeShare || (shareFile && !navigator.canShare({ files: [shareFile] }))) {
      setMessage("Download the file to attach it in WhatsApp, Mail, or another app.");
      return;
    }
    if (!shareFile) {
      setWaitingToShare(true);
      return;
    }
    setWaitingToShare(false);
    try {
      await navigator.share({ files: [shareFile] });
      dialog.current?.close();
    } catch (error) {
      if (error.name !== "AbortError") setMessage("Could not share the file. You can download it instead.");
    }
  }

  async function run(action) {
    if (busy || !item) return;
    if (action === "remove" && !window.confirm(`Permanently remove "${item.fileName || item.title || "this document"}"?`)) return;
    setBusy(true);
    setMessage("");
    try {
      if (action === "download") {
        await downloadOriginals([original?.documentId === item.documentId ? { key: `vehicle:${item.documentId}`, name: documentLabel, file: original.file }
          : { key: `vehicle:${item.documentId}`, name: documentLabel, fileName: item.fileName, mime: item.mime || item.contentType, url: () => originalUrl(item.documentId) }]);
        dialog.current?.close();
      } else {
        await (item.scanStatus ? deleteScan : deleteDocument)(item.documentId);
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
    : shareFile ? "File ready. Tap Share to choose an app." : "Preparing the file…");
  const manage = item && onManage?.(item);

  return <dialog ref={dialog} className="fk-document-dialog fk-vehicle-actions" aria-labelledby="fk-vehicle-actions-title"
    onClose={onClose}>
    <h2 id="fk-vehicle-actions-title">More Actions</h2>
    <button type="button" className="fk-document-close" aria-label="Close actions" onClick={() => dialog.current.close()}><X size={17} /></button>
    {records && <label>{documentLabel}<select value={selectedId} disabled={busy} onChange={(event) => {
      setSelectedId(event.target.value);
      setShareLoadFailed(false);
      setWaitingToShare(false);
      setMessage("");
    }}><option value="">Choose a record</option>{records.map((record) => <option key={record.documentId} value={record.documentId}>
      {record.fileName || record.title || record.subcategory}
    </option>)}</select></label>}
    {onProfile ? <button type="button" onClick={() => { dialog.current?.close(); onProfile(); }}><UserRound size={16} /> View Profile</button>
      : <><button type="button" onClick={() => run("download")} disabled={busy || !item}><Download size={16} /> Download</button>
        <button type="button" className="fk-vehicle-actions-share" onClick={share} disabled={busy || !item}><Share2 size={16} /> Share</button></>}
    <button type="button" disabled={!manage || busy} onClick={manage ? () => { dialog.current?.close(); manage(); } : undefined}><Lock size={16} /> Manage access</button>
    <button type="button" className="fk-vehicle-actions-remove" onClick={() => run("remove")} disabled={busy || !item}><Trash2 size={16} /> Remove</button>
    {(message || shareStatus) && <p role="status">{message || shareStatus}</p>}
  </dialog>;
}
