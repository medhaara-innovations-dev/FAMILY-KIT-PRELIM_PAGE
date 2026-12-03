import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { ChevronDown, ChevronLeft, FileText } from "lucide-react";
import { deleteDocument, downloadDocument, DOCUMENT_SAVED, OPEN_DOCUMENT_UPLOAD } from "../api/documentsApi.js";
import { deleteScan, scannerRequest } from "../api/documentScannerApi.js";
import { connectionsEnabled, dependentProfileAction } from "../api/familyConnectionsApi.js";
import { SELF_PROFILE_ID } from "../api/profilePicturesApi.js";
import DependentPermissions from "./DependentPermissions.jsx";
import SavedDocumentPreview from "./SavedDocumentPreview.jsx";
import useDocuments from "./useDocuments.js";

const categories = ["Identity & Personal", "Education & Career", "Finance & Tax", "Insurance",
  "Property & Home", "Health & Records", "Legal & Family", "Bills & Warranties", "Other Documents", "Vehicle & Travel"];
const NO_GRANTS = [];
const dateFormat = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium" });
const documentTitle = (item) => item.identitySummary?.documentType || item.subcategory || item.fileName;
const documentId = (item) => `${item.scanStatus ? "scan" : "upload"}:${item.documentId}`;
const accessFor = (grants, item) => grants.filter((grant) =>
  ["view", "edit"].includes(grant.profileAccess) && (grant.documentAccess === "future" ||
    (["selected", "existing"].includes(grant.documentAccess) && grant.documentIds?.includes(documentId(item)))));
const displayCategory = ({ category }) => categories.includes(category) ? category : "Other Documents";

function UploadDate({ value }) {
  const date = value && new Date(value);
  return date && Number.isFinite(date.getTime()) ? <time dateTime={value}>{dateFormat.format(date)}</time> : null;
}

export default function ProfileConnectedDocuments({ memberId = SELF_PROFILE_ID, memberName = "Me",
  accessEnabled = true, manageEnabled = true, sharedRecords }) {
  const readOnly = Array.isArray(sharedRecords);
  const { documents, error } = useDocuments(accessEnabled && !readOnly, true, true);
  const [tab, setTab] = useState(readOnly ? "shared" : "mine");
  const [permissionState, setPermissionState] = useState({});
  const [permissionRevision, setPermissionRevision] = useState(0);
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const dialog = useRef(null);
  const opener = useRef(null);
  const canManage = accessEnabled && manageEnabled && !readOnly && connectionsEnabled && memberId !== SELF_PROFILE_ID;
  const grants = permissionState.recipients || NO_GRANTS;
  const owned = accessEnabled && !readOnly
    ? (documents || []).filter((item) => item.memberId === memberId && !item.reviewPending) : [];
  const shared = readOnly
    ? sharedRecords.map((item) => ({ ...item, documentId: item.id }))
    : owned.filter((item) => accessFor(grants, item).length > 0);
  const activeId = params.get("profile-document");
  const active = (readOnly ? shared : owned).find((item) => item.documentId === activeId);
  const visible = tab === "shared" ? shared : owned;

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

  return <section className="fk-profile-connected-docs fk-profile-records">
    <h3>Connected Documents</h3>
    <div className="fk-profile-document-filters" role="group" aria-label="Document ownership">
      <button type="button" aria-pressed={tab === "mine"} onClick={() => setTab("mine")}>My Records ({owned.length})</button>
      <button type="button" aria-pressed={tab === "shared"} onClick={() => setTab("shared")}>Shared ({shared.length})</button>
    </div>
    {accessEnabled && !readOnly && !documents && !error && <p role="status">Loading documents…</p>}
    {accessEnabled && error && <p role="alert">{error}</p>}
    {tab === "shared" && permissionState.error && <p role="alert">{permissionState.error}</p>}
    {categories.map((category) => {
      const records = visible.filter((item) => displayCategory(item) === category);
      return <details key={`${tab}:${category}`} className="fk-profile-record-category">
        <summary><strong>{category}</strong><span>{records.length}</span><ChevronDown size={18} aria-hidden="true" /></summary>
        <div className="fk-profile-record-grid">
          {records.length === 0 && <p>No documents in this category.</p>}
          {records.map((item) => <button type="button" className="fk-profile-record-tile" key={item.documentId}
            onClick={(event) => open(item, event.currentTarget)}>
            <FileText size={20} aria-hidden="true" />
            <strong>{documentTitle(item)}</strong>
            {item.identitySummary?.identifierSuffix && <small>Ending in {item.identitySummary.identifierSuffix}</small>}
            <small>Uploaded by {item.uploadedByName || (readOnly ? "a family member" : "me")}</small>
            <small>{memberName}</small>
          </button>)}
        </div>
      </details>;
    })}
    <dialog ref={dialog} className="fk-profile-record-dialog" aria-label="Document details"
      onCancel={(event) => { event.preventDefault(); close(); }}>
      {active && <ProfileRecordViewer key={active.documentId} item={active} memberId={memberId}
        memberName={memberName} readOnly={readOnly} canManage={canManage} grants={accessFor(grants, active)}
        permissionsReady={Boolean(permissionState.recipients)} permissionError={permissionState.error}
        onPermissionsClose={() => setPermissionRevision((value) => value + 1)}
        onClose={close} />}
    </dialog>
  </section>;
}

function ProfileRecordViewer({ item, memberId, memberName, readOnly, canManage, grants, permissionsReady, permissionError,
  onPermissionsClose, onClose }) {
  const [history, setHistory] = useState({});
  const [version, setVersion] = useState(null);
  const [editingAccess, setEditingAccess] = useState(false);
  const [error, setError] = useState("");
  const [removing, setRemoving] = useState(false);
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
      <button type="button" aria-label="Back to connected documents" onClick={onClose}><ChevronLeft size={20} /></button>
      <h2>{documentTitle(item)}</h2>
    </header>
    <SavedDocumentPreview key={version?.versionId || "current"} item={viewed} title={viewed.fileName}
      profileLabel={memberName} profilePreview originalUrl={originalUrl} allowShare={!readOnly} />
    {!readOnly && !version && <div className="fk-cat-document-actions">
      {hasHistory && <button type="button" onClick={replace}>Replace original</button>}
      {canManage && <button type="button" aria-expanded={editingAccess} onClick={() => {
        if (editingAccess) onPermissionsClose();
        setEditingAccess(!editingAccess);
      }}>Manage access</button>}
      <button type="button" disabled={removing} onClick={remove}>Remove</button>
    </div>}
    {error && <p role="alert">{error}</p>}
    <section className="fk-cat-document-group">
      <h3>Access list</h3>
      {readOnly ? <p>You have view access to the current document.</p>
        : editingAccess ? <DependentPermissions memberId={memberId} />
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
