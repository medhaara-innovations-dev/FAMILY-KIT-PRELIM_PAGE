import { compactEducationTitle } from "./compactEducationTitle.mjs";
import { useEffect, useState } from "react";
import { Check, Eye, EyeOff, FileText } from "lucide-react";
import AadhaarReviewFields from "./AadhaarReviewFields.jsx";
import { SavedCustomDocumentFields } from "./CustomDocumentFields.jsx";
import { downloadScan, scannerRequest } from "../api/documentScannerApi.js";
import { displayExtractedField, extractedFieldRank } from "./extractedFieldDisplay.mjs";
import { isIncomeOrEwsCertificate, reviewDocumentRows } from "./reviewDocumentFields.mjs";
import "../DocumentScannerPage.css";
import { downloadOriginals, originalEntry } from "./downloadOriginals.mjs";

export const statusLabels = { QUEUED: "Waiting to scan", SCANNING: "Scanning", READY: "Ready",
  FAILED: "Scan failed", STALLED: "Scan did not finish" };

function Fields({ fields, captions }) {
  const entries = Object.entries(fields || {}).filter(([, value]) => value)
    .sort(([a], [b]) => extractedFieldRank(a) - extractedFieldRank(b));
  if (!entries.length) return <p>No details extracted.</p>;
  return <dl>{entries.map(([field, value]) => (
    <div key={field}><dt>{captions?.[field] || field.replace(/([A-Z])/g, " $1")}</dt><dd>{displayExtractedField(value, field)}</dd></div>
  ))}</dl>;
}

