import { useEffect, useRef, useState } from "react";
import { ArrowLeftRight, FileText, Image, ScanLine, X } from "lucide-react";
import { getFamilyKitProfile } from "../auth/authService.js";
import { getValidAccessToken } from "../auth/sessionManager.js";
import { getFamilyMembers } from "../api/familyMembersApi.js";
import { connectionsEnabled, familyConnection, prepareConnectedDocumentProfile } from "../api/familyConnectionsApi.js";
import { SELF_PROFILE_ID } from "../api/profilePicturesApi.js";
import { DOCUMENT_SAVED, saveDocument, uploadDocument } from "../api/documentsApi.js";
import { formatEventDate } from "../eventDates.js";
import { completeScan, scannerAvailable, scanFileMime, stageScan } from "../api/documentScannerApi.js";
import CapturePages from "./CapturePages.jsx";
import SmartDocumentScanner from "./SmartDocumentScanner.jsx";
import ScanReview from "./ScanReview.jsx";
import DocumentPreview from "./DocumentPreview.jsx";
import UploadPdfPreview from "./UploadPdfPreview.jsx";
import { snapshotSelectedFiles } from "./snapshotSelectedFiles.mjs";
import { damagedDocumentAlert } from "./damagedDocumentMessage.mjs";
import { compressPhoto, IMAGE_UPLOAD_LIMIT, isPhotoName, PHOTO_PICK_LIMIT, sizeText } from "./photoCompression.mjs";
import "./DocumentUploadDialog.css";

