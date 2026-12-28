import { isRecurringBill } from "./savedDocumentRoute.mjs";
import { compactEducationTitle } from "./compactEducationTitle.mjs";
import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { BookOpen, ChevronDown, ChevronLeft, EllipsisVertical, Eye, EyeOff, FileText, IdCard, Landmark, ShieldCheck } from "lucide-react";
import { deleteDocument, downloadDocument, DOCUMENT_SAVED, OPEN_DOCUMENT_UPLOAD } from "../api/documentsApi.js";
import { deleteScan, downloadScan, scannerRequest } from "../api/documentScannerApi.js";
import { connectionsEnabled, dependentProfileAction, listDependentProfiles } from "../api/familyConnectionsApi.js";
import { SELF_PROFILE_ID } from "../api/profilePicturesApi.js";
import { canonicalCategory } from "./documentCategoryLabels.mjs";
import { documentCategoryAppearance } from "../CategoriesPage.jsx";
import DocumentScopeActions from "./DocumentScopeActions.jsx";
import SavedDocumentPreview from "./SavedDocumentPreview.jsx";
import useDocuments from "./useDocuments.js";
import { documentGrantActions } from "./documentAccess.js";
import SharedDocumentMutations from "./SharedDocumentMutations.jsx";

const categories = ["Identity & Personal", "Education & Work", "Money", "Insurance",
  "Property", "Medical Records", "Legal", "Bills & Renewals", "Invoice & Warranties", "Other Documents", "Vehicle & Travel"];
const NO_GRANTS = [];
const profileShortcuts = [["Documents", IdCard], ["Education", BookOpen], ["Money", Landmark], ["Insurance", ShieldCheck]];
const dateFormat = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium" });
const documentTitle = (item) => {
  const caption = item.identitySummary?.documentType || item.subcategory;
  return (item.education || canonicalCategory(item.category) === "Education & Work"
    ? compactEducationTitle(caption) : caption) || item.fileName;
};
const accessFor = (grants, item) => grants.filter(grant => documentGrantActions(grant, item) !== null);
const displayCategory = ({ category, subcategory }) => isRecurringBill({ category, subcategory }) ? "Bills & Renewals"
  : category === "Vehicles" ? "Vehicle & Travel"
  : category === "Family" && ["Ration Card", "Birth Certificate"].includes(subcategory) ? "Legal"
  : categories.includes(canonicalCategory(category)) ? canonicalCategory(category) : "Other Documents";

function UploadDate({ value }) {
  const date = value && new Date(value);
  return date && Number.isFinite(date.getTime()) ? <time dateTime={value}>{dateFormat.format(date)}</time> : null;
}

const originalUrl = (item) => item.scanStatus ? downloadScan(item.documentId) : downloadDocument(item.documentId);

