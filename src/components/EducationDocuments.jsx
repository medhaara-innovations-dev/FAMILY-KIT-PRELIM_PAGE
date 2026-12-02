import { useEffect, useRef, useState } from "react";
import { ArrowLeft, BriefcaseBusiness, Check, ChevronRight, Download, FileText, GraduationCap, Lock, MoreVertical, RefreshCw, Share2, Trash2, UserRound, X } from "lucide-react";
import SavedDocumentPreview from "./SavedDocumentPreview.jsx";
import { OPEN_DOCUMENT_UPLOAD } from "../api/documentsApi.js";
import "./EducationDocuments.css";

const keyOf = (item) => item.documentId;
const nameOf = (item) => item.title || item.subcategory || item.fileName;

const isCareer = (item) => /\b(resume|r?sum?|cv|curriculum vitae|offer letter|appointment letter|employment|experience letter|career)\b/i
  .test([item.subcategory, item.title, item.fileName].filter(Boolean).join(" ").replace(/[_-]+/g, " "));
const formatOf = (item) => /pdf/i.test(item.mime || item.contentType || item.fileName) ? "PDF"
  : /image|\.(jpe?g|png)$/i.test(item.mime || item.contentType || item.fileName) ? "IMG" : "";

function CertificateTile({ item, selected, selecting, toggle, open, originalUrl }) {
  const timer = useRef();
  const tile = useRef(null);
  const [preview, setPreview] = useState(null);
  const origin = useRef();
  const held = useRef(false);
  const cancel = () => clearTimeout(timer.current);
  useEffect(() => () => clearTimeout(timer.current), []);
  const id = item.documentId;
  useEffect(() => {
    const controller = new AbortController();
    const urls = [];
    let task;
    async function load() {
      const mime = item.mime || item.contentType;
      if (mime && !["application/pdf", "image/jpeg", "image/png"].includes(mime)) return;
      const result = await fetch(await originalUrl(item), { signal: controller.signal, cache: "no-store" });
      if (!result.ok) return;
      let blob = await result.blob();
      let count = 1;
      if (mime === "application/pdf" || /\.pdf$/i.test(item.fileName)) {
        const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
        const worker = await import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url");
        const data = await blob.arrayBuffer();
        if (controller.signal.aborted) return;
        pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
        task = pdfjs.getDocument({ data, isEvalSupported: false });
        const pdf = await task.promise;
        count = pdf.numPages;
        const { info } = await pdf.getMetadata().catch(() => ({}));
        const imageBundle = info?.Subject === "FamilyKit captured images" ||
          (item.fileName === "Scanned document.pdf" && /pdf-lib/i.test(info?.Producer || ""));
        for (let index = 1; index <= (imageBundle ? count : 1); index += 1) {
          if (controller.signal.aborted) return;
          const page = await pdf.getPage(index);
          const dimensions = page.getViewport({ scale: 1 });
          const viewport = page.getViewport({ scale: Math.min(1, 600 / Math.max(dimensions.width, dimensions.height)) });
          const canvas = document.createElement("canvas");
          canvas.width = Math.ceil(viewport.width);
          canvas.height = Math.ceil(viewport.height);
          await page.render({ canvas, viewport }).promise;
          const image = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
          page.cleanup();
          if (!image || controller.signal.aborted) return;
          urls.push(URL.createObjectURL(image));
        }
        if (!controller.signal.aborted) setPreview({ urls: [...urls], count });
        return;
      }
      if (mime) blob = new Blob([blob], { type: mime });
      if (controller.signal.aborted) return;
      urls.push(URL.createObjectURL(blob));
      setPreview({ urls: [...urls], count });
    }
    const start = () => load().catch(() => {}).finally(() => task?.destroy().catch(() => {}));
    const observer = typeof IntersectionObserver === "function" ? new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) { observer.disconnect(); start(); }
    }) : null;
    if (observer) observer.observe(tile.current);
    else start();
    return () => {
      observer?.disconnect();
      controller.abort();
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [id]);
  const count = preview?.count || item.pageCount;
  return <button ref={tile} type="button" className="fk-education-tile" aria-pressed={selecting ? selected : undefined}
    onPointerDown={(event) => {
      if (selecting || event.button !== 0) return;
      held.current = false;
      origin.current = [event.clientX, event.clientY];
      timer.current = setTimeout(() => { held.current = true; toggle(); }, 550);
    }}
    onPointerMove={(event) => {
      if (origin.current && Math.hypot(event.clientX - origin.current[0], event.clientY - origin.current[1]) > 10) cancel();
    }}
    onPointerUp={cancel} onPointerLeave={cancel} onPointerCancel={cancel}
    onContextMenu={(event) => event.preventDefault()} onClick={(event) => {
      if (held.current && event.detail !== 0) { held.current = false; return; }
      if (selecting) toggle(); else open();
    }}>
    <strong>{nameOf(item)}</strong>
    {selected && <span className="fk-education-selected"><Check size={16} aria-label="Selected" /></span>}
    {preview ? preview.urls.map((url, index) => <span className="fk-education-tile-preview" key={url}>
      <img className="fk-education-thumbnail" src={url} alt={preview.urls.length > 1 ? `Page ${index + 1}` : ""} />
    </span>) : <span className="fk-education-tile-preview">
      <span className="fk-cat-document-tile-icon"><FileText size={22} aria-hidden="true" /></span>
    </span>}
    <span className="fk-education-tile-meta">
      <small>{count ? `${count} ${count === 1 ? "page" : "pages"}` : ""}</small>
      {formatOf(item) && <small className="fk-education-format">{formatOf(item)}</small>}
    </span>
  </button>;
}

