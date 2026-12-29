import { useEffect, useState } from "react";
import { Check, CircleAlert, Clock3, Copy, CreditCard, FileText, Landmark, Smartphone, Wallet, Zap } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { scannerRequest } from "../api/documentScannerApi.js";
import { billDate, findBillField, paidFieldId, todayInIndia } from "./BillRecordCard.jsx";
import { normalizedBirthDate } from "./extractedFieldDisplay.mjs";
import SavedDocumentPreview from "./SavedDocumentPreview.jsx";
import "./BillDetails.css";
import { RETURN_BACK } from "./documentReturn.js";

const paymentMethods = [
  { name: "UPI", Icon: Smartphone, description: "Google Pay, PhonePe, or another UPI app" },
  { name: "Debit/Credit Card", Icon: CreditCard },
  { name: "Net Banking", Icon: Landmark },
  { name: "Wallet", Icon: Wallet },
];

function BillPaymentMethods({ provider, title, reference, total, electricity, paid, onCopy, status, onPreview }) {
  const [method, setMethod] = useState("UPI");
  return <div className="fk-bill-detail fk-bill-payment">
    <section className="fk-bill-payment-summary" aria-label="Bill summary">
      <header className="fk-bill-detail-provider">
        <span className="fk-bill-detail-icon">{electricity ? <Zap size={21} /> : <FileText size={21} />}</span>
        <div><h2>{provider || title}</h2>{provider && provider !== title && <p>{title}</p>}</div>
      </header>
      <div className="fk-bill-payment-reference">
        {reference && <div><small>Consumer / Service No.</small><strong>{reference}</strong></div>}
        <div><small>Amount to pay</small><strong>{formatBillAmount(total) || "Unavailable"}</strong></div>
      </div>
    </section>
    <fieldset className="fk-bill-payment-methods">
      <legend>Choose How to Pay</legend>
      {paymentMethods.map(({ name, Icon, description }) => <label key={name} className="fk-bill-payment-choice">
        <input type="radio" name="bill-payment-method" checked={method === name} onChange={() => setMethod(name)} />
        <Icon size={18} aria-hidden="true" />
        <span>
          {description && <small>Recommended</small>}
          <strong>{name}</strong>
          {description && <small>{description}</small>}
        </span>
      </label>)}
    </fieldset>
    <div className="fk-bill-detail-footer fk-bill-payment-footer">
      {!paid && reference && <button type="button" onClick={onCopy}>Copy Bill Reference</button>}
      <p>{paid ? "This bill is marked as paid." : method === "UPI"
        ? "Open your UPI app’s bill payments section and look up your biller."
        : `Open your biller’s official checkout and choose ${method} if available.`}</p>
      {status && <p role="status">{status}</p>}
    </div>
    {import.meta.env.DEV && <div className="fk-bill-actions" aria-label="Local payment previews">
      <button type="button" onClick={() => onPreview("processing")}>Preview processing</button>
      <button type="button" onClick={() => onPreview("confirmed")}>Preview success</button>
    </div>}
  </div>;
}

