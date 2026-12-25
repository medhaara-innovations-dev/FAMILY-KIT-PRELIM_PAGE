import { CalendarDays, Clock3, EllipsisVertical, Eye, FileText, Phone, ShieldCheck, Store, Tag } from "lucide-react";
import { formatEventDate } from "../eventDates.js";
import { normalizedBirthDate } from "./extractedFieldDisplay.mjs";
import { warrantyStatus } from "./householdWarrantyStatus.mjs";

export const isWarranty = (type) => /\bwarrant(?:y|ies)\b/i.test(type || "");

export const isInvoiceOrReceipt = (type) => /\b(?:invoice|receipt)\b/i.test(type || "");

function receiptCard(source, device = {}, documents = [source]) {
  return {
    id: `receipt:${device.assetId || 'standalone'}:${source.documentId}`,
    device: { memberId: source.memberId, ...device },
    source, receipt: source, documents,
  };
}

export function standaloneHouseholdCards(record) {
  const type = isInvoiceOrReceipt(record.extracted?.documentType) ? record.extracted.documentType : record.subcategory;
  if (!isInvoiceOrReceipt(type)) {
    return standaloneWarrantyCards(record);
  }
  const products = record.extracted?.products;
  const product = products?.length === 1 ? products[0] : undefined;
  return [receiptCard({
    ...record, documentType: type,
    invoice: record.extracted?.invoice, purchase: product,
  }, product)];
}

export function deviceWarrantyCards({ device, documents = [] }) {
  const receipt = documents.find(({ documentType }) => documentType === "Purchase Invoice");
  const cards = documents.flatMap((source) => (source.warranties || []).map((plan, index) => ({
    id: `${device.assetId}:${source.documentId}:${index}`, device, source, plan, receipt, documents,
  })));
  return cards.length || !receipt ? cards : [receiptCard(receipt, device, documents)];
}

export function standaloneWarrantyCards(record) {
  return (record.extracted?.products || []).flatMap((device, productIndex) =>
    (device.warranties || []).map((plan, index) => ({
      id: `${record.documentId}:${productIndex}:${index}`, device, source: {
        ...record, purchase: device,
      }, plan,
    })));
}

const dateLabel = (date) => /^\d{4}-\d{2}-\d{2}$/.test(date || "") && !Number.isNaN(Date.parse(date))
  ? formatEventDate(date) : null;

function purchaseDateLabel(value) {
  if (typeof value !== "string" || !value.trim()) return "";
  return dateLabel(normalizedBirthDate(value)) || value.trim();
}

export function receiptField(source, key, labelPattern) {
  const details = source.extracted?.details || [];
  return (details.find((field) => field.fieldKey === key)
    || details.find((field) => labelPattern.test(field.label || "")))?.value;
}

export function householdCardTitle({ device, source, plan, receipt }) {
  const summary = receipt?.purchase?.productSummary || source.purchase?.productSummary || device.productSummary;
  const savedInvoiceTitle = (receipt?.title || source.extracted?.title || source.title)?.split(" / ").at(-1);
  const legacySummary = (receipt || source).documentType === "Purchase Invoice" && device.productName &&
    savedInvoiceTitle && savedInvoiceTitle.length <= 68 && / invoice$/i.test(savedInvoiceTitle) &&
    !/purchase invoice$/i.test(savedInvoiceTitle) ? savedInvoiceTitle.replace(/ invoice$/i, "") : null;
  return summary || legacySummary || device.productName || [device.brand, device.modelNumber].filter(Boolean).join(" ")
    || (!plan && source.documentType) || source.extracted?.title || source.title || "Warranty";
}

export function WarrantyCard({ card, onOpen, onView }) {
  const { device, source, plan, receipt } = card;
  const title = householdCardTitle(card);
  const status = plan && warrantyStatus(plan);
  const store = receipt?.invoice?.sellerName || source.purchase?.dealerName || (!plan && receiptField(source, "supplierName", /supplier|seller|service cent/i));
  const location = receipt?.invoice?.sellerCity || (!receipt?.invoice?.sellerName && source.purchase?.dealerAddress)
    || (!plan && receiptField(source, "supplierAddress", /supplier.*address/i));
  const purchase = purchaseDateLabel(source.purchase?.purchaseDate) ||
    purchaseDateLabel(source.invoice?.purchaseDate) || purchaseDateLabel(receipt?.invoice?.purchaseDate);
  const expiry = dateLabel(plan?.expiryDate);
  const price = source.purchase?.purchasePrice || receipt?.purchase?.purchasePrice || receipt?.purchase?.finalPayable;
  const phone = plan?.serviceContact?.match(/^\s*\+?[\d\s().-]+\s*$/)?.[0].replace(/[^+\d]/g, "");
  const receiptDate = receiptField(source, "receiptDate", /^(?:(?:receipt|issue) )?date$/i);
  const facts = plan
    ? [[CalendarDays, "Purchase On", purchase], [Tag, "Price", price ?? "?"], [ShieldCheck, "Warranty", plan.duration ?? "?"]]
    : [[CalendarDays, "Date", purchase || purchaseDateLabel(receiptDate)],
       [FileText, "Number", source.invoice?.invoiceNumber || receiptField(source, "receiptNumber", /receipt.*(?:number|no\b)/i)],
       [Tag, "Total", source.invoice?.invoiceTotal || source.purchase?.finalPayable || source.purchase?.lineTotal
         || receiptField(source, "totalAmount", /total.*(?:amount|payable)|amount paid/i)]];
  const visibleFacts = facts.filter(([, , value]) => value);
  const Icon = plan ? ShieldCheck : FileText;
  const kind = plan ? device.category || plan.type : source.documentType;
  return <article className="fk-warranty-card">
    <div className="fk-warranty-card-heading">
      <span className="fk-warranty-card-icon" aria-hidden="true"><Icon size={22} /></span>
      <div className="fk-warranty-card-summary">
        <div className="fk-warranty-card-title">
          <h3 title={title}>{title}</h3>
          {status && status !== "Not Available" && <span className="fk-warranty-card-status" data-status={status}>
            <ShieldCheck size={12} aria-hidden="true" /> {status}
          </span>}
        </div>
        {kind && kind !== title && <span className="fk-warranty-card-kind">{kind}</span>}
        {((store && store !== title) || location) && <p><Store size={13} aria-hidden="true" />
          {[store !== title && store, location].filter(Boolean).join(" ")}</p>}
        {expiry && <p><Clock3 size={13} aria-hidden="true" /> {status === "Expired" ? "Expired on" : "Expires on"} {expiry}</p>}
      </div>
    </div>
    {visibleFacts.length > 0 && <dl className="fk-warranty-card-facts">
      {visibleFacts.map(([Icon, label, value]) =>
        <div key={label}><Icon size={17} aria-hidden="true" /><div><dt>{label}</dt><dd>{value}</dd></div></div>)}
    </dl>}
    <div className="fk-warranty-card-actions">
      {phone && <a href={`tel:${phone}`}><Phone size={15} aria-hidden="true" /> Call Service</a>}
      <button type="button" className="fk-warranty-card-receipt" onClick={onView}>
        {receipt ? "View Receipt" : "View Warranty"} <Eye size={15} aria-hidden="true" />
      </button>
      {onOpen && <button type="button" className="fk-warranty-card-more" aria-label={`More actions for ${title}`} onClick={onOpen}>
        <EllipsisVertical size={22} aria-hidden="true" />
      </button>}
    </div>
  </article>;
}