function ProfileDocumentTile({ item, onOpen, selecting, selected, onSelect, sharedMemberId }) {
  const type = item.identitySummary?.documentType || item.subcategory;
  const aadhaar = /^(?:aadhaar|aadhar)(?: card)?$/i.test(type || "");
  const pan = /^pan(?: card)?$/i.test(type || "");
  const path = `/${encodeURIComponent(item.documentId)}`;
  const [number, setNumber] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const suffix = item.identitySummary?.identifierSuffix;
  const hold = useRef();
  const start = useRef();
  const held = useRef(false);
  const cancel = () => clearTimeout(hold.current);
  useEffect(() => () => clearTimeout(hold.current), []);

  async function peek() {
    if (number) { setNumber(""); return; }
    setBusy(true);
    setError("");
    try {
      const result = aadhaar
        ? await scannerRequest(`${path}/aadhaar/reveal`, { method: "POST" })
        : await scannerRequest(`${path}/review`, { data: { action: "revealPan" } });
      const value = result.number;
      if (!(aadhaar ? /^\d{12}$/ : /^[A-Z]{5}\d{4}[A-Z]$/i).test(value || "")) {
        throw new Error("The full number is unavailable.");
      }
      setNumber(aadhaar ? value.match(/.{4}/g).join(" ") : value.toUpperCase());
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  const label = aadhaar ? "Aadhaar" : "PAN";
  return <article className="fk-profile-record-tile" data-selected={selected}>
    <button className="fk-profile-record-open" type="button" aria-pressed={selecting ? selected : undefined}
      onPointerDown={(event) => {
        held.current = false;
        if (event.button !== 0 || selecting || !onSelect) return;
        start.current = [event.clientX, event.clientY];
        hold.current = setTimeout(() => { held.current = true; onSelect(item); }, 550);
      }}
      onPointerMove={(event) => {
        if (start.current && Math.hypot(event.clientX - start.current[0], event.clientY - start.current[1]) > 10) cancel();
      }}
      onPointerUp={cancel} onPointerCancel={cancel} onPointerLeave={cancel}
      onContextMenu={onSelect ? (event) => event.preventDefault() : undefined}
      onClick={(event) => {
        if (held.current && event.detail !== 0) { held.current = false; return; }
        if (selecting) onSelect(item);
        else onOpen(item, event.currentTarget);
      }}>
      {item.identitySummary || displayCategory(item) === "Identity & Personal" || aadhaar || pan
        ? <span className="fk-profile-record-thumbnail" aria-hidden="true"><IdCard size={24} /></span>
        : <DocumentThumbnail item={item} sharedMemberId={sharedMemberId} obscured={Boolean(sharedMemberId)} />}
      <span className="fk-profile-record-title-row">
        <strong>{documentTitle(item)}</strong>
      </span>
    </button>
    {(suffix || number || ((aadhaar || pan) && item.scanStatus === "READY")) && <span className="fk-profile-record-number" data-revealed={Boolean(number)}>
      <small>{number || (suffix ? `•••• ${suffix}` : "Number masked")}</small>
      {(aadhaar || pan) && item.scanStatus === "READY" && <button type="button" disabled={busy}
        aria-label={`${number ? "Hide" : "Show"} ${label} number`} aria-pressed={Boolean(number)} onClick={peek}>
        {number ? <EyeOff size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />}
      </button>}
    </span>}
    <small className="fk-profile-record-uploader">{sharedMemberId ? "Shared with you" : `Uploaded by ${item.uploadedByName || "me"}`}</small>
    {error && <small className="fk-profile-record-peek-error" role="alert">{error}</small>}
  </article>;
}

function DocumentThumbnail({ item, obscured, sharedMemberId }) {
  const host = useRef(null);
  const [url, setUrl] = useState("");
  const { documentId: id, scanStatus, mime, contentType, fileName } = item;
  useEffect(() => {
    const controller = new AbortController();
    let objectUrl;
    let task;
    async function load() {
      try {
        const signed = sharedMemberId
          ? (await dependentProfileAction("document", { memberId: sharedMemberId, documentId: id }, controller.signal)).url
          : await originalUrl(item);
        if (controller.signal.aborted) return;
        const response = await fetch(signed, { signal: controller.signal, cache: "no-store" });
        if (!response.ok) return;
        let blob = await response.blob();
        const type = mime || contentType || blob.type;
        if (type === "application/pdf" || /\.pdf$/i.test(fileName)) {
          const [pdfjs, worker] = await Promise.all([
            import("pdfjs-dist/legacy/build/pdf.mjs"),
            import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url"),
          ]);
          const data = await blob.arrayBuffer();
          if (controller.signal.aborted) return;
          pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
          task = pdfjs.getDocument({ data, isEvalSupported: false });
          const page = await (await task.promise).getPage(1);
          if (controller.signal.aborted) return;
          const original = page.getViewport({ scale: 1 });
          const viewport = page.getViewport({ scale: Math.min(1, 360 / original.width) });
          const canvas = document.createElement("canvas");
          canvas.width = Math.ceil(viewport.width);
          canvas.height = Math.ceil(viewport.height);
          await page.render({ canvas, viewport }).promise;
          blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/webp"));
        } else if (!/^image\/(?:jpeg|png|webp)$/i.test(type) && !/\.(?:jpe?g|png|webp)$/i.test(fileName)) {
          return;
        }
        if (!blob || controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      } catch {
        // Keep the file icon if a thumbnail cannot be loaded.
      }
    }
    const observer = typeof IntersectionObserver === "function" ? new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) { observer.disconnect(); void load(); }
    }) : null;
    if (observer) observer.observe(host.current);
    else void load();
    return () => {
      controller.abort();
      observer?.disconnect();
      task?.destroy().catch(() => {});
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [id, scanStatus, mime, contentType, fileName, sharedMemberId]);
  return <span ref={host} className="fk-profile-record-thumbnail" data-obscured={obscured} aria-hidden="true">
    {url ? <img src={url} alt="" draggable="false" /> : <FileText size={20} />}
  </span>;
}

function useConnectedDocuments(connected, ownProfile) {
  const [state, setState] = useState({ documents: null, error: "" });
  useEffect(() => {
    if (!connectionsEnabled || (!connected && !ownProfile)) return;
    let request;
    async function refresh() {
      request?.abort();
      request = new AbortController();
      const { signal } = request;
      try {
        const sourceIds = connected ? [SELF_PROFILE_ID] : (await listDependentProfiles(signal)).members
          .filter(member => member.isRecipientProfile).map(member => member.memberId);
        const results = await Promise.all(sourceIds.map(async memberId => {
          const { documents } = await dependentProfileAction("open", { memberId }, signal);
          return documents.map(item => ({ ...item, sharedMemberId: memberId }));
        }));
        const documents = results.flat();
        if (!signal.aborted) setState({ documents, error: "" });
      } catch (error) {
        if (signal.aborted) return;
        // A connected account can have no current document grant.
        setState({ documents: [], error: error.status === 404 ? "" : error.message });
      }
    }
    refresh();
    window.addEventListener("focus", refresh);
    window.addEventListener(DOCUMENT_SAVED, refresh);
    return () => {
      request.abort();
      window.removeEventListener("focus", refresh);
      window.removeEventListener(DOCUMENT_SAVED, refresh);
    };
  }, [connected, ownProfile]);
  return state;
}

export default function ProfileConnectedDocuments({ memberId = SELF_PROFILE_ID, memberName = "Me",
  accessEnabled = true, manageEnabled = true, sharedRecords, connected = false, profileLayout = true, onDocumentTotal }) {
  const readOnly = Array.isArray(sharedRecords);
  const ownProfile = accessEnabled && !readOnly && !connected && memberId === SELF_PROFILE_ID;
  const incoming = useConnectedDocuments(connected, ownProfile);
  const { documents, error } = useDocuments(accessEnabled && !readOnly, true, true);
  const [tab, setTab] = useState(readOnly || connected ? "shared" : "mine");
  const [selection, setSelection] = useState(null);
  const [shareReady, setShareReady] = useState(null);
  const [selectionError, setSelectionError] = useState("");
  const [downloading, setDownloading] = useState(false);
  const [permissionState, setPermissionState] = useState({});
  const [permissionRevision, setPermissionRevision] = useState(0);
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const dialog = useRef(null);
  const opener = useRef(null);
  const categoryNodes = useRef([]);
  const canManage = accessEnabled && manageEnabled && !readOnly && connectionsEnabled;
  const grants = permissionState.recipients || NO_GRANTS;
  const owned = accessEnabled && !readOnly
    ? (documents || []).filter((item) => item.memberId === memberId && !item.reviewPending) : [];
  const linkedPolicies = accessEnabled && !readOnly
    ? (documents || []).filter((item) => item.category === "Insurance" && item.memberId !== memberId &&
        !item.reviewPending && Array.isArray(item.linkedMemberIds) && item.linkedMemberIds.includes(memberId)) : [];
  const records = [...owned, ...linkedPolicies];
  const received = connected ? incoming.documents : sharedRecords;
  const sourceMember = connected ? SELF_PROFILE_ID : memberId;
  const shared = readOnly || connected
    ? (received || []).map(item => ({
        ...item, documentId: item.id, sharedByName: connected ? memberName : item.sharedByName,
        sharedMemberId: item.sharedMemberId || sourceMember,
      }))
    : [...owned.filter((item) => accessFor(grants, item).length > 0),
      ...(ownProfile ? (incoming.documents || []).map(item => ({ ...item, documentId: item.id })) : [])];
  const loaded = (!connected || (received && !incoming.error)) && (readOnly || !accessEnabled || documents);
  const documentTotal = loaded
    ? new Set([...records, ...shared].map(({ documentId }) => documentId)).size : null;
  useEffect(() => {
    onDocumentTotal?.({ memberId, total: documentTotal });
  }, [memberId, documentTotal, onDocumentTotal]);
  const activeId = params.get("profile-document");
  const active = [...records, ...shared].find((item) => item.documentId === activeId);
  const receivedTab = tab === "shared" && (connected || readOnly);
  const visible = tab === "shared" ? shared : records;
  const selectedRecords = useRef([]);
  selectedRecords.current = visible.filter((item) => !item.sharedMemberId && selection?.includes(item.documentId));

  useEffect(() => {
    if (!selection?.length || typeof navigator.share !== "function" || !navigator.canShare) return;
    const controller = new AbortController();
    Promise.all(selectedRecords.current.map(async (item) => {
      const url = await originalUrl(item);
      const response = await fetch(url, { cache: "no-store", signal: controller.signal });
      if (!response.ok) throw new Error("A selected document couldn’t be loaded.");
      const blob = await response.blob();
      return new File([blob], item.fileName, { type: item.mime || item.contentType || blob.type });
    })).then((files) => {
      if (!controller.signal.aborted) setShareReady({ selection, files });
    }).catch((failure) => {
      if (!controller.signal.aborted) setSelectionError(failure.message);
    });
    return () => controller.abort();
  }, [selection]);

  function changeTab(next) {
    setTab(next);
    clearSelection();
  }

  function clearSelection() {
    setSelection(null);
    setShareReady(null);
    setSelectionError("");
  }

  function toggleSelection(item) {
    setSelectionError("");
    setShareReady(null);
    setSelection((previous) => previous?.includes(item.documentId)
      ? previous.filter((id) => id !== item.documentId) : [...(previous || []), item.documentId]);
  }

  async function downloadSelection() {
    setDownloading(true);
    setSelectionError("");
    try {
      for (const item of selectedRecords.current) {
        const link = document.createElement("a");
        link.href = await originalUrl(item);
        link.download = item.fileName;
        link.click();
      }
    } catch (failure) {
      setSelectionError(failure.message);
    } finally {
      setDownloading(false);
    }
  }

  const files = shareReady?.selection === selection ? shareReady.files : null;
  const canShare = files?.length && files.length === selectedRecords.current.length && navigator.canShare?.({ files });

  useEffect(() => {
    if (!canManage) return;
    const controller = new AbortController();
    dependentProfileAction("permissions", { memberId }, controller.signal).then(({ recipients }) => {
      if (!controller.signal.aborted) setPermissionState({ recipients });
    }).catch((failure) => {
      if (!controller.signal.aborted) setPermissionState({ error: failure.message });
    });
    return () => controller.abort();
  }, [canManage, memberId, permissionRevision]);

  useEffect(() => {
    const modal = dialog.current;
    if (active && !modal.open) modal.showModal();
    if (!active && modal.open) {
      modal.close();
      opener.current?.focus({ preventScroll: true });
    }
  }, [active]);

  function open(item, button) {
    opener.current = button;
    const next = new URLSearchParams(params);
    next.set("profile-document", item.documentId);
    setParams(next, { preventScrollReset: true, state: { ...location.state, profileDocumentOpened: true } });
  }

  function close() {
    if (location.state?.profileDocumentOpened) navigate(-1);
    else {
      const next = new URLSearchParams(params);
      next.delete("profile-document");
      setParams(next, { replace: true, preventScrollReset: true, state: location.state });
    }
  }

  return <section className={`fk-profile-connected-docs fk-profile-records${profileLayout ? " fk-profile-records--reference" : ""}`}>
    <header className="fk-profile-records-heading">
      <h3>Connected Documents</h3>
      {profileLayout && !receivedTab && !selection && visible.some(item => !item.sharedMemberId) &&
        <button type="button" aria-label="Select documents" onClick={() => setSelection([])}>Select</button>}
    </header>
    <div className="fk-profile-document-filters" role="group" aria-label="Document ownership">
      <button type="button" aria-pressed={tab === "mine"} onClick={() => changeTab("mine")}>My Records ({records.length})</button>
      <button type="button" aria-pressed={tab === "shared"} onClick={() => changeTab("shared")}>Shared ({shared.length})</button>
    </div>
    {profileLayout && <div className="fk-profile-document-filters fk-profile-record-shortcuts" aria-label="Jump to document category">
      {profileShortcuts.map(([label, Icon], index) => <button type="button" key={label} onClick={() => {
        const target = categoryNodes.current[index];
        if (!target) return;
        target.open = true;
        target.scrollIntoView({ block: "nearest" });
      }}><Icon size={15} aria-hidden="true" />{label}</button>)}
    </div>}
    {profileLayout && !receivedTab && selection && <div className="fk-profile-document-filters" role="group" aria-label="Selected documents">
      <span role="status">{selectedRecords.current.length} selected</span>
      <button type="button" disabled={!selectedRecords.current.length || downloading} onClick={downloadSelection}>Download</button>
      <button type="button" disabled={!canShare} onClick={async () => {
        try { await navigator.share({ files }); }
        catch (failure) { if (failure.name !== "AbortError") setSelectionError(failure.message); }
      }}>Share</button>
      <button type="button" onClick={clearSelection}>Cancel</button>
    </div>}
    {selectionError && <p role="alert">{selectionError}</p>}
    {accessEnabled && !readOnly && !documents && !error && <p role="status">Loading documents…</p>}
    {accessEnabled && error && <p role="alert">{error}</p>}
    {tab === "shared" && (connected || ownProfile) && !incoming.documents && !incoming.error && <p role="status">Loading shared documents…</p>}
    {tab === "shared" && (connected || ownProfile) && incoming.error && <p role="alert">{incoming.error}</p>}
    {tab === "shared" && permissionState.error && <p role="alert">{permissionState.error}</p>}
    {categories.map((category, index) => {
      const records = visible.filter((item) => displayCategory(item) === category);
      const appearance = profileLayout ? documentCategoryAppearance(category) : null;
      const Icon = appearance?.Icon || FileText;
      return <details key={`${tab}:${category}`} className="fk-profile-record-category"
        ref={profileLayout ? (node) => { categoryNodes.current[index] = node; } : undefined}
        open={profileLayout && index === 0 && records.length > 0 ? true : undefined}>
        <summary>{profileLayout ? <>
          <span className="fk-profile-record-category-icon"
            style={{ color: appearance?.color, backgroundColor: appearance?.background }}>
            <Icon size={16} aria-hidden="true" />
          </span>
          <span><strong>{category}</strong><small>{records.length} {records.length === 1 ? "document" : "documents"}</small></span>
        </> : <><strong>{category}</strong><span>{records.length}</span></>}
          <ChevronDown size={18} aria-hidden="true" /></summary>
        <div className="fk-profile-record-grid">
          {records.length === 0 && <p>No documents in this category.</p>}
          {records.map((item) => profileLayout ? <ProfileDocumentTile key={item.documentId} item={item} onOpen={open}
            sharedMemberId={item.sharedMemberId} selecting={Boolean(selection) && !item.sharedMemberId}
            selected={Boolean(selection?.includes(item.documentId))} onSelect={receivedTab || item.sharedMemberId ? undefined : toggleSelection} />
            : <button type="button" className="fk-profile-record-tile" key={item.documentId}
            onClick={(event) => open(item, event.currentTarget)}>
            <FileText size={20} aria-hidden="true" />
            <strong>{documentTitle(item)}</strong>
            {item.identitySummary?.identifierSuffix && <small>Ending in {item.identitySummary.identifierSuffix}</small>}
            <small className="fk-profile-record-uploader">Uploaded by {item.uploadedByName || (receivedTab ? "a family member" : "me")}</small>
            <small>{memberName}</small>
          </button>)}
        </div>
      </details>;
    })}
    <dialog ref={dialog} className="fk-profile-record-dialog" aria-label="Document details"
      onCancel={(event) => { event.preventDefault(); close(); }}>
      {active && <ProfileRecordViewer key={active.documentId} item={active} memberId={active.sharedMemberId || memberId}
        profileLayout={profileLayout}
        memberName={memberName} readOnly={Boolean(active.sharedMemberId)} linked={!active.sharedMemberId && active.memberId !== memberId}
        canManage={canManage && active.memberId === memberId} grants={accessFor(grants, active)}
        permissionsReady={Boolean(permissionState.recipients)} permissionError={permissionState.error}
        onPermissionsClose={() => setPermissionRevision((value) => value + 1)}
        onClose={close} />}
    </dialog>
  </section>;
}

function ProfileRecordViewer({ item, memberId, memberName, readOnly, linked, canManage, grants, permissionsReady, permissionError, profileLayout,
  onPermissionsClose, onClose }) {
  const [history, setHistory] = useState({});
  const [version, setVersion] = useState(null);
  const [editingAccess, setEditingAccess] = useState(false);
  const [error, setError] = useState("");
  const [removing, setRemoving] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const path = `/${encodeURIComponent(item.documentId)}`;
  const hasHistory = !readOnly && item.scanStatus === "READY";
  const viewed = version ? { ...item, ...version, scanStatus: undefined } : readOnly ? { ...item, scanStatus: undefined } : item;
  const header = useRef(null);

  useEffect(() => {
    if (!hasHistory) return;
    const controller = new AbortController();
    scannerRequest(`${path}?versions=1`, { signal: controller.signal }).then((result) => {
      if (!controller.signal.aborted) setHistory(result);
    }).catch((failure) => {
      if (!controller.signal.aborted) setHistory({ error: failure.message });
    });
    return () => controller.abort();
  }, [hasHistory, path]);

  async function originalUrl() {
    if (readOnly) return (await dependentProfileAction("document", { memberId, documentId: item.documentId })).url;
    if (!item.scanStatus) return downloadDocument(item.documentId);
    const query = version ? `?version=${encodeURIComponent(version.versionId)}` : "";
    return (await scannerRequest(`${path}/original${query}`)).url;
  }

  async function sharedActionUrl(action) {
    return (await dependentProfileAction("document", { memberId, documentId: item.documentId, action })).url;
  }

  async function remove() {
    if (removing || !window.confirm(`Permanently remove "${item.fileName}" from FamilyKit?`)) return;
    setRemoving(true);
    try {
      if (item.scanStatus) {
        await deleteScan(item.documentId);
        window.dispatchEvent(new Event(DOCUMENT_SAVED));
      } else await deleteDocument(item.documentId);
      onClose();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setRemoving(false);
    }
  }

  function replace() {
    onClose();
    window.dispatchEvent(new CustomEvent(OPEN_DOCUMENT_UPLOAD, { detail: { replacement: {
      documentId: item.documentId, memberId: item.memberId, fileName: item.fileName,
    } } }));
  }

  function showVersion(entry) {
    setVersion(entry);
    header.current?.closest("dialog")?.scrollTo(0, 0);
  }

  return <>
    <header ref={header} className="fk-profile-record-header">
      <button type="button" aria-label="Back to connected documents" onClick={onClose}><ChevronLeft size={24} strokeWidth={2.25} className="fk-back-icon" aria-hidden="true" /></button>
      <h2>{documentTitle(item)}</h2>
      {profileLayout && <button type="button" aria-label="More document actions" onClick={() => setMenuOpen(true)}>
        <EllipsisVertical size={20} aria-hidden="true" />
      </button>}
    </header>
    <SavedDocumentPreview key={version?.versionId || "current"}
      item={readOnly ? { ...viewed, sharedSource: { memberId, documentId: item.documentId } } : viewed} title={viewed.fileName}
      profileLabel={memberName} profilePreview originalUrl={originalUrl}
      allowDownload={!readOnly || item.permissions?.includes("download")}
      allowShare={!readOnly || item.permissions?.includes("share")}
      sharedActionUrl={readOnly ? sharedActionUrl : undefined}
      profileActions={profileLayout} actionsOpen={profileLayout && menuOpen} onActionsClose={() => setMenuOpen(false)}
      onProfile={onClose} onReplace={hasHistory && !linked && !version ? replace : undefined}
      onManage={canManage && !readOnly && !linked && !version ? () => setEditingAccess(true) : undefined}
      onRemove={!readOnly && !linked && !version && !removing ? remove : undefined} />
    {readOnly && <SharedDocumentMutations item={{ ...item, sharedSource: { memberId, documentId: item.documentId } }} onChanged={onClose} />}
    {!profileLayout && !readOnly && !linked && !version && <div className="fk-cat-document-actions">
      {hasHistory && <button type="button" onClick={replace}>Replace original</button>}
      {canManage && <button type="button" onClick={() => setEditingAccess(true)}>Manage access</button>}
      <button type="button" disabled={removing} onClick={remove}>Remove</button>
    </div>}
    {editingAccess && <DocumentScopeActions
      scope={{ title: "Manage Access", memberId, records: [item] }}
      profiles={[{ id: memberId, name: memberName }]}
      canManage={() => canManage && !readOnly && !linked && !version}
      onClose={() => {
        setEditingAccess(false);
        onPermissionsClose();
      }} />}
    {error && <p role="alert">{error}</p>}
    <section className="fk-cat-document-group">
      <h3>Access list</h3>
      {readOnly ? <p>You have view access to the current document.</p>
        : permissionError ? <p role="alert">{permissionError}</p>
          : canManage && !permissionsReady ? <p role="status">Loading access list…</p>
          : grants.length > 0 ? <ul>{grants.map(({ id, name }) => <li key={id}>{name}</li>)}</ul>
            : <p>{canManage ? "No family members are listed with access." : "Family access management is unavailable for this profile."}</p>}
    </section>
    {hasHistory && <section className="fk-cat-document-group">
      <h3>Version history</h3>
      <button type="button" aria-pressed={!version} onClick={() => showVersion(null)}>Current · {item.fileName}</button>
      <UploadDate value={history.versionUploadedAt || item.createdAt} />
      {history.error && <p role="alert">{history.error}</p>}
      {!history.error && !history.versions && <p role="status">
        {history.documentId ? "Previous versions are unavailable on this server." : "Loading version history…"}
      </p>}
      {history.versions?.length === 0 && <p>No previous versions.</p>}
      {history.versions?.map((entry) => <div key={entry.versionId}>
        <button type="button" aria-pressed={entry.versionId === version?.versionId}
          onClick={() => showVersion(entry)}>{entry.fileName}</button>
        <UploadDate value={entry.uploadedAt} />
        {entry.archivedAt && <small> Archived <UploadDate value={entry.archivedAt} /></small>}
      </div>)}
    </section>}
  </>;
}
