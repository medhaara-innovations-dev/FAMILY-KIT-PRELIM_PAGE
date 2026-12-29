import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Download, EllipsisVertical, Lock, Pencil, RefreshCw, Share2, Trash2, UserRound, X } from "lucide-react";
import { deleteScan, downloadScan, scannerRequest } from "../api/documentScannerApi.js";
import { DOCUMENT_SAVED } from "../api/documentsApi.js";
import { canUseDocumentAction, sharedDocumentActionUrl } from "../api/familyConnectionsApi.js";
import ScanDetails from "./ScanDetails.jsx";
import { SavedCustomDocumentFields } from "./CustomDocumentFields.jsx";
import ProfileAvatar from "./ProfileAvatar.jsx";
import SharedByRow from "./SharedByRow.jsx";
import SharedDocumentMutations from "./SharedDocumentMutations.jsx";
import "./IdentityDocumentPreview.css";
import { downloadOriginals, originalEntry } from "./downloadOriginals.mjs";

const identityNumberActions = {
  "PAN Card": "revealPan",
  "Voter Card": "revealVoterId",
  "Ration Card": "revealRationCard",
  "Caste Certificate": "revealCasteCertificate",
};

function IdentityNumberCaption({ item, title }) {
  const [number, setNumber] = useState("");
  const aadhaar = title === "Aadhaar Card";
  const action = identityNumberActions[title];
  const { documentId, scanStatus, sharedSource, reviewPending } = item;
  const canRead = scanStatus === "READY" && !sharedSource && !reviewPending && Boolean(action);

  useEffect(() => {
    if (!canRead) return;
    const controller = new AbortController();
    const path = `/${encodeURIComponent(documentId)}`;
    const response = scannerRequest(`${path}/review`, { data: { action }, signal: controller.signal });
    response.then(({ number: value }) => {
      if (controller.signal.aborted || typeof value !== "string") return;
      if (value && !/[*•]/.test(value)) {
        setNumber(value);
      }
    }).catch(() => {
      // Older scans may only have a masked suffix.
    });
    return () => controller.abort();
  }, [action, aadhaar, canRead, documentId]);

  const suffix = item.identitySummary?.identifierSuffix || (aadhaar ? item.sharedDetails?.extracted?.aadhaar?.lastFourDigits : null);
  const masked = (aadhaar ? /^\d{4}$/ : /^[A-Za-z0-9]{1,4}$/).test(suffix || "")
    ? `${aadhaar ? "•••• ••••" : "••••"} ${suffix}` : "";
  const displayedNumber = (canRead && number) || masked;
  return <span>{title}{displayedNumber && `: ${displayedNumber}`}</span>;
}

