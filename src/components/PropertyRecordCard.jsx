import { useEffect, useState } from "react";
import { EllipsisVertical, Eye, House, IdCard, Map, MapPin, Tag } from "lucide-react";
import { scannerRequest } from "../api/documentScannerApi.js";
import { sameNameSpelling } from "./documentNameMatching.mjs";
import ProfileAvatar from "./ProfileAvatar.jsx";
import "./VehicleRecordCard.css";
import "./PropertyRecordCard.css";

export default function PropertyRecordCard({ item, profiles, onView, onActions }) {
  const [details, setDetails] = useState(null);
  const { documentId, updatedAt, scanStatus, sharedSource } = item;
  useEffect(() => {
    if (scanStatus !== "READY" || sharedSource) return;
    const request = new AbortController();
    scannerRequest(`/${encodeURIComponent(documentId)}`, { signal: request.signal })
      .then((record) => { if (!request.signal.aborted) setDetails(record.extracted); })
      .catch(() => { /* The original remains available. */ });
    return () => request.abort();
  }, [documentId, updatedAt, scanStatus, sharedSource]);

  const rows = (item.sharedDetails?.extracted || details)?.details || [];
  const get = (...keys) => keys.map((key) => rows.find((row) => row.fieldKey === key && row.value)?.value).find(Boolean);
  const title = get("propertyName") || item.title || item.subcategory || item.fileName;
  const type = get("propertyType");
  const identifier = get("propertyId", "assessmentNumber");
  const location = get("propertyLocation", "propertyAddress");
  const facts = [
    [Map, "Area", get("propertyArea", "area")],
    [Tag, "Price", get("salePrice", "purchasePrice")],
    [House, "Khata / Reg. No.", get("khataNumber", "registrationNumber")],
  ].filter(([, , value]) => value);
  const owners = [...new Set(rows.filter(({ fieldKey }) => ["buyerName", "ownerName", "ownerNames"].includes(fieldKey))
    .flatMap(({ value }) => typeof value === "string" ? value.split(/\r?\n/).map((name) => name.trim()).filter(Boolean) : []))];

  return <article className="fk-vehicle-card fk-property-card">
    <header className="fk-vehicle-card-heading">
      <span className="fk-vehicle-card-art" aria-hidden="true" />
      <div className="fk-vehicle-card-identity">
        <h3>{title}</h3>
        {type && <span className="fk-vehicle-card-class">{type}</span>}
        {identifier && <span className="fk-property-card-line"><IdCard size={14} aria-hidden="true" />{identifier}</span>}
        {location && <span className="fk-property-card-line"><MapPin size={14} aria-hidden="true" />{location}</span>}
      </div>
    </header>
    {facts.length > 0 && <dl className="fk-vehicle-card-facts fk-property-card-facts">{facts.map(([Icon, label, value]) =>
      <div key={label}><Icon size={16} aria-hidden="true" /><div><dt>{label}</dt><dd>{value}</dd></div></div>)}</dl>}
    <footer className="fk-vehicle-card-footer">
      <div className="fk-vehicle-card-owner">{owners.length > 0 && <>
        <span>Owners</span>
        <span className="fk-property-card-owners">{owners.map((name) => {
          const profile = profiles.find((candidate) => sameNameSpelling(candidate.name, name));
          return <span key={name} title={name} role="img" aria-label={name}>
            <ProfileAvatar memberId={profile?.id} connectedPhotoUrl={profile?.connectedPhotoUrl} name={name} className="fk-vehicle-card-avatar" />
          </span>;
        })}</span>
      </>}</div>
      <button type="button" className="fk-vehicle-card-view" onClick={onView}>View Records <Eye size={16} aria-hidden="true" /></button>
      {!sharedSource && <button type="button" className="fk-vehicle-card-menu" aria-haspopup="dialog" aria-label={`More actions for ${title}`}
        onClick={onActions}><EllipsisVertical size={22} aria-hidden="true" /></button>}
    </footer>
  </article>;
}
