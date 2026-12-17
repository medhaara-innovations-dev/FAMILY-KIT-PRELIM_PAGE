import { useEffect, useRef, useState } from "react";
import { Check, ChevronRight, Circle, Download, Lock, RefreshCw, Share2, ShieldCheck, X } from "lucide-react";
import { downloadScan } from "../api/documentScannerApi.js";
import { canUseDocumentAction, downloadSharedDocument, sharedDocumentActionUrl } from "../api/familyConnectionsApi.js";
import { OPEN_DOCUMENT_UPLOAD } from "../api/documentsApi.js";
import { householdCardTitle, isInvoiceOrReceipt } from "./HouseholdWarrantyCards.jsx";
import SavedDocumentPreview from "./SavedDocumentPreview.jsx";
import useDocumentThumbnail from "./useDocumentThumbnail.js";
import { originalShareFile } from "./originalShareFile.mjs";
import "./WarrantyOriginals.css";

export const warrantyProductName = householdCardTitle;

const originalUrl = ({ documentId }) => downloadScan(documentId);
const formatOf = (item) => [item.mime, item.contentType, item.fileName].some((value) =>
  /(?:application\/pdf\b|\.pdf$)/i.test(value || "")) ? "PDF" : "IMG";
const nameOf = (item) => isInvoiceOrReceipt(item.documentType) ? item.documentType : "Warranty Receipt";
const pagesOf = (count) => `${count} ${count === 1 ? "page" : "pages"}`;

