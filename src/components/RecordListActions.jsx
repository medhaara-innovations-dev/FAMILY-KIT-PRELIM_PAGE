import { useEffect, useRef, useState } from "react";
import { Check, Download, FileText, Share2, X } from "lucide-react";
import { canUseDocumentAction, sharedDocumentActionUrl } from "../api/familyConnectionsApi.js";
import EducationDocumentViewer from "./EducationDocumentViewer.jsx";
import "./EducationDocuments.css";
import { downloadOriginals, originalEntry } from "./downloadOriginals.mjs";

/*
 * The actions under a list of document rows (Identity & Personal types, Blood Donations): Download / Share above the bottom
 * navigation with a picker of the documents, and the full-screen viewer of the row that was opened.
 */

/**
 * rows: the rows with a document, [{ id, item, name }]; pickLabel(row): the line under the name in the picker;
 * viewing / onCloseViewer: the row open in the viewer; viewer: { titleOf, subtitle, labelOf, extraAction } for the viewer;
 * originalUrl, onProfile, onDelete, onManage, onManageRecords, canManage: the viewer's actions.
 */
export default function RecordListActions({ rows, pickLabel, viewing, onCloseViewer, viewer, originalUrl, onProfile, onDelete, onManage,
  onManageRecords, canManage }) {
  const picker = useRef(null);
  const [picking, setPicking] = useState(null); // download | share
  const [picked, setPicked] = useState([]);
  const [shareFiles, setShareFiles] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const records = rows.map(({ item }) => item);
  const rowOf = (item) => rows.find((row) => row.item === item);
  const eligible = picking ? rows.filter(({ item }) => canUseDocumentAction(item, picking)) : [];
  const chosen = rows.filter(({ id }) => picked.includes(id));
  const allPicked = eligible.length > 0 && eligible.every(({ id }) => picked.includes(id));

  useEffect(() => { if (picking && picker.current && !picker.current.open) picker.current.showModal(); }, [picking]);

  // Sharing files needs the tap that opens the share sheet, so prepare the files as they are picked.
  const pickedKey = picking === "share" ? picked.join(",") : "";
  useEffect(() => {
    if (!pickedKey) return undefined;
    const controller = new AbortController();
    const items = rows.filter(({ id }) => pickedKey.split(",").includes(id)).map(({ item }) => item);
    Promise.all(items.map(async (item) => {
      const url = item.sharedSource ? await sharedDocumentActionUrl(item.sharedSource, "share") : await originalUrl(item);
      const response = await fetch(url, { signal: controller.signal, cache: "no-store" });
      if (!response.ok) throw new Error("A document could not be prepared for sharing.");
      const blob = await response.blob();
      return new File([blob], item.fileName, { type: item.mime || item.contentType || blob.type });
    })).then((files) => { if (!controller.signal.aborted) setShareFiles({ key: pickedKey, files }); })
      .catch((cause) => { if (!controller.signal.aborted) setError(cause.message); });
    return () => controller.abort();
  }, [pickedKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const files = shareFiles?.key === pickedKey && pickedKey ? shareFiles.files : null;

  // Download / Share: when only one document can be used it starts ticked; with several, nothing is ticked.
  function start(kind) {
    const usable = rows.filter(({ item }) => canUseDocumentAction(item, kind));
    setError(""); setPicked(usable.length === 1 ? [usable[0].id] : []); setPicking(kind);
  }
  function stop() { picker.current?.close(); setPicking(null); setPicked([]); }

  async function confirm() {
    if (!chosen.length) return;
    setBusy(true);
    setError("");
    try {
      if (picking === "download") {
        const nameOf = (item) => viewer.replaceNameOf?.(item) || viewer.titleOf?.(item);
        await downloadOriginals(chosen.map(({ item }) => originalEntry(item, nameOf(item), originalUrl)));
      } else {
        if (!files) return;
        if (!navigator.canShare?.({ files })) throw new Error("This device cannot share these files. You can download them instead.");
        await navigator.share({ files });
      }
      stop();
    } catch (cause) {
      if (cause.name === "NotAllowedError") setError("The files are ready. Tap Share again.");
      else if (cause.name !== "AbortError") setError(cause.message || "Something went wrong. Try again.");
    } finally { setBusy(false); }
  }

  return <>
    {rows.length > 0 && <div className="fk-edu-footer">
      <button type="button" className="fk-edu-secondary" onClick={() => start("download")}><Download size={17} aria-hidden="true" /> Download</button>
      <button type="button" className="fk-edu-primary" onClick={() => start("share")}><Share2 size={17} aria-hidden="true" /> Share</button>
    </div>}

    {viewing && records.length > 0 && <EducationDocumentViewer records={records} startId={viewing} memberName={rowOf(records[0])?.name || ""}
      originalUrl={originalUrl} onClose={onCloseViewer} titleOf={viewer.titleOf} subtitle={viewer.subtitle} labelOf={viewer.labelOf}
      replaceNameOf={viewer.replaceNameOf} startPageOf={viewer.startPageOf}
      onProfile={onProfile} onDelete={onDelete} onManage={onManage} onManageRecords={onManageRecords} canManage={canManage}
      extraAction={viewer.extraAction} />}

    <dialog ref={picker} className="fk-document-dialog fk-edu-picker" aria-labelledby="fk-record-picker-title"
      onCancel={(event) => { event.preventDefault(); if (!busy) stop(); }}>
      {picking && <>
        <button className="fk-document-close" type="button" aria-label="Close" disabled={busy} onClick={stop}><X size={18} /></button>
        <h2 id="fk-record-picker-title">{picking === "share" ? "Share" : "Download"} documents</h2>
        <p className="fk-edu-picker-hint">Tick the documents you want to {picking}.</p>
        <div className="fk-edu-picker-bar">
          <span>{picked.length} of {eligible.length} selected</span>
          <button type="button" disabled={busy || !eligible.length} onClick={() => setPicked(allPicked ? [] : eligible.map(({ id }) => id))}>
            {allPicked ? "Clear all" : "Select all"}</button>
        </div>
        <div className="fk-edu-picker-list" role="group" aria-label="Documents">
          {rows.map((row) => {
            const ok = canUseDocumentAction(row.item, picking);
            const on = picked.includes(row.id);
            return <button key={row.id} type="button" className="fk-edu-pick" role="checkbox" aria-checked={on} disabled={!ok || busy}
              onClick={() => { setError(""); setPicked((current) => on ? current.filter((id) => id !== row.id) : [...current, row.id]); }}>
              <span className={`fk-edu-check${on ? " is-on" : ""}`} aria-hidden="true">{on && <Check size={14} />}</span>
              <span className="fk-edu-pick-thumb"><FileText size={18} aria-hidden="true" /></span>
              <span className="fk-edu-pick-text">
                <strong>{row.name}</strong>
                <small>{ok ? pickLabel(row) : `${picking === "share" ? "Sharing" : "Download"} not allowed for this shared document`}</small>
              </span>
            </button>;
          })}
        </div>
        {error && <p className="fk-edu-error" role="alert">{error}</p>}
        <div className="fk-edu-picker-actions">
          <button type="button" className="fk-edu-secondary" disabled={busy} onClick={stop}>Cancel</button>
          <button type="button" className="fk-edu-primary" disabled={busy || !chosen.length || (picking === "share" && !files)} onClick={confirm}>
            {picking === "share" && chosen.length > 0 && !files ? "Preparing…" : busy ? "Please wait…"
              : `${picking === "share" ? "Share" : "Download"}${chosen.length ? ` (${chosen.length})` : ""}`}
          </button>
        </div>
      </>}
    </dialog>
  </>;
}