function BillPaymentStatus({ phase, provider, title, total, reference, onDone, onReceipt, confirmation, preview = false }) {
  const confirmed = phase === "confirmed" && Boolean(confirmation || preview);
  return <div className={`fk-bill-payment-status${confirmed ? " fk-bill-payment-status--confirmed" : ""}`}>
    {preview && <small className="fk-bill-payment-preview">Design preview · No payment was made</small>}
    <div className="fk-bill-payment-status-icon" aria-hidden="true">
      {confirmed ? <Check size={46} strokeWidth={2.4} /> : <><CreditCard size={47} /><Clock3 size={25} /></>}
    </div>
    <div className="fk-bill-payment-status-heading" role="status">
      {confirmed ? <>
        <strong>{formatBillAmount(total) || "—"}</strong>
        <p>Paid to {provider || title}</p>
        <h2>Payment confirmed</h2>
        {confirmation?.displayDate && <small>{confirmation.displayDate}</small>}
      </> : <>
        <h2>Checking your payment</h2>
        <p>Waiting for confirmation from the payment partner.</p>
        <small>Total bill amount</small>
        <strong>{formatBillAmount(total) || "—"}</strong>
      </>}
    </div>
    {confirmed ? <>
      <div className="fk-bill-confirmation-note"><Check size={17} aria-hidden="true" />
        <span>Payment Confirmed<small>The biller may take time to reflect it.</small></span>
      </div>
      <div className="fk-bill-payment-status-panel">
        <h3>Transaction Details</h3>
        <dl>
          <div><dt>Transaction ID</dt><dd>{confirmation?.id || (preview ? "Preview transaction" : "Unavailable")}</dd></div>
          <div><dt>Bill for</dt><dd>{title}</dd></div>
          {confirmation?.method && <div><dt>Payment method</dt><dd>{confirmation.method}</dd></div>}
          {reference && <div><dt>Consumer number</dt><dd>•••• {reference.slice(-4)}</dd></div>}
        </dl>
      </div>
      <div className="fk-bill-actions">
        {(onReceipt || preview) && <button type="button" disabled={!onReceipt} onClick={onReceipt}>View Receipt</button>}
        <button type="button" onClick={onDone}>Done</button>
      </div>
    </> : <>
      <ol className="fk-bill-payment-status-panel fk-bill-payment-steps">
        <li><Check size={16} className="fk-bill-step-complete" aria-hidden="true" /><span>Payment initiated<small>Sent to payment app</small></span></li>
        <li><span className="fk-bill-step-indicator is-checking" aria-hidden="true" /><span>Checking payment status<small>Confirmation pending</small></span></li>
        <li><span className="fk-bill-step-indicator" aria-hidden="true" /><span>Biller payment confirmation<small>Not yet received</small></span></li>
      </ol>
      <p className="fk-bill-payment-warning"><CircleAlert size={17} aria-hidden="true" />
        Please don’t pay again while we check the payment status.</p>
    </>}
  </div>;
}

