import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { scannerRequest } from "../api/documentScannerApi.js";
import "../DocumentScannerPage.css";

export const statusLabels = { QUEUED: "Waiting to scan", SCANNING: "Scanning", READY: "Ready",
  FAILED: "Scan failed", STALLED: "Scan did not finish" };

function Fields({ fields }) {
  const entries = Object.entries(fields || {}).filter(([, value]) => value);
  if (!entries.length) return <p>No details extracted.</p>;
  return <dl>{entries.map(([field, value]) => (
    <div key={field}><dt>{field.replace(/([A-Z])/g, " $1")}</dt><dd>{value}</dd></div>
  ))}</dl>;
}

export function AadhaarNumber({ documentId, lastFourDigits, canReveal }) {
  const [number, setNumber] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function toggle() {
    if (busy) return;
    if (number) {
      setNumber("");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await scannerRequest(`/${encodeURIComponent(documentId)}/aadhaar/reveal`, { method: "POST" });
      if (!/^[0-9]{12}$/.test(result.number)) throw new Error("The full Aadhaar number is unavailable.");
      setNumber(result.number);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  return <dl><div>
    <dt>Aadhaar number</dt>
    <dd>
      {number ? number.replace(/([0-9]{4})(?=[0-9])/g, "$1 ") : `XXXX XXXX ${lastFourDigits}`}
      {canReveal && <button type="button" disabled={busy}
        aria-label={number ? "Hide Aadhaar number" : "Show Aadhaar number"} onClick={toggle}>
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

export default function ScanDetails({ document, onClose }) {
  const data = document.extracted;
  const isAadhaar = /aadhaar|aadhar/i.test(data?.documentType || "");
  const hasInsuranceDetails = Object.values(data?.policy || {}).some(Boolean) ||
    Object.values(data?.advisorContact || {}).some(Boolean) ||
    data?.coveredMembers?.length || data?.nominees?.length;
  return <section className="fk-scanner-card" aria-label="Saved scan details">
    <h2>{data?.title?.trim() || data?.documentType || document.fileName}</h2>
    {data ? <>
      <p>Document type: {data.documentType}</p>
      <p>Check these extracted details against the original.</p>
      {isAadhaar ? <>
        <h3>Aadhaar details</h3>
        {data.aadhaar ? <Fields fields={{
          "Full name": data.aadhaar.fullName,
          "Date of birth": data.aadhaar.dateOfBirth || data.aadhaar.yearOfBirth,
          "Address": data.aadhaar.address,
        }} /> : <p>This earlier scan saved only the document type and title.</p>}
        {data.aadhaar?.lastFourDigits && <AadhaarNumber key={document.documentId}
          documentId={document.documentId} lastFourDigits={data.aadhaar.lastFourDigits}
          canReveal={document.canRevealAadhaar} />}
      </> : hasInsuranceDetails ? <>
      <h3>Policy details</h3><Fields fields={data.policy} />
      <h3>Covered members</h3><p>{(data.coveredMembers || []).join(", ") || "None extracted."}</p>
      <h3>Advisor Contact</h3><Fields fields={data.advisorContact} />
      <h3>Nominees</h3>
      {data.nominees?.length ? data.nominees.map((nominee, index) => <Fields key={index} fields={nominee} />)
        : <p>None extracted.</p>}
      </> : data.details?.length ? <>
        <h3>Document details</h3>
        <dl>{data.details.filter((field) => !hideMissingPanFather(data.documentType, field)).map(({ label, value }, index) =>
          <div key={index}><dt>{label}</dt><dd>{value}</dd></div>
        )}</dl>
        {data.familyMembers?.length > 0 && <>
          <h3>Family members</h3>
          {data.familyMembers.map(({ name, idNumber }, index) =>
            <Fields key={index} fields={{ Name: name, "ID number": idNumber }} />)}
        </>}
      </> : <p>No additional details were saved for this document.</p>}
    </> : <p>{statusLabels[document.scanStatus]}</p>}
    <button type="button" onClick={onClose}>Close details</button>
  </section>;
}

