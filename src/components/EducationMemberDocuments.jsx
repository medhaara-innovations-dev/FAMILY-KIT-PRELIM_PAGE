import { useEffect, useRef, useState } from "react";
import { Check, ChevronLeft, ChevronRight, Download, EllipsisVertical, FileText, Image, Layers, RefreshCw, Share2, Trash2, UserRound, Users, X } from "lucide-react";
import useDocumentThumbnail from "./useDocumentThumbnail.js";
import EducationDocumentViewer from "./EducationDocumentViewer.jsx";
import ProfileAvatar from "./ProfileAvatar.jsx";
import { canUseDocumentAction, sharedDocumentActionUrl } from "../api/familyConnectionsApi.js";
import { canReplace, formatOf, keyOf, openReplacement, shortName } from "./educationItems.mjs";
import { downloadOriginals, originalEntry } from "./downloadOriginals.mjs";
import { useReopenDocument } from "./documentReturn.js";

/**
 * Education & Work — one family member's documents (screen 1 of the redesign).
 * Every action (⋮ actions, Download, Share) opens a pop-up that asks which documents it applies to.
 */
function Meta({ item, count }) {
  const format = formatOf(item);
  return <span className="fk-edu-row-meta">
    {format && <span className={`fk-edu-chip${format === "PDF" ? " is-pdf" : " is-image"}`}>
      {format === "PDF" ? <FileText size={13} aria-hidden="true" /> : <Image size={13} aria-hidden="true" />}
      {format === "PDF" ? "PDF" : "Image"}</span>}
    {count > 0 && <span className="fk-edu-pages"><Layers size={13} aria-hidden="true" /> {count} {count === 1 ? "Page" : "Pages"}</span>}
  </span>;
}

function DocumentRow({ item, originalUrl, onOpen, onPreview }) {
  const row = useRef(null);
  const preview = useDocumentThumbnail(item, originalUrl, row, true);
  const count = Math.max(item.pageCount || 0, preview?.count || 0);
  useEffect(() => { onPreview(keyOf(item), { count, url: preview?.urls?.[0] }); }, [count, preview]); // eslint-disable-line react-hooks/exhaustive-deps
  return <button ref={row} type="button" className="fk-edu-row" onClick={onOpen}>
    <span className="fk-edu-thumb">
      {preview?.urls?.[0] ? <img src={preview.urls[0]} alt="" /> : <FileText size={22} aria-hidden="true" />}
    </span>
    <span className="fk-edu-row-text">
      <strong>{shortName(item)}</strong>
      <Meta item={item} count={count} />
    </span>
    <ChevronRight size={20} aria-hidden="true" className="fk-edu-row-arrow" />
  </button>;
}

