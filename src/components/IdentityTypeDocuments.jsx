import { useEffect, useRef, useState } from "react";
import { CalendarClock, Check, ChevronRight, Download, Eye, EyeOff, FileText, IdCard, Info, Landmark, Share2, X } from "lucide-react";
import { scannerRequest } from "../api/documentScannerApi.js";
import { dependentProfileAction } from "../api/familyConnectionsApi.js";
import { canUseDocumentAction, downloadSharedDocument, sharedDocumentActionUrl } from "../api/familyConnectionsApi.js";
import { formatEventDate } from "../eventDates.js";
import EducationDocumentViewer from "./EducationDocumentViewer.jsx";
import ProfileAvatar from "./ProfileAvatar.jsx";
import useDocumentThumbnail from "./useDocumentThumbnail.js";
import { formatRevealed } from "./identityRows.mjs";
import "./EducationDocuments.css";
import "./IdentityTypeDocuments.css";

/*
 * Documents → Identity & Personal → one type (PAN Cards, Aadhaar Cards, Bank Accounts…), in the Education member layout:
 * one row per document (thumbnail, family member, masked number), Download / Share above the bottom navigation, and the
 * full-screen viewer, whose ⋮ adds Document Details (the saved details and their edit) to the usual actions.
 */
function NumberLine({ row, type }) {
  const [number, setNumber] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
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
  if (!row.masked) return null;
  return <>
    <span className="fk-idt-number">
      <IdCard size={16} aria-hidden="true" />
      <span>{row.numberLabel}</span>
      <b>{number || row.masked}</b>
      {row.reveal && <button type="button" className="fk-idt-eye" disabled={busy}
        aria-label={number ? `Hide ${row.numberLabel}` : `Show ${row.numberLabel}`} onClick={toggle}>
        {number ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}</button>}
    </span>
    {error && <small className="fk-idt-error" role="alert">{error}</small>}
  </>;
}

function IdentityRow({ row, type, title, originalUrl, onOpen }) {
  const box = useRef(null);
  const preview = useDocumentThumbnail(row.item, originalUrl, box, true);
  const initial = row.name.trim().charAt(0).toUpperCase();
  return <article className="fk-edu-row fk-idt-row">
    <button type="button" className="fk-idt-open" aria-label={`Open ${title} of ${row.name}`} onClick={onOpen} />
    <span ref={box} className="fk-edu-thumb">
      {preview?.urls?.[0] ? <img src={preview.urls[0]} alt="" /> : <FileText size={22} aria-hidden="true" />}
    </span>
    <span className="fk-edu-row-text fk-idt-text">
      <span className="fk-idt-person">
        <ProfileAvatar memberId={row.profile?.id || row.memberId} connectedPhotoUrl={row.item.sharedSource && !row.profile ? null : row.profile?.connectedPhotoUrl}
          name={row.name} className="fk-idt-avatar">{initial}</ProfileAvatar>
        <span>
          <strong>{row.name}</strong>
          {row.relation && <span className="fk-cat-identity-record-relationship">{row.relation}</span>}
        </span>
      </span>
      {row.pending ? <small className="fk-idt-extra">Review pending</small> : <NumberLine row={row} type={type} />}
      {row.bank && (row.bank.name || row.bank.ifsc || row.bank.paper) && <small className="fk-idt-extra">
        <Landmark size={14} aria-hidden="true" />{[row.bank.name, row.bank.ifsc && `IFSC ${row.bank.ifsc}`, row.bank.paper].filter(Boolean).join(" · ")}</small>}
      {row.expiry && <small className={`fk-idt-extra${row.expiry.expired ? " is-expired" : ""}`}>
        <CalendarClock size={14} aria-hidden="true" />{row.expiry.expired ? "Expired on" : "Valid till"} {formatEventDate(row.expiry.date)}</small>}
    </span>
    <ChevronRight size={20} aria-hidden="true" className="fk-edu-row-arrow" />
  </article>;
}

/**
 * type: the identity type ("PAN Card"); rows: identityRows(); originalUrl, onProfile, onDelete, onManage, onManageRecords,
 * canManage: the viewer's actions; onDetails(item): opens the document's saved details.
 */