function EducationGallery({ profile, profiles, records, related, career, originalUrl, onProfile, onDelete, onClose, onChangeMember, onRelated }) {
  const gallery = useRef(null);
  const viewer = useRef(null);
  const galleryActions = useRef(null);
  const [active, setActive] = useState(null);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [selection, setSelection] = useState(null);
  const [shareFiles, setShareFiles] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const activeItem = records.find((item) => keyOf(item) === active);
  const actionItem = selection?.length === 1 ? records.find((item) => keyOf(item) === selection[0])
    : !selection?.length && records.length === 1 ? records[0] : null;
  const recordRef = useRef(records);
  recordRef.current = records;
  const urlRef = useRef(originalUrl);
  urlRef.current = originalUrl;

  useEffect(() => {
    gallery.current?.closest(".fk-cat-content")?.scrollTo({ top: 0 });
    gallery.current?.querySelector("button")?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    if (activeItem && viewer.current && !viewer.current.open) viewer.current.showModal();
  }, [activeItem]);
  useEffect(() => {
    if (!selection?.length) return;
    const controller = new AbortController();
    Promise.all(selection.map(async (id) => {
      const item = recordRef.current.find((record) => keyOf(record) === id);
      const response = await fetch(await urlRef.current(item), { signal: controller.signal, cache: "no-store" });
      if (!response.ok) throw new Error("An original could not be loaded.");
      const blob = await response.blob();
      return new File([blob], item.fileName, { type: item.mime || item.contentType || blob.type });
    })).then((files) => {
      if (!controller.signal.aborted) setShareFiles({ selection, files });
    }).catch((cause) => { if (!controller.signal.aborted) setError(cause.message); });
    return () => controller.abort();
  }, [selection]);

  function toggle(item) {
    setError("");
    const id = keyOf(item);
    setSelection((previous) => previous?.includes(id) ? previous.filter((key) => key !== id) : [...(previous || []), id]);
  }

  async function downloadSelected() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      for (const item of records.filter((record) => selection.includes(keyOf(record)))) {
        const link = document.createElement("a");
        link.href = await originalUrl(item);
        link.download = item.fileName;
        link.click();
      }
    } catch (cause) { setError(cause.message); }
    finally { setBusy(false); }
  }

  const files = shareFiles?.selection === selection ? shareFiles.files : null;
  const canShare = Boolean(files && navigator.canShare?.({ files }));
  const canReplace = (item) => item?.scanStatus === "READY" && !item.sharedSource;
  function replaceOriginal(item) {
    if (!canReplace(item)) return;
    galleryActions.current?.close();
    viewer.current?.close();
    window.dispatchEvent(new CustomEvent(OPEN_DOCUMENT_UPLOAD, { detail: {
      replacement: { documentId: item.documentId, memberId: item.memberId, fileName: item.fileName },
    } }));
  }
  async function removeOriginal() {
    if (busy || !actionItem || actionItem.sharedSource ||
      !window.confirm(`Permanently remove "${actionItem.fileName}" from FamilyKit?`)) return;
    setBusy(true);
    setError("");
    try {
      await onDelete(actionItem);
      setSelection(null);
      galleryActions.current?.close();
    } catch (cause) {
      setError(cause.message);
    } finally {
      setBusy(false);
    }
  }
  return <section ref={gallery} className="fk-education-gallery fk-education-gallery-page" aria-labelledby="fk-education-title">
    <header className="fk-education-header">
      <button type="button" aria-label="Back to Education and Career" onClick={onClose}><ArrowLeft size={20} /></button>
      <h2 id="fk-education-title">{career ? "Career Documents" : "Education Documents"}</h2>
      <button type="button" aria-label="More actions" aria-haspopup="dialog" onClick={() => galleryActions.current?.showModal()}><MoreVertical size={20} /></button>
    </header>
    <dialog ref={galleryActions} className="fk-document-dialog fk-identity-actions-dialog fk-education-actions" aria-label="More Actions">
      <button className="fk-document-close" type="button" aria-label="Close actions" onClick={() => galleryActions.current?.close()}><X size={18} /></button>
      <h2>More Actions</h2>
      <button type="button" onClick={() => {
        galleryActions.current?.close();
        onProfile({ memberId: profile.id, sharedSource: records.find((record) => record.sharedSource)?.sharedSource });
      }}><UserRound size={18} /> View Profile</button>
      <button type="button" disabled={!canReplace(actionItem) || busy}
        onClick={() => replaceOriginal(actionItem)}><RefreshCw size={18} /> Replace original</button>
      <button type="button" disabled><Lock size={18} /> Manage access</button>
      <button type="button" className="fk-education-remove" disabled={busy || !actionItem || Boolean(actionItem.sharedSource)}
        onClick={removeOriginal}><Trash2 size={18} /> Remove</button>
      {!actionItem && records.length > 1 && <p>Select one document to remove it.</p>}
      {error && <p role="alert">{error}</p>}
    </dialog>
    <div className="fk-education-filters">
      <small>View Records of</small>
      <div className="fk-education-filter-row" role="group" aria-label="Family profiles">
        {profiles.map((person) => <button key={person.id} type="button" aria-pressed={profile.id === person.id}
          onClick={() => onChangeMember(person.id)}>{person.label}</button>)}
      </div>
    </div>
    <div className="fk-education-summary">
      <strong>{profile.name || profile.label} Documents</strong>
      <small>{records.length} {records.length === 1 ? "document" : "documents"}</small>
    </div>
    <div className="fk-education-bar">
      {selection ? <>
        <strong>{selection.length} selected</strong>
        <button type="button" disabled={busy || !records.length} onClick={() => setSelection(records.map(keyOf))}>Select All</button>
        <button type="button" disabled={busy} onClick={() => { setSelection(null); setError(""); }}>Cancel</button>
      </> : <button type="button" disabled={!records.length} onClick={() => setSelection([])}>Select documents</button>}
    </div>
    {!records.length && <p role="status">No education documents added yet.</p>}
    <div className="fk-education-grid">
      {records.map((item) => <CertificateTile key={keyOf(item)} item={item} originalUrl={originalUrl} selecting={Boolean(selection)}
        selected={selection?.includes(keyOf(item))} toggle={() => toggle(item)} open={() => setActive(keyOf(item))} />)}
    </div>
    {related.length > 0 && <section className="fk-education-related">
      <h3>Related Documents <small>{related.length} {related.length === 1 ? "document" : "documents"}</small></h3>
      <button type="button" className="fk-cat-document-tile" onClick={onRelated}>
        {career ? <GraduationCap size={20} aria-hidden="true" /> : <BriefcaseBusiness size={20} aria-hidden="true" />}
        <span><strong>{profile.name || profile.label}</strong><small>{career ? "Education Documents" : "Career Documents"}</small></span>
        <ChevronRight size={16} aria-hidden="true" />
      </button>
    </section>}
    {selection && <footer className="fk-education-bar fk-education-viewer-actions">
      <button type="button" disabled={busy || !selection.length} onClick={downloadSelected}><Download size={18} /> Download</button>
      <button type="button" className="fk-document-primary" disabled={!canShare || busy} onClick={async () => {
        try { await navigator.share({ files }); }
        catch (cause) { if (cause.name !== "AbortError") setError(cause.message); }
      }}><Share2 size={18} /> Share</button>
      {files && !canShare && <small>File sharing is unavailable on this device.</small>}
    </footer>}
    {error && <p role="alert">{error}</p>}
    {activeItem && <dialog ref={viewer} className="fk-document-dialog fk-education-viewer" aria-label={nameOf(activeItem)}
      onClose={() => { setActive(null); setActionsOpen(false); }}>
      <header className="fk-education-header">
        <button type="button" aria-label="Close document" onClick={() => viewer.current?.close()}><X size={20} /></button>
        <h2>{nameOf(activeItem)}</h2>
        <button type="button" aria-label="Document actions" onClick={() => setActionsOpen(true)}><MoreVertical size={20} /></button>
      </header>
      <SavedDocumentPreview key={active} item={activeItem} title={nameOf(activeItem)}
        education originalUrl={originalUrl} onEducationDelete={activeItem.sharedSource ? undefined : onDelete}
        onReplace={canReplace(activeItem) ? () => replaceOriginal(activeItem) : undefined}
        onProfile={() => {
          viewer.current?.close();
          onProfile(activeItem);
        }}
        actionsOpen={actionsOpen} onActionsClose={() => setActionsOpen(false)}
        onDeleted={() => viewer.current?.close()} />
    </dialog>}
  </section>;
}

