import { useEffect, useState } from "react";
import { CalendarDays, ChevronRight, Droplets, EllipsisVertical, HeartPulse, Ruler, TriangleAlert, Weight } from "lucide-react";
import { scannerRequest } from "../api/documentScannerApi.js";
import { formatEventDate } from "../eventDates.js";
import { normalizedBirthDate } from "./extractedFieldDisplay.mjs";
import ProfileAvatar from "./ProfileAvatar.jsx";
import "./HealthRecordCards.css";

function HealthCard({ memberId, profile, records, onOpen, onActions }) {
  const [details, setDetails] = useState([]);
  const savedKey = JSON.stringify(records.filter((record) => record.scanStatus === "READY" && !record.reviewPending && !record.sharedSource)
    .map(({ documentId, updatedAt }) => [documentId, updatedAt]));

  useEffect(() => {
    const controller = new AbortController();
    setDetails([]);
    const ids = JSON.parse(savedKey);
    async function load() {
      const rows = [];
      for (const [id] of ids) {
        if (controller.signal.aborted) return;
        try {
          const record = await scannerRequest(`/${encodeURIComponent(id)}`, { signal: controller.signal });
          if (!record.reviewPending && record.memberId === memberId) rows.push(...(record.extracted?.details || []));
        } catch {
          // Originals stay available even when a summary cannot be loaded.
        }
      }
      if (!controller.signal.aborted) setDetails(rows);
    }
    load();
    return () => controller.abort();
  }, [memberId, savedKey]);

  const sharedRows = records.flatMap(record => record.sharedDetails?.extracted?.details || []);
  const values = (key) => [...new Set([...details, ...sharedRows].filter((row) => row.fieldKey === key).map(({ value }) => value).filter(Boolean))];
  const date = normalizedBirthDate(profile?.dateOfBirth);
  const measure = (value, unit) => /^\d+(?:\.\d+)?$/.test(value) ? `${value} ${unit}` : value;
  const facts = [
    [CalendarDays, "Date of Birth", date?.length === 10 ? formatEventDate(date) : profile?.dateOfBirth],
    [Weight, "Weight", measure(profile?.weight, "kg")],
    [Ruler, "Height", measure(profile?.height, "cm")],
    [Droplets, "Blood", profile?.bloodGroup],
  ].filter(([, , value]) => value);
  const alerts = [
    [TriangleAlert, "Allergy Alert", "Allergies", values("allergies"), "allergy"],
    [HeartPulse, "Health Conditions", "Health Conditions", values("healthConditions"), "condition"],
  ].filter(([, , , entries]) => entries.length);
  const name = profile?.name || values("patientName")[0] || profile?.label || "Family member";
  const actionable = records.filter((record) => record.scanStatus === "READY" && !record.reviewPending && !record.sharedSource);

  return <article className="fk-vehicle-card fk-health-card">
    <header className="fk-vehicle-card-heading">
      <ProfileAvatar memberId={memberId} connectedPhotoUrl={profile?.connectedPhotoUrl} name={name} className="fk-health-card-photo" />
      <div className="fk-vehicle-card-identity">
        <h3>{name}</h3>
        {profile?.label && <span className="fk-vehicle-card-class">{profile.label}</span>}
        {alerts.length > 0 && <div className="fk-health-card-badges">{alerts.map(([Icon, label, , , tone]) =>
          <span key={label} data-tone={tone}><Icon size={12} aria-hidden="true" />{label}</span>)}</div>}
      </div>
    </header>
    {facts.length > 0 && <dl className="fk-vehicle-card-facts fk-health-card-facts">{facts.map(([Icon, label, value]) =>
      <div key={label}><Icon size={15} aria-hidden="true" /><div><dt>{label}</dt><dd>{value}</dd></div></div>)}</dl>}
    {alerts.length > 0 && <div className="fk-health-card-alerts">{alerts.map(([Icon, , label, entries, tone]) =>
      <div key={label} data-tone={tone}><Icon size={15} aria-hidden="true" /><div><small>{label}</small><p>{entries.join(", ")}</p></div></div>)}</div>}
    <footer className="fk-vehicle-card-footer">
      <button type="button" className="fk-vehicle-card-view" onClick={() => onOpen(memberId, name)}>
        View Records <ChevronRight size={16} aria-hidden="true" />
      </button>
      {actionable.length > 0 && <button type="button" className="fk-vehicle-card-menu" aria-label={`More actions for ${name}`}
        aria-haspopup="dialog" onClick={() => onActions(actionable)}><EllipsisVertical size={22} aria-hidden="true" /></button>}
    </footer>
  </article>;
}

export function groupMemberDocuments(records) {
  const groups = new Map();
  for (const record of records) {
    if (!groups.has(record.memberId)) groups.set(record.memberId, []);
    groups.get(record.memberId).push(record);
  }
  return groups;
}

export default function HealthRecordCards({ records, profiles, onOpen, onActions }) {
  return [...groupMemberDocuments(records)].map(([memberId, memberRecords]) => <HealthCard key={memberId} memberId={memberId}
    profile={profiles.find(({ id }) => id === memberId)} records={memberRecords} onOpen={onOpen} onActions={onActions} />);
}