export default function BillDetails({ item, profileLabel, onOpenOriginal, onDeleted, paymentOpen, onPay, paymentPreview, onPaymentPreview, onPaymentDone }) {
  const navigate = useNavigate();
  const [details, setDetails] = useState(null);
  const [original, setOriginal] = useState(false);
  const [status, setStatus] = useState("");
  const ownsScan = item.scanStatus === "READY" && !item.sharedSource;

  useEffect(() => {
    if (!ownsScan) return;
    const controller = new AbortController();
    scannerRequest(`/${encodeURIComponent(item.documentId)}`, { signal: controller.signal })
      .then((record) => { if (!controller.signal.aborted) setDetails(record); })
      .catch(() => { if (!controller.signal.aborted) setStatus("Bill details could not be loaded."); });
    return () => controller.abort();
  }, [item.documentId, ownsScan]);

  const displayDetails = item.sharedDetails || details;
  const extracted = displayDetails?.extracted || {};
  const field = (pattern) => {
    const match = findBillField(extracted, pattern);
    return match?.path.reduce((node, key) => node?.[key], extracted);
  };
  const provider = field(/\b(?:biller|provider|utility company|service provider)\b/i);
  const title = item.title || extracted.title || item.fileName;
  const accountName = field(/\b(?:(?:account holder|consumer|customer|registered|subscriber) name|name of (?:the )?(?:consumer|customer))\b/i);
  const reference = field(/\b(?:(?:consumer|customer|account|mobile|phone|subscriber|service(?: connection)?) (?:no|number|id)|service connection)\b/i);
  const due = normalizedBirthDate(field(/\b(?:due date|pay(?:ment)? by|last date (?:for|of) payment|pay before)\b/i));
  const paidDate = normalizedBirthDate(displayDetails?.customFields?.find(({ id }) => id === paidFieldId)?.value);
  const lastPaid = paidDate || normalizedBirthDate(field(/\b(?:last paid|last payment date|previous payment date)\b/i));
  const total = field(/\b(?:total bill(?: amount)?|total amount (?:due|payable)|amount due|final payable|net payable)\b/i);
  const base = field(/^(?:current (?:bill )?(?:charges|amount)|base amount|bill amount|energy charges)\b/i);
  const extra = field(/\b(?:additional charges|other charges|late fee|late payment charges)\b/i);
  const overdue = due.length === 10 && !paidDate
    ? Math.floor((Date.parse(todayInIndia()) - Date.parse(due)) / 86400000) : 0;
  const electricity = /\b(?:electricity|electric|power)\b/i.test([item.subcategory, title, provider].filter(Boolean).join(" "));

  async function copyReference() {
    try {
      await navigator.clipboard.writeText(reference);
      setStatus("Reference number copied.");
    } catch {
      setStatus("Could not copy the reference number.");
    }
  }

  if (paymentOpen) {
    if (import.meta.env.DEV && paymentPreview) return <BillPaymentStatus phase={paymentPreview} provider={provider}
      title={title} total={total} reference={reference} preview onDone={onPaymentDone} />;
    return <BillPaymentMethods provider={provider} title={title} reference={reference}
      total={total} electricity={electricity} paid={Boolean(paidDate)} onCopy={copyReference} status={status}
      onPreview={onPaymentPreview} />;
  }

  return <div className="fk-bill-detail">
    <header className="fk-bill-detail-provider">
      <span className="fk-bill-detail-icon">{electricity ? <Zap size={21} /> : <FileText size={21} />}</span>
      <div><h2>{provider || title}</h2>{provider && provider !== title && <p>{title}</p>}
        {lastPaid.length === 10 && <p>Last paid: {billDate.format(new Date(lastPaid))}</p>}</div>
    </header>
    <h2 className="fk-bill-detail-label">Bill Details</h2>
    <section className="fk-bill-detail-panel" aria-label="Bill details">
      <div className="fk-bill-detail-total">
        <small>Total Bill Amount</small>
        <strong>{formatBillAmount(total) || "—"}</strong>
        {due.length === 10 && <p data-overdue={overdue > 0}>Due date: {billDate.format(new Date(due))}</p>}
      </div>
      {(accountName || reference) && <section className="fk-bill-detail-subsection">
        <h3>Account details</h3>
        {accountName && <p><small>Registered Name</small>{accountName}</p>}
        {reference && <div className="fk-bill-detail-reference"><p><small>Consumer / Service No.</small>{reference}</p>
          <button type="button" aria-label="Copy account reference" onClick={copyReference}><Copy size={15} /></button></div>}
      </section>}
      {(base || extra || total) && <section className="fk-bill-detail-subsection">
        <h3>Bill Breakdown</h3>
        <dl>
          {base && <div><dt>Bill Amount</dt><dd>{formatBillAmount(base)}</dd></div>}
          {extra && <div><dt>Additional Charges</dt><dd>{formatBillAmount(extra)}</dd></div>}
          {total && <div className="fk-bill-breakdown-total"><dt>Total Bill</dt><dd>{formatBillAmount(total)}</dd></div>}
        </dl>
      </section>}
      {overdue > 0 && <p className="fk-bill-detail-overdue"><CircleAlert size={14} aria-hidden="true" />
        Bill overdue by {overdue} {overdue === 1 ? "day" : "days"}</p>}
      {paidDate && <p className="fk-bill-detail-paid">Marked as paid</p>}
      {!details && ownsScan && !status && <p role="status">Loading bill details…</p>}
      <button type="button" className="fk-bill-original" aria-expanded={ownsScan ? original : undefined}
        onClick={() => ownsScan ? setOriginal(!original) : onOpenOriginal()}>
        {original ? "Hide original" : "View original"}
      </button>
      {status && <p role="status">{status}</p>}
    </section>
    {original && <SavedDocumentPreview item={details || item} title={title} profileLabel={profileLabel} onDeleted={onDeleted} />}
    <div className="fk-bill-detail-footer">
      {paidDate && <p>This bill is marked as paid.</p>}
      <div className="fk-bill-actions">
        <button type="button" onClick={() => navigate("/events", { state: { createEvent: true, [RETURN_BACK]: true,
          billReminder: { title: `Pay ${title}`, startDate: due.length === 10 && due >= todayInIndia() ? due : todayInIndia() } } })}>
          Remind Later
        </button>
        <button type="button" onClick={onPay} disabled={Boolean(paidDate)}>Pay Now</button>
      </div>
    </div>
  </div>;
}

function formatBillAmount(value) {
  if (!value) return "";
  const text = String(value).trim();
  const match = /^(₹|rs\.?|inr)?\s*(\d[\d,]*(?:\.\d{1,2})?)(?:\s*\/-)?$/i.exec(text);
  if (!match) return text;
  const amount = Number(match[2].replaceAll(",", ""));
  if (!Number.isFinite(amount)) return text;
  return `${match[1] ? "₹" : ""}${new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(amount)}`;
}
