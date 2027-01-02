import { useState } from "react";
import { AlarmClock } from "lucide-react";
import { bellReminders, snoozeChoices, snoozeText, snoozeUntil, useReminderClock } from "../eventReminders.js";
import useSnoozes from "./useSnoozes.js";
import "./SnoozeReminder.css";

/** The four times to choose from. onChoose(choice) saves it and may fail with a message. */
export function SnoozeChoices({ now, onChoose }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const alertsOff = !("Notification" in window) || Notification.permission !== "granted";

  async function choose(choice) {
    setBusy(true);
    setError("");
    try { await onChoose(choice); } catch (failure) {
      setError(failure.message || "The reminder was not snoozed. Try again.");
      setBusy(false);
    }
  }
  return <div className="fk-snooze-choices" role="group" aria-label="Remind me again">
    {Object.entries(snoozeChoices).filter(([choice]) => snoozeUntil(choice, now)).map(([choice, label]) =>
      <button type="button" key={choice} className="fk-events-secondary" disabled={busy} onClick={() => choose(choice)}>{label}</button>)}
    {alertsOff && <small>Alerts are off on this phone, so it will only return in the bell list.</small>}
    {error && <p role="alert" className="fk-events-error">{error}</p>}
  </div>;
}

/** In the details of an event or schedule: snooze its reminder once it is due. */
export default function SnoozeReminder({ item, events }) {
  const now = useReminderClock();
  const { snoozes, change } = useSnoozes();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const reminder = bellReminders(events, now, snoozes, true).find(({ event }) =>
    event.eventId === item.eventId && event.occurrenceDate === item.occurrenceDate && event.startDate === item.startDate);
  if (!reminder) return null;

  if (reminder.snoozedUntil) return <div className="fk-snooze-line">
    <span role="status"><AlarmClock size={15} aria-hidden="true" /> Snoozed until {snoozeText(reminder.snoozedUntil, now)}</span>
    <button type="button" className="fk-snooze-link" onClick={() => { setError(""); change(reminder.id).catch((failure) => setError(failure.message)); }}>
      Cancel snooze</button>
    {error && <p role="alert" className="fk-events-error">{error}</p>}
  </div>;
  return <div className="fk-snooze-line">
    <button type="button" className="fk-snooze-link" aria-expanded={open} onClick={() => setOpen(!open)}>
      <AlarmClock size={15} aria-hidden="true" /> Snooze reminder</button>
    {open && <SnoozeChoices now={now} onChoose={async (choice) => { await change(reminder.id, choice); setOpen(false); }} />}
  </div>;
}