export function AadhaarNumber({ documentId, lastFourDigits, canReveal, bankAccount = false, pan = false, voterId = false, casteCertificate = false, rationCard = false }) {
  const [number, setNumber] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const label = rationCard ? "ration card" : casteCertificate ? "certificate" : voterId ? "voter card" : pan ? "PAN" : bankAccount ? "account" : "Aadhaar";
  const action = rationCard ? "revealRationCard" : casteCertificate ? "revealCasteCertificate" : voterId ? "revealVoterId" : pan ? "revealPan" : bankAccount ? "revealBankAccount" : null;
  const numberPattern = rationCard ? /^[A-Za-z0-9][A-Za-z0-9 /-]{4,38}[A-Za-z0-9]$/
    : casteCertificate ? /^[\p{L}\p{N}_][\p{L}\p{N}_ ./-]{0,79}$/u
    : voterId ? /^[A-Z0-9/-]{5,24}$/ : pan ? /^[A-Z]{5}[0-9]{4}[A-Z]$/
    : bankAccount ? /^[0-9]{6,24}$/ : /^[0-9]{12}$/;

  async function toggle() {
    if (busy) return;
    if (number) {
      setNumber("");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const path = `/${encodeURIComponent(documentId)}`;
      const result = action ? await scannerRequest(`${path}/review`, { data: { action } })
        : await scannerRequest(`${path}/aadhaar/reveal`, { method: "POST" });
      if (typeof result.number !== "string" || !numberPattern.test(result.number)) {
        throw new Error(`The full ${label} number is unavailable.`);
      }
      setNumber(result.number);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  return <dl className="fk-aadhaar-field"><div>
    <dt>{bankAccount ? "Account number" : `${label} number`}</dt>
    <dd>
      <span className="fk-aadhaar-value">
        {number ? (action ? number : number.replace(/([0-9]{4})(?=[0-9])/g, "$1 "))
          : pan || voterId || casteCertificate || rationCard ? `•••• ${lastFourDigits}` : `XXXX XXXX ${lastFourDigits}`}
      </span>
      {canReveal && <button type="button" disabled={busy}
        aria-label={`${number ? "Hide" : "Show"} ${label} number`} aria-pressed={Boolean(number)} onClick={toggle}>
        {number ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
      </button>}
      {error && <span role="alert">{error}</span>}
    </dd>
  </div></dl>;
}

export function hideMissingPanFather(type, field) {
  return /^PAN(?: Card)?$/i.test(type || "") &&
    /^father[\u2019']?s? (?:full )?name$/i.test(field?.label?.trim() || "") &&
    !field?.value?.trim();
}

export default function ScanDetails({ document, onClose, initialEditing = false }) {
  const [linkedOriginalError, setLinkedOriginalError] = useState("");
  const { documentId, policyDetailsSupported } = document;
  const [birthEdit, setBirthEdit] = useState(null);
  const [editingChildName, setEditingChildName] = useState(initialEditing && !document.reviewPending);
  const [birthError, setBirthError] = useState("");
  const data = birthEdit?.documentId === documentId ? birthEdit.extracted : document.extracted;
  const [policyDetails, setPolicyDetails] = useState(null);
  useEffect(() => {
    if (!policyDetailsSupported || !documentId) return undefined;
    const controller = new AbortController();
    let timer;
    let attempts = 0;
    async function load() {
      try {
        const result = await scannerRequest(`/${encodeURIComponent(documentId)}/review`, {
          data: { action: "additionalPolicyDetails" }, signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        if (result.pending && ++attempts < 4) timer = setTimeout(load, 2000);
        else if (result.pending) setPolicyDetails({ documentId, error: "Additional policy details are still being read." });
        else setPolicyDetails({ documentId, fields: result.additionalFields || [] });
      } catch {
        if (!controller.signal.aborted) setPolicyDetails({ documentId, error: "Could not load additional policy details." });
      }
    }
    load();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [documentId, policyDetailsSupported]);
  const currentPolicyDetails = policyDetailsSupported && policyDetails?.documentId === documentId ? policyDetails : null;
  const additionalFields = [...(document.additionalFields || []), ...(currentPolicyDetails?.fields || [])];
  const isAadhaar = /aadhaar|aadhar/i.test(data?.documentType || "");
  const vehicleIdentityRows = ["Driving Licence", "RC Book"].includes(data?.documentType) ? reviewDocumentRows(data) : [];
  const hasInsuranceDetails = Object.values(data?.policy || {}).some(Boolean) ||
    Object.values(data?.advisorContact || {}).some(Boolean) ||
    data?.coveredMembers?.length || data?.nominees?.length;
  const birth = data?.documentType === "Birth Certificate";
  async function saveChildName(fields) {
    setBirthError("");
    const getName = (extracted) => extracted.details?.find(({ fieldKey }) => fieldKey === "childName")?.value || "";
    try {
      const result = await scannerRequest(`/${encodeURIComponent(documentId)}/review`, {
        data: { action: "updateBirthCertificateName", childName: getName(fields), expectedChildName: getName(data) },
      });
      setBirthEdit({ documentId, extracted: result.extracted });
    } catch (error) {
      setBirthError(error.message);
    }
  }
  const pan = data?.documentType === "PAN Card";
  if (pan || birth || document.education || document.household || isIncomeOrEwsCertificate(data?.documentType) ||
    ["Passport", "Voter ID", "RC Book", "Ration Card", "Bank Details", "Caste Certificate"].includes(data?.documentType)) {
    return <section className="fk-scan-review fk-extracted-review fk-aadhaar-review" aria-label={`Saved ${data.documentType} details`}>
      <h2 className="fk-aadhaar-review-title">Review Document</h2>
      <div className="fk-review-original fk-aadhaar-review-identification">
        <span className="fk-review-file-icon"><FileText size={20} aria-hidden="true" /></span>
        <span><strong>{document.education ? compactEducationTitle(data.title || data.documentType) : data.documentType}</strong><small>Original document available</small></span>
        <span className="fk-aadhaar-review-badge"><Check size={14} aria-hidden="true" /> Identified</span>
      </div>
      <AadhaarReviewFields fields={data} pan={pan} canRevealPan={document.canRevealPan} canRevealVoterId={document.canRevealVoterId}
        childNameOnly={birth} editing={birth && editingChildName}
        documentId={documentId} canRevealBankAccount={document.canRevealBankAccount} education={document.education}
        setEditing={setEditingChildName} onApply={birth && !document.reviewPending ? saveChildName : undefined} />
      {birth && birthError && <p role="alert">{birthError}</p>}
      {document.household?.links?.length > 0 && <section className="fk-aadhaar-review-card">
        <h3>Linked devices</h3>
        <ul>{document.household.links.map(({ assetId, name, documents }) => <li key={assetId}>{name}
          {documents?.length > 0 && <ul>{documents.map((item) => <li key={item.documentId}>
            <button type="button" className="fk-review-secondary" onClick={async () => {
              setLinkedOriginalError("");
              try {
                await downloadOriginals([originalEntry(item, item.documentType || item.title || name, (doc) => downloadScan(doc.documentId))]);
              } catch (error) {
                setLinkedOriginalError(error.message);
              }
            }}>{item.title}</button>
            {item.warranties?.map((warranty, index) => <p key={index}>
              {[item.documentType, warranty.type, warranty.provider, warranty.duration,
                warranty.expiryDate, warranty.coverage].filter(Boolean).join(" · ")}
            </p>)}
          </li>)}</ul>}
        </li>)}</ul>
        {linkedOriginalError && <p role="alert">{linkedOriginalError}</p>}
      </section>}
      {document.education?.subjects?.length > 0 && <details className="fk-aadhaar-review-card">
        <summary>Subject-wise marks</summary>
        <ul>{document.education.subjects.map(({ subjectName, marksObtained, maximumMarks, result, grade }, index) =>
          <li key={index}><strong>{subjectName}</strong>
            {marksObtained && <div>Marks obtained: {marksObtained}</div>}
            {maximumMarks && <div>Maximum marks: {maximumMarks}</div>}
            {result && <div>Result: {result}</div>}
            {grade && <div>Grade: {grade}</div>}
          </li>)}</ul>
      </details>}
      <button className="fk-review-secondary" type="button" onClick={onClose}>Close details</button>
    </section>;
  }
  return <section className="fk-scanner-card fk-saved-scan-details" aria-label="Saved scan details">
    <div className="fk-saved-scan-heading">
      <span className="fk-saved-scan-icon"><FileText size={20} aria-hidden="true" /></span>
      <div>
        <h2>{data?.title?.trim() || data?.documentType || document.fileName}</h2>
        {data && <p>Document type: {data.documentType}</p>}
      </div>
    </div>
    {data ? <>
      <p className="fk-saved-scan-hint">Check these extracted details against the original.</p>
      {isAadhaar ? <>
        <h3>Aadhaar details</h3>
        {data.aadhaar ? <Fields fields={{
          "Full name": data.aadhaar.fullName,
          "Date of birth": data.aadhaar.dateOfBirth || data.aadhaar.yearOfBirth,
          "Address": data.aadhaar.address,
          fatherName: data.aadhaar.fatherName,
        }} captions={{ fatherName: data.aadhaarLabels?.fatherName || "Father’s name" }} /> : <p>This earlier scan saved only the document type and title.</p>}
        {data.aadhaar?.lastFourDigits && <AadhaarNumber key={document.documentId}
          documentId={document.documentId} lastFourDigits={data.aadhaar.lastFourDigits}
          canReveal={document.canRevealAadhaar} />}
      </> : hasInsuranceDetails ? <>
      <h3>Policy summary</h3><Fields fields={data.policy} captions={data.policyCaptions} />
      <h3>Covered members</h3><p>{(data.coveredMembers || []).join(", ") || "None extracted."}</p>
      <h3>Advisor Contact</h3><Fields fields={data.advisorContact} captions={data.policyCaptions} />
      <h3>Nominees</h3>
      {data.nominees?.length ? data.nominees.map(({ shareCaption, ...nominee }, index) =>
        <Fields key={index} fields={nominee} captions={{ share: shareCaption }} />)
        : <p>None extracted.</p>}
      </> : vehicleIdentityRows.length ? <>
        <h3>Document details</h3>
        <dl>{vehicleIdentityRows.map(({ path, label, fieldKey }) => <div key={JSON.stringify(path)}>
          <dt>{label}</dt><dd>{displayExtractedField(path.reduce((value, key) => value?.[key], data), fieldKey, label)}</dd>
        </div>)}</dl>
      </> : data.details?.length ? <>
        <h3>Document details</h3>
        <dl>{data.details.filter((field) => !hideMissingPanFather(data.documentType, field))
          .sort((a, b) => extractedFieldRank(a.fieldKey, a.label) - extractedFieldRank(b.fieldKey, b.label))
          .map(({ label, value, fieldKey }, index) =>
          <div key={index}><dt>{label}</dt><dd>{displayExtractedField(value, fieldKey, label)}</dd></div>
        )}</dl>
        {data.familyMembers?.length > 0 && <>
          <h3>Family members</h3>
          {data.familyMembers.map(({ name, idNumber }, index) =>
            <Fields key={index} fields={{ Name: name, "ID number": idNumber }} />)}
        </>}
      </> : <p>No additional details were saved for this document.</p>}
    </> : <p>{statusLabels[document.scanStatus]}</p>}
    {policyDetailsSupported && !currentPolicyDetails && <p role="status">Reading additional policy details…</p>}
    {currentPolicyDetails?.error && <p role="status">{currentPolicyDetails.error}</p>}
    {additionalFields.length > 0 && <>
      <h3>{policyDetailsSupported ? "Policy Details" : "Additional extracted details"}</h3>
      <p>Compare these details with the original.</p>
      <dl>{additionalFields.map(({ id, label, originalValue, correctedValue, page }) =>
        <div key={id}><dt>{label}{page ? ` (page ${page})` : ""}</dt><dd>{correctedValue ?? originalValue}</dd></div>)}</dl>
    </>}
    <SavedCustomDocumentFields key={document.documentId} document={document} />
    <button type="button" onClick={onClose}>Close details</button>
  </section>;
}

