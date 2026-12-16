import { useEffect, useRef, useState } from "react";
import { Lock, Trash2, X } from "lucide-react";
import { dependentProfileAction } from "../api/familyConnectionsApi.js";
import { deleteDocument, DOCUMENT_SAVED } from "../api/documentsApi.js";
import { deleteScan } from "../api/documentScannerApi.js";

const accessId = (item) => `${item.scanStatus ? "scan" : "upload"}:${item.documentId}`;

export default function DocumentScopeActions({ scope, profiles, selectedFamily, canManage, onClose }) {
  const dialog = useRef(null);
  const [member, setMember] = useState(scope.memberId || (selectedFamily === "all-family" ? "" : selectedFamily));
  const [mode, setMode] = useState(scope.memberId ? "access" : "");
  const [permissions, setPermissions] = useState(null);
  const [recipient, setRecipient] = useState("");
  const [busy, setBusy] = useState(false);
  const [removed, setRemoved] = useState([]);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const records = scope.records.filter((item) => item.memberId === member && !removed.includes(accessId(item)));
  const eligible = records.filter(canManage);
  const available = new Set(permissions?.documents.map(({ id }) => id));
  const chosen = eligible.map(accessId).filter((id) => available.has(id));
  const person = profiles.find(({ id }) => id === member);
  const name = person?.name || person?.label || "this profile";

  useEffect(() => { if (!dialog.current.open) dialog.current.showModal(); }, []);
  useEffect(() => {
    if (mode !== "access" || !member || !eligible.length) return;
    const controller = new AbortController();
    dependentProfileAction("permissions", { memberId: member }, controller.signal).then((result) => {
      if (!controller.signal.aborted) {
        setPermissions(result);
        setRecipient(result.recipients[0]?.id || "");
      }
    }).catch((failure) => {
      if (!controller.signal.aborted) setError(failure.message);
    });
    return () => controller.abort();
  }, [mode, member, eligible.length]);

  function select(nextMode, nextMember = member) {
    setMember(nextMember);
    setMode(nextMode);
    setPermissions(null);
    setRecipient("");
    setError("");
    setMessage("");
  }

  async function grant(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const latest = await dependentProfileAction("permissions", { memberId: member });
      const grant = latest.recipients.find(({ id }) => id === recipient);
      if (!grant) throw new Error("This recipient is no longer available.");
      const valid = new Set(latest.documents.map(({ id }) => id));
      if (!chosen.length || chosen.some((id) => !valid.has(id))) throw new Error("The documents changed. Reopen Manage Access and try again.");
      if (grant.documentAccess !== "future" || !["view", "edit"].includes(grant.profileAccess)) {
        const ids = [...new Set([...(grant.documentIds || []).filter((id) => valid.has(id)), ...chosen])];
        if (ids.length > 200) throw new Error("This recipient would exceed the 200-document access limit.");
        await dependentProfileAction("grant", {
          memberId: member, recipient, relationship: grant.relationship,
          profileAccess: grant.profileAccess === "edit" ? "edit" : "view", documentAccess: "selected",
          documentIds: ids, ...(grant.revision !== undefined ? { expectedRevision: grant.revision } : {}),
        });
      }
      setMessage(`${grant.name} can view ${chosen.length} ${chosen.length === 1 ? "document" : "documents"} in this selection.`);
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

  return <dialog ref={dialog} className="fk-document-dialog fk-identity-actions-dialog fk-document-scope-dialog"
    aria-label={scope.title} onClose={onClose} onCancel={(event) => { if (busy) event.preventDefault(); }}>
    <button type="button" className="fk-document-close" aria-label="Close actions" disabled={busy}
      onClick={() => dialog.current.close()}><X size={18} /></button>
    <h2>{scope.title}</h2>
    {!scope.memberId && <label>Family member
      <select value={member} disabled={busy} onChange={(event) => select(mode, event.target.value)}>
        <option value="">Choose a family member</option>
        {profiles.filter(({ id }) => scope.records.some((item) => item.memberId === id))
          .map(({ id, name: label, label: relationship }) => <option key={id} value={id}>{label || relationship}</option>)}
      </select>
    </label>}
    {!mode && <>
      <button type="button" disabled={!eligible.length} onClick={() => select("access")}><Lock size={17} /> Manage Access</button>
      <button type="button" disabled={!records.length} className="fk-education-remove" onClick={() => select("remove")}>
        <Trash2 size={17} /> Remove {records.length || ""} {records.length === 1 ? "document" : "documents"}
      </button>
    </>}
    {mode === "access" && member && (permissions ? <form onSubmit={grant}>
      <p>{chosen.length} current {chosen.length === 1 ? "document" : "documents"} for {name}.</p>
      <label>Share with
        <select value={recipient} disabled={busy} onChange={(event) => { setRecipient(event.target.value); setMessage(""); }}>
          {permissions.recipients.map(({ id, name: label }) => <option key={id} value={id}>{label}</option>)}
        </select>
      </label>
      <button type="submit" disabled={busy || !recipient || !chosen.length || Boolean(message)}>Grant View Access</button>
    </form> : !error && <p role="status">{eligible.length ? "Loading permissions…" : "Access cannot be managed for these documents."}</p>)}
    {mode === "remove" && records.length > 0 && <form onSubmit={remove}>
      <p>Permanently remove {records.length} {records.length === 1 ? "document" : "documents"} for {name}?</p>
      <button type="submit" disabled={busy} className="fk-education-remove">Confirm removal</button>
    </form>}
    {mode && !scope.memberId && <button type="button" disabled={busy} onClick={() => select("")}>Back</button>}
    {error && <p role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
  </dialog>;
}
