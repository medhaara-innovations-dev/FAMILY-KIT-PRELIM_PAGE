/*
 * Documents → Invoice & Warranties: a product-wise screen for the family or one member — the Invoices & Warranties
 * Summary (invoice and warranty document totals), the collapsible Product Categories section and the Products List —
 * a category's own product list, and a product's document list that opens the full-screen viewer.
 */
import { useState } from "react";
import { ChevronDown, ChevronRight, FileText, Laptop, Package, PlugZap, ReceiptText, ShieldCheck, Sofa, WashingMachine } from "lucide-react";
import { formatEventDate } from "../eventDates.js";
import AssetDetail from "./AssetDetail.jsx";
import { paperKind, PRODUCT_CATEGORIES } from "./productRecords.mjs";
import "./InsuranceSummary.css";
import "./ProductList.css";

// Accents taken from existing FamilyKit colours (Insurance, Bills & Renewals, Legal, Vehicles).
const ACCENTS = { "Under Warranty": "#13A699", "Expiring Soon": "#B89C10", Expired: "#C62828", "No Warranty Info": "#526F8B" };
// Category icons and accents (existing FamilyKit colours: brand purple, Insurance, Shopping, Education, Health & Reports).
const CATEGORY_ICONS = { appliances: WashingMachine, electronics: Laptop, furniture: Sofa, electrical: PlugZap, others: Package };
const CATEGORY_ACCENTS = { appliances: "#2D0B84", electronics: "#13A699", furniture: "#C66728", electrical: "#283DC6", others: "#C62882" };
const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;
const day = (value) => value ? formatEventDate(value) : "";
const documentName = (item) => item.originalTitle || item.title || item.fileName || "Document";
const paperNames = (documents) => [...documents.reduce((names, item) => names.set(documentName(item), (names.get(documentName(item)) || 0) + 1),
  new Map())].map(([name, count]) => count > 1 ? `${name} (${count})` : name);
const productLine = (row) => [row.brand && !row.title.toLowerCase().includes(row.brand.toLowerCase()) && row.brand, row.model]
  .filter(Boolean).join(" · ");
export const warrantyLine = (row) => ({
  "Under Warranty": `Under warranty till ${day(row.expiry)}`, "Expiring Soon": `Warranty ends ${day(row.expiry)}`,
  Expired: `Warranty ended ${day(row.expiry)}`, "No Warranty Info": "No warranty date",
})[row.state];

/**
 * Invoice and warranty documents across rows, each uploaded document counted once (an invoice listing two products, or
 * a shared copy of the same paper, is one document).
 */
function paperCounts(rows) {
  const ids = { invoice: new Set(), warranty: new Set() };
  for (const item of rows.flatMap(({ documents }) => documents)) {
    const kind = paperKind(documentName(item));
    if (kind) ids[kind].add(item.sharedSource?.documentId ?? item.documentId);
  }
  return { invoices: ids.invoice.size, warranties: ids.warranty.size };
}

// One product: its name in the page header, then its documents and Download / Share (no details card).
function ProductDetail({ row, ...props }) {
  return <AssetDetail title={row.title} Icon={Package} facts={null} heading="Product Documents" thumbnailCards
    documents={row.documents} documentName={documentName} viewerSubtitle={documentName} {...props} />;
}

function ProductCards({ rows, onOpen }) {
  return rows.map((row) => {
    const count = row.documents.length;
    const line = productLine(row);
    return <button key={row.id} type="button" className="fk-vlist-card" style={{ "--fk-vehicle-accent": ACCENTS[row.state] }}
      onClick={() => onOpen(row)} aria-label={`${row.title}, ${warrantyLine(row)}, ${plural(count, "document", "documents")}`}>
      <span className="fk-vlist-card-image" aria-hidden="true"><Package size={30} strokeWidth={1.6} /></span>
      <span className="fk-vlist-card-text">
        <strong>{row.title}</strong>
        {line && <span>{line}</span>}
        <small>{warrantyLine(row)}</small>
        <span className="fk-vlist-card-papers">
          <span className="fk-vlist-card-docs"><FileText size={13} aria-hidden="true" />{plural(count, "Document", "Documents")}</span>
          <ul>{paperNames(row.documents).map((name) => <li key={name}>{name}</li>)}</ul>
        </span>
      </span>
      <ChevronRight size={18} aria-hidden="true" />
    </button>;
  });
}