const types = { pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png" };
// A PDF as picked; one over the 10 MB upload limit gets a smaller copy before upload.
const PDF_PICK_LIMIT = 60 * 1024 ** 2;
const contentErrorMessages = new Set([
  "This PDF is incomplete or contains more than one PDF. Choose a fresh copy of a single PDF.",
  "The PDF could not be opened after removing its download wrapper.",
  "The uploaded content does not match its file type.",
]);

export default function DocumentUploadDialog({ onClose, initialScan = null, initialMemberId, replacement, suggestedAsset, bloodDonation,
  bloodCertificate, initialImages }) {
  // Blood Donations → Add Certificate: the first certificate saved for that person is linked to the donation.
  const [donationLink, setDonationLink] = useState(bloodDonation || null);
  // Blood Donations → Add Donation → Upload Certificate: filed as a blood donation certificate (bloodCertificate.memberId may be null).
  const forBlood = Boolean(donationLink || bloodCertificate);
  const dialog = useRef(null);
  const replacementPicker = useRef(null);
  const closeScanReview = useRef(null);
  const [scan, setScan] = useState(initialScan);
  // A certificate photo attached in Blood Donations opens in Upload Images, as if it had been picked there.
  const [mode, setMode] = useState(initialImages?.length ? "images" : "");
  // The scanner fills the whole screen with its own header; Back closes one of its steps at a time.
  const scanning = !scan && mode === "camera";
  const scannerBack = useRef(null);
  const [pages, setPages] = useState(() => initialImages || []);
  const staged = useRef(null);
  const [pending, setPending] = useState(null);
  const [pdfUpload, setPdfUpload] = useState(null);
  const [queuedOriginals, setQueuedOriginals] = useState([]);
  const [members, setMembers] = useState(null);
  const [self, setSelf] = useState(null);
  const [member, setMember] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [profileError, setProfileError] = useState("");
  const [retry, setRetry] = useState(0);
  const choosingMethod = !scan && !mode && !pending;
  const reviewingUpload = !scan && (mode === "images" || Boolean(pending));
  const pendingPdf = pending?.contentType === "application/pdf";
  const currentPdfUpload = pdfUpload?.source === pending?.file ? pdfUpload : null;
  const readyFile = pendingPdf ? currentPdfUpload?.file : pending?.file;

  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => element.close();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setProfileError("");
    async function loadProfiles() {
      let connection = null;
      if (connectionsEnabled) {
        try {
          ({ connection } = await familyConnection(controller.signal));
          if (connection && !connection.linkedMemberId) {
            const { memberId } = await prepareConnectedDocumentProfile(controller.signal);
            connection = { ...connection, linkedMemberId: memberId };
          }
        } catch (failure) {
          if (controller.signal.aborted) throw failure;
          setProfileError("Could not load the connected family profile. Refresh family profiles to try again.");
        }
      }
      const profiles = await getFamilyMembers(controller.signal);
      if (connection) {
        const index = profiles.findIndex((profile) => profile.memberId === connection.linkedMemberId);
        if (index >= 0) profiles[index] = { ...profiles[index], name: connection.name, dateOfBirth: connection.dateOfBirth || profiles[index].dateOfBirth, isConnected: true };
        else if (!controller.signal.aborted) setProfileError("The connected family profile is unavailable. Refresh family profiles to try again.");
      }
      return profiles;
    }
    loadProfiles().then((profiles) => {
      if (!controller.signal.aborted) setMembers(profiles);
    }).catch(() => {
      if (!controller.signal.aborted) setProfileError("Could not load family profiles.");
    });
    if (scannerAvailable) getValidAccessToken().then((token) => getFamilyKitProfile(token)).then((profile) => {
      if (!controller.signal.aborted) setSelf(profile);
    }).catch(() => { if (!controller.signal.aborted) setProfileError("Could not load your profile."); });
    return () => controller.abort();
  }, [retry]);

  async function selectFile(event) {
    const files = Array.from(event.target.files);
    event.target.value = "";
    if (!files.length || (!scannerAvailable && !member) || busy) return;
    setError("");
    setBusy(true);
    try {
      const contentTypes = files.map((file) => {
        if (!file.size && /\.(pdf|jpe?g|png)$/i.test(file.name)) throw new Error(damagedDocumentAlert(file));
        const contentType = types[file.name.split(".").pop()?.toLowerCase()];
        if (!contentType) throw new Error("Choose PDF, JPEG, JPG or PNG files.");
        // Photos are made smaller below; a PDF over the limit gets a smaller copy in its preview (UploadPdfPreview).
        const limit = contentType === "application/pdf" ? PDF_PICK_LIMIT : PHOTO_PICK_LIMIT;
        if (file.size > limit) throw new Error(`"${file.name}" is ${sizeText(file.size)}. Choose files up to ${sizeText(limit)} each.`);
        return contentType;
      });
      const copies = await snapshotSelectedFiles(files);
      const originals = [];
      // One photo at a time, so a phone never holds many full-size photos at once.
      for (const [index, file] of copies.entries()) {
        const photo = contentTypes[index] !== "application/pdf";
        const ready = photo ? await compressPhoto(file) : file;
        originals.push({ file: ready, contentType: photo ? (ready.type || contentTypes[index]) : contentTypes[index] });
      }
      setPdfUpload(null);
      setPending(originals[0]);
      if (originals.length > 1 || !pending) setQueuedOriginals(originals.slice(1));
    } catch (cause) {
      setError(cause.message);
    } finally {
      setBusy(false);
    }
  }

  function reset() {
    setScan(null);
    setPending(null);
    setPdfUpload(null);
    setPages([]);
    setMode("");
    setMember("");
    setError("");
    setQueuedOriginals([]);
    staged.current = null;
  }

  function nextOriginal() {
    const [next, ...remaining] = queuedOriginals;
    reset();
    setPending(next);
    setQueuedOriginals(remaining);
  }

  async function save(picked) {
    if (!picked || (!scannerAvailable && !member) || busy) return;
    setError("");
    setBusy(true);
    let file = picked;
    try {
      // A photo that reaches here full size (e.g. a Blood Donations certificate photo) is made smaller first.
      if (isPhotoName(file.name) && file.size > IMAGE_UPLOAD_LIMIT) file = await compressPhoto(file);
      const contentType = scannerAvailable ? scanFileMime(file) : types[file.name.split(".").pop()?.toLowerCase()];
      if (!contentType || !file.size || file.size > 10 * 1024 * 1024) {
        throw new Error("Choose a PDF, JPEG, JPG or PNG up to 10 MB.");
      }
      const id = (staged.current?.file === picked ? staged.current.id : null) ?? await (scannerAvailable ? stageScan(file, contentType, true) : uploadDocument(file, contentType));
      staged.current = { file: picked, id };
      if (scannerAvailable) {
        const draft = await completeScan(id, file.name, contentType, member, true);
        if (!draft.reviewPending) throw new Error("The document review service needs an update before this flow can be used.");
        setScan(draft);
      } else {
        await saveDocument(id, file.name, member);
        window.dispatchEvent(new Event(DOCUMENT_SAVED));
        onClose();
      }
    } catch (cause) {
      const damaged = contentErrorMessages.has(cause.message);
      setError(damaged ? damagedDocumentAlert(file) : cause.message);
    } finally {
      setBusy(false);
    }
  }

  function requestClose() {
    if (busy) return;
    if (scannerBack.current) scannerBack.current();
    else if (scan?.reviewPending) closeScanReview.current?.();
    else onClose();
  }

  return (
    <dialog ref={dialog} className={scanning ? "fk-document-dialog fk-scan-dialog" : choosingMethod ? "fk-document-dialog fk-document-sheet" : reviewingUpload
      ? `fk-document-dialog fk-upload-review${mode === "images" ? " fk-image-upload-review" : ""}` : "fk-document-dialog"} aria-labelledby="fk-document-dialog-title"
      onCancel={(event) => { event.preventDefault(); requestClose(); }}>
      {!scanning && <><button className="fk-document-close" type="button" aria-label="Close document upload" disabled={busy} onClick={requestClose}>
        <span><X size={14} aria-hidden="true" /></span>
      </button>
      <h2 id="fk-document-dialog-title">{scan ? "Review Details" : reviewingUpload ? "Review Pages" : "Add a document"}</h2></>}
      {replacement && <p>Replacing {replacement.name || replacement.fileName}</p>}
      {donationLink && <p>Certificate for the blood donation on {formatEventDate(donationLink.donationDate)}</p>}
      {!donationLink && bloodCertificate && <p>Blood donation certificate</p>}
      {scan ? <ScanReview key={scan.documentId} scan={scan} initialMemberId={replacement?.memberId || initialMemberId || suggestedAsset?.memberId || donationLink?.memberId || bloodCertificate?.memberId || undefined}
        replacementTarget={replacement} suggestedAsset={suggestedAsset} bloodDonation={donationLink} bloodCertificate={forBlood} onDonationLinked={() => setDonationLink(null)} profilesReady={members !== null && Boolean(self?.yourName)} profiles={[{ memberId: SELF_PROFILE_ID, name: "Me", matchName: self?.yourName, dateOfBirth: self?.dateOfBirth }, ...(members || [])]}
        closeRequestRef={closeScanReview} onDone={onClose} onRestart={reset}
        profileError={profileError} onRetryProfiles={() => setRetry((value) => value + 1)}
        onNextOriginal={queuedOriginals.length ? nextOriginal : undefined} /> : <form onSubmit={(event) => { event.preventDefault(); save(readyFile); }}>
          {!scannerAvailable && <><label htmlFor="fk-document-member">Who is this document for? (required)</label>
          <select id="fk-document-member" required disabled={busy} value={member} onChange={(event) => setMember(event.target.value)}>
            <option value="">Select a profile</option>
            <option value={SELF_PROFILE_ID}>Me</option>
            {members?.map((profile) => <option key={profile.memberId} value={profile.memberId}>{profile.name}</option>)}
          </select></>}
          {!members && (!scannerAvailable || Boolean(pending)) && (profileError ? <button type="button" onClick={() => setRetry(retry + 1)}>Retry loading profiles</button>
            : <p role="status">Loading family profiles...</p>)}
          {mode === "camera" ? <SmartDocumentScanner onBack={() => { setMode(""); setError(""); }} backRef={scannerBack}
            onExtract={save} busy={busy} error={error} onClearError={() => setError("")} scannerAvailable={scannerAvailable}
            profiles={[{ memberId: SELF_PROFILE_ID, name: self?.yourName || "Me" }, ...(members || [])]} /> : mode ? <>
            <CapturePages pages={pages} setPages={setPages} camera={false} onExtract={save} disabled={busy || (!scannerAvailable && !member)} />
            <button className="fk-capture-back" type="button" disabled={busy} onClick={() => { setMode(""); setPages([]); setError(""); }}>Back to upload options</button>
          </> : pending ? <>
            {pending.contentType === "application/pdf"
              ? <UploadPdfPreview key={`${pending.file.name}:${pending.file.lastModified}:${pending.file.size}`} file={pending.file} onUploadState={setPdfUpload} />
              : <DocumentPreview file={pending.file} contentType={pending.contentType} />}
            <input hidden ref={replacementPicker} type="file" accept={scannerAvailable && !replacement ? ".pdf,.jpg,.jpeg,.png" : ".pdf,application/pdf"} disabled={busy} onChange={selectFile} />
            <button type="button" className="fk-upload-choose-file" disabled={busy} onClick={() => {
              if (pending.contentType === "application/pdf" || queuedOriginals.length) replacementPicker.current?.click();
              else { setPending(null); setError(""); }
            }}>
              {pendingPdf && <ArrowLeftRight size={18} aria-hidden="true" />} {currentPdfUpload?.status === "locked" ? "Upload an unlocked copy" : "Choose another file"}
            </button>
          </> : <>
          <p className="fk-document-sheet-description">Scan a paper document or upload a file.</p>
          <button type="button" className="fk-document-primary fk-document-scan" disabled={(!scannerAvailable && !member) || busy} onClick={() => setMode("camera")}>
            <ScanLine size={20} aria-hidden="true" /> Scan Document
          </button>
          <div className="fk-document-divider" aria-hidden="true">Or</div>
          <p className="fk-document-device-label">Upload from your device</p>
          <div className="fk-document-options" role="group" aria-label="Upload from your device">
            <label className="fk-document-file"><span className="fk-document-tile-icon"><FileText size={18} aria-hidden="true" /></span> {scannerAvailable && !replacement ? "Upload files" : "Upload PDF"}
              <input type="file" multiple={scannerAvailable && !replacement && !donationLink} accept={scannerAvailable && !replacement ? ".pdf,.jpg,.jpeg,.png" : ".pdf,application/pdf"} disabled={(!scannerAvailable && !member) || busy} onChange={selectFile} />
            </label>
            <button type="button" className="fk-document-file" disabled={(!scannerAvailable && !member) || busy} onClick={() => setMode("images")}>
              <span className="fk-document-tile-icon"><Image size={18} aria-hidden="true" /></span> Upload Images
            </button>
          </div>
          </>}
          {pending && <button type="submit" className="fk-document-primary" disabled={!readyFile || (!scannerAvailable && !member) || busy}>
            {busy ? "Uploading..." : scannerAvailable ? "Extract Details" : "Confirm and save"}
          </button>}
      </form>}
      {!scan && !scanning && profileError && <p role="alert">{profileError}</p>}
      {error && !scanning && <p role="alert">{error}</p>}
    </dialog>
  );
}
