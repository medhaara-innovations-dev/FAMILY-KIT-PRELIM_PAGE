import { useEffect, useState } from "react";
import { CalendarDays, CircleCheck, ReceiptText, Share2 } from "lucide-react";
import { downloadScan, scannerRequest } from "../api/documentScannerApi.js";
import { normalizedBirthDate } from "./extractedFieldDisplay.mjs";
import { originalShareFile } from "./originalShareFile.mjs";
import { billDate, findBillField, paidFieldId } from "./BillRecordCard.jsx";
import "./BillRecordCard.css";

const monthLabel = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

function PaidBill({ item, date }) {
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const extracted = item.extracted || {};
  const amountField = findBillField(extracted, /\b(?:total bill(?: amount)?|total amount (?:due|payable)|amount due|final payable|net payable)\b/i);
  const amount = amountField?.path.reduce((value, key) => value?.[key], extracted);
  const title = extracted.title || item.title || item.fileName;

  async function share() {
    setBusy(true);
    setMessage("");
    try {
      if (!navigator.canShare || !navigator.share) {
        setMessage("Download the original bill to share it on this device.");
        return;
      }
      let original = file;
      if (!original) {
        const response = await fetch(await downloadScan(item.documentId), { cache: "no-store" });
        if (!response.ok) throw new Error("Could not load the bill.");
        original = originalShareFile(await response.blob(), item, title);
        setFile(original);
        if (!navigator.userActivation?.isActive) {
          setMessage("Bill ready. Tap Share again.");
          return;
        }
      }
      if (!navigator.canShare({ files: [original] })) {
        setMessage("Download the original bill to share it on this device.");
        return;
      }
      await navigator.share({ files: [original] });
    } catch (error) {
      if (error.name !== "AbortError") setMessage(error.message || "Could not share the bill.");
    } finally {
      setBusy(false);
    }
  }

  return <article className="fk-bill-card fk-paid-bill">
    <div className="fk-bill-status"><CircleCheck size={13} aria-hidden="true" />
      Marked as paid on {billDate.format(new Date(date))}
    </div>
    <div className="fk-bill-body">
      <div className="fk-paid-bill-title"><h3>{title}</h3>{amount && <strong>{amount}</strong>}</div>
      <p>Manually marked as paid</p>
      <div className="fk-bill-actions">
        <button type="button" onClick={share} disabled={busy}><Share2 size={14} aria-hidden="true" /> Share</button>
        <button type="button" disabled title="No receipt is available for a manually marked payment">
          <ReceiptText size={14} aria-hidden="true" /> View Receipt
        </button>
      </div>
      {message && <p role="status" className="fk-bill-error">{message}</p>}
    </div>
  </article>;
}

export default function BillPaymentHistory({ records, search = "" }) {
  const [month, setMonth] = useState("");
  const [result, setResult] = useState(null);
  const ids = JSON.stringify(records.filter(({ scanStatus, reviewPending, sharedSource }) =>
    scanStatus === "READY" && !reviewPending && !sharedSource).map(({ documentId }) => documentId));

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      const pending = JSON.parse(ids);
      const paid = [];
      let failed = false;
      // Bound concurrent document reads for families with many bills.
      for (let index = 0; index < pending.length && !controller.signal.aborted; index += 5) {
        const batch = await Promise.allSettled(pending.slice(index, index + 5).map((id) =>
          scannerRequest(`/${encodeURIComponent(id)}`, { signal: controller.signal })));
        for (const entry of batch) {
          if (entry.status === "rejected") { failed = true; continue; }
          const item = entry.value;
          const date = normalizedBirthDate(item.customFields?.find(({ id }) => id === paidFieldId)?.value);
          if (date.length === 10) paid.push({ item, date });
        }
      }
      if (!controller.signal.aborted) setResult({ ids, paid, failed });
    }
    load();
    return () => controller.abort();
  }, [ids]);

  if (result?.ids !== ids) return <p role="status">Loading payment history…</p>;
  const query = search.trim().toLowerCase();
  const groups = new Map();
  for (const entry of [...result.paid].sort((a, b) => b.date.localeCompare(a.date))) {
    const { item, date } = entry;
    if (query && ![item.extracted?.title, item.title, item.fileName].some((value) => value?.toLowerCase().includes(query))) continue;
    const key = date.slice(0, 7);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(entry);
  }
  const activeMonth = groups.has(month) ? month : "";

  return <div className="fk-bill-history">
    {groups.size > 0 && <label className="fk-bill-history-date">
      <CalendarDays size={16} aria-hidden="true" />
      <select aria-label="Filter payment history by month" value={activeMonth} onChange={(event) => setMonth(event.target.value)}>
        <option value="">All months</option>
        {[...groups.keys()].map((key) => <option key={key} value={key}>{monthLabel.format(new Date(`${key}-01`))}</option>)}
      </select>
    </label>}
    {result.failed && <p role="status">Some payment records could not be loaded.</p>}
    {!groups.size && !result.failed && <p role="status">No payment history yet.</p>}
    {[...groups.entries()].filter(([key]) => !activeMonth || activeMonth === key).map(([key, entries]) =>
      <section className="fk-bill-history-month" key={key}>
        <h2>{monthLabel.format(new Date(`${key}-01`))}</h2>
        {entries.map(({ item, date }) => <PaidBill key={item.documentId} item={item} date={date} />)}
      </section>)}
  </div>;
}