export default function IdentityTypeDocuments({ type, rows, originalUrl, onProfile, onDelete, onManage, onManageRecords, canManage, onDetails,
  onResume }) {
  const picker = useRef(null);
  const [viewing, setViewing] = useState(null);
  const [picking, setPicking] = useState(null); // download | share
  const [picked, setPicked] = useState([]);
  const [shareFiles, setShareFiles] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const title = type === "Bank Accounts" ? "Bank Account" : type;
  const ready = rows.filter(({ pending }) => !pending);
  const records = ready.map(({ item }) => item);
  const rowOf = (item) => rows.find((row) => row.item === item);
  const eligible = picking ? ready.filter(({ item }) => canUseDocumentAction(item, picking)) : [];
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

  function start(kind) { setError(""); setPicked([]); setPicking(kind); }
  function stop() { picker.current?.close(); setPicking(null); setPicked([]); }

  async function confirm() {
    if (!chosen.length) return;
    setBusy(true);
    setError("");
    try {
      if (picking === "download") {
        for (const { item } of chosen) {
          if (item.sharedSource) { await downloadSharedDocument(item.sharedSource, item.fileName); continue; }
          const link = document.createElement("a");
          link.href = await originalUrl(item);
          link.download = item.fileName;
          link.click();
        }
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

  return <section className="fk-idt-page" aria-label={`${type} documents`}>
    <div className="fk-edu-list">
      {rows.map((row) => <IdentityRow key={row.id} row={row} type={type} title={title} originalUrl={originalUrl}
        onOpen={() => row.pending ? onResume(row.item) : setViewing(row.id)} />)}
    </div>

    {ready.length > 0 && <div className="fk-edu-footer">
      <button type="button" className="fk-edu-secondary" onClick={() => start("download")}><Download size={17} aria-hidden="true" /> Download</button>
      <button type="button" className="fk-edu-primary" onClick={() => start("share")}><Share2 size={17} aria-hidden="true" /> Share</button>
    </div>}

    {viewing && records.length > 0 && <EducationDocumentViewer records={records} startId={viewing} memberName={rowOf(records[0])?.name || ""}
      originalUrl={originalUrl} onClose={() => setViewing(null)}
      titleOf={(item) => type === "Bank Accounts" ? rowOf(item)?.bank?.paper || title : title}
      subtitle={(item) => { const row = rowOf(item); return row ? [row.name, row.masked && `${row.numberLabel}: ${row.masked}`].filter(Boolean).join(" • ") : ""; }}
      labelOf={(item) => rowOf(item)?.name || title}
      onProfile={onProfile} onDelete={onDelete} onManage={onManage} onManageRecords={onManageRecords} canManage={canManage}
      extraAction={{ label: "Document Details", icon: Info, onSelect: onDetails }} />}

    <dialog ref={picker} className="fk-document-dialog fk-edu-picker" aria-labelledby="fk-idt-picker-title"
      onCancel={(event) => { event.preventDefault(); if (!busy) stop(); }}>
      {picking && <>
        <button className="fk-document-close" type="button" aria-label="Close" disabled={busy} onClick={stop}><X size={18} /></button>
        <h2 id="fk-idt-picker-title">{picking === "share" ? "Share" : "Download"} documents</h2>
        <p className="fk-edu-picker-hint">Tick the documents you want to {picking}.</p>
        <div className="fk-edu-picker-bar">
          <span>{picked.length} of {eligible.length} selected</span>
          <button type="button" disabled={busy || !eligible.length} onClick={() => setPicked(allPicked ? [] : eligible.map(({ id }) => id))}>
            {allPicked ? "Clear all" : "Select all"}</button>
        </div>
        <div className="fk-edu-picker-list" role="group" aria-label="Documents">
          {ready.map((row) => {
            const ok = canUseDocumentAction(row.item, picking);
            const on = picked.includes(row.id);
            return <button key={row.id} type="button" className="fk-edu-pick" role="checkbox" aria-checked={on} disabled={!ok || busy}
              onClick={() => { setError(""); setPicked((current) => on ? current.filter((id) => id !== row.id) : [...current, row.id]); }}>
              <span className={`fk-edu-check${on ? " is-on" : ""}`} aria-hidden="true">{on && <Check size={14} />}</span>
              <span className="fk-edu-pick-thumb"><FileText size={18} aria-hidden="true" /></span>
              <span className="fk-edu-pick-text">
                <strong>{row.name}</strong>
                <small>{ok ? [title, row.masked].filter(Boolean).join(" • ") : `${picking === "share" ? "Sharing" : "Download"} not allowed for this shared document`}</small>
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
  </section>;
}
