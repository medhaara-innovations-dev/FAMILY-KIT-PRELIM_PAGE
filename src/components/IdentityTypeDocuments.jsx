import { useRef, useState } from "react";
import { CalendarClock, ChevronRight, Eye, EyeOff, FileText } from "lucide-react";
import { scannerRequest } from "../api/documentScannerApi.js";
import { dependentProfileAction } from "../api/familyConnectionsApi.js";
import { formatEventDate } from "../eventDates.js";
import RecordListActions from "./RecordListActions.jsx";
import ProfileAvatar from "./ProfileAvatar.jsx";
import useDocumentThumbnail from "./useDocumentThumbnail.js";
import { formatRevealed } from "./identityRows.mjs";
import "./EducationDocuments.css";
import "./IdentityTypeDocuments.css";
import { useReopenDocument } from "./documentReturn.js";

/*
 * Documents → Identity & Personal → one type (PAN Cards, Aadhaar Cards, Bank Accounts…), in the Education member layout:
 * one row per document (thumbnail, family member, masked number), Download / Share above the bottom navigation, and the
 * full-screen viewer with the usual ⋮ actions.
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
      <span className="fk-idt-value"><span>{row.shortLabel}:</span><b>{number || row.masked}</b></span>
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
      {row.expiry && <small className={`fk-idt-extra${row.expiry.expired ? " is-expired" : ""}`}>
        <CalendarClock size={14} aria-hidden="true" />{row.expiry.expired ? "Expired on" : "Valid till"} {formatEventDate(row.expiry.date)}</small>}
    </span>
    <ChevronRight size={20} aria-hidden="true" className="fk-edu-row-arrow" />
  </article>;
}

/**
 * type: the identity type ("PAN Card"); rows: identityRows(); originalUrl, onProfile, onDelete, onManage, onManageRecords,
 * canManage: the viewer's actions; onResume(item): reopens a scan still waiting for review.
 */
export default function IdentityTypeDocuments({ type, rows, originalUrl, onProfile, onDelete, onManage, onManageRecords, canManage,
  onResume }) {
  const [viewing, setViewing] = useState(null);
  const title = type === "Bank Accounts" ? "Bank Account" : type;
  const ready = rows.filter(({ pending }) => !pending);
  // Back from View Profile reopens the document that was open.
  useReopenDocument(ready.map(({ item }) => item.documentId), setViewing);
  const rowOf = (item) => rows.find((row) => row.item === item);

  return <section className="fk-idt-page" aria-label={`${type} documents`}>
    <div className="fk-edu-list">
      {rows.map((row) => <IdentityRow key={row.id} row={row} type={type} title={title} originalUrl={originalUrl}
        onOpen={() => row.pending ? onResume(row.item) : setViewing(row.id)} />)}
    </div>

    <RecordListActions rows={ready} pickLabel={(row) => [title, row.masked].filter(Boolean).join(" • ")}
      viewing={viewing} onCloseViewer={() => setViewing(null)} originalUrl={originalUrl}
      onProfile={onProfile} onDelete={onDelete} onManage={onManage} onManageRecords={onManageRecords} canManage={canManage}
      viewer={{
        titleOf: (item) => type === "Bank Accounts" ? rowOf(item)?.bank?.paper || title : title,
        subtitle: (item) => { const row = rowOf(item); return row ? [row.name, row.masked && `${row.numberLabel}: ${row.masked}`].filter(Boolean).join(" • ") : ""; },
        labelOf: (item) => rowOf(item)?.name || title,
        // "Replacing Aadhaar Card · ABHIRAM": the type alone does not say which family member's card.
        replaceNameOf: (item) => [type === "Bank Accounts" ? rowOf(item)?.bank?.paper || title : title, rowOf(item)?.name].filter(Boolean).join(" · "),
      }} />
  </section>;
}
