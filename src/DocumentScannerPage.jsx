import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { getFamilyMembers } from "./api/familyMembersApi.js";
import { SELF_PROFILE_ID } from "./api/profilePicturesApi.js";
import { DOCUMENT_SAVED } from "./api/documentsApi.js";
import { deleteScan, downloadScan, scannerAvailable, scannerRequest } from "./api/documentScannerApi.js";
import DocumentUploadDialog from "./components/DocumentUploadDialog.jsx";
import ScanDetails, { statusLabels } from "./components/ScanDetails.jsx";
import "./DocumentScannerPage.css";

export { ScanDetails, statusLabels };

export default function DocumentScannerPage() {
  const [profiles, setProfiles] = useState([]);
  const [profileError, setProfileError] = useState("");
  const routeState = useLocation().state;
  const [resume, setResume] = useState(() => routeState?.resumeDocumentId ? routeState : null);
  const [upload, setUpload] = useState(null);
  const [drafts, setDrafts] = useState([]);
  const [documents, setDocuments] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [selected, setSelected] = useState(null);
  const [error, setError] = useState("");
  const [listError, setListError] = useState("");
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (!scannerAvailable) return;
    const controller = new AbortController();
    getFamilyMembers(controller.signal).then(setProfiles).catch(() => {
      if (!controller.signal.aborted) setProfileError("Other family profiles could not be loaded.");
    });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!scannerAvailable) return;
    const controller = new AbortController();
    let timer;
    async function load() {
      try {
        const [{ documents: saved }, { documents: pending }] = await Promise.all([
          scannerRequest("", { signal: controller.signal }),
          scannerRequest("?drafts=1", { signal: controller.signal }),
        ]);
        if (!controller.signal.aborted) setDrafts(pending.filter((document) => document.reviewPending));
        if (controller.signal.aborted) return;
        setDocuments(saved);
        setListError("");
        if (saved.some(({ scanStatus }) => scanStatus === "QUEUED" || scanStatus === "SCANNING")) {
          timer = window.setTimeout(load, 3000);
        }
      } catch (failure) {
        if (!controller.signal.aborted) setListError(failure.message);
      }
    }
    load();
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [revision]);

  useEffect(() => {
    if (!resume || !documents) return;
    const draft = drafts.find(({ documentId }) => documentId === resume.resumeDocumentId);
    if (draft) setUpload({ scan: draft, memberId: resume.createdMemberId });
    setResume(null);
  }, [documents, drafts, resume]);

  async function removeDocument({ documentId, fileName }) {
    if (deleting || !window.confirm(`Permanently delete "${fileName}" and its scanned details?`)) return;
    setDeleting(true);
    setError("");
    try {
      await deleteScan(documentId);
      setSelected((current) => current?.documentId === documentId ? null : current);
      setRevision((value) => value + 1);
      window.dispatchEvent(new Event(DOCUMENT_SAVED));
    } catch (error) {
      setError(error.message);
    } finally {
      setDeleting(false);
    }
  }

  async function openDocument(id, original = false) {
    setError("");
    try {
      if (original) window.location.assign(await downloadScan(id));
      else setSelected(await scannerRequest(`/${encodeURIComponent(id)}`));
    } catch (failure) {
      setError(failure.message);
    }
  }

  return <main className="fk-scanner-page">
    <header><Link to="/documents">Back to Documents</Link><h1>Document Scanner</h1></header>
    {!scannerAvailable ? <p>The scanner is unavailable in this environment.</p> : <>
      <button className="fk-document-primary" type="button" onClick={() => setUpload({})}>Add a document</button>
      {upload && <DocumentUploadDialog initialScan={upload.scan} initialMemberId={upload.memberId}
        onClose={() => { setUpload(null); setRevision((value) => value + 1); }} />}
      {profileError && <p role="status">{profileError}</p>}
      {drafts.length > 0 && <section aria-label="Document drafts">
        <h2>Resume a document</h2>
        {drafts.map((draft) => <article className="fk-scanner-card" key={draft.documentId}>
          <h3>{draft.fileName}</h3>
          <button type="button" onClick={() => setUpload({ scan: draft })}>Resume review</button>
          <button type="button" disabled={deleting} onClick={() => removeDocument(draft)}>Delete draft</button>
        </article>)}
      </section>}
      {error && <p role="alert">{error}</p>}
      <section aria-label="Uploaded scans">
        <h2>Saved documents</h2>
        {listError ? <p role="alert">{listError} <button type="button" onClick={() => setRevision((value) => value + 1)}>Retry</button></p>
          : documents ? (!documents.length && <p>No scanned documents yet.</p>) : <p role="status">Loading documents...</p>}
        {documents?.map((document) => <article key={document.documentId} className="fk-scanner-card">
          <h3>{document.fileName}</h3>
          <p>{document.memberId === SELF_PROFILE_ID ? "Me" : profiles.find(({ memberId }) => memberId === document.memberId)?.name || "Family profile"}</p>
          <p>{statusLabels[document.scanStatus]}</p>
          <div className="fk-scanner-actions">
            {document.scanStatus === "READY" && <button type="button" onClick={() => openDocument(document.documentId)}>View</button>}
            <button type="button" onClick={() => openDocument(document.documentId, true)}>Download original</button>
            <button type="button" disabled={deleting} onClick={() => removeDocument(document)}>Delete</button>
          </div>
        </article>)}
      </section>
      {selected && <ScanDetails document={selected} onClose={() => setSelected(null)} />}
    </>}
  </main>;
}