function OriginalCard({ item, name, selected, toggle, onOpen, onCount, getOriginalUrl, longPress, manage }) {
  const tile = useRef(null);
  const press = useRef(null);
  const held = useRef(false);
  const preview = useDocumentThumbnail(item, getOriginalUrl, tile, true);
  const [brokenPreview, setBrokenPreview] = useState(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const shareFile = useRef(null);
  const thumbnail = preview?.urls[0];
  const count = preview?.count || item.pageCount;
  useEffect(() => {
    if (count) onCount(item.documentId, count);
  }, [count, item.documentId, onCount]);
  const selectable = !item.sharedSource && !item.reviewPending;
  function stopPress() {
    if (press.current) window.clearTimeout(press.current.timer);
    press.current = null;
  }
  useEffect(() => stopPress, []);

  async function fileAction(sharing) {
    const action = sharing ? "share" : "download";
    if (!canUseDocumentAction(item, action)) return;
    setActionBusy(true);
    setActionError("");
    try {
      if (!sharing) {
        if (item.sharedSource) {
          await downloadSharedDocument(item.sharedSource, item.fileName || name);
          return;
        }
        const link = document.createElement("a");
        link.href = await getOriginalUrl(item);
        link.download = item.fileName || name;
        link.click();
        return;
      }
      if (shareFile.current?.item !== item || shareFile.current.expires <= Date.now()) {
        const url = item.sharedSource ? await sharedDocumentActionUrl(item.sharedSource, "share") : await getOriginalUrl(item);
        const response = await fetch(url, { cache: "no-store" });
        if (!response.ok) throw new Error("Could not prepare this document.");
        shareFile.current = { item, file: originalShareFile(await response.blob(), item, name), expires: Date.now() + 60_000 };
      }
      const files = [shareFile.current.file];
      if (!navigator.canShare({ files })) throw new Error("This device cannot share this file. You can download it.");
      await navigator.share({ files });
    } catch (error) {
      if (error.name === "NotAllowedError" && sharing && shareFile.current) setActionError("The file is ready. Tap Share again.");
      else if (error.name !== "AbortError") setActionError(error.message);
    } finally {
      setActionBusy(false);
    }
  }

  return <article className="fk-warranty-original" ref={tile}
    onPointerDown={longPress && selectable ? (event) => {
      stopPress();
      held.current = false;
      if (event.button !== 0 || event.target.closest("button:not(.fk-warranty-original-image)")) return;
      const { clientX, clientY } = event;
      press.current = { clientX, clientY, timer: window.setTimeout(() => {
        held.current = true;
        press.current = null;
        toggle();
      }, 500) };
    } : undefined}
    onPointerMove={(event) => {
      if (press.current && Math.hypot(event.clientX - press.current.clientX, event.clientY - press.current.clientY) > 8) stopPress();
    }}
    onPointerUp={stopPress} onPointerCancel={stopPress} onPointerLeave={stopPress}
    onContextMenu={longPress && selectable ? (event) => event.preventDefault() : undefined}>
    <header><strong>{name}</strong>
      <span className="fk-warranty-original-controls">
      {manage && <button type="button" aria-label={`Manage access for ${name}`} onClick={manage}>
        <Lock size={16} aria-hidden="true" />
      </button>}
      {selectable && <button type="button" aria-label={`Select ${name}`} aria-pressed={selected} onClick={toggle}>
        {selected ? <Check size={17} /> : <Circle size={17} />}
      </button>}
      </span>
    </header>
    <button type="button" className="fk-warranty-original-image" aria-label={`Open ${name}`} onClick={(event) => {
      if (!held.current || event.detail === 0) onOpen();
      held.current = false;
    }}>
      {thumbnail && brokenPreview !== thumbnail
        ? <img src={thumbnail} alt="" draggable="false" onError={() => setBrokenPreview(thumbnail)} />
        : (preview?.failed || (thumbnail && brokenPreview === thumbnail)) && <span>Preview unavailable</span>}
    </button>
    <footer><span>{count ? pagesOf(count) : ""}</span><span>{formatOf(item)}</span></footer>
    <div className="fk-identity-preview-actions">
      <button type="button" disabled={actionBusy || !selectable || item.scanStatus !== "READY"} onClick={() => {
        const { documentId, memberId, fileName } = item;
        window.dispatchEvent(new CustomEvent(OPEN_DOCUMENT_UPLOAD, { detail: { replacement: { documentId, memberId, fileName } } }));
      }}><RefreshCw size={16} aria-hidden="true" /> Replace</button>
      <button type="button" disabled={actionBusy || item.reviewPending || !canUseDocumentAction(item, "share") || !navigator.share || !navigator.canShare}
        onClick={() => fileAction(true)}><Share2 size={16} aria-hidden="true" /> Share</button>
      <button type="button" disabled={actionBusy || !canUseDocumentAction(item, "download")} onClick={() => fileAction(false)}><Download size={16} aria-hidden="true" /> Download</button>
    </div>
    {actionError && <small role="status">{actionError}</small>}
  </article>;
}

export default function WarrantyOriginals({ group, others, onOpenGroup, profileLabel, onDeviceDetails,
  documentName = nameOf, groupName = warrantyProductName, GroupIcon = ShieldCheck, variant = "",
  getOriginalUrl = originalUrl, otherGroupLabel, otherDocumentLimit = Infinity, longPress = false,
  resultsLabel = "Uploaded Originals", relatedContent, onOpenOriginal, onManage }) {
  const [selected, setSelected] = useState([]);
  const [counts, setCounts] = useState({});
  const [active, setActive] = useState(null);
  const [prepared, setPrepared] = useState(null);
  const [error, setError] = useState("");
  const [waitingToShare, setWaitingToShare] = useState(false);
  const viewer = useRef(null);
  const documents = group.documents;
  const chosen = documents.filter((item) => selected.includes(item.documentId));
  const selectedRef = useRef(chosen);
  selectedRef.current = chosen;
  const recordCount = useRef((id, count) => setCounts((previous) =>
    previous[id] === count ? previous : { ...previous, [id]: count }));

  useEffect(() => {
    if (active && !viewer.current.open) viewer.current.showModal();
  }, [active]);

  useEffect(() => {
    if (!selected.length) return;
    const controller = new AbortController();
    Promise.all(selectedRef.current.map(async (item) => {
      const response = await fetch(await getOriginalUrl(item), { signal: controller.signal, cache: "no-store" });
      if (!response.ok) throw new Error("An original could not be loaded.");
      const blob = await response.blob();
      return originalShareFile(blob, item, documentName(item));
    })).then((files) => {
      if (!controller.signal.aborted) setPrepared({ selected, files });
    }).catch(() => {
      if (!controller.signal.aborted) setError("Could not load the selected originals. Try selecting them again.");
    });
    return () => controller.abort();
  }, [selected, documentName, getOriginalUrl]);

  const files = prepared?.selected === selected ? prepared.files : null;
  async function share() {
    if (typeof navigator.share !== "function" || typeof navigator.canShare !== "function" ||
        (files && !navigator.canShare({ files }))) {
      setError("Download the files to attach them in WhatsApp, Mail, or another app.");
      return;
    }
    if (!files) {
      setWaitingToShare(true);
      return;
    }
    setError("");
    setWaitingToShare(false);
    try {
      await navigator.share({ files });
    } catch (cause) {
      if (cause.name !== "AbortError") setError("Could not share the files. You can download them instead.");
    }
  }
  function download() {
    files.forEach((file) => {
      const url = URL.createObjectURL(file);
      const link = document.createElement("a");
      link.href = url;
      link.download = file.name;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  }

  return <section className={`fk-warranty-originals ${variant}`} aria-label={groupName(group.card)}>
    <div className="fk-warranty-results"><h2>{resultsLabel}</h2>
      <span>{documents.length} {documents.length === 1 ? "document" : "documents"}</span></div>
    {onDeviceDetails && <button type="button" className="fk-review-secondary" onClick={onDeviceDetails}>View product details</button>}
    {documents.map((item) => <OriginalCard key={item.documentId} item={item} name={documentName(item)} onCount={recordCount.current} getOriginalUrl={getOriginalUrl}
      manage={onManage?.(item)}
      selected={selected.includes(item.documentId)} onOpen={() => onOpenOriginal ? onOpenOriginal(item) : setActive(item)} longPress={longPress}
      toggle={() => {
        setError("");
        setWaitingToShare(false);
        setSelected((current) => current.includes(item.documentId)
          ? current.filter((id) => id !== item.documentId) : [...current, item.documentId]);
      }} />)}
    {relatedContent}
    {others.length > 0 && <>
      <div className="fk-warranty-results"><h2>Others</h2>
        <span>{others.reduce((sum, other) => sum + other.documents.length, 0)} documents</span></div>
      {others.map((other) => <button type="button" className="fk-warranty-original fk-warranty-other"
        key={other.card.id} onClick={() => onOpenGroup(other.card)}>
        <span className="fk-warranty-other-title"><GroupIcon size={17} /> <span>
          <strong>{groupName(other.card)}</strong>
          {other.card.device.memberId && <small>{profileLabel(other.card.device.memberId)}</small>}
          <small>{otherGroupLabel || `${other.documents.length} ${other.documents.length === 1 ? "original document" : "original documents"}`}</small>
        </span><ChevronRight size={17} /></span>
        {other.documents.slice(0, otherDocumentLimit).map((item) => <span className="fk-warranty-other-file" key={item.documentId}>
          {documentName(item)} <small>{formatOf(item)}</small>
        </span>)}
        {other.documents.length > otherDocumentLimit && <small className="fk-originals-more">+{other.documents.length - otherDocumentLimit} More</small>}
      </button>)}
    </>}
    {chosen.length > 0 && <div className="fk-warranty-original-sheet">
      <strong>{groupName(group.card)}</strong>
      {chosen.map((item) => <div key={item.documentId} className="fk-warranty-other-file">
        {documentName(item)} <small>{counts[item.documentId] ? pagesOf(counts[item.documentId]) : ""}</small>
      </div>)}
      <div className="fk-warranty-original-actions">
        <button type="button" disabled={!files} onClick={download}><Download size={16} /> Download</button>
        <button type="button" onClick={share}><Share2 size={16} /> Share</button>
      </div>
      {error ? <small role="alert">{error}</small> : <small role="status">
        {!files ? "Preparing selected originals…" : waitingToShare ? "Files ready. Tap Share to choose an app."
          : "Sharing is subject to document permissions."}
      </small>}
    </div>}
    <dialog ref={viewer} className="fk-document-dialog fk-warranty-original-viewer"
      aria-label={active ? documentName(active) : "Document preview"} onClose={() => setActive(null)}>
      {active && <>
        <button type="button" className="fk-document-close" aria-label="Close original" onClick={() => viewer.current.close()}><X size={17} /></button>
        <SavedDocumentPreview key={active.documentId} item={active} title={documentName(active)} profilePreview
          originalUrl={() => getOriginalUrl(active)} />
      </>}
    </dialog>
  </section>;
}
