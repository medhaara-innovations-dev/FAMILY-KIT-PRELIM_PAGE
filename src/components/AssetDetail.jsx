/*
 * A family asset (a vehicle, a property…): its details card, its documents (each opens the full-screen viewer) and
 * Download / Share for the documents the user picks. Used by Documents → Vehicle & Travel → Vehicle and Documents → Property.
 */
import { useEffect, useRef, useState } from "react";
import { Check, ChevronRight, Download, Eye, EyeOff, Share2, X } from "lucide-react";
import { canUseDocumentAction, sharedDocumentActionUrl } from "../api/familyConnectionsApi.js";
import EducationDocumentViewer from "./EducationDocumentViewer.jsx";
import useDocumentThumbnail from "./useDocumentThumbnail.js";
import "./EducationDocuments.css";
import "./InsuranceSummary.css";
import { downloadOriginals, originalEntry } from "./downloadOriginals.mjs";
import { useReopenDocument } from "./documentReturn.js";

const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;
const formatOf = (item) => [item.mime, item.contentType, item.fileName].some((value) =>
  /(?:application\/pdf\b|\.pdf$)/i.test(value || "")) ? "PDF" : "IMG";

function DocumentRow({ item, name, originalUrl, onOpen, arrow }) {
  const tile = useRef(null);
  const preview = useDocumentThumbnail(item, originalUrl, tile, true);
  const [broken, setBroken] = useState(false);
  const thumbnail = preview?.urls[0];
  const pages = preview?.count || item.pageCount;
  return <button type="button" className="fk-vlist-doc" onClick={onOpen} aria-label={`Open ${name}`}>
    <span ref={tile} className="fk-vlist-doc-thumb" aria-hidden="true">
      {thumbnail && !broken ? <img src={thumbnail} alt="" draggable="false" onError={() => setBroken(true)} /> : <small>{formatOf(item)}</small>}
    </span>
    <span className="fk-vlist-doc-text">
      <strong>{name}</strong>
      <small>{[pages && plural(pages, "page", "pages"), formatOf(item)].filter(Boolean).join("  |  ")}</small>
    </span>
    {arrow && <ChevronRight size={18} aria-hidden="true" />}
  </button>;
}

/**
 * title: card heading; Icon: the asset's icon; facts: [[Icon, label, value, fullValue?]] — a fact with fullValue shows
 * value (masked) until its eye button is pressed; heading: the documents list heading; documentName(item) names each
 * paper; viewerSubtitle(item) subtitles the full-screen viewer, which is titled by title. Without facts the details card is hidden.
 * thumbnailCards shows the documents as the approved thumbnail cards (no arrow; the whole card opens the document).
 */
