import { useEffect, useRef, useState } from "react";
import { Download, Lock, Pencil, RefreshCw, Share2, Trash2, UserRound, X } from "lucide-react";
import { deleteScan, downloadScan, scannerRequest } from "../api/documentScannerApi.js";
import { DOCUMENT_SAVED } from "../api/documentsApi.js";
import ScanDetails from "./ScanDetails.jsx";

export default function SavedDocumentPreview({ item, title, profileLabel, onDeleted, actionsOpen,
  onActionsClose, onProfile, onReplace, onManage }) {
  const [pages, setPages] = useState(null);
  const [original, setOriginal] = useState(null);
  const [total, setTotal] = useState(0);
  const [imageScan, setImageScan] = useState(item.mime !== "application/pdf");
  const [shown, setShown] = useState(4);
  const [error, setError] = useState("");
  const [details, setDetails] = useState(null);
  const [busy, setBusy] = useState(false);
  const actions = useRef(null);
  useEffect(() => {
    if (actionsOpen && actions.current && !actions.current.open) actions.current.showModal();
  }, [actionsOpen]);

  function fromMenu(callback) {
    actions.current?.close();
    callback();
  }

  useEffect(() => {
    const controller = new AbortController();
    let url;
    async function load() {
      const signedUrl = await downloadScan(item.documentId);
      if (controller.signal.aborted) return;
      const response = await fetch(signedUrl, { signal: controller.signal, cache: "no-store" });
      if (!response.ok) throw new Error("The original could not be opened.");
      const file = new File([await response.blob()], item.fileName, { type: item.mime });
      if (controller.signal.aborted) return;
      setOriginal(file);
      if (item.mime === "application/pdf") return;
      if (["image/jpeg", "image/png"].includes(item.mime)) {
        url = URL.createObjectURL(file);
        setPages([url]);
        setTotal(1);
      } else throw new Error("This file type cannot be previewed.");
    }
    load().catch(() => {
      if (!controller.signal.aborted) setError("Preview unavailable. You can download the original.");
    });
    return () => { controller.abort(); if (url) URL.revokeObjectURL(url); };
  }, [item.documentId, item.fileName, item.mime]);

  useEffect(() => {
    if (!original || original.type !== "application/pdf") return;
    let stopped = false;
    let task;
    let rendering;
    const urls = [];
    async function render() {
      const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
      const worker = await import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url");
      const data = await original.arrayBuffer();
      if (stopped) return;
      pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
      task = pdfjs.getDocument({ data, isEvalSupported: false });
      const pdf = await task.promise;
      if (stopped) return;
      const { info } = await pdf.getMetadata().catch(() => ({}));
      if (stopped) return;
      const captured = info?.Subject === "FamilyKit captured images" ||
        (item.fileName === "Scanned document.pdf" && /pdf-lib/i.test(info?.Producer || ""));
      setImageScan(captured);
      setTotal(pdf.numPages);
      const visiblePages = captured ? Math.min(shown, pdf.numPages) : 1;
      for (let index = 1; index <= visiblePages; index += 1) {
        const page = await pdf.getPage(index);
        if (stopped) return;
        const dimensions = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: Math.min(2, 1100 / Math.max(dimensions.width, dimensions.height)) });
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.ceil(viewport.width));
        canvas.height = Math.max(1, Math.ceil(viewport.height));
        rendering = page.render({ canvas, viewport });
        await rendering.promise;
        const image = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
        if (stopped) return;
        if (!image) throw new Error("Page preview unavailable.");
        urls.push(URL.createObjectURL(image));
        page.cleanup();
      }
      if (!stopped) setPages([...urls]);
    }
    render().catch(() => { if (!stopped) setError("Preview unavailable. You can download the original."); });
    return () => {
      stopped = true;
      rendering?.cancel();
      task?.destroy().catch(() => {});
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [original, shown, item.fileName]);

  async function action(kind) {
    if (busy) return;
    if (kind === "delete" && !window.confirm("Permanently delete this document and its scanned details?")) return;
    setBusy(true);
    setError("");
    try {
      if (kind === "download") window.location.assign(await downloadScan(item.documentId));
      else if (kind === "share") await navigator.share({ files: [original] });
      else if (kind === "details") setDetails(await scannerRequest(`/${encodeURIComponent(item.documentId)}`));
      else {
        await deleteScan(item.documentId);
        window.dispatchEvent(new Event(DOCUMENT_SAVED));
        onDeleted();
      }
    } catch (failure) {
      if (failure.name !== "AbortError") setError(failure.message);
    } finally { setBusy(false); }
  }

  const canShare = original && navigator.canShare?.({ files: [original] });
  const holder = item.identitySummary?.holderName;
  const suffix = item.identitySummary?.identifierSuffix;
  return <section className="fk-cat-document-groups fk-saved-preview" aria-label="Uploaded document pages">
    {(holder || profileLabel || suffix) && <div className="fk-saved-preview-summary">
      <span>{holder}{holder && profileLabel ? " · " : ""}{profileLabel}</span>
      {suffix && <small>•••• {suffix}</small>}
    </div>}
    <div className="fk-saved-preview-summary"><strong>{imageScan ? "Uploaded images" : "Document preview"}</strong>
      {total > 0 && <small>{total} {imageScan ? (total === 1 ? "image" : "images") : (total === 1 ? "page" : "pages")}</small>}
    </div>
    {!pages && !error && <p role="status">Loading preview...</p>}
    {pages?.map((url, index) => {
      const label = imageScan
        ? total === 2 ? ["Front", "Back"][index] : total === 1 ? "Uploaded image" : `Image ${index + 1}`
        : title;
      return <article key={url} className="fk-cat-document-group">
        <strong>{label}</strong>
        <img src={url} alt={label} />
      </article>;
    })}
    {imageScan && pages && shown < total && <button type="button" className="fk-document-primary" onClick={() => {
      setPages(null);
      setShown((value) => value + 4);
    }}>Show more pages</button>}
    {error && <p role="alert">{error}</p>}
    <footer className="fk-cat-document-group">
      <div className="fk-saved-preview-summary"><strong>{item.fileName}</strong>
        {total > 0 && <small>{total} {imageScan ? (total === 1 ? "image" : "images") : (total === 1 ? "page" : "pages")}</small>}
      </div>
      <div className="fk-cat-document-actions">
        <button type="button" disabled={busy} onClick={() => action("download")}><Download size={18} aria-hidden="true" /> Download</button>
        {canShare && <button type="button" className="fk-document-primary" disabled={busy} onClick={() => action("share")}><Share2 size={18} aria-hidden="true" /> Share</button>}
      </div>
      {item.scanStatus === "READY" && <div className="fk-cat-document-actions">
        <button type="button" className="fk-document-primary" disabled={busy} onClick={() => action("details")}>Extracted details</button>
      </div>}
    </footer>
    {details && <ScanDetails document={details} onClose={() => setDetails(null)} />}
    <dialog ref={actions} className="fk-document-dialog fk-identity-actions-dialog" aria-label="More actions" onClose={onActionsClose}>
      <button className="fk-document-close" type="button" aria-label="Close actions" onClick={() => actions.current?.close()}><X size={18} aria-hidden="true" /></button>
      <h2>More actions</h2>
      <button type="button" disabled aria-describedby="fk-edit-saved-details-help"><Pencil size={18} aria-hidden="true" /> Edit details</button>
      <p id="fk-edit-saved-details-help">Saved details are read-only.</p>
      <button type="button" onClick={() => fromMenu(onProfile)}><UserRound size={18} aria-hidden="true" /> View profile</button>
      <button type="button" onClick={() => fromMenu(onReplace)}><RefreshCw size={18} aria-hidden="true" /> Replace original</button>
      <button type="button" disabled={!onManage} onClick={() => fromMenu(onManage)}><Lock size={18} aria-hidden="true" /> Manage access</button>
      <button type="button" disabled={busy} onClick={() => fromMenu(() => action("delete"))}><Trash2 size={18} aria-hidden="true" /> Remove</button>
    </dialog>
  </section>;
}
