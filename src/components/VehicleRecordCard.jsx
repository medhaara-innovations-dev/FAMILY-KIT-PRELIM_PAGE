import { useEffect, useState } from "react";
import { Calendar, ChevronRight, EllipsisVertical, Fuel, ShieldCheck } from "lucide-react";
import { EngineWheelIcon } from "./ReferenceIcons.jsx";
import { scannerRequest } from "../api/documentScannerApi.js";
import { calendarDate, formatEventDate } from "../eventDates.js";
import { normalizedBirthDate } from "./extractedFieldDisplay.mjs";
import ProfileAvatar from "./ProfileAvatar.jsx";
import VehicleServiceHistory from "./VehicleServiceHistory.jsx";
import "./VehicleRecordCard.css";

export function isVehicleRegistration(item) {
  return /^(?:rc(?: book| card| smart card)?|vehicle registration(?: certificate)?|registration certificate)$/i
    .test((item.subcategory || item.identitySummary?.documentType || "").trim());
}

export function vehicleRecordTitle(item, details) {
  const fields = Object.fromEntries((details?.details || []).map(({ fieldKey, value }) => [fieldKey, value]));
  const { manufacturer, model } = fields;
  return [manufacturer && !model?.toLowerCase().startsWith(manufacturer.toLowerCase()) && manufacturer, model]
    .filter(Boolean).join(" ") || item.title || item.subcategory || "Vehicle registration";
}

export default function VehicleRecordCard({ item, profile, onView, onActions }) {
  const [details, setDetails] = useState(null);
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    if (item.sharedSource) return;
    const request = new AbortController();
    scannerRequest(`/${encodeURIComponent(item.documentId)}`, { signal: request.signal })
      .then((record) => { if (!request.signal.aborted) setDetails(record.extracted); })
      .catch(() => { if (!request.signal.aborted) setUnavailable(true); });
    return () => request.abort();
  }, [item.documentId, item.updatedAt]);

  const extracted = item.sharedDetails?.extracted || details;
  const fields = Object.fromEntries((extracted?.details || []).map(({ fieldKey, value }) => [fieldKey, value]));
  const { vehicleClass, registrationNumber, chassisNumber, powerUnit, fuelType, ownerName } = fields;
  const title = vehicleRecordTitle(item, extracted);
  const owner = ownerName || profile?.name || profile?.label;
  const expiry = normalizedBirthDate(fields.registrationValidity);
  const today = new Date();
  const status = expiry.length === 10
    ? expiry >= calendarDate(today.getFullYear(), today.getMonth(), today.getDate()) ? "Active" : "Expired"
    : "";
  const registrationDate = normalizedBirthDate(fields.registrationDate);
  const facts = [
    [Calendar, "Register Date", registrationDate.length === 10 ? formatEventDate(registrationDate) : fields.registrationDate],
    [EngineWheelIcon, "Engine No", powerUnit],
    [Fuel, "Fuel", fuelType],
  ].filter(([, , value]) => value);

  return <article className="fk-vehicle-card fk-vehicle-record">
    <header className="fk-vehicle-card-heading">
      <span className="fk-vehicle-card-art" aria-hidden="true" />
      <div className="fk-vehicle-card-identity">
        <h3>{title}</h3>
        {vehicleClass && <span className="fk-vehicle-card-class">{vehicleClass}</span>}
        {(owner || profile) && <p className="fk-vehicle-card-owner">
          {profile && <ProfileAvatar memberId={profile.id} connectedPhotoUrl={profile.connectedPhotoUrl}
            name={profile.name || profile.label} className="fk-vehicle-card-avatar" />}
          {owner && <span>Owner: <strong>{owner}</strong></span>}
        </p>}
        {unavailable && <small role="status">Vehicle details unavailable</small>}
      </div>
      {status && <span className="fk-vehicle-card-status" data-status={status}><ShieldCheck size={13} aria-hidden="true" /> {status}</span>}
    </header>
    {(registrationNumber || chassisNumber) && <div className="fk-vehicle-card-ids">
      {registrationNumber && <p className="fk-vehicle-card-plate"><span>IND</span><strong>{registrationNumber}</strong></p>}
      {chassisNumber && <p className="fk-vehicle-card-chassis" aria-label={`Chassis number: ${chassisNumber}`}>
      <span className="fk-vehicle-card-id" aria-hidden="true">ID</span>{chassisNumber}
    </p>}
    </div>}
    {facts.length > 0 && <dl className="fk-vehicle-card-facts">
      {facts.map(([Icon, label, value]) => <div key={label}><Icon size={20} aria-hidden="true" />
        <div><dt>{label}</dt><dd>{value}</dd></div>
      </div>)}
    </dl>}
    <footer className="fk-vehicle-card-footer">
      <button type="button" className="fk-vehicle-card-view" onClick={() => onView(title)}>View Records <ChevronRight size={16} aria-hidden="true" /></button>
      {!item.sharedSource && <button type="button" className="fk-vehicle-card-menu" aria-label={`More actions for ${title}`} aria-haspopup="dialog"
        onClick={onActions}><EllipsisVertical size={22} aria-hidden="true" /></button>}
    </footer>
    {!item.sharedSource && <VehicleServiceHistory key={item.documentId} vehicleId={item.documentId} title={title} />}
  </article>;
}
