/*
 * Documents → Property: a property-wise screen (summary card + one card per property) for the family or one member,
 * and a property's Property Details: the same Property Summary card, then its documents as thumbnail rows with their
 * saved date, Download / Share and the full-screen viewer, like the Education document lists.
 */
import { useRef, useState } from "react";
import { Building2, ChevronRight, FileText, House, Houses, LandPlot, MapPin, Store } from "lucide-react";
import { formatEventDate } from "../eventDates.js";
import RecordListActions from "./RecordListActions.jsx";
import { PROPERTY_GROUPS } from "./propertyRecords.mjs";
import useDocumentThumbnail from "./useDocumentThumbnail.js";
import "./EducationDocuments.css";
import "./IdentityTypeDocuments.css";
import "./InsuranceSummary.css";
import "./PropertyList.css";
import { useReopenDocument } from "./documentReturn.js";

const ICONS = { House, Apartment: Building2, "Plot & Land": LandPlot, Commercial: Store, "Other Property": Houses };
// Card accents taken from existing FamilyKit colours (Property, Bank Accounts, Vehicles, Health & Reports, brand purple).
const ACCENTS = { House: "#9E28C6", Apartment: "#273FB7", "Plot & Land": "#526F8B", Commercial: "#C62882", "Other Property": "#2D0B84" };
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

/**
 * The Property Summary card, like the Insurance and Medical Records summaries: the number of properties for the selected
 * family filter and a tile per group that has properties (Residential, Commercial, Agricultural Land, Open Plots / Land).
 */
function PropertySummary({ rows, title, subtitle }) {
  const groups = PROPERTY_GROUPS.map(([id, label]) => [label, rows.filter(({ group }) => group === id).length]).filter(([, count]) => count);
  return <section className="fk-ins-overview fk-prop-summary" aria-labelledby="fk-plist-overview-title">
    <header className="fk-ins-overview-head">
      <span><h3 id="fk-plist-overview-title">{title}</h3><small>{subtitle}</small></span>
      <b>{plural(rows.length, "Property", "Properties")}</b>
    </header>
    {groups.length > 0 && <div className="fk-ins-tiles">
      {groups.map(([label, count]) => <div key={label} className="fk-ins-tile">
        <small>{label}</small><strong>{plural(count, "Property", "Properties")}</strong>
      </div>)}
    </div>}
  </section>;
}

function PropertyDetail({ row, summary, accent, ...viewerActions }) {
  const [viewing, setViewing] = useState(null);
  const records = row.documents.map((item) => ({ id: item.documentId, item, name: documentName(item) }));
  // Back from View Profile reopens the document that was open.
  useReopenDocument(row.documents.map(({ documentId }) => documentId), setViewing);
  return <section className="fk-vlist-detail fk-prop-detail" aria-label={row.title}
    style={{ "--fk-section-accent": accent, "--fk-vehicle-accent": ACCENTS[row.type] }}>
    {summary}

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
      viewer={{ titleOf: () => row.title, subtitle: documentName, labelOf: documentName, replaceNameOf: documentName }} />
  </section>;
}

/**
 * rows: propertyRows() output already filtered to the selected profile (every property while one is open, to find it);
 * summaryRows: the properties the summary counts (the selected family filter's); profiles: strip profiles without All Family;
 * member: selected profile id, or null for All Family; itemId: the open property, if any.
 */
export default function PropertyList({ rows, summaryRows = rows, profiles, accent, member, itemId, onOpen, ...viewerActions }) {
  const nameOf = (id) => { const profile = profiles.find((item) => item.id === id); return profile?.name || profile?.label || ""; };
  const ownerOf = (row) => row.owner || row.members.map(nameOf).filter(Boolean).join(" & ");

  const owners = new Set(summaryRows.flatMap(({ members }) => members)).size;
  const summary = <PropertySummary rows={summaryRows} title={member ? "Properties Summary" : "Family Properties Summary"}
    subtitle={member ? summaryRows.length ? `Owned by ${nameOf(member)}` : "No property added yet"
      : owners === 1 ? "1 Family Member owns properties" : `${owners} Family Members own properties`} />;

  if (itemId) {
    const row = rows.find(({ id }) => id === itemId);
    if (!row) return <p role="status">This property is unavailable for the selected profile.</p>;
    return <PropertyDetail key={row.id} row={row} summary={summary} accent={accent} {...viewerActions} />;
  }

  return <div className="fk-vlist-list" style={accent ? { "--fk-section-accent": accent } : undefined}>
    {summary}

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
