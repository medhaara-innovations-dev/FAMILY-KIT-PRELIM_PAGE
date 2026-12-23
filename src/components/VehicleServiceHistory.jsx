import { useEffect, useState } from "react";
import { Wrench } from "lucide-react";
import { listEvents, saveEvent } from "../api/eventsApi.js";
import { formatEventDate } from "../eventDates.js";

// Service entries are private calendar records. A single write saves both the
// history and its optional reminder, using the existing Mumbai Events service.
const fields = [
  ["Service date", "date"], ["Odometer (km)", "number"], ["Service type", "text"],
  ["Work performed", "text"], ["Service cost (₹)", "number"], ["Service centre", "text"],
  ["Remarks", "text"], ["Next service date", "date"], ["Next service (km)", "number"],
];

export function readEntry(event, marker) {
  if (event.shared || event.eventId.startsWith("shared-") || !event.notes?.startsWith(marker)) return [];
  const values = Object.fromEntries(event.notes.slice(marker.length).split("\n").map(line => {
    const divider = line.indexOf(": ");
    return [line.slice(0, divider), line.slice(divider + 2)];
  }));
  return values["Service date"] ? [{ id: event.eventId, values, reminder: !!event.reminderTime }] : [];
}

export default function VehicleServiceHistory({ vehicleId, title }) {
  const marker = `Vehicle record ${vehicleId}\n`;
  const [opened, setOpened] = useState(false);
  const [entries, setEntries] = useState(null);
  const [revision, setRevision] = useState(0);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [due, setDue] = useState("");
  useEffect(() => {
    if (!opened) return;
    const controller = new AbortController();
    setError("");
    listEvents(controller.signal).then(events => {
      if (!controller.signal.aborted) setEntries(events.flatMap(event => readEntry(event, marker)));
    }).catch(err => { if (!controller.signal.aborted) setError(err.message); });
    return () => controller.abort();
  }, [opened, marker, revision]);

  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    const form = new FormData(e.currentTarget);
    const serviceDate = form.get("Service date");
    const remind = !!due && form.has("remind");
    setError("");
    if ((due && due <= serviceDate) || (form.get("Next service (km)") && form.get("Odometer (km)") &&
        Number(form.get("Next service (km)")) <= Number(form.get("Odometer (km)")))) {
      setError("Enter a next service date or kilometre target after this service."); return;
    }
    setBusy(true);
    try {
      const notes = fields.filter(([label]) => form.get(label)).map(([label]) => label + ": " + form.get(label).trim()).join("\n");
      const { event } = await saveEvent({ title: ((remind ? "Service due · " : "Vehicle service · ") + title).slice(0, 120),
        notes: marker + notes, startDate: remind ? due : serviceDate, allDay: true, familyEvent: false,
        category: "Personal", recurrence: "none", kind: remind ? "reminder" : "special", reminderTime: remind ? "09:00" : "" });
      setEntries(previous => [...previous, ...readEntry(event, marker)]);
      setEditing(false); setDue("");
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }
  const sorted = [...(entries || [])].sort((a,b) => b.values["Service date"].localeCompare(a.values["Service date"]));
  const latest = sorted[0]?.values;
  return <details className="fk-service-history" onToggle={e => { if (e.currentTarget.open) setOpened(true); }}>
    <summary><Wrench size={16} aria-hidden="true" /> Service history {entries && `(${entries.length})`}</summary>
    {error && <p role="alert">{error} {!entries && <button onClick={() => setRevision(n => n + 1)}>Retry</button>}</p>}
    {!entries && !error && <p role="status">Loading service history…</p>}
    {entries && <>
      {latest ? <p>Last service {formatEventDate(latest["Service date"])}
        {latest["Next service date"] && <> · Next due {formatEventDate(latest["Next service date"])}</>}
        {latest["Next service (km)"] && <> · At {latest["Next service (km)"]} km</>}</p> : <p>No services recorded yet.</p>}
      {!editing && <button className="fk-vehicle-card-view" onClick={() => { setEditing(true); setError(""); }}>Add service</button>}
      {editing && <form onSubmit={submit}><fieldset disabled={busy}>
        {fields.map(([label,type]) => <label key={label}>{label}<input name={label} type={type} required={label === "Service date"}
          min={type === "number" ? 0 : undefined} step={type === "number" ? (label.includes("₹") ? "0.01" : "1") : undefined}
          maxLength={label === "Remarks" || label === "Work performed" ? 400 : 100}
          onChange={label === "Next service date" ? e => setDue(e.target.value) : undefined} /></label>)}
        {due && <label><input type="checkbox" name="remind" /> Remind me on the next service date at 9 AM IST</label>}
        <button className="fk-vehicle-card-view">{busy ? "Saving…" : "Save service"}</button>
        <button type="button" onClick={() => { setEditing(false); setDue(""); setError(""); }}>Cancel</button>
      </fieldset></form>}
      {sorted.map(({id, values, reminder}) => <details key={id}><summary>{formatEventDate(values["Service date"])} · {values["Service type"] || "Service"}</summary>
        <dl>{fields.filter(([label]) => values[label]).map(([label]) => <div key={label}><dt>{label}</dt><dd>{values[label]}</dd></div>)}
        <div><dt>Reminder</dt><dd>{reminder ? "Enabled" : "Off"}</dd></div></dl></details>)}
    </>}
  </details>;
}
