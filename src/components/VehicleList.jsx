/*
 * Documents → Vehicle & Travel → Vehicle: a vehicle-wise screen (summary card + one card per vehicle) for the family or
 * one member, and a vehicle's own document list that opens the full-screen viewer.
 */
import { Bike, CarFront, ChevronRight, FileText, IdCard, Truck } from "lucide-react";
import VehicleDetail from "./VehicleDetail.jsx";
import { maskedPlate, VEHICLE_TYPES } from "./vehicleRecords.mjs";
import "./InsuranceSummary.css";

const ICONS = { Car: CarFront, "Two-Wheeler": Bike, "Other Vehicle": Truck, "Driving Licence": IdCard };
// Card accents taken from existing FamilyKit colours (brand purple, Vehicles, Health & Reports, Bank Accounts).
const ACCENTS = { Car: "#2D0B84", "Two-Wheeler": "#526F8B", "Other Vehicle": "#C62882", "Driving Licence": "#273FB7" };
const TYPE_NAMES = { Car: "Car", "Two-Wheeler": "Two Wheeler", "Other Vehicle": "Vehicle", "Driving Licence": "Licence" };
const TILE_NAMES = { Car: "Cars", "Two-Wheeler": "Two Wheelers", "Other Vehicle": "Other Vehicles", "Driving Licence": "Licences" };
const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;
const isVehicle = ({ type }) => type !== "Driving Licence";
const documentName = (item) => item.originalTitle || item.title || item.fileName || "Document";
// One bullet per paper; a paper uploaded more than once (e.g. two years' insurance) reads "Vehicle Insurance (2)".
const paperNames = (documents) => [...documents.reduce((names, item) => names.set(documentName(item), (names.get(documentName(item)) || 0) + 1),
  new Map())].map(([name, count]) => count > 1 ? `${name} (${count})` : name);

export const vehicleLine = (row) => [TYPE_NAMES[row.type] || "Vehicle", maskedPlate(row.number)].filter(Boolean).join(" · ");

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
  const types = VEHICLE_TYPES.filter((type) => rows.some((row) => row.type === type));
  const owners = new Set(vehicles.flatMap(({ members }) => members)).size;
  const ordered = [...vehicles, ...rows.filter((row) => !isVehicle(row))];

  return <div className="fk-vlist-list" style={accent ? { "--fk-section-accent": accent } : undefined}>
    <section className="fk-vlist-overview" aria-labelledby="fk-vlist-overview-title">
      <span className="fk-vlist-overview-icon" aria-hidden="true"><CarFront size={30} /></span>
      <span className="fk-vlist-overview-text">
        <h3 id="fk-vlist-overview-title">Vehicles Summary</h3>
        <strong>{plural(vehicles.length, "Vehicle", "Vehicles")}</strong>
        <small>{member ? vehicles.length ? `Owned by ${nameOf(member)}` : "No vehicles added yet"
          : owners === 1 ? "1 Family Member owns vehicles" : `${owners} Family Members own vehicles`}</small>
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

    <h3 className="fk-vlist-list-title">Vehicles List</h3>
    {!ordered.length && <p role="status">No vehicle documents added yet.</p>}
    {ordered.map((row) => {
      const Icon = ICONS[row.type] || CarFront;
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
