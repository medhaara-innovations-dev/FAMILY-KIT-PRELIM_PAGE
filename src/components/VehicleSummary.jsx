/*
 * Vehicles — family summary (All Family view of Documents → Vehicle & Travel → Vehicle).
 * Same layout as the Insurance and Bank Accounts summaries: a summary card with one tile per vehicle type and a card per member.
 */
import { ChevronRight } from "lucide-react";
import ProfileAvatar from "./ProfileAvatar.jsx";
import { VEHICLE_TYPES, vehicleTypeLabel } from "./vehicleRecords.mjs";
import "./EducationDocuments.css";
import "./InsuranceSummary.css";

const ALWAYS = new Set(["Car", "Two-Wheeler"]);
const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;
const isVehicle = ({ type }) => type !== "Driving Licence";
const countText = (type, count) => type === "Driving Licence" ? plural(count, "Licence", "Licences") : plural(count, "Vehicle", "Vehicles");

/** rows: vehicleRows() output; profiles: family strip profiles without All Family ({ id, name, label }). */
export default function VehicleSummary({ rows, profiles, accent, onSelectMember, onSelectType }) {
  const vehicles = rows.filter(isVehicle);
  const types = VEHICLE_TYPES.filter((type) => ALWAYS.has(type) || rows.some((row) => row.type === type));
  const members = profiles.map((profile) => ({ profile, rows: rows.filter(({ members: ids }) => ids.includes(profile.id)) }))
    .filter(({ rows: own }) => own.length);
  const owners = members.filter(({ rows: own }) => own.some(isVehicle)).length;

  return <div className="fk-ins-summary fk-bank-summary" style={accent ? { "--fk-section-accent": accent } : undefined}>
    <section className="fk-ins-overview" aria-labelledby="fk-vehicle-overview-title">
      <header className="fk-ins-overview-head">
        <span>
          <h3 id="fk-vehicle-overview-title">Vehicle Summary</h3>
          <small>{owners === 1 ? "1 Member owns vehicles" : `${owners} Members own vehicles`}</small>
        </span>
        <b>{plural(vehicles.length, "Vehicle", "Vehicles")}</b>
      </header>
      <div className="fk-ins-tiles">
        {types.map((type) => {
          const count = rows.filter((row) => row.type === type).length;
          const content = <><small>{vehicleTypeLabel(type)}</small><strong>{countText(type, count)}</strong></>;
          // A type with vehicles opens its list; an empty type stays a plain tile.
          return count ? <button key={type} type="button" className="fk-ins-tile" onClick={() => onSelectType(type)}
            aria-label={`${vehicleTypeLabel(type)}: ${countText(type, count)}`}>{content}</button>
            : <div key={type} className="fk-ins-tile">{content}</div>;
        })}
      </div>
    </section>

    <section className="fk-education-records fk-ins-members" aria-labelledby="fk-vehicle-members-title">
      <div className="fk-bank-members-head">
        <h3 id="fk-vehicle-members-title">Members with Vehicles</h3>
        <span>{plural(members.length, "Member", "Members")}</span>
      </div>
      {!members.length && <p role="status">No vehicle documents added yet.</p>}
      {members.map(({ profile, rows: own }) => {
        const name = profile.name || profile.label;
        const owned = own.filter(isVehicle).length;
        return <section key={profile.id} className="fk-cat-document-group fk-education-member fk-ins-member">
          <button type="button" className="fk-cat-document-tile" onClick={() => onSelectMember(profile.id)}>
            <ProfileAvatar memberId={profile.id} connectedPhotoUrl={profile.connectedPhotoUrl} name={name}
              className="fk-cat-document-tile-icon fk-education-member-avatar"><span aria-hidden="true">{name.charAt(0)}</span></ProfileAvatar>
            <span className="fk-education-member-info">
              <strong>{name}</strong>
              <span className="fk-ins-member-meta">
                {profile.name && <small className="fk-education-relationship">{profile.label}</small>}
                <b>{owned ? plural(owned, "Vehicle", "Vehicles") : "Driving Licence"}</b>
              </span>
            </span>
            <ChevronRight size={16} aria-hidden="true" />
          </button>
          <ul className="fk-bank-kind-line">
            {VEHICLE_TYPES.filter((type) => own.some((row) => row.type === type)).map((type) =>
              <li key={type}>{type} — {own.filter((row) => row.type === type).length}</li>)}
          </ul>
        </section>;
      })}
    </section>
  </div>;
}
