/*
 * Documents → Property: a property-wise screen (summary card + one card per property) for the family or one member,
 * and a property's Property Details: a compact card (type, owner, location) and its documents as thumbnail rows with
 * their saved date, Download / Share and the full-screen viewer, like the Education document lists.
 */
import { useRef, useState } from "react";
import { Building2, ChevronRight, FileText, House, Houses, LandPlot, MapPin, Store, UserRound } from "lucide-react";
import { formatEventDate } from "../eventDates.js";
import RecordListActions from "./RecordListActions.jsx";
import { PROPERTY_TYPES } from "./propertyRecords.mjs";
import useDocumentThumbnail from "./useDocumentThumbnail.js";
import "./EducationDocuments.css";
import "./IdentityTypeDocuments.css";
import "./InsuranceSummary.css";
import "./PropertyList.css";

const ICONS = { House, Apartment: Building2, "Plot & Land": LandPlot, Commercial: Store, "Other Property": Houses };
// Card accents taken from existing FamilyKit colours (Property, Bank Accounts, Vehicles, Health & Reports, brand purple).
const ACCENTS = { House: "#9E28C6", Apartment: "#273FB7", "Plot & Land": "#526F8B", Commercial: "#C62882", "Other Property": "#2D0B84" };
const TILE_NAMES = { House: "Houses", Apartment: "Apartments", "Plot & Land": "Plots & Land", Commercial: "Commercial", "Other Property": "Other" };
const TYPE_NAMES = { House: "House", Apartment: "Apartment", "Plot & Land": "Plot / Land", Commercial: "Commercial", "Other Property": "Property" };
const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;
const paperName = (item) => item.originalTitle || item.title || item.fileName || "Document";
// Tax receipts for different years read "Property Tax Receipt · 2025-26" in the property's document list.
const documentName = (item) => [paperName(item), item.period].filter(Boolean).join(" · ");
const fileType = (item) => [item.mime, item.contentType, item.fileName].some((value) =>
  /(?:application\/pdf\b|\.pdf$)/i.test(value || "")) ? "PDF" : "Image";
// "Registration Date: 12 Aug 2018" — only a date saved for that paper.
const dateLine = (item) => item.documentDate ? `${item.dateLabel}: ${formatEventDate(item.documentDate)}` : "";
const propertyLine = (row) => [row.title !== row.type && TYPE_NAMES[row.type], row.area].filter(Boolean).join(" · ") || TYPE_NAMES[row.type];

function PropertyDocument({ item, originalUrl, onOpen }) {
  const box = useRef(null);
  const preview = useDocumentThumbnail(item, originalUrl, box, true);
  const [broken, setBroken] = useState(false);
  const thumbnail = preview?.urls?.[0];
  const pages = preview?.count || item.pageCount;
  const name = documentName(item);
  return <article className="fk-edu-row fk-idt-row fk-prop-doc">
    <button type="button" className="fk-idt-open" aria-label={`Open ${name}`} onClick={onOpen} />
    <span ref={box} className="fk-edu-thumb">
      {thumbnail && !broken ? <img src={thumbnail} alt="" draggable="false" onError={() => setBroken(true)} /> : <FileText size={22} aria-hidden="true" />}
    </span>
    <span className="fk-edu-row-text fk-prop-doc-text">
      <strong>{name}</strong>
      {item.documentDate && <small className="fk-prop-doc-date">{item.dateLabel}: <span>{formatEventDate(item.documentDate)}</span></small>}
      <small className="fk-prop-doc-file">{[fileType(item), pages && plural(pages, "Page", "Pages")].filter(Boolean).join(" · ")}</small>
    </span>
    <ChevronRight size={20} aria-hidden="true" className="fk-edu-row-arrow" />
  </article>;
}

