/*
 * Documents → Property: a property-wise screen (summary card + one card per property) for the family or one member,
 * and a property's own details card and document list that opens the full-screen viewer.
 */
import { Building2, CalendarDays, ChevronRight, FileText, House, Houses, IdCard, LandPlot, MapPin, Ruler, Store, UserRound } from "lucide-react";
import { formatEventDate } from "../eventDates.js";
import AssetDetail from "./AssetDetail.jsx";
import { normalizedBirthDate } from "./extractedFieldDisplay.mjs";
import { maskedId, PROPERTY_TYPES } from "./propertyRecords.mjs";
import "./InsuranceSummary.css";

const ICONS = { House, Apartment: Building2, "Plot & Land": LandPlot, Commercial: Store, "Other Property": Houses };
// Card accents taken from existing FamilyKit colours (Property, Bank Accounts, Vehicles, Health & Reports, brand purple).
const ACCENTS = { House: "#9E28C6", Apartment: "#273FB7", "Plot & Land": "#526F8B", Commercial: "#C62882", "Other Property": "#2D0B84" };
const TILE_NAMES = { House: "Houses", Apartment: "Apartments", "Plot & Land": "Plots & Land", Commercial: "Commercial", "Other Property": "Other" };
const TYPE_NAMES = { House: "House", Apartment: "Apartment", "Plot & Land": "Plot / Land", Commercial: "Commercial", "Other Property": "Property" };
const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;
const paperName = (item) => item.originalTitle || item.title || item.fileName || "Document";
// Tax receipts for different years read "Property Tax Receipt · 2025-26" in the property's document list.
const documentName = (item) => [paperName(item), item.period].filter(Boolean).join(" · ");
const paperNames = (documents) => [...documents.reduce((names, item) => names.set(paperName(item), (names.get(paperName(item)) || 0) + 1),
  new Map())].map(([name, count]) => count > 1 ? `${name} (${count})` : name);
const propertyLine = (row) => [row.title !== row.type && TYPE_NAMES[row.type], row.area].filter(Boolean).join(" · ") || TYPE_NAMES[row.type];

function PropertyDetail({ row, owner, ...props }) {
  const date = normalizedBirthDate(row.registrationDate || "");
  const facts = [
    [ICONS[row.type] || Houses, "Type", TYPE_NAMES[row.type]],
    [IdCard, row.idLabel, row.propertyId && maskedId(row.propertyId), row.propertyId],
    [UserRound, "Owner", owner],
    [Ruler, "Area", row.area],
    [MapPin, "Address", row.address],
    [CalendarDays, "Reg. Date", date.length === 10 ? formatEventDate(date) : row.registrationDate],
  ];
  return <AssetDetail title={row.title} Icon={ICONS[row.type] || Houses} facts={facts} heading="Property Documents"
    documents={row.documents} documentName={documentName} viewerSubtitle={documentName} {...props} />;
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
        onClick={() => onOpen(row)} aria-label={`${row.title}, ${propertyLine(row)}, ${plural(count, "document", "documents")}`}>
        <span className="fk-vlist-card-image" aria-hidden="true"><Icon size={30} strokeWidth={1.6} /></span>
        <span className="fk-vlist-card-text">
          <strong>{row.title}</strong>
          <span>{propertyLine(row)}</span>
          {owner && <small>Owner: {owner}</small>}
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
