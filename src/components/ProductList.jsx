/*
 * Documents → Invoice & Warranties: a product-wise screen (summary card + one card per product) for the family or one
 * member, and a product's own details card and document list that opens the full-screen viewer.
 */
import { Barcode, CalendarDays, ChevronRight, FileText, Hash, IndianRupee, Package, ShieldAlert, ShieldCheck, ShieldQuestion, ShieldX,
  Store, Tag, UserRound } from "lucide-react";
import { formatEventDate } from "../eventDates.js";
import AssetDetail from "./AssetDetail.jsx";
import { maskedId } from "./propertyRecords.mjs";
import { WARRANTY_STATES } from "./productRecords.mjs";
import "./InsuranceSummary.css";

const ICONS = { "Under Warranty": ShieldCheck, "Expiring Soon": ShieldAlert, Expired: ShieldX, "No Warranty Info": ShieldQuestion };
// Accents taken from existing FamilyKit colours (Insurance, Bills & Renewals, Legal, Vehicles).
const ACCENTS = { "Under Warranty": "#13A699", "Expiring Soon": "#B89C10", Expired: "#C62828", "No Warranty Info": "#526F8B" };
const TILE_NAMES = { "Under Warranty": "Under Warranty", "Expiring Soon": "Expiring Soon", Expired: "Expired", "No Warranty Info": "No Info" };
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

function ProductDetail({ row, ...props }) {
  const facts = [
    [Tag, "Brand", row.brand],
    [Hash, "Model No.", row.model],
    [Barcode, "Serial No.", row.serial && maskedId(row.serial), row.serial],
    [CalendarDays, "Purchased", day(row.purchaseDate)],
    [Store, "Seller", row.seller],
    [IndianRupee, "Price", row.price],
    [ICONS[row.state], "Warranty", ({ "Under Warranty": `Active till ${day(row.expiry)}`, "Expiring Soon": `Ends ${day(row.expiry)}`,
      Expired: `Ended ${day(row.expiry)}`, "No Warranty Info": "" })[row.state]],
    [FileText, "Plans", row.warranty.map((plan) => plan.replace(/\s*Warranty\b/i, "")).join(", ")],
    [UserRound, "Buyer", row.buyer],
  ];
  return <AssetDetail title={row.title} Icon={Package} facts={facts} heading="Product Documents"
    documents={row.documents} documentName={documentName} viewerSubtitle={documentName} {...props} />;
}

/**
 * rows: productRows() output already filtered to the selected profile; profiles: strip profiles without All Family;
 * member: selected profile id, or null for All Family; itemId: the open product, if any.
 */
export default function ProductList({ rows, profiles, accent, member, itemId, onOpen, ...viewerActions }) {
  const nameOf = (id) => { const profile = profiles.find((item) => item.id === id); return profile?.name || profile?.label || ""; };

  if (itemId) {
    const row = rows.find(({ id }) => id === itemId);
    if (!row) return <p role="status">This product is unavailable for the selected profile.</p>;
    return <ProductDetail key={row.id} row={row} accent={accent} {...viewerActions} />;
  }

  const states = WARRANTY_STATES.filter((state) => rows.some((row) => row.state === state));
  const covered = rows.filter(({ state }) => state === "Under Warranty" || state === "Expiring Soon").length;

  return <div className="fk-vlist-list" style={accent ? { "--fk-section-accent": accent } : undefined}>
    <section className="fk-vlist-overview" aria-labelledby="fk-prodlist-overview-title">
      <span className="fk-vlist-overview-icon" aria-hidden="true"><Package size={30} /></span>
      <span className="fk-vlist-overview-text">
        <h3 id="fk-prodlist-overview-title">Products Summary</h3>
        <strong>{plural(rows.length, "Product", "Products")}</strong>
        <small>{member && !rows.length ? `No products for ${nameOf(member)} yet`
          : covered === 1 ? "1 Product under warranty" : `${covered} Products under warranty`}</small>
      </span>
      {states.length > 0 && <ul className="fk-vlist-overview-tiles">
        {states.map((state) => {
          const Icon = ICONS[state];
          return <li key={state} style={{ "--fk-vehicle-accent": ACCENTS[state] }}>
            <span><Icon size={16} aria-hidden="true" />{TILE_NAMES[state]}</span>
            <strong>{rows.filter((row) => row.state === state).length}</strong>
          </li>;
        })}
      </ul>}
    </section>

    <h3 className="fk-vlist-list-title">Products List</h3>
    {!rows.length && <p role="status">No invoices or warranties added yet.</p>}
    {rows.map((row) => {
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
    })}
  </div>;
}
