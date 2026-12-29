import { canonicalCategoryPermissions } from "./documentCategoryLabels.mjs";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronRight, Download, Eye, Link2, Lock, Share2, Trash2, Pencil, UsersRound, UserRound, X } from "lucide-react";
import { dependentProfileAction } from "../api/familyConnectionsApi.js";
import { deleteDocument, DOCUMENT_SAVED } from "../api/documentsApi.js";
import { deleteScan } from "../api/documentScannerApi.js";
import "./DocumentScopeActions.css";
import { actions as optionalActions, documentGrantActions } from "./documentAccess.js";
import { RETURN_BACK } from "./documentReturn.js";

const accessId = (item) => `${item.scanStatus ? "scan" : "upload"}:${item.documentId}`;
const ACCOUNT_PROFILE = "PROFILE#SELF";
function commonPermissions(grant, files) {
  return optionalActions.filter((action) =>
    files.length > 0 && files.every(file => documentGrantActions(grant, file)?.includes(action)));
}

export default function DocumentScopeActions({ scope, profiles, canManage, onClose }) {
  const navigate = useNavigate();
  const dialog = useRef(null);
  const [member, setMember] = useState(scope.memberId || "");
  const [mode, setMode] = useState(scope.memberId ? "access" : "");
  const [permissions, setPermissions] = useState(null);
  const [recipient, setRecipient] = useState("");
  const [permissionsToGrant, setPermissionsToGrant] = useState([]);
  const [busy, setBusy] = useState(false);
  const [removed, setRemoved] = useState([]);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const ownedRecords = scope.records.filter((item) => !item.sharedSource && !item.reviewPending && !removed.includes(accessId(item)));
  const records = ownedRecords.filter((item) => item.memberId === member);
  const eligible = records.filter(canManage);
  const shareableRecords = ownedRecords.filter(canManage);
  const choosingOwner = Boolean(mode && !member);
  const ownerRecords = mode === "access" ? shareableRecords : ownedRecords;
  const ownerChoices = profiles.map((profile) => ({ ...profile,
    count: ownerRecords.filter((item) => item.memberId === profile.id).length,
  })).filter(({ count }) => count > 0);
  const available = new Set(permissions?.documents.map(({ id }) => id));
  const chosen = eligible.map(accessId).filter((id) => available.has(id));
  const currentGrant = permissions?.recipients.find(({ id }) => id === recipient);
  const allDocumentsShared = ["view", "edit"].includes(currentGrant?.profileAccess) && currentGrant.documentAccess === "future";
  const chosenFiles = (permissions?.documents || []).filter(file => chosen.includes(file.id));
  const sharedCount = chosenFiles.filter(file => documentGrantActions(currentGrant, file) !== null).length;
  const savedPermissions = commonPermissions(currentGrant, chosenFiles);
  const hasChanges = sharedCount < chosen.length || optionalActions.some((action) =>
    savedPermissions.includes(action) !== permissionsToGrant.includes(action));
  const canSave = permissions?.supportsDocumentActions && chosen.length > 0 && !allDocumentsShared && hasChanges;
  const person = profiles.find(({ id }) => id === member);
  const name = person?.name || person?.label || "this profile";

  useEffect(() => { if (!dialog.current.open) dialog.current.showModal(); }, []);
  useEffect(() => {
    if (mode !== "access" || !member || !eligible.length) return;
    const controller = new AbortController();
    dependentProfileAction("permissions", { memberId: member }, controller.signal).then((result) => {
      if (!controller.signal.aborted) {
        setPermissions(result);
        setRecipient("");
      }
    }).catch((failure) => {
      if (controller.signal.aborted) return;
      if (failure.status === 404 && failure.message === "No connected family account is available.") {
        setPermissions({ documents: [], recipients: [] });
      } else setError(failure.message);
    });
    return () => controller.abort();
  }, [mode, member, eligible.length]);

  function select(nextMode, nextMember = member) {
    setMember(nextMember);
    setMode(nextMode);
    setPermissions(null);
    setRecipient("");
    setPermissionsToGrant([]);
    setError("");
    setMessage("");
  }

  async function saveAccess(revoke = false) {
    if (busy || (!revoke && !canSave)) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const latest = await dependentProfileAction("permissions", { memberId: member });
      const grant = latest.recipients.find(({ id }) => id === recipient);
      if (!grant) throw new Error("This recipient is no longer available.");
      const valid = new Set(latest.documents.map(({ id }) => id));
      if (!chosen.length || chosen.some((id) => !valid.has(id))) throw new Error("The documents changed. Reopen Manage Access and try again.");
      const hasProfileAccess = ["view", "edit"].includes(grant.profileAccess);
      if (hasProfileAccess && grant.documentAccess === "future") {
        throw new Error("This recipient has future document permissions. Change them in Access & Permissions first.");
      }
      {
        const categoryMode = hasProfileAccess && grant.documentAccess === "categories";
        const existing = hasProfileAccess && ["selected", "existing", "categories"].includes(grant.documentAccess)
          ? (grant.documentIds || []).filter((id) => valid.has(id)) : [];
        const ids = revoke ? existing.filter((id) => !chosen.includes(id)) : [...new Set([...existing, ...chosen])];
        const chosenSet = new Set(chosen);
        const excluded = (grant.excludedDocumentIds || []).filter(id => valid.has(id) && !chosenSet.has(id));
        if (categoryMode && revoke) excluded.push(...chosen);
        const documentPermissions = Object.fromEntries(ids.map((id) =>
          [id, !revoke && chosenSet.has(id) ? permissionsToGrant : grant.documentPermissions?.[id] || []]));
        if (ids.length > 200) throw new Error("This recipient would exceed the 200-document access limit.");
        if (revoke && !hasProfileAccess) {
          setPermissions(latest);
          setMessage("The recipient already has no access to these documents.");
          return;
        }
        if (!latest.supportsDocumentActions) throw new Error("The server needs an update before document permissions can be saved.");
        const { permissions: saved } = await dependentProfileAction("grant", {
          memberId: member, recipient, relationship: grant.relationship,
          profileAccess: member === ACCOUNT_PROFILE && !ids.length && !categoryMode ? "none" : grant.profileAccess === "edit" ? "edit" : "view",
          documentAccess: categoryMode ? "categories" : ids.length ? "selected" : "none",
          documentIds: ids, documentPermissions, categoryPermissions: categoryMode ? canonicalCategoryPermissions(grant.categoryPermissions) : {},
          excludedDocumentIds: categoryMode ? [...new Set(excluded)] : [], expectedRevision: grant.revision,
        });
        setPermissions({ ...latest, recipients: latest.recipients.map((entry) =>
          entry.id === recipient ? { ...entry, ...saved } : entry) });
      }
      setMessage(revoke ? `Removed ${grant.name}’s access to the selected documents.`
        : `${grant.name} can view ${chosen.length} ${chosen.length === 1 ? "document" : "documents"} in this selection.`);
    } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }

  async function remove(event) {
    event.preventDefault();
    if (!records.length) return;
    setBusy(true);
    setError("");
    setMessage("");
    const completed = [];
    for (const item of records) {
      try {
        await (item.scanStatus ? deleteScan : deleteDocument)(item.documentId);
        completed.push(accessId(item));
      } catch { /* Keep unsuccessful items in the dialog for retry. */ }
    }
    setRemoved((previous) => [...previous, ...completed]);
    if (completed.length) window.dispatchEvent(new Event(DOCUMENT_SAVED));
    if (completed.length < records.length) setError(`${records.length - completed.length} documents could not be removed. You can retry.`);
    else setMessage(`Removed ${completed.length} ${completed.length === 1 ? "document" : "documents"}.`);
    setBusy(false);
  }

  const choosingRecipient = mode === "access" && Boolean(member) && !recipient;
  const noConnectedMembers = choosingRecipient && permissions?.recipients.length === 0;

  return <dialog ref={dialog} className={`fk-document-dialog fk-identity-actions-dialog fk-document-scope-dialog${choosingRecipient ? " fk-document-access-picker" : ""}`}
    aria-label={scope.title} onClose={onClose} onCancel={(event) => { if (busy) event.preventDefault(); }}>
    <button type="button" className="fk-document-close" aria-label="Close actions" disabled={busy}
      onClick={() => dialog.current.close()}><X size={18} /></button>
    <h2>{mode === "access" ? "Manage Access" : mode === "remove" ? "Remove Documents" : scope.title}</h2>
    {choosingRecipient && <div className={`fk-access-illustration${noConnectedMembers ? " fk-access-illustration-empty" : ""}`} aria-hidden="true">
      {noConnectedMembers ? <>
        <div className="fk-access-illustration-person"><UserRound size={58} strokeWidth={1.6} fill="currentColor" /></div>
        <div className="fk-access-illustration-question">?</div>
      </> : <><div className="fk-access-illustration-paper">
        <span /><span /><span />
        <UsersRound size={45} strokeWidth={2.5} />
      </div>
      <div className="fk-access-illustration-link"><Link2 size={25} strokeWidth={2.8} /></div></>}
      <div className="fk-access-illustration-sparks"><i /><i /><i /></div>
    </div>}
    {!mode && <>
      <button type="button" onClick={() => select("access", "")}><Lock size={17} /> Manage Access</button>
      <button type="button" className="fk-education-remove" onClick={() => select("remove", "")}>
        <Trash2 size={17} /> Remove Documents
      </button>
    </>}
    {choosingOwner && <div className="fk-document-owner-picker">
      <h3>{mode === "access" ? "Whose documents would you like to give access to?" : "Whose documents would you like to remove?"}</h3>
      <div className="fk-document-access-members">{ownerChoices.map((owner) => <button type="button" className="fk-document-access-member" key={owner.id} disabled={busy}
        onClick={() => select(mode, owner.id)}><UserRound size={20} aria-hidden="true" />
        <span>{owner.name || owner.label}<small>{owner.count} {owner.count === 1 ? "document" : "documents"}</small></span><ChevronRight size={20} aria-hidden="true" />
      </button>)}</div>
      {!ownerChoices.length && <p role="status">{mode === "access" ? "No documents are available for sharing in this section." : "No documents are available to remove in this section."}</p>}
    </div>}
    {noConnectedMembers ? <div className="fk-document-access-empty">
      <h3>No family members connected yet</h3>
      <p>Add family members to manage their profiles and stay connected on FamilyKit.</p>
      <button type="button" className="fk-document-access-connect" onClick={() => {
        dialog.current.close();
        navigate("/family", { state: { openFamilyInvitation: true, [RETURN_BACK]: true } });
      }}>Connect family member <ChevronRight size={21} aria-hidden="true" /></button>
    </div> : mode === "access" && member && (permissions ? <div className="fk-document-access">
      <p className="fk-document-access-count"><strong>{chosen.length}</strong> current {chosen.length === 1 ? "document" : "documents"} for <strong>{name}</strong></p>
      {!recipient ? <>
        <h3>Choose a connected family member</h3>
        <div className="fk-document-access-members">{permissions.recipients.map((person) => <button className="fk-document-access-member" type="button" key={person.id} onClick={() => {
          setRecipient(person.id);
          setMessage("");
          setError("");
          setPermissionsToGrant(commonPermissions(person, chosenFiles));
        }}><UserRound size={22} aria-hidden="true" /><span>{person.name}</span><ChevronRight size={20} aria-hidden="true" /></button>)}</div>
      </> : <form onSubmit={(event) => { event.preventDefault(); void saveAccess(); }}>
        <button type="button" className="fk-document-access-recipient" disabled={busy} onClick={() => {
          setRecipient(""); setMessage(""); setError("");
        }}><UserRound size={18} /> {currentGrant?.name} <span>Change</span></button>
        {chosen.length > 0 && <p>{sharedCount} of {chosen.length} currently shared.</p>}
        {chosen.length > 1 && <p>Saving applies the same permissions to all {chosen.length} documents.</p>}
        {!chosen.length && <p>No documents in this selection are available for sharing.</p>}
        {!permissions.supportsDocumentActions && <p>Document permissions require a server update.</p>}
        {allDocumentsShared && <p>Manage current and future category permissions in Profile → Access & Permissions.</p>}
        {permissions.supportsDocumentActions && !allDocumentsShared && chosen.length > 0 && <fieldset disabled={busy}>
          <legend>Document permissions</legend>
          <div className="fk-document-access-option"><Eye size={17} /> View <small>Included</small></div>
          {[["download", "Download", Download], ["share", "Share", Share2], ["edit", "Edit", Pencil], ["delete", "Delete", Trash2]].map(([action, label, Icon]) =>
            <label className="fk-document-access-option" key={action}><Icon size={17} /> {label}
              <input type="checkbox" checked={permissionsToGrant.includes(action)} onChange={(event) => {
                const checked = event.target.checked;
                setMessage("");
                setPermissionsToGrant((current) => checked ? [...current, action] : current.filter((value) => value !== action));
              }} />
            </label>)}
          <button type="button" aria-pressed={permissionsToGrant.length === optionalActions.length} onClick={() => {
            setMessage("");
            setPermissionsToGrant(permissionsToGrant.length === optionalActions.length ? [] : optionalActions);
          }}>Full Access</button>
        </fieldset>}
        {canSave && <button className="fk-document-access-save" type="submit" disabled={busy}>Save Access</button>}
        {sharedCount > 0 && !allDocumentsShared && permissions.supportsDocumentActions &&
          <button type="button" disabled={busy} onClick={() => saveAccess(true)}>Remove Access</button>}
      </form>}
    </div> : !error && <p role="status">{eligible.length ? "Loading permissions…" : "Access cannot be managed for these documents."}</p>)}
    {mode === "remove" && records.length > 0 && <form onSubmit={remove}>
      <p>Permanently remove {records.length} {records.length === 1 ? "document" : "documents"} for {name}?</p>
      <ul className="fk-document-removal-list">{records.map((item) => <li key={accessId(item)}>{item.title || item.fileName || item.subcategory || "Document"}</li>)}</ul>
      <button type="submit" disabled={busy} className="fk-education-remove">Confirm removal</button>
    </form>}
    {mode && !scope.memberId && <button type="button" disabled={busy} onClick={() => select(member ? mode : "", "")}>Back</button>}
    {error && <p role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
  </dialog>;
}
