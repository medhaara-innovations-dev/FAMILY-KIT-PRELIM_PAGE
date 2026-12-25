/*
 * Documents → Vehicle & Travel → Vehicle → one vehicle: its details card, its documents (each opens the full-screen
 * viewer) and Download / Share for the documents the user picks.
 */
import { useEffect, useRef, useState } from "react";
import { Bike, CalendarDays, CarFront, Check, ChevronRight, Download, Eye, EyeOff, IdCard, Share2, Truck, UserRound, X } from "lucide-react";
import { canUseDocumentAction, downloadSharedDocument, sharedDocumentActionUrl } from "../api/familyConnectionsApi.js";
import { formatEventDate } from "../eventDates.js";
import EducationDocumentViewer from "./EducationDocumentViewer.jsx";
import { normalizedBirthDate } from "./extractedFieldDisplay.mjs";
import useDocumentThumbnail from "./useDocumentThumbnail.js";
import { maskedPlate } from "./vehicleRecords.mjs";
import "./EducationDocuments.css";
import "./InsuranceSummary.css";

const ICONS = { Car: CarFront, "Two-Wheeler": Bike, "Other Vehicle": Truck, "Driving Licence": IdCard };
const TYPE_NAMES = { Car: "Car", "Two-Wheeler": "Two Wheeler", "Other Vehicle": "Vehicle", "Driving Licence": "Driving Licence" };
const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;
const formatOf = (item) => [item.mime, item.contentType, item.fileName].some((value) =>
  /(?:application\/pdf\b|\.pdf$)/i.test(value || "")) ? "PDF" : "IMG";
const spacedPlate = (number) => String(number || "").toUpperCase()
  .replace(/^([A-Z]{2})(\d{1,2})([A-Z]{0,3})(\d{1,4})$/, (_, state, rto, series, digits) => [state, rto, series, digits].filter(Boolean).join(" "));

function DocumentRow({ item, name, originalUrl, onOpen }) {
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
    <ChevronRight size={18} aria-hidden="true" />
  </button>;
}

/** row: a vehicleRows() entry; owner: display name of its owner / holder; documentName(item) names each paper. */
export default function VehicleDetail({ row, owner, accent, documentName, originalUrl, onProfile, onDelete, onManage, onManageRecords,
  canManage }) {
  const picker = useRef(null);
  const [showNumber, setShowNumber] = useState(false);
  const [viewing, setViewing] = useState(null);
  const [picking, setPicking] = useState(null);
  const [picked, setPicked] = useState([]);
  const [shareFiles, setShareFiles] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const documents = row.documents;
  const licence = row.type === "Driving Licence";
  const Icon = ICONS[row.type] || CarFront;
  const date = normalizedBirthDate(row.registrationDate || "");
  const facts = [
    [Icon, "Type", [TYPE_NAMES[row.type] || "Vehicle", row.fuel && `(${row.fuel})`].filter(Boolean).join(" ")],
    [IdCard, licence ? "Licence No." : "Reg. No.", row.number && (showNumber ? spacedPlate(row.number) : maskedPlate(row.number)), true],
    [UserRound, licence ? "Holder" : "Owner", owner],
    [CalendarDays, "Reg. Date", date.length === 10 ? formatEventDate(date) : row.registrationDate],
  ].filter(([, , value]) => value);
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

  function start(kind) { setError(""); setPicked([]); setPicking(kind); }
  function stop() { picker.current?.close(); setPicking(null); setPicked([]); }
  async function confirm() {
    if (!chosen.length) return;
    setBusy(true);
    setError("");
    try {
      if (picking === "download") {
        for (const item of chosen) {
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

  return <section className="fk-vlist-detail" aria-label={row.company} style={accent ? { "--fk-section-accent": accent } : undefined}>
    <article className="fk-vlist-facts">
      <span className="fk-vlist-facts-image" aria-hidden="true"><Icon size={40} strokeWidth={1.5} /></span>
      <div>
        <h3>{row.company}</h3>
        <dl>
          {facts.map(([FactIcon, label, value, secret]) => <div key={label}>
            <dt><FactIcon size={16} aria-hidden="true" />{label}</dt>
            <dd>{value}{secret && <button type="button" onClick={() => setShowNumber((shown) => !shown)}
              aria-label={showNumber ? `Hide ${label}` : `Show ${label}`}>{showNumber ? <EyeOff size={16} /> : <Eye size={16} />}</button>}</dd>
          </div>)}
        </dl>
      </div>
    </article>

    <div className="fk-vlist-docs-head">
      <h3>{licence ? "Licence Documents" : "Vehicle Documents"}</h3>
      <span>{plural(documents.length, "Document", "Documents")}</span>
    </div>
    {documents.map((item) => <DocumentRow key={item.documentId} item={item} name={documentName(item)} originalUrl={originalUrl}
      onOpen={() => setViewing(item.documentId)} />)}

    {documents.length > 0 && <div className="fk-edu-footer">
      <button type="button" className="fk-edu-secondary" onClick={() => start("download")}><Download size={17} aria-hidden="true" /> Download</button>
      <button type="button" className="fk-edu-primary" onClick={() => start("share")}><Share2 size={17} aria-hidden="true" /> Share</button>
    </div>}

    {viewing && <EducationDocumentViewer records={documents} startId={viewing} originalUrl={originalUrl}
      onClose={() => setViewing(null)} titleOf={() => row.company} labelOf={documentName}
      subtitle={(item) => [documentName(item), maskedPlate(row.number)].filter(Boolean).join(" • ")}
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
