import { useEffect, useState } from "react";
import { Bell, BellOff, Calendar, ChevronDown, History, Plus } from "lucide-react";
import { listEvents, saveEvent } from "../api/eventsApi.js";
import { formatEventDate } from "../eventDates.js";
import { ServiceToolsIcon } from "./ReferenceIcons.jsx";

// Form layout: [stored name, label, type, placeholder, wide]. Stored names never change so saved services keep reading.
const formFields = [
  ["Service date", "Service Date", "date", "", false],
  ["Odometer (km)", "Odometer Reading (km)", "number", "e.g. 89535", false],
  ["Service type", "Service Type", "text", "e.g. General Service", false],
  ["Service cost (₹)", "Service Cost (₹)", "number", "e.g. 700", false],
  ["Service centre", "Service Centre", "text", "Garage or showroom name", true],
  ["Next service date", "Next Service Date", "date", "", false],
  ["Next service (km)", "Next Service At (km)", "number", "e.g. 92535", false],
  ["Work performed", "Work Performed", "textarea", "Oil change, brake check…", true],
  ["Remarks", "Remarks", "textarea", "Anything else to remember", true],
];
const SERVICE_TYPES = ["General Service", "Oil Change", "Tyre Change", "Battery Replacement", "Brake Service", "Repair", "Insurance Claim Repair"];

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

// Every vehicle card needs the same event list to show its service count, so share one request.
let cachedEvents = null;
function serviceEvents(force) {
  if (force || !cachedEvents || Date.now() - cachedEvents.at > 15000) {
    const promise = listEvents().catch(error => { cachedEvents = null; throw error; });
    cachedEvents = { at: Date.now(), promise };
  }
  return cachedEvents.promise;
}

const number = value => new Intl.NumberFormat("en-IN").format(Number(value));
const date = value => value ? formatEventDate(value) : "";

function ServiceEntry({ values, reminder }) {
  const rows = [
    ["Service Date", date(values["Service date"]), "Odometer Reading", values["Odometer (km)"] && `${number(values["Odometer (km)"])} km`],
    ["Service Type", values["Service type"], "Service Cost", values["Service cost (₹)"] && `₹${number(values["Service cost (₹)"])}`],
    ["Service Centre", values["Service centre"], "Next Service Date", date(values["Next service date"])],
    ["Next Service At", values["Next service (km)"] && `${number(values["Next service (km)"])} km`, "Reminder", null],
  ];
  return <article className="fk-service-entry">
    <header>
      <span className="fk-service-entry-icon"><ServiceToolsIcon size={22} /></span>
      <div><strong>{values["Service type"] || "Service"}</strong>
        <small><Calendar size={12} aria-hidden="true" /> {date(values["Service date"])}</small></div>
    </header>
    <dl>
      {rows.map(([leftLabel, leftValue, rightLabel, rightValue]) => <div key={leftLabel}>
        <div><dt>{leftLabel}</dt><dd>{leftValue || "—"}</dd></div>
        <div className="fk-service-entry-right"><dt>{rightLabel}</dt>
          <dd>{rightLabel === "Reminder"
            ? <span className="fk-service-reminder" data-on={reminder}>{reminder ? <Bell size={14} aria-hidden="true" /> : <BellOff size={14} aria-hidden="true" />} {reminder ? "On" : "Off"}</span>
            : rightValue || "—"}</dd></div>
      </div>)}
      {["Work performed", "Remarks"].filter(label => values[label]).map(label => <div key={label} className="fk-service-entry-wide">
        <div><dt>{label}</dt><dd>{values[label]}</dd></div></div>)}
    </dl>
  </article>;
}

export default function VehicleServiceHistory({ vehicleId, title }) {
  const marker = `Vehicle record ${vehicleId}\n`;
  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState(null);
  const [revision, setRevision] = useState(0);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [due, setDue] = useState("");
  useEffect(() => {
    let active = true;
    setError("");
    serviceEvents(revision > 0).then(events => {
      if (active) setEntries(events.flatMap(event => readEntry(event, marker)));
    }).catch(err => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [marker, revision]);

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
      cachedEvents = null;
      setEntries(previous => [...(previous || []), ...readEntry(event, marker)]);
      setEditing(false); setDue(""); setOpen(true);
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  const sorted = [...(entries || [])].sort((a, b) => b.values["Service date"].localeCompare(a.values["Service date"]));
  const latest = sorted[0]?.values;
  const count = entries ? ` (${entries.length})` : "";
  const startAdding = () => { setEditing(true); setOpen(true); setError(""); };
  const addButton = <button type="button" className="fk-service-add" onClick={startAdding}>
    Add Service <span aria-hidden="true"><Plus size={13} /></span></button>;

  return <section className={`fk-service-history${open ? " is-open" : ""}`}>
    <div className="fk-service-history-bar">
      <button type="button" className="fk-service-history-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        <History size={18} aria-hidden="true" />
        <span><strong>Service History{count}</strong>
          {!open && latest && <small>Last Serviced: {date(latest["Service date"])}</small>}</span>
      </button>
      {!open && !editing && addButton}
      <button type="button" className="fk-service-history-chevron" aria-label={open ? "Hide service history" : "Show service history"}
        aria-expanded={open} onClick={() => setOpen(!open)}><ChevronDown size={22} aria-hidden="true" /></button>
    </div>
    {error && <p role="alert" className="fk-service-error">{error} {!entries && <button type="button" onClick={() => setRevision(n => n + 1)}>Retry</button>}</p>}
    {open && <>
      {!entries && !error && <p role="status" className="fk-service-empty">Loading service history…</p>}
      {entries && !sorted.length && !editing && <p className="fk-service-empty">No services recorded yet.</p>}
      {sorted.map(({ id, values, reminder }) => <ServiceEntry key={id} values={values} reminder={reminder} />)}
      {editing && <form className="fk-service-form" onSubmit={submit}>
        <h4>Add Service</h4>
        <fieldset disabled={busy}>
          {formFields.map(([name, label, type, placeholder, wide]) => {
            const common = { name, placeholder: placeholder || undefined, required: name === "Service date",
              maxLength: type === "textarea" ? 400 : type === "text" ? 100 : undefined };
            return <label key={name} className={wide ? "is-wide" : undefined}>
              <span>{label}{name === "Service date" && <em aria-hidden="true"> *</em>}</span>
              {type === "textarea" ? <textarea rows={2} {...common} />
                : <input {...common} type={type} list={name === "Service type" ? `fk-service-types-${vehicleId}` : undefined}
                  inputMode={type === "number" ? (name.includes("₹") ? "decimal" : "numeric") : undefined}
                  min={type === "number" ? 0 : undefined} step={type === "number" ? (name.includes("₹") ? "0.01" : "1") : undefined}
                  onChange={name === "Next service date" ? e => setDue(e.target.value) : undefined} />}
            </label>;
          })}
          <datalist id={`fk-service-types-${vehicleId}`}>{SERVICE_TYPES.map(type => <option key={type} value={type} />)}</datalist>
          {due && <label className="fk-service-remind is-wide"><input type="checkbox" name="remind" /> Remind me on the next service date at 9 AM IST</label>}
          <div className="fk-service-form-actions">
            <button type="button" className="fk-service-add" onClick={() => { setEditing(false); setDue(""); setError(""); }}>Cancel</button>
            <button className="fk-service-save">{busy ? "Saving…" : "Save Service"}</button>
          </div>
        </fieldset>
      </form>}
      {!editing && entries && <div className="fk-service-add-wide">{addButton}</div>}
    </>}
  </section>;
}