// Product Categories: collapsed until the heading is tapped; one card per category that has products.
function ProductCategories({ rows, onCategory }) {
  const [open, setOpen] = useState(false);
  const categories = PRODUCT_CATEGORIES.map((category) => {
    const list = rows.filter((row) => row.category === category.id);
    return { ...category, items: list.length, ...paperCounts(list) };
  }).filter(({ items }) => items);
  if (!categories.length) return null;
  return <section className="fk-iw-categories" aria-labelledby="fk-iw-categories-title">
    <button type="button" className="fk-iw-categories-toggle" aria-expanded={open} aria-controls="fk-iw-categories-list"
      onClick={() => setOpen((value) => !value)}>
      <h3 id="fk-iw-categories-title">Product Categories</h3>
      <ChevronDown size={20} aria-hidden="true" />
    </button>
    <div id="fk-iw-categories-list" className="fk-iw-categories-body" data-open={open} inert={!open}>
      <div className="fk-iw-categories-list">
        {categories.map(({ id, label, items, invoices, warranties }) => {
          const Icon = CATEGORY_ICONS[id] || Package;
          return <button key={id} type="button" className="fk-iw-category" style={{ "--fk-iw-accent": CATEGORY_ACCENTS[id] }}
            onClick={() => onCategory(id)}
            aria-label={`${label}: ${plural(items, "item", "items")}, ${plural(invoices, "invoice", "invoices")}, ${plural(warranties, "warranty", "warranties")}`}>
            <span className="fk-iw-category-icon" aria-hidden="true"><Icon size={22} /></span>
            <span className="fk-iw-category-name"><strong>{label}</strong><small>{plural(items, "Item", "Items")}</small></span>
            <span className="fk-iw-category-papers" aria-hidden="true">
              <span><ReceiptText size={14} />{plural(invoices, "Invoice", "Invoices")}</span>
              <span><ShieldCheck size={14} />{plural(warranties, "Warranty", "Warranties")}</span>
            </span>
            <ChevronRight size={18} aria-hidden="true" />
          </button>;
        })}
      </div>
    </div>
  </section>;
}

/**
 * rows: productRows() output already filtered to the selected profile; profiles: strip profiles without All Family;
 * member: selected profile id, or null for All Family; itemId: the open product, if any; category: the open product
 * category's id, if any; onCategory(id) opens a category's products.
 */
export default function ProductList({ rows, profiles, accent, member, itemId, category, onOpen, onCategory, ...viewerActions }) {
  const nameOf = (id) => { const profile = profiles.find((item) => item.id === id); return profile?.name || profile?.label || ""; };

  if (itemId) {
    const row = rows.find(({ id }) => id === itemId);
    if (!row) return <p role="status">This product is unavailable for the selected profile.</p>;
    return <ProductDetail key={row.id} row={row} accent={accent} {...viewerActions} />;
  }

  const style = accent ? { "--fk-section-accent": accent } : undefined;
  if (category) {
    const label = PRODUCT_CATEGORIES.find(({ id }) => id === category)?.label || "Products";
    const shown = rows.filter((row) => row.category === category);
    return <div className="fk-vlist-list" style={style}>
      <div className="fk-vlist-docs-head"><h3>{label}</h3><span>{plural(shown.length, "Item", "Items")}</span></div>
      {!shown.length && <p role="status">No {label.toLowerCase()} for the selected profile.</p>}
      <ProductCards rows={shown} onOpen={onOpen} />
    </div>;
  }

  const { invoices, warranties } = paperCounts(rows);
  return <div className="fk-vlist-list" style={style}>
    <section className="fk-ins-overview fk-iw-summary" aria-labelledby="fk-iw-summary-title">
      <header className="fk-ins-overview-head">
        <span><h3 id="fk-iw-summary-title">Invoices &amp; Warranties Summary</h3>
          <small>{member && !rows.length ? `No products for ${nameOf(member)} yet` : "Product purchase and warranty documents"}</small></span>
        <b>{plural(rows.length, "Item", "Items")}</b>
      </header>
      <div className="fk-iw-totals">
        <div className="fk-iw-total">
          <ReceiptText size={30} strokeWidth={1.7} aria-hidden="true" />
          <span><small>Invoices</small><strong>{invoices}</strong><em>Total Invoices</em></span>
        </div>
        <div className="fk-iw-total">
          <ShieldCheck size={30} strokeWidth={1.7} aria-hidden="true" />
          <span><small>Warranties</small><strong>{warranties}</strong><em>Total Warranties</em></span>
        </div>
      </div>
    </section>

    <ProductCategories rows={rows} onCategory={onCategory} />

    <h3 className="fk-vlist-list-title">Products List</h3>
    {!rows.length && <p role="status">No invoices or warranties added yet.</p>}
    <ProductCards rows={rows} onOpen={onOpen} />
  </div>;
}