export default function EducationDocuments({ profiles, records, originalUrl, onProfile, onDelete }) {
  const [expanded, setExpanded] = useState({});
  const [gallery, setGallery] = useState(null);
  const group = (id, career) => records.filter((item) => item.memberId === id && isCareer(item) === career);
  const profile = profiles.find(({ id }) => id === gallery?.member);
  if (profile) return <EducationGallery key={`${profile.id}:${gallery.career}`} profile={profile} profiles={profiles}
      records={group(profile.id, gallery.career)} related={group(profile.id, !gallery.career)} career={gallery.career}
      originalUrl={originalUrl} onProfile={onProfile} onDelete={onDelete} onClose={() => setGallery(null)}
      onChangeMember={(member) => setGallery({ ...gallery, member })}
      onRelated={() => setGallery({ ...gallery, career: !gallery.career })} />;
  return <>
    {[false, true].map((career) => {
      const members = profiles.filter((person) => group(person.id, career).length);
      if (!members.length && career) return null;
      const Icon = career ? BriefcaseBusiness : GraduationCap;
      return <section className="fk-education-records" key={String(career)}>
        <h3>{career ? "Career Records" : "Education Records"}</h3>
        {!members.length && <p role="status">No education documents added yet.</p>}
        {members.map((person) => {
          const items = group(person.id, career);
          const key = `${person.id}:${career}`;
          const names = (list) => list.map((item) => <li key={keyOf(item)}>
            <span>{nameOf(item)}</span>{formatOf(item) && <small className="fk-education-format">{formatOf(item)}</small>}
          </li>);
          return <section key={key} className="fk-cat-document-group fk-education-member">
            <button type="button" className="fk-cat-document-tile" onClick={() => setGallery({ member: person.id, career })}>
              <span className="fk-cat-document-tile-icon"><Icon size={20} aria-hidden="true" /></span>
              <span className="fk-education-member-info"><strong>{person.name || person.label}</strong>{person.name && <small className="fk-education-relationship">{person.label}</small>}
                <small>{items.length} {items.length === 1 ? "original document" : "original documents"}</small></span>
              <ChevronRight size={16} aria-hidden="true" />
            </button>
            <ul>{names(items.slice(0, 2))}</ul>
            {items.length > 2 && <>
              <div className="fk-education-expanded" data-open={Boolean(expanded[key])} aria-hidden={!expanded[key]}>
                <ul>{names(items.slice(2))}</ul>
              </div>
              <button type="button" aria-expanded={Boolean(expanded[key])} onClick={() => setExpanded((state) => ({ ...state, [key]: !state[key] }))}>
                {expanded[key] ? "Show fewer" : `+ ${items.length - 2} More`}
              </button>
            </>}
          </section>;
        })}
      </section>;
    })}

  </>;
}