export default function SavedDocumentPreview({ item, title, profileLabel, onDeleted, actionsOpen, moneyCard = false, bankPreview = false,
  onActionsClose, onProfile, onReplace, onManage, education = false, originalUrl, onEducationDelete,
  profilePreview = false, allowShare = canUseDocumentAction(item, "share"),
  allowDownload = canUseDocumentAction(item, "download"), sharedActionUrl,
  profileActions = false, onRemove,
  identityProfile, onIdentityActions, originalPageViewer = false, detailsOnly = false, documentOnly = false }) {
  const identityPreview = Boolean(onIdentityActions);
  const [pages, setPages] = useState(null);
  const [original, setOriginal] = useState(null);
  const [total, setTotal] = useState(0);
  const [imageScan, setImageScan] = useState(item.mime !== "application/pdf");
  const [shown, setShown] = useState(4);
  const [error, setError] = useState("");
  const [details, setDetails] = useState(null);
  const [busy, setBusy] = useState(false);
  const [activePage, setActivePage] = useState(0);
  const [fullScreen, setFullScreen] = useState(false);
  const viewerPage = originalPageViewer ? activePage : 0;
  const touchStart = useRef(null);
  const originalUrlRef = useRef(originalUrl);
  originalUrlRef.current = originalUrl;
  const actions = useRef(null);
  const checkedShare = useRef(null);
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
      const signedUrl = originalUrlRef.current ? await originalUrlRef.current(item)
        : item.sharedSource ? await sharedDocumentActionUrl(item.sharedSource, "view") : await downloadScan(item.documentId);
      if (controller.signal.aborted) return;
      const response = await fetch(signedUrl, { signal: controller.signal, cache: "no-store" });
      if (!response.ok) throw new Error("The original could not be opened.");
      const blob = await response.blob();
      const inferred = /\.pdf$/i.test(item.fileName) ? "application/pdf"
        : /\.png$/i.test(item.fileName) ? "image/png" : /\.jpe?g$/i.test(item.fileName) ? "image/jpeg" : "";
      const mime = [item.mime, item.contentType, inferred, blob.type]
        .find((type) => ["application/pdf", "image/jpeg", "image/png"].includes(type) ||
          ((originalPageViewer || documentOnly) && /^image\/(?:webp|gif|avif|bmp)$/.test(type)));
      const file = new File([blob], item.fileName, { type: mime });
      if (controller.signal.aborted) return;
      setOriginal(file);
      if (mime === "application/pdf") return;
      if (mime?.startsWith("image/")) {
        setImageScan(true);
        url = URL.createObjectURL(file);
        setPages([url]);
        setTotal(1);
      } else throw new Error("This file type cannot be previewed.");
    }
    load().catch(() => {
      if (!controller.signal.aborted) setError(documentOnly ? "Unable to open the document." : "Preview unavailable. You can download the original.");
    });
    return () => { controller.abort(); if (url) URL.revokeObjectURL(url); };
  }, [item.documentId, item.fileName, item.mime, item.contentType, item.sharedSource?.memberId, education, originalPageViewer, documentOnly]);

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
      const visiblePages = education || documentOnly ? pdf.numPages : moneyCard || profilePreview || identityPreview || captured ? Math.min(shown, pdf.numPages) : 1;
      const firstPage = originalPageViewer && !documentOnly ? viewerPage + 1 : 1;
      const lastPage = originalPageViewer && !documentOnly ? firstPage : visiblePages;
      for (let index = firstPage; index <= lastPage; index += 1) {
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
        if (education || identityPreview || documentOnly) setPages([...urls]);
        page.cleanup();
      }
      if (!stopped) setPages([...urls]);
    }
    render().catch(() => { if (!stopped) setError(documentOnly ? "Unable to open every page of the document." : "Preview unavailable. You can download the original."); });
    return () => {
      stopped = true;
      rendering?.cancel();
      task?.destroy().catch(() => {});
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [original, shown, item.fileName, education, profilePreview, identityPreview, originalPageViewer, viewerPage, documentOnly]);

  async function action(kind) {
    if (busy) return;
    if ((kind === "download" && !allowDownload) || (kind === "share" && !allowShare)) return;
    if (kind === "delete" && !window.confirm("Permanently delete this document and its scanned details?")) return;
    setBusy(true);
    setError("");
    try {
      const authorize = sharedActionUrl || (item.sharedSource
        ? (action) => sharedDocumentActionUrl(item.sharedSource, action) : null);
      if (kind === "download" && original && !item.sharedSource) await downloadOriginals([{ key: `preview:${item.documentId}`, name: title, file: original }]);
      else if (kind === "download") await downloadOriginals([originalEntry(item, title, (doc) => originalUrl ? originalUrl(doc) : downloadScan(doc.documentId))]);
      else if (kind === "share") {
        if (authorize && (checkedShare.current?.file !== original || checkedShare.current.expires <= Date.now())) {
          await authorize("share");
          checkedShare.current = { file: original, expires: Date.now() + 60_000 };
        }
        if (authorize && navigator.userActivation && !navigator.userActivation.isActive) {
          setError("The file is ready. Tap Share again.");
          return;
        }
        await navigator.share({ files: [original] });
      }
      else if (kind === "details") setDetails(education && (item.sharedSource || !item.scanStatus)
        ? item : await scannerRequest(`/${encodeURIComponent(item.documentId)}`));
      else {
        if (education) await onEducationDelete(item);
        else {
          await deleteScan(item.documentId);
          window.dispatchEvent(new Event(DOCUMENT_SAVED));
        }
        onDeleted();
      }
    } catch (failure) {
      if (failure.name !== "AbortError") setError(failure.message);
    } finally { setBusy(false); }
  }

  const canShare = allowShare && original && navigator.canShare?.({ files: [original] });
  const holder = item.identitySummary?.holderName;
  const suffix = item.identitySummary?.identifierSuffix;
  const imagePager = moneyCard || (education && imageScan);
  const currentPage = Math.min(activePage, Math.max(0, (pages?.length || 1) - 1));
  const changePage = (direction) =>
    setActivePage(Math.max(0, Math.min(currentPage + direction, (pages?.length || 1) - 1)));
  function fullScreenViewer() {
    return fullScreen && <FullDocumentViewer item={item} title={title} originalUrl={originalUrl} onClose={() => setFullScreen(false)} />;
  }
  function openPage(url, label) {
    return <button type="button" className="fk-document-image-open" aria-label={`Open ${title} full screen`} onClick={() => setFullScreen(true)}>
      <img src={url} alt={label} />
    </button>;
  }
  if (documentOnly) return <section className="fk-full-document-pages" aria-label={title}>
    {pages?.map((url, index) => <img key={url} src={url} alt={`${title}, page ${index + 1}`} />)}
    {error ? <p role="alert">{error}</p> : (!pages?.length || pages.length < total) && <p role="status">Loading document pages…</p>}
  </section>;
  if (originalPageViewer) {
    function showPage(index) {
      setPages(null);
      setError("");
      setActivePage(index);
    }
    return <section className="fk-original-page-viewer" aria-label={title}>
      <div className="fk-original-page-frame">
        {pages?.[0] ? openPage(pages[0], `${title}, page ${activePage + 1}`)
          : <p role="status">{error || "Loading preview…"}</p>}
      </div>
      {total > 1 && <nav className="fk-identity-preview-pager" aria-label="Document pages">
        <button type="button" aria-label="Previous page" disabled={activePage === 0}
          onClick={() => showPage(activePage - 1)}><ChevronLeft size={16} aria-hidden="true" /></button>
        <span aria-live="polite">Page {activePage + 1} of {total}</span>
        <button type="button" aria-label="Next page" disabled={activePage >= total - 1}
          onClick={() => showPage(activePage + 1)}><ChevronRight size={16} aria-hidden="true" /></button>
      </nav>}
      {detailsOnly ? item.scanStatus === "READY" && !item.sharedSource &&
        <button type="button" className="fk-document-primary" disabled={busy}
          onClick={() => action("details")}>Extracted Details</button>
        : <footer className="fk-warranty-original-sheet">
        <div className="fk-warranty-other-file"><strong>{item.fileName || title}</strong>
          {total > 0 && <span>{total} {total === 1 ? "page" : "pages"}</span>}</div>
        <div className="fk-warranty-original-actions">
          <button type="button" disabled={busy || !allowDownload} onClick={() => action("download")}><Download size={16} aria-hidden="true" /> Download</button>
          {allowShare && <button type="button" disabled={busy || !original}
            onClick={() => canShare ? action("share") : setError("Download the file to share it from another app.")}>
            <Share2 size={16} aria-hidden="true" /> Share</button>}
        </div>
        <small><Lock size={12} aria-hidden="true" /> Sharing is subject to document permissions.</small>
        {error && pages?.length > 0 && <small role="alert">{error}</small>}
      </footer>}
      {detailsOnly && error && pages?.length > 0 && <p role="alert">{error}</p>}
      {detailsOnly && details && <ScanDetails document={details} onClose={() => setDetails(null)} />}
      {!profilePreview && <SharedDocumentMutations item={item} />}
      {fullScreenViewer()}
    </section>;
  }
  if (identityPreview) {
    const name = identityProfile?.name || holder || item.sharedDetails?.extracted?.aadhaar?.fullName || item.fileName;
    return <section className="fk-identity-preview" aria-label={title}>
      <header className="fk-identity-preview-header">
        <ProfileAvatar memberId={identityProfile?.id || item.memberId}
          connectedPhotoUrl={item.sharedSource && !identityProfile ? null : identityProfile?.connectedPhotoUrl}
          name={name} className="fk-identity-preview-avatar">{name.trim().charAt(0).toUpperCase()}</ProfileAvatar>
        <div>
          <h3>{name}</h3>
          <p>
            {identityProfile?.label && <span className="fk-cat-identity-record-relationship">{identityProfile.label}</span>}
            <IdentityNumberCaption key={`${item.documentId}:${title}`} item={item} title={title} />
          </p>
        </div>
        <button type="button" className="fk-cat-identity-menu-button" aria-label={`More actions for ${title}`}
          onClick={onIdentityActions}><EllipsisVertical size={20} aria-hidden="true" /></button>
      </header>
      <div className="fk-identity-preview-frame">
        {pages?.length ? <button type="button" className="fk-identity-preview-image"
          aria-label={`Open ${title} full screen`}
          onClick={() => setFullScreen(true)}><img src={pages[0]} alt={`Preview of ${title}`} /></button>
          : <p role="status">{error || "Loading preview…"}</p>}
      </div>
      <footer className="fk-identity-preview-actions">
        <button type="button" disabled={busy || !allowDownload} onClick={() => action("download")}><Download size={16} aria-hidden="true" /> Download</button>
        <button type="button" disabled={!canShare || busy} onClick={() => action("share")}><Share2 size={16} aria-hidden="true" /> Share</button>
      </footer>
      {error && pages?.length > 0 && <p role="alert">{error}</p>}
      {!profilePreview && <SharedDocumentMutations item={item} />}
      {fullScreenViewer()}
    </section>;
  }
  return <section className="fk-cat-document-groups fk-saved-preview" aria-label="Uploaded document pages">
    {!bankPreview && (holder || profileLabel || suffix) && <div className="fk-saved-preview-summary">
      <span>{holder}{holder && profileLabel ? " · " : ""}{profileLabel}</span>
      {suffix && <small>•••• {suffix}</small>}
    </div>}
    {!bankPreview && <div className="fk-saved-preview-summary"><strong>{imageScan ? "Uploaded images" : "Document preview"}</strong>
      {total > 0 && <small>{total} {imageScan ? (total === 1 ? "image" : "images") : (total === 1 ? "page" : "pages")}</small>}
    </div>}
    {!pages && !error && <p role="status">Loading preview...</p>}
    {imagePager && pages?.length > 0 && <>
      <div className="fk-education-image-page" onTouchStart={(event) => {
        const touch = event.touches[0];
        touchStart.current = event.touches.length === 1 ? [touch.clientX, touch.clientY] : null;
      }} onTouchCancel={() => { touchStart.current = null; }} onTouchEnd={(event) => {
        const start = touchStart.current;
        touchStart.current = null;
        if (!start || event.touches.length) return;
        const { clientX, clientY } = event.changedTouches[0];
        const dx = clientX - start[0];
        if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(clientY - start[1])) changePage(dx < 0 ? 1 : -1);
      }}>
        {openPage(pages[currentPage], `Document page ${currentPage + 1}`)}
        {moneyCard && pages.length > 1 && <button type="button" className="money-flip"
          onClick={() => setActivePage(currentPage ? 0 : 1)}>Flip Card</button>}
      </div>
      <nav className="fk-education-page-picker" aria-label="Image pages">
        {total > 1 && <button type="button" aria-label="Previous page" disabled={currentPage === 0}
          onClick={() => changePage(-1)}><ChevronLeft size={18} aria-hidden="true" /></button>}
        <span aria-live="polite">Page {currentPage + 1} of {total}</span>
        {total > 1 && <button type="button" aria-label="Next page" disabled={currentPage + 1 >= pages.length}
          onClick={() => changePage(1)}><ChevronRight size={18} aria-hidden="true" /></button>}
      </nav>
    </>}
    {!imagePager && pages?.map((url, index) => {
      const label = imageScan
        ? total === 2 ? (profileActions ? `Page ${index + 1} of 2 · ${["Front", "Back"][index]}` : ["Front", "Back"][index])
          : total === 1 ? "Uploaded image" : `Image ${index + 1}`
        : education || profilePreview ? `Page ${index + 1}` : title;
      return <article key={url} className="fk-cat-document-group">
        {!bankPreview && <strong>{label}</strong>}
        {openPage(url, label)}
      </article>;
    })}
    {(!education && imageScan || profilePreview) && pages && shown < total && <button type="button" className="fk-document-primary" onClick={() => {
      setPages(null);
      setShown((value) => value + 4);
    }}>Show more pages</button>}
    {error && <p role="alert">{error}</p>}
      {!profilePreview && <SharedDocumentMutations item={item} />}
    <footer className={education ? "fk-cat-document-group fk-education-viewer-actions" : "fk-cat-document-group"}>
      {!bankPreview && <div className="fk-saved-preview-summary"><strong>{item.fileName}</strong>
        {total > 0 && <small>{total} {imageScan ? (total === 1 ? "image" : "images") : (total === 1 ? "page" : "pages")}</small>}
      </div>}
      <div className="fk-cat-document-actions">
        {allowDownload && <button type="button" disabled={busy} onClick={() => action("download")}><Download size={18} aria-hidden="true" /> Download</button>}
        {canShare && <button type="button" className="fk-document-primary" disabled={busy} onClick={() => action("share")}><Share2 size={18} aria-hidden="true" /> Share</button>}
        {education && <button type="button" disabled={busy} onClick={() => action("details")}>Details</button>}
      </div>
      {!bankPreview && !education && item.scanStatus === "READY" && <div className="fk-cat-document-actions">
        <button type="button" className="fk-document-primary" disabled={busy} onClick={() => action("details")}>Extracted details</button>
      </div>}
    </footer>
    {details && (education ? <div className="fk-cat-document-group">
      <h3>Document details</h3>
      <dl>
        <dt>Name</dt><dd>{item.fileName}</dd>
        <dt>File type</dt><dd>{original?.type || item.mime || item.contentType || "Unavailable"}</dd>
        {total > 0 && <><dt>Pages</dt><dd>{total}</dd></>}
        {item.createdAt && <><dt>Uploaded</dt><dd>{new Date(item.createdAt).toLocaleDateString()}</dd></>}
        {item.updatedAt && <><dt>Last updated</dt><dd>{new Date(item.updatedAt).toLocaleDateString()}</dd></>}
        {item.uploadedByName && <><dt>Uploaded by</dt><dd>{item.uploadedByName}</dd></>}
      </dl>
      <SavedCustomDocumentFields key={details.documentId} document={details} />
      <button type="button" className="fk-document-primary" onClick={() => setDetails(null)}>Close details</button>
    </div> : <ScanDetails document={details} onClose={() => setDetails(null)} />)}
    {fullScreenViewer()}
    <dialog ref={actions} className="fk-document-dialog fk-identity-actions-dialog" aria-label="More actions"
      onCancel={(event) => event.stopPropagation()} onClose={onActionsClose}>
      <button className="fk-document-close" type="button" aria-label="Close actions" onClick={() => actions.current?.close()}><X size={18} aria-hidden="true" /></button>
      <h2>More actions</h2>
      {bankPreview && !item.sharedSource && item.scanStatus === "READY" &&
        <button type="button" disabled={busy} onClick={() => fromMenu(() => action("details"))}>Extracted details</button>}
      {item.sharedSource ? <>
        {onProfile && <button type="button" onClick={() => fromMenu(onProfile)}><UserRound size={18} aria-hidden="true" /> View Profile</button>}
        <SharedByRow name={item.sharedByName} />
        {profileActions && allowDownload && <button type="button" disabled={busy}
          onClick={() => fromMenu(() => action("download"))}><Download size={18} aria-hidden="true" /> Download</button>}
        {profileActions && canShare && <button type="button" disabled={busy}
          onClick={() => fromMenu(() => action("share"))}><Share2 size={18} aria-hidden="true" /> Share</button>}
      </> : profileActions ? <>
        <button type="button" onClick={() => fromMenu(onProfile)}><UserRound size={18} aria-hidden="true" /> View profile</button>
        <button type="button" disabled={!onReplace || busy} onClick={() => fromMenu(onReplace)}><RefreshCw size={18} aria-hidden="true" /> Replace Document</button>
        {allowDownload && <button type="button" disabled={busy} onClick={() => fromMenu(() => action("download"))}><Download size={18} aria-hidden="true" /> Download</button>}
        <button type="button" disabled={!canShare || busy} onClick={() => fromMenu(() => action("share"))}><Share2 size={18} aria-hidden="true" /> Share</button>
        <button type="button" disabled={!onManage} onClick={() => fromMenu(onManage)}><Lock size={18} aria-hidden="true" /> Manage access</button>
        <button type="button" className="fk-education-remove" disabled={!onRemove || busy}
          onClick={() => fromMenu(onRemove)}><Trash2 size={18} aria-hidden="true" /> Remove</button>
      </> : education ? <>
        <button type="button" onClick={() => fromMenu(onProfile)}><UserRound size={18} aria-hidden="true" /> View Profile</button>
        <button type="button" disabled={!onReplace || busy}
          onClick={() => fromMenu(onReplace)}><RefreshCw size={18} aria-hidden="true" /> Replace Document</button>
        <button type="button" disabled={!onManage} onClick={() => fromMenu(onManage)}><Lock size={18} aria-hidden="true" /> Manage access</button>
        {onEducationDelete && <button type="button" className="fk-education-remove" disabled={busy}
          onClick={() => fromMenu(() => action("delete"))}><Trash2 size={18} aria-hidden="true" /> Remove</button>}
      </> : <>
      <button type="button" disabled aria-describedby="fk-edit-saved-details-help"><Pencil size={18} aria-hidden="true" /> Edit details</button>
      <p id="fk-edit-saved-details-help">Saved details are read-only.</p>
      <button type="button" onClick={() => fromMenu(onProfile)}><UserRound size={18} aria-hidden="true" /> View profile</button>
      <button type="button" onClick={() => fromMenu(onReplace)}><RefreshCw size={18} aria-hidden="true" /> Replace Document</button>
      <button type="button" disabled={!onManage} onClick={() => fromMenu(onManage)}><Lock size={18} aria-hidden="true" /> Manage access</button>
      <button type="button" disabled={busy} onClick={() => fromMenu(() => action("delete"))}><Trash2 size={18} aria-hidden="true" /> Remove</button>
      </>}
    </dialog>
  </section>;
}

export function FullDocumentViewer({ item, title, originalUrl, onClose }) {
  const dialog = useRef(null);
  useEffect(() => {
    const node = dialog.current;
    if (node && !node.open) node.showModal();
  }, []);
  return <dialog ref={dialog} className="fk-identity-preview-fullscreen" aria-label={`${title} original pages`}
    onCancel={(event) => event.stopPropagation()} onClose={onClose}>
    <button type="button" aria-label="Close full screen" onClick={() => dialog.current?.close()}><X size={22} aria-hidden="true" /></button>
    <SavedDocumentPreview item={item} title={title} originalUrl={originalUrl} documentOnly />
  </dialog>;
}
