import { useEffect, useId, useState } from "react";
import { CalendarDays, ChevronDown, CreditCard, Eye, EyeOff, FileText, Phone, ShieldCheck } from "lucide-react";
import { scannerRequest } from "../api/documentScannerApi.js";
import { dayNumber, premiumDueDay, singlePremiumPolicy } from "./insurancePremiumSchedule.mjs";
import ScannedDocumentCard from "./ScannedDocumentCard.jsx";
import "./InsurancePolicyCard.css";

const portals = [
  [/^(?:lic(?: of india)?|life insurance corporation of india)$/i,
    "https://www.licindia.in/", "https://www.licindia.in/en/web/guest/premium-payment"],
  [/^star health(?: and allied insurance(?: company)?(?: (?:limited|ltd))?| insurance)?$/i,
    "https://www.starhealth.in/", "https://www.starhealth.in/customerportal/instant-renewal/"],
  [/^care health insurance(?: (?:limited|ltd))?$/i,
    "https://www.careinsurance.com/", "https://selfcare.careinsurance.com/"],
];
const calendar = new Intl.DateTimeFormat("en-GB", {
  day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
});
const localDay = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
});
const dateLabel = (value) => {
  const day = dayNumber(value);
  return Number.isFinite(day) ? calendar.format(day * 86400000) : value;
};

function todayNumber() {
  const parts = Object.fromEntries(localDay.formatToParts().map(({ type, value }) => [type, value]));
  return Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day)) / 86400000;
}

function policyTypeLabel(policy, documentType) {
  const coverage = policy.coverageType?.trim();
  const plan = policy.planName?.trim();
  if (/\bterm (?:life|insurance|plan)\b/i.test([coverage, documentType, plan].filter(Boolean).join(" "))) {
    return "Term Insurance";
  }
  if (coverage && /\binsurance\b/i.test(coverage) && coverage.toLowerCase() !== plan?.toLowerCase()) return coverage;
  return documentType?.replace(/\s+policy$/i, "") || "Insurance";
}