export default function EducationMemberDocuments({ profile, familyProfiles, records, related, career, originalUrl,
  onProfile, onDelete, onManage, onManageRecords, canManage, onClose, onChangeMember, onRelated, onAllFamily }) {
  const page = useRef(null);
  const actionsDialog = useRef(null);
  const picker = useRef(null);
  const [active, setActive] = useState(null);
  // Back from View Profile reopens the document that was open.
  useReopenDocument(records.map(keyOf), setActive);
  const [picking, setPicking] = useState(null); // download | share | manage | replace | remove
  const [picked, setPicked] = useState([]);
  const [confirming, setConfirming] = useState(false);
  const [previews, setPreviews] = useState({});
  const [shareFiles, setShareFiles] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const actions = {
    download: { title: "Download documents", hint: "Tick the documents you want to download.", verb: "Download", multi: true,
      eligible: (item) => canUseDocumentAction(item, "download"), reason: "Download not allowed for this shared document" },
    share: { title: "Share documents", hint: "Tick the documents you want to share.", verb: "Share", multi: true,
      eligible: (item) => canUseDocumentAction(item, "share"), reason: "Sharing not allowed for this shared document" },
    manage: { title: "Manage access", hint: onManageRecords ? "Tick the documents whose access you want to change." : "Choose the document whose access you want to change.",
      verb: "Continue", multi: Boolean(onManageRecords), eligible: (item) => Boolean(canManage?.(item)), reason: "Only the owner can manage access" },
    replace: { title: "Replace document", hint: "Choose the document you want to replace with a new scan or file.", verb: "Replace", multi: false,
      eligible: canReplace, reason: "Only your own scanned documents can be replaced" },
    remove: { title: "Remove documents", hint: "Tick the documents you want to remove permanently.", verb: "Remove", multi: true, danger: true,
      eligible: (item) => !item.sharedSource, reason: "Documents shared with you cannot be removed" },
  };
  const action = picking && actions[picking];
  const eligible = action ? records.filter(action.eligible) : [];
  const chosen = records.filter((item) => picked.includes(keyOf(item)));
  const allPicked = eligible.length > 0 && eligible.every((item) => picked.includes(keyOf(item)));

  useEffect(() => {
    page.current?.closest(".fk-cat-content")?.scrollTo({ top: 0 });
  }, [profile.id]);
  useEffect(() => {
    if (picking && picker.current && !picker.current.open) picker.current.showModal();
  }, [picking]);

  // Sharing files needs the tap that opens the share sheet, so prepare the files as they are picked.
  const pickedKey = picking === "share" ? picked.join(",") : "";
  useEffect(() => {
    if (!pickedKey) return;
    const controller = new AbortController();
    const items = records.filter((item) => pickedKey.split(",").includes(keyOf(item)));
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
  // Manage access, Replace and Remove always start with nothing ticked.
  function start(kind) {
    actionsDialog.current?.close();
    setError("");
    setConfirming(false);
    const usable = kind === "download" || kind === "share" ? records.filter(actions[kind].eligible) : [];
    setPicked(usable.length === 1 ? [keyOf(usable[0])] : []);
    setPicking(kind);
  }

  function stop() {
    picker.current?.close();
    setPicking(null);
    setPicked([]);
    setConfirming(false);
  }

  function toggle(item) {
    const id = keyOf(item);
    setConfirming(false);
    setError("");
    setPicked((current) => action.multi
      ? (current.includes(id) ? current.filter((key) => key !== id) : [...current, id])
      : (current[0] === id ? [] : [id]));
  }

  async function run(task) {
    setBusy(true);
    setError("");
    try { await task(); } catch (cause) {
      if (cause.name === "NotAllowedError") setError("The files are ready. Tap Share again.");
      else if (cause.name !== "AbortError") setError(cause.message || "Something went wrong. Try again.");
    } finally { setBusy(false); }
  }

  function confirm() {
    if (!chosen.length) return;
    if (picking === "download") run(async () => {
      await downloadOriginals(chosen.map((item) => originalEntry(item, shortName(item), originalUrl)));
      stop();
    });
    if (picking === "share") run(async () => {
      if (!files) return;
      if (!navigator.canShare?.({ files })) throw new Error("This device cannot share these files. You can download them instead.");
      await navigator.share({ files });
      stop();
    });
    if (picking === "manage") {
      const items = chosen;
      stop();
      if (onManageRecords) onManageRecords(items);
      else onManage?.(items[0]);
    }
    if (picking === "replace") {
      const item = chosen[0];
      stop();
      openReplacement(item, shortName(item));
    }
    if (picking === "remove") {
      if (!confirming) { setConfirming(true); return; }
      run(async () => {
        for (const item of chosen) await onDelete(item);
        stop();
      });
    }
  }

  const name = profile.name || profile.label;
  const rememberPreview = (id, value) => setPreviews((current) =>
    current[id]?.count === value.count && current[id]?.url === value.url ? current : { ...current, [id]: value });

  return <section ref={page} className="fk-edu-member-page" aria-labelledby="fk-edu-member-title">
    <div className="fk-cat-top fk-glass-header fk-edu-member-top">
      <header className="fk-cat-header">
        <button type="button" className="fk-cat-back" aria-label="Back to Education and Work" onClick={onClose}><ChevronLeft size={24} strokeWidth={2.25} className="fk-back-icon" aria-hidden="true" /></button>
        <h1 id="fk-edu-member-title">Education &amp; Work</h1>
        <div className="fk-cat-header-actions">
          <button type="button" className="fk-cat-search-btn" aria-label="Document actions" aria-haspopup="dialog"
            disabled={!records.length} onClick={() => actionsDialog.current?.showModal()}><EllipsisVertical size={20} /></button>
        </div>
      </header>
      <section className="fk-cat-filter-section">
        <p className="fk-cat-filter-label">View Records of</p>
        <div className="fk-cat-filter-scroll">
          <button type="button" className="fk-cat-filter" aria-pressed={false} onClick={onAllFamily}><span>All Family</span></button>
          {familyProfiles.map((person) => <button key={person.id} type="button"
            className={`fk-cat-filter ${profile.id === person.id ? "fk-cat-filter-active" : ""}`}
            aria-pressed={profile.id === person.id} onClick={() => onChangeMember(person.id)}>
            <span className="fk-cat-radio" aria-hidden="true">
              <ProfileAvatar memberId={person.id} connectedPhotoUrl={person.connectedPhotoUrl}
                name={person.connectedPhotoUrl !== undefined ? person.name : undefined} className="fk-cat-filter-avatar">
                {person.connectedPhotoUrl === undefined ? <span /> : null}
              </ProfileAvatar>
            </span>
            <span>{person.label}</span>
          </button>)}
        </div>
      </section>
    </div>

    <dialog ref={actionsDialog} className="fk-document-dialog fk-edu-actions" aria-labelledby="fk-edu-actions-title">
      <button className="fk-document-close" type="button" aria-label="Close actions" onClick={() => actionsDialog.current?.close()}><X size={18} /></button>
      <h2 id="fk-edu-actions-title">Document Actions</h2>
      <div className="fk-edu-actions-list">
        <button type="button" onClick={() => { actionsDialog.current?.close(); onProfile({ memberId: profile.id }); }}>
          <UserRound size={20} aria-hidden="true" /><span>View Profile</span><ChevronRight size={18} aria-hidden="true" /></button>
        <button type="button" onClick={() => start("manage")}>
          <Users size={20} aria-hidden="true" /><span>Manage Access</span><ChevronRight size={18} aria-hidden="true" /></button>
        <button type="button" onClick={() => start("replace")}>
          <RefreshCw size={20} aria-hidden="true" /><span>Replace Document</span><ChevronRight size={18} aria-hidden="true" /></button>
        <button type="button" className="is-danger" onClick={() => start("remove")}>
          <Trash2 size={20} aria-hidden="true" /><span>Remove Document</span><ChevronRight size={18} aria-hidden="true" /></button>
      </div>
    </dialog>

    <dialog ref={picker} className={`fk-document-dialog fk-edu-picker${action?.danger ? " is-danger" : ""}`} aria-labelledby="fk-edu-picker-title"
      onCancel={(event) => { event.preventDefault(); if (!busy) stop(); }}>
      {action && <>
        <button className="fk-document-close" type="button" aria-label="Close" disabled={busy} onClick={stop}><X size={18} /></button>
        <h2 id="fk-edu-picker-title">{action.title}</h2>
        <p className="fk-edu-picker-hint">{action.hint}</p>
        <div className="fk-edu-picker-bar">
          <span>{picked.length} of {eligible.length} selected</span>
          {action.multi && <button type="button" disabled={busy || !eligible.length} onClick={() => {
            setConfirming(false);
            setPicked(allPicked ? [] : eligible.map(keyOf));
          }}>{allPicked ? "Clear all" : "Select all"}</button>}
        </div>
        <div className="fk-edu-picker-list" role="group" aria-label="Documents">
          {records.map((item) => {
            const allowed = action.eligible(item);
            const on = picked.includes(keyOf(item));
            const preview = previews[keyOf(item)];
            return <button key={keyOf(item)} type="button" className="fk-edu-pick" disabled={!allowed || busy}
              role={action.multi ? "checkbox" : "radio"} aria-checked={on} onClick={() => toggle(item)}>
              <span className={`fk-edu-check${action.multi ? "" : " is-radio"}${on ? " is-on" : ""}`} aria-hidden="true">
                {on && (action.multi ? <Check size={14} /> : <span />)}</span>
              <span className="fk-edu-pick-thumb">{preview?.url ? <img src={preview.url} alt="" /> : <FileText size={18} aria-hidden="true" />}</span>
              <span className="fk-edu-pick-text">
                <strong>{shortName(item)}</strong>
                {allowed ? <Meta item={item} count={preview?.count || 0} /> : <small>{action.reason}</small>}
              </span>
            </button>;
          })}
        </div>
        {confirming && <p className="fk-edu-confirm">Permanently remove {chosen.length === 1 ? `"${shortName(chosen[0])}"` : `${chosen.length} documents`} from FamilyKit? This cannot be undone.</p>}
        {error && <p className="fk-edu-error" role="alert">{error}</p>}
        <div className="fk-edu-picker-actions">
          <button type="button" className="fk-edu-secondary" disabled={busy} onClick={stop}>Cancel</button>
          <button type="button" className={action.danger ? "fk-edu-danger" : "fk-edu-primary"}
            disabled={busy || !chosen.length || (picking === "share" && !files)} onClick={confirm}>
            {picking === "share" && chosen.length > 0 && !files ? "Preparing…"
              : busy ? "Please wait…"
              : confirming ? "Yes, remove"
              : `${action.verb}${action.multi && chosen.length ? ` (${chosen.length})` : ""}`}
          </button>
        </div>
      </>}
    </dialog>

    <div className="fk-edu-member-name">
      <strong>{name}</strong>
      <small><FileText size={13} aria-hidden="true" /> {records.length} {records.length === 1 ? "Document" : "Documents"}
        {career ? " · Career" : ""}</small>
    </div>

    {!records.length && <p className="fk-edu-empty" role="status">No {career ? "career" : "education"} documents added yet.</p>}
    <div className="fk-edu-list">
      {records.map((item) => <DocumentRow key={keyOf(item)} item={item} originalUrl={originalUrl}
        onOpen={() => setActive(keyOf(item))} onPreview={rememberPreview} />)}
    </div>

    {related.length > 0 && <section className="fk-education-related">
      <h3>Related Documents <small>{related.length} {related.length === 1 ? "document" : "documents"}</small></h3>
      <button type="button" className="fk-cat-document-tile" onClick={onRelated}>
        <FileText size={20} aria-hidden="true" />
        <span><strong>{name}</strong><small>{career ? "Education Documents" : "Career Documents"}</small></span>
        <ChevronRight size={16} aria-hidden="true" />
      </button>
    </section>}

    {records.length > 0 && <footer className="fk-edu-footer">
      <button type="button" className="fk-edu-secondary" onClick={() => start("download")}><Download size={17} aria-hidden="true" /> Download</button>
      <button type="button" className="fk-edu-primary" onClick={() => start("share")}><Share2 size={17} aria-hidden="true" /> Share</button>
    </footer>}

    {active && records.length > 0 && <EducationDocumentViewer records={records} startId={active} previews={previews} memberName={name}
      originalUrl={originalUrl} onClose={() => setActive(null)} onProfile={onProfile} onDelete={onDelete}
      onManage={onManage} onManageRecords={onManageRecords} canManage={canManage} />}
  </section>;
}
