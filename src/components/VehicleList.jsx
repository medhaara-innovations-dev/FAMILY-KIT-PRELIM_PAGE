/*
 * Documents → Vehicle & Travel → Vehicle: a vehicle-wise screen (summary card + one card per vehicle) for the family or
 * one member, and a vehicle's own document list that opens the full-screen viewer.
 */
import { Bike, Bus, CarFront, CarTaxiFront, ChevronRight, FileText, IdCard, Tractor, Truck } from "lucide-react";
import VehicleDetail from "./VehicleDetail.jsx";
import { maskedPlate, VEHICLE_CATEGORIES, vehicleCategory } from "./vehicleRecords.mjs";
import "./InsuranceSummary.css";

const ICONS = { Bike, Car: CarFront, "Auto Rickshaw": CarTaxiFront, "Commercial Vehicle": Truck, "Other Vehicle": CarFront,
  "Driving Licence": IdCard };
const SUBTYPE_ICONS = { Tractor, Bus };
// Card accents taken from existing FamilyKit colours (brand purple, Vehicles, Bills, Health & Reports, Shopping, Bank Accounts).
const ACCENTS = { Bike: "#526F8B", Car: "#2D0B84", "Auto Rickshaw": "#13A699", "Commercial Vehicle": "#C62882",
  "Other Vehicle": "#C66728", "Driving Licence": "#273FB7" };
const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;
const iconOf = (row) => SUBTYPE_ICONS[row.subtype] || ICONS[row.type] || CarFront;
// "Truck", "Bike", "Auto Rickshaw"… — a commercial vehicle reads as its subtype when one is known.
const typeName = (row) => row.type === "Driving Licence" ? "Licence" : row.subtype || vehicleCategory(row.type)?.one || "Vehicle";
const isVehicle = ({ type }) => type !== "Driving Licence";
const documentName = (item) => item.originalTitle || item.title || item.fileName || "Document";
// One bullet per paper; a paper uploaded more than once (e.g. two years' insurance) reads "Vehicle Insurance (2)".
const paperNames = (documents) => [...documents.reduce((names, item) => names.set(documentName(item), (names.get(documentName(item)) || 0) + 1),
  new Map())].map(([name, count]) => count > 1 ? `${name} (${count})` : name);

export const vehicleLine = (row) => [typeName(row), maskedPlate(row.number)].filter(Boolean).join(" · ");

/** The Family Vehicles Summary: total, owners, and one tile per category that has vehicles (Insurance summary layout). */
function VehicleSummary({ vehicles, title, subtitle }) {
  const tiles = VEHICLE_CATEGORIES.map((category) => {
    const list = vehicles.filter(({ type }) => type === category.type);
    // Commercial Vehicles: "1 Truck · 2 Tractors" for the subtypes that could be read.
    const caption = (category.subtypes || []).map(([name, many]) => [name, many, list.filter(({ subtype }) => subtype === name).length])
      .filter(([, , count]) => count).map(([name, many, count]) => plural(count, name, many).replace(" ", "\u00a0")).join(" · ");
    return { ...category, count: list.length, caption };
  }).filter(({ count }) => count);
  return <section className="fk-ins-overview fk-veh-summary" aria-labelledby="fk-vlist-overview-title">
    <header className="fk-ins-overview-head">
      <span><h3 id="fk-vlist-overview-title">{title}</h3><small>{subtitle}</small></span>
      <b>{plural(vehicles.length, "Vehicle", "Vehicles")}</b>
    </header>
    {tiles.length > 0 && <div className="fk-ins-tiles">
      {tiles.map(({ type, many, count, caption }) => <div key={type} className="fk-ins-tile">
        <small>{many}</small><strong>{plural(count, "Vehicle", "Vehicles")}</strong>{caption && <em>{caption}</em>}
      </div>)}
    </div>}
  </section>;
}

/**
 * rows: vehicleRows() output already filtered to the selected profile; profiles: strip profiles without All Family;
 * member: selected profile id, or null for All Family; itemId: the open vehicle, if any.
 */
export default function VehicleList({ rows, profiles, accent, member, itemId, onOpen, ...viewerActions }) {
  const nameOf = (id) => { const profile = profiles.find((item) => item.id === id); return profile?.name || profile?.label || ""; };
  const ownerOf = (row) => row.members.length === 1 && nameOf(row.members[0]) || row.owner;

  if (itemId) {
    const row = rows.find(({ id }) => id === itemId);
    if (!row) return <p role="status">This vehicle is unavailable for the selected profile.</p>;
    return <VehicleDetail key={row.id} row={row} owner={ownerOf(row)} accent={accent} documentName={documentName} {...viewerActions} />;
  }

  const vehicles = rows.filter(isVehicle);
  const owners = new Set(vehicles.flatMap(({ members }) => members)).size;
  const ordered = [...vehicles, ...rows.filter((row) => !isVehicle(row))];

  return <div className="fk-vlist-list" style={accent ? { "--fk-section-accent": accent } : undefined}>
    <VehicleSummary vehicles={vehicles} title={member ? "Vehicles Summary" : "Family Vehicles Summary"}
      subtitle={member ? vehicles.length ? `Owned by ${nameOf(member)}` : "No vehicles added yet"
        : owners === 1 ? "1 Family Member owns vehicles" : `${owners} Family Members own vehicles`} />

    <h3 className="fk-vlist-list-title">Vehicles List</h3>
    {!ordered.length && <p role="status">No vehicle documents added yet.</p>}
    {ordered.map((row) => {
      const Icon = iconOf(row);
      const owner = ownerOf(row);
      const count = row.documents.length;
      return <button key={row.id} type="button" className="fk-vlist-card" style={{ "--fk-vehicle-accent": ACCENTS[row.type] }}
        onClick={() => onOpen(row)} aria-label={`${row.company}, ${vehicleLine(row)}, ${plural(count, "document", "documents")}`}>
        <span className="fk-vlist-card-image" aria-hidden="true"><Icon size={30} strokeWidth={1.6} /></span>
        <span className="fk-vlist-card-text">
          <strong>{row.company}</strong>
          <span>{vehicleLine(row)}</span>
          {owner && <small>{isVehicle(row) ? "Owner" : "Holder"}: {owner}</small>}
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
