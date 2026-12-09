import { useEffect, useRef, useState } from "react";
import { ArrowLeft, BriefcaseBusiness, Check, ChevronRight, Download, Eye, FileText, GraduationCap, Lock, MoreVertical, RefreshCw, Share2, Trash2, UserRound, X } from "lucide-react";
import SavedDocumentPreview from "./SavedDocumentPreview.jsx";
import { OPEN_DOCUMENT_UPLOAD } from "../api/documentsApi.js";
import { scannerRequest } from "../api/documentScannerApi.js";
import ProfileAvatar from "./ProfileAvatar.jsx";
import educationImage from "../assets/images/Education.png";
import "./EducationDocuments.css";

const keyOf = (item) => item.documentId;
const nameOf = (item) => item.title || item.subcategory || item.fileName;

const isCareer = (item) => /\b(resume|r?sum?|cv|curriculum vitae|offer letter|appointment letter|employment|experience letter|career)\b/i
  .test([item.subcategory, item.title, item.fileName].filter(Boolean).join(" ").replace(/[_-]+/g, " "));
const formatOf = (item) => /pdf/i.test(item.mime || item.contentType || item.fileName) ? "PDF"
  : /image|\.(jpe?g|png)$/i.test(item.mime || item.contentType || item.fileName) ? "IMG" : "";
const canReplace = (item) => item?.scanStatus === "READY" && !item.sharedSource;