export default function AssetDetail({ title, Icon, facts, heading, documents, documentName, viewerSubtitle, accent, thumbnailCards,
  originalUrl, onProfile, onDelete, onManage, onManageRecords, canManage }) {
  const picker = useRef(null);
  const [shown, setShown] = useState([]);
  const [viewing, setViewing] = useState(null);
  // Back from View Profile reopens the document that was open.
  useReopenDocument(documents.map(({ documentId }) => documentId), setViewing);
  const [picking, setPicking] = useState(null);
  const [picked, setPicked] = useState([]);
  const [shareFiles, setShareFiles] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const eligible = picking ? documents.filter((item) => canUseDocumentAction(item, picking)) : [];
  const chosen = documents.filter(({ documentId }) => picked.includes(documentId));
  const allPicked = eligible.length > 0 && eligible.every(({ documentId }) => picked.includes(documentId));

  useEffect(() => { if (picking && picker.current && !picker.current.open) picker.current.showModal(); }, [picking]);

  // Sharing files needs the tap that opens the share sheet, so prepare the files as they are picked.
  const pickedKey = picking === "share" ? picked.join(",") : "";
  useEffect(() => {
    if (!pickedKey) return undefined;
    const controller = new AbortController();
    Promise.all(documents.filter(({ documentId }) => pickedKey.split(",").includes(documentId)).map(async (item) => {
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
    const usable = documents.filter((item) => canUseDocumentAction(item, kind));
    setError(""); setPicked(usable.length === 1 ? [usable[0].documentId] : []); setPicking(kind);
  }
  function stop() { picker.current?.close(); setPicking(null); setPicked([]); }
  async function confirm() {
    if (!chosen.length) return;
    setBusy(true);
    setError("");
    try {
      if (picking === "download") {
        await downloadOriginals(chosen.map((item) => originalEntry(item, documentName(item), originalUrl)));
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


  return <section className={`fk-vlist-detail${thumbnailCards ? " fk-vlist-detail--cards" : ""}`} aria-label={title} style={accent ? { "--fk-section-accent": accent } : undefined}>
    {facts?.length > 0 && <article className="fk-vlist-facts">
      <span className="fk-vlist-facts-image" aria-hidden="true"><Icon size={40} strokeWidth={1.5} /></span>
      <div>
        <h3>{title}</h3>
        <dl>
          {facts.filter(([, , value]) => value).map(([FactIcon, label, value, full]) => {
            const open = full && shown.includes(label);
            return <div key={label}>
              <dt><FactIcon size={16} aria-hidden="true" />{label}</dt>
              <dd>{open ? full : value}{full && <button type="button"
                onClick={() => setShown((list) => open ? list.filter((item) => item !== label) : [...list, label])}
                aria-label={open ? `Hide ${label}` : `Show ${label}`}>{open ? <EyeOff size={16} /> : <Eye size={16} />}</button>}</dd>
            </div>;
          })}
        </dl>
      </div>
    </article>}

    <div className="fk-vlist-docs-head">
      <h3>{heading}</h3>
      <span>{plural(documents.length, "Document", "Documents")}</span>
    </div>
    {documents.map((item) => <DocumentRow key={item.documentId} item={item} name={documentName(item)} originalUrl={originalUrl}
      arrow={!thumbnailCards} onOpen={() => setViewing(item.documentId)} />)}

    {documents.length > 0 && <div className="fk-edu-footer">
      <button type="button" className="fk-edu-secondary" onClick={() => start("download")}><Download size={17} aria-hidden="true" /> Download</button>
      <button type="button" className="fk-edu-primary" onClick={() => start("share")}><Share2 size={17} aria-hidden="true" /> Share</button>
    </div>}

    {viewing && <EducationDocumentViewer records={documents} startId={viewing} originalUrl={originalUrl}
      onClose={() => setViewing(null)} titleOf={() => title} labelOf={documentName} subtitle={viewerSubtitle}
      replaceNameOf={documentName}
      onProfile={onProfile} onDelete={onDelete} onManage={onManage} onManageRecords={onManageRecords} canManage={canManage} />}

    <dialog ref={picker} className="fk-document-dialog fk-edu-picker" aria-labelledby="fk-vlist-picker-title"
      onCancel={(event) => { event.preventDefault(); if (!busy) stop(); }}>
      {picking && <>
        <button className="fk-document-close" type="button" aria-label="Close" disabled={busy} onClick={stop}><X size={18} /></button>
        <h2 id="fk-vlist-picker-title">{picking === "share" ? "Share" : "Download"} documents</h2>
        <p className="fk-edu-picker-hint">Tick the documents you want to {picking}.</p>
        <div className="fk-edu-picker-bar">
          <span>{picked.length} of {eligible.length} selected</span>
          <button type="button" disabled={busy || !eligible.length}
            onClick={() => setPicked(allPicked ? [] : eligible.map(({ documentId }) => documentId))}>{allPicked ? "Clear all" : "Select all"}</button>
        </div>
        <div className="fk-edu-picker-list" role="group" aria-label="Documents">
          {documents.map((item) => {
            const ok = canUseDocumentAction(item, picking);
            const on = picked.includes(item.documentId);
            return <button key={item.documentId} type="button" className="fk-edu-pick" role="checkbox" aria-checked={on} disabled={!ok || busy}
              onClick={() => { setError(""); setPicked((current) => on ? current.filter((id) => id !== item.documentId) : [...current, item.documentId]); }}>
              <span className={`fk-edu-check${on ? " is-on" : ""}`} aria-hidden="true">{on && <Check size={14} />}</span>
              <span className="fk-edu-pick-thumb fk-ins-pick-mark"><Icon size={20} /></span>
              <span className="fk-edu-pick-text">
                <strong>{documentName(item)}</strong>
                <small>{ok ? formatOf(item) : `${picking === "share" ? "Sharing" : "Download"} not allowed for this shared document`}</small>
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
