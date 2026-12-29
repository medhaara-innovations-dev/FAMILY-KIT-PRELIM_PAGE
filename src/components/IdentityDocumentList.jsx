import { useEffect, useRef, useState } from "react";
import { Check, ChevronLeft, Download, EllipsisVertical, Eye, FileText, Lock, Pencil, RefreshCw, Share2, Trash2, UserRound, X } from "lucide-react";
import { deleteScan, downloadScan, scannerRequest } from "../api/documentScannerApi.js";
import { deleteDocument, DOCUMENT_SAVED, downloadDocument } from "../api/documentsApi.js";
import { dependentProfileAction } from "../api/familyConnectionsApi.js";
import SavedDocumentPreview from "./SavedDocumentPreview.jsx";
import ScanDetails from "./ScanDetails.jsx";
import SharedByRow from "./SharedByRow.jsx";
import { openReplacement } from "./educationItems.mjs";
import { downloadOriginals } from "./downloadOriginals.mjs";

async function originalUrl(item) {
  if (item.sharedSource) return (await dependentProfileAction("document", item.sharedSource)).url;
  return item.scanStatus ? downloadScan(item.documentId) : downloadDocument(item.documentId);
}

export default function IdentityDocumentList({ records, profiles, documentType, onPreview, onProfile, onReplace, canManage,
  cardPreview = false, onRemoved }) {
  const [selection, setSelection] = useState([]);
  const [actionItem, setActionItem] = useState(null);
  const [details, setDetails] = useState(null);
  const [prepared, setPrepared] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const dialog = useRef(null);
  const detailsRequest = useRef(null);
  const press = useRef(null);
  const heldPreview = useRef(null);
  const selected = records.filter(({ documentId }) => selection.includes(documentId));
  const count = selected.length;

  function stopPress() {
    if (press.current) window.clearTimeout(press.current.timer);
    press.current = null;
  }
  useEffect(() => () => { if (press.current) window.clearTimeout(press.current.timer); }, []);

  function toggleSelection(id) {
    setPrepared(null);
    setSelection((current) => current.includes(id) ? current.filter((value) => value !== id) : [...current, id]);
  }

  function startPress(event, id) {
    heldPreview.current = null;
    const preview = event.target.closest(".fk-identity-preview-image");
    if (event.button !== 0 || (!preview && event.target.closest("button"))) return;
    stopPress();
    const { clientX, clientY } = event;
    press.current = { clientX, clientY, timer: window.setTimeout(() => {
      toggleSelection(id);
      if (preview) heldPreview.current = id;
      press.current = null;
    }, 500) };
  }

  function openActions(item) {
    setPrepared(null);
    setError("");
    setActionItem(item);
    dialog.current.showModal();
  }

  async function openDetails(item, edit) {
    const controller = new AbortController();
    detailsRequest.current?.abort();
    detailsRequest.current = controller;
    setBusy(true);
    setError("");
    try {
      const document = await scannerRequest(`/${encodeURIComponent(item.documentId)}`, { signal: controller.signal });
      if (!controller.signal.aborted) setDetails({ document, edit });
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure.message);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  useEffect(() => () => detailsRequest.current?.abort(), []);

  async function run(action, items) {
    if (busy || !items.length || items.some((item) => item.sharedSource)) return;
    setBusy(true);
    setError("");
    try {
      if (action === "remove") {
        const [item] = items;
        if (item.sharedSource || !window.confirm(`Permanently remove "${item.fileName}"?`)) return;
        const result = await (item.scanStatus ? deleteScan(item.documentId) : deleteDocument(item.documentId));
        setSelection((current) => current.filter((id) => id !== item.documentId));
        window.dispatchEvent(new Event(DOCUMENT_SAVED));
        if (result?.cleanupPending) setError("Document removed. File cleanup is still pending.");
        dialog.current.close();
        onRemoved?.();
        return;
      }
      const key = JSON.stringify(items.map(({ documentId }) => documentId));
      if (action === "share" && prepared?.key === key) {
        await navigator.share({ files: prepared.files });
        setPrepared(null);
        dialog.current.close();
        return;
      }
      const files = await Promise.all(items.map(async (item) => {
        const response = await fetch(await originalUrl(item), { cache: "no-store" });
        if (!response.ok) throw new Error("An original file could not be opened.");
        const blob = await response.blob();
        return new File([blob], item.fileName, { type: item.mime || item.contentType || blob.type });
      }));
      if (action === "share") {
        if (!navigator.canShare?.({ files })) throw new Error("File sharing is unavailable on this device. You can download the originals.");
        if (navigator.userActivation?.isActive) {
          await navigator.share({ files });
          dialog.current.close();
        } else {
          setPrepared({ key, files });
        }
        return;
      }
      await downloadOriginals(items.map((item, index) => ({
        key: `identity:${item.documentId}`, file: files[index],
        name: [documentType, profiles.find(({ id }) => id === item.memberId)?.name].filter(Boolean).join(" · "),
      })));
      dialog.current.close();
    } catch (failure) {
      if (failure.name !== "AbortError") setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  return <>
    {records.map((item) => {
      const { documentId, identitySummary, memberId, fileName } = item;
      const profile = profiles.find(({ id }) => id === memberId);
      const holder = identitySummary?.holderName || profile?.name || fileName;
      const initials = holder.trim().split(/\s+/).slice(0, 2).map((part) => Array.from(part)[0]).join("").toLocaleUpperCase();
      const chosen = selected.some((record) => record.documentId === documentId);
      return <article className={cardPreview ? "fk-cat-identity-record fk-identity-preview-record" : "fk-cat-identity-record"}
        data-selected={chosen} key={documentId}
        onPointerDown={(event) => startPress(event, documentId)}
        onPointerMove={(event) => {
          if (press.current && Math.hypot(event.clientX - press.current.clientX, event.clientY - press.current.clientY) > 8) stopPress();
        }}
        onPointerUp={stopPress} onPointerCancel={stopPress} onPointerLeave={stopPress}
        onClickCapture={(event) => {
          if (heldPreview.current === documentId && event.target.closest(".fk-identity-preview-image")) {
            heldPreview.current = null;
            event.stopPropagation();
          }
        }}
        onContextMenu={(event) => {
          if (!event.target.closest("button") || event.target.closest(".fk-identity-preview-image")) event.preventDefault();
        }}>
        {cardPreview ? <>
          {count > 0 && <button type="button" className="fk-cat-identity-select" aria-label={`Select ${holder}`}
            aria-pressed={chosen} onClick={() => toggleSelection(documentId)}>
            {chosen && <Check size={14} aria-hidden="true" />}
          </button>}
          <SavedDocumentPreview item={item} title={documentType} identityProfile={profile}
            originalUrl={originalUrl} onIdentityActions={() => openActions(item)} />
        </> : <>
        <div className="fk-cat-identity-record-body">
          <span className="fk-cat-identity-record-avatar" aria-hidden="true">{initials}</span>
          <div>
            <h3>{holder}</h3>
            {profile && <span className="fk-cat-identity-record-relationship">{profile.label}</span>}
            {identitySummary?.dateOfBirth && <p>Date of birth: {identitySummary.dateOfBirth}</p>}
            {identitySummary?.identifierSuffix && <p>{documentType}: •••• {identitySummary.identifierSuffix}</p>}
          </div>
          {count > 0 && <button type="button" className="fk-cat-identity-select" aria-label={`Select ${holder}`}
            aria-pressed={chosen} onClick={() => toggleSelection(documentId)}>
            {chosen && <Check size={14} aria-hidden="true" />}
          </button>}
        </div>
        <div className="fk-cat-identity-record-actions">
          <button className="fk-cat-identity-record-original" type="button" onClick={() => onPreview(item)}>
            <Eye size={16} aria-hidden="true" /> View original file
          </button>
          <button type="button" className="fk-cat-identity-menu-button" aria-label={`More actions for ${holder}`} onClick={() => openActions(item)}>
            <EllipsisVertical size={18} aria-hidden="true" />
          </button>
        </div>
        </>}
      </article>;
    })}
    {count > 0 && <section className="fk-cat-identity-selection" aria-label="Selected documents">
      <div className="fk-cat-identity-record-actions">
        <strong>{count} selected</strong>
        <button className="fk-cat-identity-menu-button" type="button" aria-label="Clear selection"
          onClick={() => { setSelection([]); setPrepared(null); }}><X size={18} aria-hidden="true" /></button>
      </div>
      <ul>{selected.map(({ documentId, fileName, identitySummary }) => <li key={documentId}>
        <span>{fileName}</span>
        {Number.isInteger(identitySummary?.pageCount) && <small>{identitySummary.pageCount} pages</small>}
      </li>)}</ul>
      <div className="fk-cat-identity-selection-actions">
        <button className="fk-cat-identity-record-original" type="button" disabled={busy}
          onClick={() => run("download", selected)}><Download size={16} aria-hidden="true" /> Download ({count})</button>
        <button className="fk-document-primary" type="button" disabled={busy || !navigator.share}
          onClick={() => run("share", selected)}><Share2 size={16} aria-hidden="true" /> {prepared ? "Open share sheet" : `Share (${count})`}</button>
      </div>
      <p><Lock size={12} aria-hidden="true" /> Sharing is subject to document permissions.</p>
      {error && !dialog.current?.open && <p role="alert">{error}</p>}
    </section>}
    <dialog className={`fk-document-dialog fk-identity-actions-dialog${cardPreview ? " fk-identity-preview-menu" : ""}`}
      ref={dialog} aria-label="More actions"
      onClose={() => {
        if (detailsRequest.current && !detailsRequest.current.signal.aborted) {
          detailsRequest.current.abort();
          detailsRequest.current = null;
          setBusy(false);
        }
        setDetails(null);
        setActionItem(null);
        setPrepared(null);
      }}>
      {details ? <>
        <button type="button" onClick={() => setDetails(null)}><ChevronLeft size={18} /> Back to actions</button>
        <ScanDetails document={details.document} initialEditing={details.edit} onClose={() => setDetails(null)} />
      </> : actionItem && <>
        <button className="fk-document-close" type="button" aria-label="Close actions" onClick={() => dialog.current.close()}><X size={18} /></button>
        <h2>More Actions</h2>
        <button type="button" onClick={() => { dialog.current.close(); onProfile(actionItem); }}><UserRound size={18} /> View Profile</button>
        {!actionItem.sharedSource && <button type="button" disabled={busy || (cardPreview ? !actionItem.scanStatus : !onReplace)}
          onClick={() => {
            dialog.current.close();
            if (!cardPreview) { onReplace(); return; }
            const holder = profiles.find(({ id }) => id === actionItem.memberId)?.name;
            openReplacement(actionItem, [documentType, holder].filter(Boolean).join(" · "));
          }}><RefreshCw size={18} /> Replace Document</button>}
        {cardPreview && actionItem.scanStatus === "READY" && !actionItem.sharedSource &&
          <button type="button" disabled={busy} onClick={() => openDetails(actionItem, documentType === "Birth Certificate")}>
            {documentType === "Birth Certificate" ? <Pencil size={18} /> : <FileText size={18} />}
            {documentType === "Birth Certificate" ? "Edit Details" : "Extracted Details"}
          </button>}
        {!cardPreview && <>
          {!actionItem.sharedSource && <>
            <button type="button" disabled={busy} onClick={() => run("download", [actionItem])}><Download size={18} /> Download</button>
            <button type="button" disabled={busy || !navigator.share} onClick={() => run("share", [actionItem])}><Share2 size={18} /> {prepared ? "Open share sheet" : "Share"}</button>
          </>}
        </>}
        {actionItem.sharedSource ? <SharedByRow name={actionItem.sharedByName} />
          : (cardPreview || canManage(actionItem)) && <button type="button" disabled={!canManage(actionItem)}
            onClick={() => { dialog.current.close(); onProfile(actionItem, true); }}><Lock size={18} /> Manage Access</button>}
        {!actionItem.sharedSource && <button className="fk-identity-remove" type="button" disabled={busy}
          onClick={() => run("remove", [actionItem])}><Trash2 size={18} /> Remove</button>}
        {!cardPreview && <button type="button" aria-pressed={selection.includes(actionItem.documentId)}
          onClick={() => { toggleSelection(actionItem.documentId); dialog.current.close(); }}><Check size={18} /> Select document</button>}
        {error && <p role="alert">{error}</p>}
      </>}
    </dialog>
  </>;
}