export default function InsurancePolicyCard({ item, profileName, onViewRecords, onViewDetails }) {
  const [ownedDetail, setDetail] = useState(null);
  const detail = item.sharedSource ? item.sharedDetails?.extracted : ownedDetail;
  const [fallback, setFallback] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [today, setToday] = useState(todayNumber);
  const panelId = useId();

  useEffect(() => {
    if (item.sharedSource) return;
    const controller = new AbortController();
    scannerRequest(`/${encodeURIComponent(item.documentId)}`, { signal: controller.signal })
      .then((record) => {
        if (!controller.signal.aborted) {
          setDetail(record.extracted);
          setFallback(!record.extracted?.policy);
        }
      }).catch(() => { if (!controller.signal.aborted) setFallback(true); });
    return () => controller.abort();
  }, [item.documentId, item.revision]);

  useEffect(() => {
    const update = () => setToday(todayNumber());
    const timer = window.setInterval(update, 60000);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);

  if (fallback) return <ScannedDocumentCard item={item} profileName={profileName} inlineDetails onViewRecords={onViewRecords} />;

  const policy = detail?.policy || {};
  const documentType = detail?.documentType || item.subcategory;
  const singlePremium = singlePremiumPolicy(policy);
  const dueDay = premiumDueDay(policy, documentType, detail?.policyCaptions?.renewalDate, today);
  const due = Number.isFinite(dueDay) ? calendar.format(dueDay * 86400000) : null;
  const calculatedDue = due && dueDay !== dayNumber(policy.nextPremiumDueDate);
  const daysUntilDue = dueDay - today;
  const portal = portals.find(([name]) => name.test(policy.insurer?.trim().replace(/\.$/, "") || ""));
  const canPay = Boolean(!item.sharedSource && !singlePremium && portal && daysUntilDue >= 0 && daysUntilDue <= 30);
  const advisor = policyPhone(detail?.advisorContact?.mobile);
  const covered = Array.isArray(detail?.coveredMembers) ? detail.coveredMembers.filter(Boolean) : [];
  const insured = covered[0] || policy.policyholder || profileName;
  const start = dayNumber(policy.startDate);
  const end = dayNumber(policy.expiryDate);
  const status = Number.isFinite(end) && end < today ? "Expired"
    : Number.isFinite(start) && start > today ? "Upcoming"
      : Number.isFinite(start) && Number.isFinite(end) ? "Active" : null;
  const paymentHint = singlePremium ? "Single-premium policy."
    : !due ? "No premium due date is available."
    : !portal ? "An official payment link is unavailable for this insurer."
      : daysUntilDue < 0 ? "The recorded due date has passed."
        : daysUntilDue > 30 ? "Payment opens 30 days before the due date." : "Payment is unavailable.";

  return <article className="fk-insurance-policy">
    <header className="fk-insurance-policy-head">
      <span className="fk-insurance-policy-icon"><ShieldCheck size={20} aria-hidden="true" /></span>
      <div><h3>{policy.insurer || item.title || item.fileName}</h3>
        <p>{policyTypeLabel(policy, documentType)}</p></div>
      {status && <span className="fk-insurance-status" data-status={status}>{status}</span>}
    </header>
    <dl className="fk-insurance-policy-summary">
      {insured && <div><dt>Insured Member</dt><dd>{insured}</dd></div>}
      {policy.policyNumber && <div><dt>Policy Number</dt><dd className="fk-insurance-policy-number">
        <span>{revealed ? policy.policyNumber : `••••${policy.policyNumber.length > 4 ? policy.policyNumber.slice(-4) : ""}`}</span>
        <button type="button" aria-label={revealed ? "Hide policy number" : "Show policy number"}
          onClick={() => setRevealed(!revealed)}>{revealed ? <EyeOff size={16} /> : <Eye size={16} />}</button>
      </dd></div>}
      {policy.sumInsured && <div><dt>{detail.policyCaptions?.sumInsured || "Sum Insured"}</dt><dd>{policy.sumInsured}</dd></div>}
      {policy.premium && <div><dt>Premium</dt><dd>{policy.premium} {policy.paymentFrequency && <small>{policy.paymentFrequency}</small>}</dd></div>}
    </dl>
    <div className="fk-insurance-policy-due"><CalendarDays size={16} aria-hidden="true" />
      <span title="Confirm payment status with your insurer.">{calculatedDue ? "Next Scheduled Premium Due" : "Next Premium Due"}</span><strong>{due || (
        singlePremium ? "No recurring premium" : status === "Expired" ? "Policy expired" : detail ? "Not available" : "—")}</strong></div>
    <div id={panelId} className="fk-insurance-policy-expand" data-expanded={expanded} inert={!expanded}>
      <div><section className="fk-insurance-policy-details" aria-label="Policy details">
        <h4>Policy Details</h4>
        {policy.planName && <dl className="fk-insurance-policy-dates">
          <div><dt>Policy Name</dt><dd>{policy.planName}</dd></div>
        </dl>}
        {(policy.startDate || policy.expiryDate || policy.policyTerm) && <dl className="fk-insurance-policy-dates">
          {policy.startDate && <div><dt>Start Date</dt><dd>{dateLabel(policy.startDate)}</dd></div>}
          {policy.expiryDate && <div><dt>End Date</dt><dd>{dateLabel(policy.expiryDate)}</dd></div>}
          {policy.policyTerm && <div><dt>Policy Term</dt><dd>{policy.policyTerm}</dd></div>}
        </dl>}
        {covered.length > 0 && <><h4>Covered Members ({covered.length})</h4>
          <ul>{covered.map((name) => <li key={name}>{name}</li>)}</ul></>}
        {portal && <a href={portal[1]} target="_blank" rel="noopener noreferrer">Visit Insurer Website</a>}
        <button type="button" onClick={onViewRecords}><FileText size={15} aria-hidden="true" /> View Policy Document</button>
        <button type="button" onClick={onViewDetails}>View Extracted Details</button>
      </section></div>
    </div>
    <div className="fk-insurance-policy-actions">
      {advisor ? <a href={`tel:${advisor}`}><Phone size={14} aria-hidden="true" /> Call Advisor</a>
        : <button type="button" disabled><Phone size={14} aria-hidden="true" /> Call Advisor</button>}
      {canPay ? <a className="fk-insurance-pay" href={portal[2]} target="_blank" rel="noopener noreferrer">
        <CreditCard size={15} aria-hidden="true" /> Pay Premium</a>
        : <button className="fk-insurance-pay" type="button" disabled title={paymentHint}>
          <CreditCard size={15} aria-hidden="true" /> Pay Premium</button>}
    </div>
    <button type="button" className="fk-insurance-policy-toggle" aria-controls={panelId} aria-expanded={expanded}
      onClick={() => setExpanded(!expanded)}>{expanded ? "Show Less" : "Show More"} <ChevronDown size={16} aria-hidden="true" /></button>
    {!detail && <span className="fk-insurance-loading" role="status">Loading policy details…</span>}
  </article>;
}

function policyPhone(value) {
  const normalized = String(value || "").replace(/[\s().-]/g, "");
  return /^\+?\d{7,15}$/.test(normalized) ? normalized : null;
}
