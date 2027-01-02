import { useState } from "react";
import { EventDialog } from "./EventDialog.jsx";
import PersonField from "./PersonField.jsx";
import { formatEventDate } from "../eventDates.js";
import { reminderPassed, scheduleReminder, scheduleReminderChoice, scheduleReminderChoices, weekdayOf } from "./scheduleHelpers.mjs";

const categories = ["Personal", "Health", "Education", "Work", "Home", "Bills"];
const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export default function ScheduleForm({ initial, members, onSave, onClose, busy, error, singleOccurrence }) {
  const [form, setForm] = useState(() => ({
    title: "", startTime: "09:00", recurrence: "none", repeatUntil: "", category: "Personal", notes: "",
    familyEvent: false, memberId: "", memberName: "", ...initial,
    weekdays: initial.weekdays || weekdayOf(initial.startDate),
    endTime: initial.endTime && initial.endTime !== initial.startTime ? initial.endTime : "",
  }));
  const [before, setBefore] = useState(() => initial.eventId ? scheduleReminderChoice(initial) : "0");
  const [problem, setProblem] = useState("");
  const update = (field, value) => setForm((previous) => ({ ...previous, [field]: value }));
  const repeats = form.recurrence !== "none" && !singleOccurrence;
  const reminder = form.startTime ? scheduleReminder(form.startTime, before) : {};
  const passed = reminderPassed({ ...form, ...reminder, recurrence: singleOccurrence ? "none" : form.recurrence });

  function toggleDay(day) {
    update("weekdays", form.weekdays.includes(day) ? form.weekdays.replace(day, "") : [...form.weekdays, day].sort().join(""));
  }

  function submit(event) {
    event.preventDefault();
    const message = !form.title.trim() ? "Enter a title."
      : form.endTime && form.endTime < form.startTime ? "End time must be after the start time."
      : repeats && form.recurrence === "weekly" && !form.weekdays ? "Select at least one day."
      : repeats && form.repeatUntil && form.repeatUntil < form.startDate ? "The last day must be on or after the start date." : "";
    setProblem(message);
    if (message) return;
    onSave({
      title: form.title, startDate: form.startDate, endDate: form.startDate, startTime: form.startTime,
      endTime: form.endTime || form.startTime, allDay: false, kind: "schedule", category: form.category,
      recurrence: form.recurrence, weekdays: form.recurrence === "weekly" ? form.weekdays : "",
      repeatUntil: form.recurrence === "none" ? "" : form.repeatUntil, notes: form.notes, familyEvent: form.familyEvent,
      memberId: form.memberId, memberName: form.memberName, ...reminder,
      ...(initial.noteId && { noteId: initial.noteId }),
    });
  }

  return (
    <EventDialog title={initial.eventId ? "Edit Schedule" : "New Schedule"} onClose={onClose} busy={busy}>
      {singleOccurrence && <p>Editing only {formatEventDate(initial.occurrenceDate)}.</p>}
      <form className="fk-events-form" onSubmit={submit}>
        <label>Title<input required maxLength={120} value={form.title} placeholder="For example, Morning medicine"
          onChange={(e) => update("title", e.target.value)} /></label>
        {!singleOccurrence && <PersonField form={form} members={members} onChange={(person) => setForm((previous) => ({ ...previous, ...person }))} />}
        {!singleOccurrence && <label>Repeat<select value={form.recurrence} onChange={(e) => update("recurrence", e.target.value)}>
          <option value="none">Once</option><option value="daily">Every day</option>
          <option value="weekly">Chosen days of the week</option><option value="monthly">Every month</option>
        </select></label>}
        {repeats && form.recurrence === "weekly" && <div className="fk-schedules-days" role="group" aria-label="Days of the week">
          {weekdays.map((name, day) => <button key={name} type="button" aria-label={name}
            aria-pressed={form.weekdays.includes(String(day))} onClick={() => toggleDay(String(day))}>{name.slice(0, 1)}</button>)}
        </div>}
        <div className="fk-events-form-grid">
          <label>{repeats ? "Starts on" : "Date"}<input type="date" required value={form.startDate}
            onChange={(e) => update("startDate", e.target.value)} /></label>
          {repeats && <label>Ends on (optional)<input type="date" min={form.startDate} value={form.repeatUntil}
            onChange={(e) => update("repeatUntil", e.target.value)} /></label>}
          <label>Time (IST)<input type="time" required value={form.startTime} onChange={(e) => update("startTime", e.target.value)} /></label>
          <label>End time (optional)<input type="time" value={form.endTime} onChange={(e) => update("endTime", e.target.value)} /></label>
        </div>
        <label>Remind me<select value={before} onChange={(e) => setBefore(e.target.value)}>
          {scheduleReminderChoices.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>
        {before !== "" && <small>{passed ? "This reminder time has already passed, so no phone alert will be sent."
          : "Phone alerts are available in Profile & Settings → Manage Notifications."}</small>}
        <fieldset className="fk-events-categories">
          <legend>Category</legend>
          {categories.map((category) => <label key={category} className="fk-events-category">
            <input type="radio" name="schedule-category" value={category} checked={form.category === category}
              onChange={() => update("category", category)} />
            <span>{category}</span>
          </label>)}
        </fieldset>
        {!singleOccurrence && <div>
          <label className="fk-events-toggle">
            <span>Share with family</span>
            <input type="checkbox" role="switch" checked={form.familyEvent} disabled={busy}
              onChange={(e) => update("familyEvent", e.target.checked)} aria-describedby="fk-schedule-share-help" />
          </label>
          <small id="fk-schedule-share-help" className="fk-events-sharing-help">
            Securely connected family members can see it. Only you get the reminder, and your notes stay private.
          </small>
        </div>}
        <label>Notes<textarea rows={3} maxLength={2000} value={form.notes} onChange={(e) => update("notes", e.target.value)} /></label>
        {(problem || error) && <p role="alert" className="fk-events-error">{problem || error}</p>}
        <div className="fk-events-dialog-actions">
          <button type="button" disabled={busy} className="fk-events-secondary" onClick={onClose}>Cancel</button>
          <button type="submit" disabled={busy} className="fk-events-primary">{busy ? "Saving…" : initial.eventId ? "Save changes" : "Add Schedule"}</button>
        </div>
      </form>
    </EventDialog>
  );
}
