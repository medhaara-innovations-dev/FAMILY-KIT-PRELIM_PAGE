import { useState } from "react";
import { Pencil, Trash2 } from "lucide-react";
import { dependentProfileAction } from "../api/familyConnectionsApi.js";
import { DOCUMENT_SAVED } from "../api/documentsApi.js";

export default function SharedDocumentMutations({ item, onChanged }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(item.fileName || "");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  if (!item.sharedSource || !item.permissions?.some(action => action === "edit" || action === "delete")) return null;

  async function change(action) {
    if (busy) return;
    if (action === "delete" && !window.confirm(`Permanently delete "${item.fileName}" from the uploader's account?`)) return;
    setBusy(true);
    setMessage("");
    try {
      await dependentProfileAction("document", { ...item.sharedSource, action, ...(action === "edit" ? { fileName: name.trim() } : {}) });
      setEditing(false);
      setMessage(action === "edit" ? "Document name saved." : "Document deleted.");
      window.dispatchEvent(new Event(DOCUMENT_SAVED));
      onChanged?.(action);
    } catch (error) {
      setMessage(error.message || "Unable to change this document.");
    } finally {
      setBusy(false);
    }
  }

  return <div className="fk-cat-document-actions">
    {item.permissions.includes("edit") && (editing ? <form onSubmit={event => { event.preventDefault(); change("edit"); }}>
      <label>Document file name<input value={name} maxLength={255} required onChange={event => setName(event.target.value)} /></label>
      <button type="submit" disabled={busy || !name.trim()}>Save name</button>
      <button type="button" disabled={busy} onClick={() => setEditing(false)}>Cancel</button>
    </form> : <button type="button" disabled={busy} onClick={() => setEditing(true)}><Pencil size={16} /> Edit name</button>)}
    {item.permissions.includes("delete") && <button type="button" disabled={busy} onClick={() => change("delete")}><Trash2 size={16} /> Delete document</button>}
    {message && <p role="status">{message}</p>}
  </div>;
}