function PropertyDetail({ row, owner, accent, ...viewerActions }) {
  const [viewing, setViewing] = useState(null);
  const Icon = ICONS[row.type] || Houses;
  const facts = [[Icon, "Type", TYPE_NAMES[row.type]], [UserRound, "Owner", owner], [MapPin, "Location", row.address]]
    .filter(([, , value]) => value);
  const records = row.documents.map((item) => ({ id: item.documentId, item, name: documentName(item) }));
  return <section className="fk-vlist-detail fk-prop-detail" aria-label={row.title}
    style={{ "--fk-section-accent": accent, "--fk-vehicle-accent": ACCENTS[row.type] }}>
    <article className="fk-vlist-facts fk-prop-facts">
      <span className="fk-vlist-facts-image" aria-hidden="true"><Icon size={34} strokeWidth={1.5} /></span>
      <div><dl>{facts.map(([FactIcon, label, value]) =>
        <div key={label}><dt><FactIcon size={16} aria-hidden="true" />{label}</dt><dd>{value}</dd></div>)}</dl></div>
    </article>

    <div className="fk-vlist-docs-head">
      <h3>Property Documents</h3>
      <span>{plural(records.length, "Document", "Documents")}</span>
    </div>
    <div className="fk-edu-list">
      {row.documents.map((item) => <PropertyDocument key={item.documentId} item={item} originalUrl={viewerActions.originalUrl}
        onOpen={() => setViewing(item.documentId)} />)}
    </div>

    <RecordListActions rows={records} viewing={viewing} onCloseViewer={() => setViewing(null)}
      pickLabel={({ item }) => dateLine(item) || fileType(item)} {...viewerActions}
      viewer={{ titleOf: () => row.title, subtitle: documentName, labelOf: documentName }} />
  </section>;
}

/**
 * rows: propertyRows() output already filtered to the selected profile; profiles: strip profiles without All Family;
 * member: selected profile id, or null for All Family; itemId: the open property, if any.
 */
export default function PropertyList({ rows, profiles, accent, member, itemId, onOpen, ...viewerActions }) {
  const nameOf = (id) => { const profile = profiles.find((item) => item.id === id); return profile?.name || profile?.label || ""; };
  const ownerOf = (row) => row.owner || row.members.map(nameOf).filter(Boolean).join(" & ");

  if (itemId) {
    const row = rows.find(({ id }) => id === itemId);
    if (!row) return <p role="status">This property is unavailable for the selected profile.</p>;
    return <PropertyDetail key={row.id} row={row} owner={ownerOf(row)} accent={accent} {...viewerActions} />;
  }

  const types = PROPERTY_TYPES.filter((type) => rows.some((row) => row.type === type));
  const owners = new Set(rows.flatMap(({ members }) => members)).size;

  return <div className="fk-vlist-list" style={accent ? { "--fk-section-accent": accent } : undefined}>
    <section className="fk-vlist-overview" aria-labelledby="fk-plist-overview-title">
      <span className="fk-vlist-overview-icon" aria-hidden="true"><Houses size={30} /></span>
      <span className="fk-vlist-overview-text">
        <h3 id="fk-plist-overview-title">Property Summary</h3>
        <strong>{plural(rows.length, "Property", "Properties")}</strong>
        <small>{member ? rows.length ? `Owned by ${nameOf(member)}` : "No property added yet"
          : owners === 1 ? "1 Family Member owns property" : `${owners} Family Members own property`}</small>
      </span>
      {types.length > 0 && <ul className="fk-vlist-overview-tiles">
        {types.map((type) => {
          const Icon = ICONS[type];
          return <li key={type} style={{ "--fk-vehicle-accent": ACCENTS[type] }}>
            <span><Icon size={16} aria-hidden="true" />{TILE_NAMES[type]}</span>
            <strong>{rows.filter((row) => row.type === type).length}</strong>
          </li>;
        })}
      </ul>}
    </section>

    <h3 className="fk-vlist-list-title">Property List</h3>
    {!rows.length && <p role="status">No property documents added yet.</p>}
    {rows.map((row) => {
      const Icon = ICONS[row.type] || Houses;
      const owner = ownerOf(row);
      const count = row.documents.length;
      return <button key={row.id} type="button" className="fk-vlist-card" style={{ "--fk-vehicle-accent": ACCENTS[row.type] }}
        onClick={() => onOpen(row)} aria-label={[row.title, propertyLine(row), owner && `Owner: ${owner}`, row.location, plural(count, "document", "documents")].filter(Boolean).join(", ")}>
        <span className="fk-vlist-card-image" aria-hidden="true"><Icon size={30} strokeWidth={1.6} /></span>
        <span className="fk-vlist-card-text">
          <strong>{row.title}</strong>
          <span>{propertyLine(row)}</span>
          {owner && <small>Owner: {owner}</small>}
          {row.location && <small className="fk-vlist-card-location"><MapPin size={13} aria-hidden="true" />{row.location}</small>}
          <span className="fk-vlist-card-papers">
            <span className="fk-vlist-card-docs"><FileText size={13} aria-hidden="true" />{plural(count, "Document", "Documents")}</span>
          </span>
        </span>
        <ChevronRight size={18} aria-hidden="true" />
      </button>;
    })}
  </div>;
}
