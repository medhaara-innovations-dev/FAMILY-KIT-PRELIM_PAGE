import { useEffect, useState } from "react";
import { CircleAlert, ReceiptText, Share2 } from "lucide-react";
import { downloadDocument } from "../api/documentsApi.js";
import { downloadScan, saveScanReview, scannerRequest } from "../api/documentScannerApi.js";
import { normalizedBirthDate } from "./extractedFieldDisplay.mjs";
import { originalShareFile } from "./originalShareFile.mjs";
import { reviewDocumentRows } from "./reviewDocumentFields.mjs";
import "./BillRecordCard.css";
import { downloadOriginals, originalEntry } from "./downloadOriginals.mjs";

export const paidFieldId = "familykit-bill-paid-date";
export const billDate = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const indiaDate = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Asia/Kolkata" });

export function todayInIndia() {
  const parts = Object.fromEntries(indiaDate.formatToParts().map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function findBillField(extracted, pattern) {
  return reviewDocumentRows(extracted).find(({ label, fieldKey }) => pattern.test(
    [label, fieldKey].filter(Boolean).join(" ").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[._-]/g, " "),
  ));
}

export default function BillRecordCard({ item, profileName, onView }) {
  const [details, setDetails] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [shareFile, setShareFile] = useState(null);
  const [today, setToday] = useState(todayInIndia);
  const ownedScan = item.scanStatus === "READY" && !item.reviewPending && !item.sharedSource;

  useEffect(() => {
    if (!ownedScan) return;
    const controller = new AbortController();
    scannerRequest(`/${encodeURIComponent(item.documentId)}`, { signal: controller.signal })
      .then((record) => { if (!controller.signal.aborted) setDetails(record); })
      .catch(() => {
        if (!controller.signal.aborted) setError("Bill details could not be loaded.");
      });
    return () => controller.abort();
  }, [ownedScan, item.documentId]);

  useEffect(() => {
    const refreshDate = () => setToday(todayInIndia());
    document.addEventListener("visibilitychange", refreshDate);
    return () => document.removeEventListener("visibilitychange", refreshDate);
  }, []);

  const displayDetails = item.sharedDetails || details;
  const extracted = displayDetails?.extracted || {};
  const valueOf = (field) => field?.path.reduce((node, key) => node?.[key], extracted);
  const reference = findBillField(extracted, /\b(?:(?:consumer|customer|account|mobile|phone|subscriber)\s+(?:no|number|id)|service connection)\b/i);
  const dueField = findBillField(extracted, /\b(?:due date|pay(?:ment)? by|last date (?:for|of) payment|pay before)\b/i);
  const due = normalizedBirthDate(valueOf(dueField));
  const paid = displayDetails?.customFields?.some(({ id }) => id === paidFieldId);
  const title = item.title || details?.title || details?.extracted?.title || item.fileName;
  const status = paid ? "Marked as paid" : due.length === 10
    ? `${due === today ? "Bill due today" : due < today ? "Bill overdue" : "Bill due"} · ${billDate.format(new Date(due))}` : null;
  const urgent = !paid && due.length === 10 && due <= today;

  async function markPaid() {
    setBusy(true);
    setError("");
    try {
      const current = await scannerRequest(`/${encodeURIComponent(item.documentId)}`);
      const fields = current.customFields || [];
      if (fields.some(({ id }) => id === paidFieldId)) {
        setDetails(current);
        return;
      }
      setDetails(await saveScanReview(item.documentId, {
        customFields: [...fields, { id: paidFieldId, title: "Bill marked paid on", value: todayInIndia() }],
        customFieldsRevision: current.customFieldsRevision,
      }));
    } catch (failure) {
      setError(failure.message || "Could not mark the bill as paid.");
    } finally {
      setBusy(false);
    }
  }

  async function share() {
    setError("");
    try {
      if (shareFile && navigator.canShare({ files: [shareFile] })) {
        await navigator.share({ files: [shareFile] });
        return;
      }
      if (typeof navigator.share !== "function" || typeof navigator.canShare !== "function") {
        await downloadOriginals([originalEntry(item, title, (doc) => (doc.scanStatus ? downloadScan : downloadDocument)(doc.documentId))]);
        return;
      }
      setBusy(true);
      const response = await fetch(await (item.scanStatus ? downloadScan : downloadDocument)(item.documentId), { cache: "no-store" });
      if (!response.ok) throw new Error("The bill could not be opened.");
      const file = originalShareFile(await response.blob(), details || item, title);
      if (!navigator.canShare({ files: [file] })) throw new Error("File sharing is unavailable. Open the bill to download it.");
      setShareFile(file);
      if (navigator.userActivation?.isActive) await navigator.share({ files: [file] });
      else setError("Bill ready to share. Tap Share again.");
    } catch (failure) {
      if (failure.name !== "AbortError") setError(failure.message || "Could not share the bill.");
    } finally {
      setBusy(false);
    }
  }

  return <article className="fk-bill-card" data-urgent={urgent}>
    {status && <div className="fk-bill-status">{urgent && <CircleAlert size={13} aria-hidden="true" />}{status}</div>}
    <div className="fk-bill-body">
      <div className="fk-bill-context">
        <span className="fk-bill-icon"><ReceiptText size={13} aria-hidden="true" /></span>
        <span>Bills &amp; Renewals{profileName && ` · ${profileName === "Me" ? "Self" : profileName}`}</span>
        {!item.sharedSource && <button type="button" className="fk-bill-share" disabled={busy} onClick={share} aria-label={`Share ${title}`}>
          <Share2 size={15} />
        </button>}
      </div>
      <h3><button type="button" className="fk-bill-title-button" onClick={onView}>{title}</button></h3>
      {reference && <p className="fk-bill-reference">{reference.label.replace(/[:\s]+$/, "")}: {valueOf(reference)}</p>}
      <div className="fk-bill-actions">
        {ownedScan && <button type="button" onClick={markPaid} disabled={busy || !details || paid}>{paid ? "Paid" : "Mark as paid"}</button>}
        <button type="button" onClick={onView}>View Bill</button>
      </div>
      {error && <p className="fk-bill-error" role="status">{error}</p>}
    </div>
  </article>;
}
