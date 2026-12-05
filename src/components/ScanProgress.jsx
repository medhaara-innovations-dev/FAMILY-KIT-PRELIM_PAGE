import { useEffect, useRef, useState } from "react";
import { Check, CheckCircle2, FileText, Info, Sparkles } from "lucide-react";
import { DOCUMENT_SAVED } from "../api/documentsApi.js";
import { scannerRequest } from "../api/documentScannerApi.js";
import "./ScanProgress.css";

const validationWarnings = {
  different_types: ["Multiple documents detected", "This upload contains different document types. Upload one document at a time."],
  different_people: ["Documents belong to different people", "The pages appear to belong to different people. Upload one person’s document at a time."],
  separate_documents: ["Multiple separate documents detected", "This upload contains more than one document of the same type. Upload them separately."],
  uncertain: ["Check the uploaded pages", "FamilyKit couldn’t verify that all pages belong to one document. Check the pages and upload them again."],
  unverified_certificate: ["Certificate type could not be verified", "Upload a clearer copy that shows the certificate title and declaration."],
};

export default function ScanProgress({ scan, onDone, onChooseAnotherUpload, restartBusy, autoReview, doneLabel = "Done" }) {
  const [status, setStatus] = useState(scan.scanStatus);
  const [validation, setValidation] = useState(scan.validation);
  const [outcome, setOutcome] = useState(scan.extractionOutcome);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const pending = status === "QUEUED" || status === "SCANNING";
  const ready = status === "READY";
  const openReview = autoReview && ready && outcome !== "failed";
  const [takingLonger, setTakingLonger] = useState(false);
  const reviewAttempted = useRef(false);
  const [openingReview, setOpeningReview] = useState(false);
  const needsReview = ["empty", "partial", "unknown_type", "additional_fields_only"].includes(outcome);
  const reviewMessage = outcome === "unknown_type"
    ? "This document type needs confirmation. Check the details against the original."
    : "Some review fields may be missing. Check the original before saving.";
  const live = pending || (openReview && !reviewAttempted.current);

  useEffect(() => {
    if (!pending) return;
    const timer = window.setTimeout(() => setTakingLonger(true), 15000);
    return () => window.clearTimeout(timer);
  }, [pending]);

  useEffect(() => {
    if (!pending) return;
    const controller = new AbortController();
    let timer;
    async function refresh() {
      try {
        const { scanStatus, validation: result, extractionOutcome } = await scannerRequest(`/${encodeURIComponent(scan.documentId)}`, {
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        setValidation(result);
        setOutcome(extractionOutcome);
        setStatus(scanStatus);
        if (scanStatus === "QUEUED" || scanStatus === "SCANNING") {
          timer = window.setTimeout(refresh, 2500);
        } else if (!scan.reviewPending) {
          window.dispatchEvent(new Event(DOCUMENT_SAVED));
        }
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure.message);
      }
    }
    timer = window.setTimeout(refresh, 1500);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [pending, retry, scan.documentId, scan.reviewPending]);

  useEffect(() => {
    if (!openReview || reviewAttempted.current || restartBusy) return;
    const delay = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 650;
    const timer = window.setTimeout(() => {
      reviewAttempted.current = true;
      setOpeningReview(true);
      void onDone().finally(() => setOpeningReview(false));
    }, delay);
    return () => window.clearTimeout(timer);
  }, [openReview, onDone, restartBusy]);

  if (status === "VALIDATION_BLOCKED") {
    const [title, message] = validationWarnings[validation?.verdict] || validationWarnings.uncertain;
    return <section className="fk-scan-progress" aria-label="Document validation">
      <div className="fk-review-notice" data-tone="attention" role="alert">
        <div><strong>{title}</strong><p>{message}</p></div>
      </div>
      <button className="fk-document-primary" type="button" disabled={restartBusy}
        onClick={onChooseAnotherUpload}>Choose another upload</button>
    </section>;
  }

  if (openReview && reviewAttempted.current) {
    return <section className="fk-scan-progress" aria-label="Opening document review">
      {openingReview || restartBusy || !reviewAttempted.current
        ? <p role="status">Opening document review…</p>
        : <button className="fk-document-primary" type="button" onClick={() => {
          setOpeningReview(true);
          void onDone().finally(() => setOpeningReview(false));
        }}>Retry opening review</button>}
    </section>;
  }

  return <section className={live ? "fk-scan-progress fk-scan-progress--live" : "fk-scan-progress"} aria-label="Scan progress">
    <ol className="fk-scan-progress-steps" aria-label="Document steps">
      <li><span>{live ? <Check size={16} aria-hidden="true" /> : 1}</span>Capture</li>
      <li aria-current={live ? "step" : undefined}><span>2</span>Review</li>
      <li aria-current={ready && !live ? "step" : undefined}><span>3</span>Save</li>
    </ol>
    {live && <div className="fk-scan-progress-reading">
      <div className="fk-scan-progress-symbol" data-scanning={pending && !error ? "" : undefined} aria-hidden="true">
        <FileText size={48} /><Sparkles size={14} />
      </div>
      <h3>Reading your document</h3>
    </div>}
    <div aria-live="polite">
      {!live && <h3>{ready ? (needsReview ? "Document needs review" : "Scan complete") : "Scan did not finish"}</h3>}
      <p>{live && ready ? "FamilyKit is preparing your review."
        : ready ? (needsReview ? reviewMessage : "Your scanned details are ready to view.")
        : pending ? "FamilyKit is finding important details in your document."
        : scan.reviewPending ? "You can still review and save the original." : "Your original file is still available in Documents."}</p>
    </div>
    <ul className="fk-scan-progress-tasks">
      <li><CheckCircle2 size={18} aria-hidden="true" /><div><strong>Reading the document</strong><small>Pages received{pending && validation?.pageCount > 0 && ` (${validation.pageCount} of ${validation.pageCount})`}</small></div>
        {pending && <span className="fk-scan-task-complete" aria-label="Complete"><Check size={14} aria-hidden="true" /></span>}</li>
      <li data-scanning={pending && status === "SCANNING" ? "" : undefined}>{ready ? <CheckCircle2 size={18} /> : <span aria-hidden="true" className="fk-scan-task-dot" />}
        <div><strong>Extracting important details</strong><small>{ready ? (needsReview ? "Review required" : "Details extracted") : status === "QUEUED"
          ? "Waiting for the scanner" : status === "SCANNING" ? "Identifying the document" : "Scan incomplete"}</small></div>
      </li>
      {live && <li className={ready ? undefined : "fk-scan-task-waiting"} data-scanning={ready ? "" : undefined}><span className="fk-scan-task-dot" aria-hidden="true" />
        <div><strong>Preparing your review</strong><small>Organizing the extracted information</small></div>
      </li>}
    </ul>
    {pending && !error && <p className="fk-scan-progress-info"><Info size={17} aria-hidden="true" />
      {takingLonger ? "This is taking longer than usual. FamilyKit is still processing your document."
        : "This may take a few seconds. Please wait."}</p>}
    {error && <><p role="alert">{error}</p><button className="fk-document-primary" type="button"
      onClick={() => { setError(""); setRetry((value) => value + 1); }}>Retry status check</button></>}
    {!live && <button className="fk-document-primary" type="button" onClick={onDone}>{doneLabel}</button>}
  </section>;
}