function openReplacement(item) {
  window.dispatchEvent(new CustomEvent(OPEN_DOCUMENT_UPLOAD, { detail: {
    replacement: { documentId: item.documentId, memberId: item.memberId, fileName: item.fileName },
  } }));
}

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
    {preview ? preview.urls.map((url, index) => <span className="fk-education-tile-preview" data-format={formatOf(item)} key={url}>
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

function EducationGallery({ profile, profiles, records, related, career, originalUrl, onProfile, onDelete, onClose, onChangeMember, onRelated,
  initialSelection = null, onManage, canManage, showHistory = false }) {
  const gallery = useRef(null);
  const viewer = useRef(null);
  const galleryActions = useRef(null);
  const [active, setActive] = useState(null);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [selection, setSelection] = useState(initialSelection);
  const [choosingRemoval, setChoosingRemoval] = useState(false);
  const [shareFiles, setShareFiles] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const activeItem = records.find((item) => keyOf(item) === active);
  const actionItem = selection?.length === 1 ? records.find((item) => keyOf(item) === selection[0])
    : !selection?.length && records.length === 1 ? records[0] : null;
  const removable = career ? [] : records.filter((item) => !item.sharedSource);
  const recordRef = useRef(records);
  recordRef.current = records;
  const urlRef = useRef(originalUrl);
  urlRef.current = originalUrl;

  useEffect(() => {
    gallery.current?.closest(".fk-cat-content")?.scrollTo({ top: 0 });
    gallery.current?.querySelector("button")?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    if (activeItem && viewer.current && !viewer.current.open) {
      viewer.current.showModal();
    }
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
  function replaceOriginal(item) {
    if (!canReplace(item)) return;
    galleryActions.current?.close();
    viewer.current?.close();
    openReplacement(item);
  }
  async function removeOriginal(item) {
    if (busy || !item || item.sharedSource ||
      !window.confirm(`Permanently remove "${item.fileName}" from FamilyKit?`)) return;
    setBusy(true);
    setError("");
    try {
      await onDelete(item);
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
    <dialog ref={galleryActions} className="fk-document-dialog fk-identity-actions-dialog fk-education-actions"
      aria-label="More Actions" onClose={() => setChoosingRemoval(false)}>
      <button className="fk-document-close" type="button" aria-label="Close actions" onClick={() => galleryActions.current?.close()}><X size={18} /></button>
      <h2>More Actions</h2>
      {choosingRemoval ? <>
        <p>Choose a certificate to remove.</p>
        {removable.map((item) => <button type="button" key={keyOf(item)} disabled={busy}
          onClick={() => removeOriginal(item)}><FileText size={18} />
          <span className="fk-education-removal-name">{nameOf(item)}
            {item.fileName && item.fileName !== nameOf(item) && <small>{item.fileName}</small>}
          </span></button>)}
        <button type="button" disabled={busy} onClick={() => setChoosingRemoval(false)}>Back</button>
      </> : <>
      <button type="button" onClick={() => {
        galleryActions.current?.close();
        onProfile({ memberId: profile.id, sharedSource: records.find((record) => record.sharedSource)?.sharedSource });
      }}><UserRound size={18} /> View Profile</button>
      <button type="button" disabled={!canReplace(actionItem) || busy}
        onClick={() => replaceOriginal(actionItem)}><RefreshCw size={18} /> Replace original</button>
      <button type="button" disabled><Lock size={18} /> Manage access</button>
      <button type="button" className="fk-education-remove"
        disabled={busy || (actionItem ? Boolean(actionItem.sharedSource) : !removable.length)}
        onClick={() => actionItem ? removeOriginal(actionItem) : setChoosingRemoval(true)}><Trash2 size={18} /> Remove</button>
      {career && !actionItem && records.length > 1 && <p>Select one document to remove it.</p>}
      </>}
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
      <button type="button" disabled={busy || !selection.length} onClick={downloadSelected}><Download size={16} aria-hidden="true" /> Download</button>
      <button type="button" className="fk-document-primary" disabled={!canShare || busy} onClick={async () => {
        try { await navigator.share({ files }); }
        catch (cause) { if (cause.name !== "AbortError") setError(cause.message); }
      }}><Share2 size={16} aria-hidden="true" /> Share</button>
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
        allowShare={!showHistory || !activeItem.sharedSource}
        onReplace={canReplace(activeItem) ? () => replaceOriginal(activeItem) : undefined}
        onManage={canManage?.(activeItem) ? () => {
          viewer.current?.close();
          onManage(activeItem);
        } : undefined}
        onProfile={() => {
          viewer.current?.close();
          onProfile(activeItem);
        }}
        actionsOpen={actionsOpen} onActionsClose={() => setActionsOpen(false)}
        onDeleted={() => viewer.current?.close()} />
      {showHistory && activeItem.scanStatus === "READY" && !activeItem.sharedSource &&
        <EducationVersionHistory key={active} item={activeItem} />}
    </dialog>}
  </section>;
}

function EducationVersionHistory({ item }) {
  const [history, setHistory] = useState({});
  const [version, setVersion] = useState(null);
  const path = `/${encodeURIComponent(item.documentId)}`;
  useEffect(() => {
    const controller = new AbortController();
    scannerRequest(`${path}?versions=1`, { signal: controller.signal }).then((result) => {
      if (!controller.signal.aborted) setHistory(result);
    }).catch((failure) => {
      if (!controller.signal.aborted) setHistory({ error: failure.message });
    });
    return () => controller.abort();
  }, [path]);
  return <details className="fk-cat-document-group fk-education-version-history">
    <summary>Version history</summary>
    {history.error && <p role="alert">{history.error}</p>}
    {history.versions?.length === 0 && <p>No previous versions.</p>}
    {history.versions?.map((entry) => <button type="button" key={entry.versionId}
      aria-pressed={entry.versionId === version?.versionId}
      onClick={() => setVersion(entry.versionId === version?.versionId ? null : entry)}>
      {entry.fileName}{entry.uploadedAt ? ` · ${new Date(entry.uploadedAt).toLocaleDateString("en-IN")}` : ""}
    </button>)}
    {version && <SavedDocumentPreview key={version.versionId} item={{ ...item, ...version, scanStatus: undefined }}
      title={version.fileName} profilePreview allowShare={false}
      originalUrl={async () => (await scannerRequest(`${path}/original?version=${encodeURIComponent(version.versionId)}`)).url} />}
  </details>;
}

const educationRanks = [
  [/\b(?:ph\.?\s*d|doctorate)\b/i, "PhD", 6],
  [/\b(?:m\.?\s*tech|master of technology)\b/i, "M.Tech", 5],
  [/\b(?:m\.?\s*e\.?|mba|m\.?\s*sc|master(?:’s|s)?|postgraduate)\b/i, "Postgraduate", 5],
  [/\b(?:b\.?\s*tech|bachelor of technology)\b/i, "B.Tech", 4],
  [/\b(?:b\.?\s*e\.?|b\.?\s*sc|b\.?\s*com|bachelor(?:’s|s)?|undergraduate)\b/i, "Degree", 4],
  [/\bdiploma\b/i, "Diploma", 3],
  [/\b(?:intermediate|class\s*(?:12|xii)|12th|higher secondary|senior secondary|hsc)\b/i, "Intermediate", 2],
  [/\b(?:ssc|class\s*(?:10|x)\b|10th|secondary school|matriculation)\b/i, "10th", 1],
  [/\bdegree\b/i, "Degree", 4],
];

function qualificationsFor(records, details) {
  const groups = new Map();
  const normalize = (value) => value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  for (const item of records) {
    const detail = details[item.documentId];
    const fields = [...(detail?.extracted?.details || []), ...(detail?.additionalFields || [])];
    const read = (pattern) => fields.find(({ label, semanticId, fieldKey, value, correctedValue, originalValue }) =>
      pattern.test(`${fieldKey || semanticId || ""} ${label || ""}`) && (value || correctedValue || originalValue));
    const get = (pattern) => {
      const field = read(pattern);
      return (field?.correctedValue ?? field?.value ?? field?.originalValue)?.trim();
    };
    const qualification = get(/\b(?:qualification|degree|credential|education\.degree)\b/i);
    const description = [qualification, detail?.extracted?.title, item.subcategory, item.fileName].filter(Boolean).join(" ").replaceAll("_", " ");
    const level = educationRanks.find(([pattern]) => pattern.test(description));
    const name = qualification || (level ? level[1] : nameOf(item));
    const provider = get(/\b(?:university|board)\b/i) || get(/\b(?:institution|school|college)\b/i);
    const completion = get(/\bpassingYear\b/i) ||
      get(/\b(?:award date|passing date|passing year|year of passing|passing date or year|graduation date|completion year|completion date)\b/i) ||
      get(/\b(?:examination held|exam date|examination date|exam year|examination year|examination session)\b/i) ||
      detail?.education?.memoPeriod;
    const years = new Set(completion?.match(/(?<!\d)(?:18|19|20|21)\d{2}(?!\d)/g));
    const year = years.size === 1 ? [...years][0] : undefined;
    const stream = get(/\b(?:speciali[sz]ation|stream|discipline|major)\b/i);
    const grade = get(/\b(?:grade|gpa|percentage|cgpa|class awarded|aggregate marks|marks obtained)\b/i);
    const certificateNameField = fields.find(({ fieldKey, semanticId, label, value, correctedValue, originalValue }) =>
      (correctedValue || value || originalValue) && (
        [fieldKey, semanticId].some((key) => /^(?:studentName|person\.name)$/i.test(key ?? "")) ||
        /^(?:name|name of (?:the )?(?:student|candidate|certificate holder)|student name|candidate name|certificate holder name|certified that)$/i
          .test(label?.trim() ?? "")
      ));
    const certificateName = (certificateNameField?.correctedValue ?? certificateNameField?.value ??
      certificateNameField?.originalValue)?.trim();
    const rollNumber = get(/\b(?:rollNumber|roll number|hall ticket|registration number)\b/i);
    const pursuing = /^(?:currently pursuing|pursuing|in progress|ongoing|currently enrolled)$/i.test(
      get(/\b(?:enrollment status|enrolment status|qualification status|education status|status)\b/i) || "");
    const key = detail?.education && qualification ? JSON.stringify(["education", normalize(qualification)])
      : qualification && provider && year ? JSON.stringify([qualification, provider, year, stream || ""].map(normalize)) : item.documentId;
    const past = groups.get(key);
    const summary = { provider, year, stream, grade, certificateName, rollNumber };
    if (past) {
      past.records.push(item);
      for (const [field, value] of Object.entries(summary)) past[field] ||= value;
      past.pursuing ||= pursuing;
    } else groups.set(key, { key, name, rank: level?.[2] || 0, short: level?.[1] || name, ...summary, pursuing, records: [item] });
  }
  return [...groups.values()].sort((a, b) => b.rank - a.rank || (b.year || "").localeCompare(a.year || ""));
}

function EducationJourney({ profiles, records, originalUrl, onProfile, onDelete, onManage, canManage, selectedMember, onSelectMember }) {
  const [gallery, setGallery] = useState(null);
  const [actionCard, setActionCard] = useState(null);
  const [choosingOriginal, setChoosingOriginal] = useState(false);
  const [hiddenCards, setHiddenCards] = useState([]);
  const qualificationActions = useRef(null);
  const [details, setDetails] = useState({});
  const [loading, setLoading] = useState(false);
  const detailsKey = records.filter((item) => item.scanStatus === "READY" && !item.sharedSource && !isCareer(item))
    .map((item) => [item.documentId, item.fileName, item.updatedAt || item.createdAt || ""]);
  const requestKey = JSON.stringify(detailsKey);
  useEffect(() => {
    const controller = new AbortController();
    const ids = JSON.parse(requestKey).map(([id]) => id);
    const results = Object.create(null);
    let cursor = 0;
    setLoading(ids.length > 0);
    setDetails({});
    async function load() {
      while (!controller.signal.aborted && cursor < ids.length) {
        const id = ids[cursor++];
        try {
          results[id] = await scannerRequest(`/${encodeURIComponent(id)}`, { signal: controller.signal });
        } catch {
          // Keep the saved title usable if details are unavailable.
        }
      }
    }
    Promise.all(Array.from({ length: Math.min(4, ids.length) }, load)).then(() => {
      if (!controller.signal.aborted) { setDetails(results); setLoading(false); }
    });
    return () => controller.abort();
  }, [requestKey]);

  const add = () => window.dispatchEvent(new Event(OPEN_DOCUMENT_UPLOAD));
  const memberRecords = (id) => records.filter((item) => item.memberId === id);
  const profile = profiles.find((person) => person.id === selectedMember);
  const empty = <div className="fk-education-journey-empty">
    <img src={educationImage} alt="" />
    <h3>No education journey yet</h3>
    <p>Add your qualifications to build your education journey.</p>
    <button type="button" className="fk-document-primary" onClick={add}>Add Documents</button>
  </div>;
  if (profile && gallery) {
    const items = memberRecords(profile.id);
    const selected = items.filter((item) => gallery.ids.includes(item.documentId));
    const remaining = items.filter((item) => !gallery.ids.includes(item.documentId));
    const shown = gallery.related ? remaining : selected;
    return <EducationGallery key={String(Boolean(gallery.related))} profile={profile} profiles={profiles}
      records={shown} related={gallery.related ? selected : remaining}
      career={shown.length > 0 && shown.every(isCareer)}
      initialSelection={gallery.selection}
      originalUrl={originalUrl} onProfile={onProfile} onDelete={onDelete} onManage={onManage} canManage={canManage}
      showHistory onClose={() => setGallery(null)}
      onChangeMember={(id) => { setGallery(null); onSelectMember(id); }}
      onRelated={() => setGallery({ ...gallery, related: !gallery.related })} />;
  }
  if (profile) {
    const items = memberRecords(profile.id);
    const qualifications = qualificationsFor(items.filter((item) => !isCareer(item)), details)
      .filter(({ key }) => !hiddenCards.includes(key));
    const career = items.filter(isCareer);
    const replaceable = actionCard?.records.filter(canReplace) ?? [];
    function startReplacement(item) {
      qualificationActions.current?.close();
      openReplacement(item);
    }
    return <section className="fk-education-journey">
      <header className="fk-education-header fk-education-qualification-heading" id="all-categories-heading">
        <h2>Education</h2>
        <small>{qualifications.length} {qualifications.length === 1 ? "qualification" : "qualifications"}</small>
      </header>
      {loading && <p role="status">Loading qualification details…</p>}
      {!qualifications.length ? empty : qualifications.map(({ key, name, stream, provider, year, grade,
        certificateName, rollNumber, pursuing, records: originals }) => {
        const ids = originals.map(keyOf);
        return <article key={key} className="fk-cat-document-group fk-education-qualification fk-education-qualification-card">
          <header>
            <span className="fk-education-qualification-icon"><GraduationCap size={20} strokeWidth={1.5} aria-hidden="true" /></span>
            <span className="fk-education-qualification-name"><h3>{name}
              {year && !pursuing && <Check size={14} aria-label="Completed" />}</h3>
              {year && <small>{year}</small>}
              {stream && <small>{stream}</small>}
              {pursuing && <small>Currently pursuing</small>}
            </span>
            <button type="button" aria-label={`More actions for ${name}`} aria-haspopup="dialog"
              onClick={() => {
                setActionCard({ key, records: originals });
                qualificationActions.current?.showModal();
              }}><MoreVertical size={16} /></button>
            {typeof navigator.share === "function" && originals.every((item) => !item.sharedSource) &&
              <button type="button" aria-label={`Share documents for ${name}`}
                onClick={() => setGallery({ ids, selection: ids })}><Share2 size={16} /></button>}
          </header>
          <dl>{[["Name on Certificate", certificateName, true], ["Hall Ticket / Reg. No.", rollNumber, !grade],
            ["Marks / Grade", grade, !rollNumber], ["University / Board", provider, true]].filter(([, value]) => value)
            .map(([label, value, full]) => <div key={label} className={full ? "fk-education-qualification-wide" : undefined}>
              <dt>{label}</dt><dd>{value}</dd></div>)}</dl>
          <footer>
            <span className="fk-cat-document-tile-icon"><FileText size={18} aria-hidden="true" /></span>
            <span><strong>Education Document</strong><small>{originals.map(nameOf).join(", ")}</small>
              <small>{ids.length} {ids.length === 1 ? "document" : "documents"}</small></span>
            <button type="button" className="fk-doc-outline" aria-label={`View documents for ${name}`}
              onClick={() => setGallery({ ids })}>View <Eye size={14} aria-hidden="true" /></button>
          </footer>
        </article>;
      })}
      {career.length > 0 && <button type="button" className="fk-doc-outline" onClick={() => setGallery({ ids: career.map(keyOf) })}>
        View career documents ({career.length})
      </button>}
      <dialog ref={qualificationActions} className="fk-document-dialog fk-identity-actions-dialog fk-education-actions"
        aria-label="More Actions" onClose={() => { setActionCard(null); setChoosingOriginal(false); }}>
        <button className="fk-document-close" type="button" aria-label="Close actions"
          onClick={() => qualificationActions.current?.close()}><X size={18} /></button>
        <h2>More Actions</h2>
        {actionCard && (choosingOriginal ? replaceable.map((item) => <button type="button" key={item.documentId}
          onClick={() => startReplacement(item)}><FileText size={18} /> {nameOf(item)}</button>) : <>
          <button type="button" onClick={() => {
            const sharedSource = actionCard.records.find((item) => item.sharedSource)?.sharedSource;
            qualificationActions.current?.close();
            onProfile({ memberId: profile.id, sharedSource });
          }}><UserRound size={18} /> View Profile</button>
          <button type="button" disabled={!replaceable.length} onClick={() => {
            if (replaceable.length === 1) startReplacement(replaceable[0]);
            else setChoosingOriginal(true);
          }}><RefreshCw size={18} /> Replace original</button>
          <button type="button" disabled><Lock size={18} /> Manage access</button>
          <button type="button" className="fk-education-remove" onClick={() => {
            setHiddenCards((current) => [...current, actionCard.key]);
            qualificationActions.current?.close();
          }}><Trash2 size={18} /> Remove</button>
        </>)}
      </dialog>
    </section>;
  }
  if (!records.length) return empty;
  return <section className="fk-education-records fk-education-journey">
    {loading && <p role="status">Loading qualification details…</p>}
    {profiles.map((person) => {
      const items = memberRecords(person.id);
      if (!items.length) return null;
      const qualifications = qualificationsFor(items.filter((item) => !isCareer(item)), details);
      const milestones = [...qualifications].reverse();
      return <button key={person.id} type="button" className="fk-cat-document-tile fk-education-journey-member"
        onClick={() => onSelectMember(person.id)}>
        <span className="fk-education-journey-avatar">
          <ProfileAvatar memberId={person.id} connectedPhotoUrl={person.connectedPhotoUrl}
            name={person.name || person.label} className="fk-cat-filter-avatar">
            <span>{(person.name || person.label).charAt(0)}</span>
          </ProfileAvatar>
        </span>
        <span className="fk-education-journey-identity">
          <span className="fk-education-journey-name"><strong>{person.name || person.label}</strong>
            <span className="fk-education-journey-relation">{person.label}</span></span>
          <small>Total {qualifications.length} {qualifications.length === 1 ? "qualification" : "qualifications"}</small>
        </span>
        <ChevronRight size={18} aria-hidden="true" />
        {milestones.length > 0 && <span className="fk-education-journey-summary">
          {milestones.map(({ key, short, pursuing }) =>
            <span key={key} data-pursuing={pursuing}>{short}</span>)}
        </span>}
      </button>;
    })}
  </section>;
}

export default function EducationDocuments(props) {
  return props.journey ? <EducationJourney {...props} /> : <EducationRecords {...props} />;
}

function EducationRecords({ profiles, records, originalUrl, onProfile, onDelete }) {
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
