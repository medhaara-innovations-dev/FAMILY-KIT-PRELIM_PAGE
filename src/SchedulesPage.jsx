import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Bell, Check, ChevronLeft, ListPlus, Repeat, UserRound } from "lucide-react";
import FamilyBottomNav from "./components/FamilyBottomNav.jsx";
import { EventDialog } from "./components/EventDialog.jsx";
import SnoozeReminder from "./components/SnoozeReminder.jsx";
import ScheduleForm from "./components/ScheduleForm.jsx";
import { deleteEvent, listSchedules, saveEvent } from "./api/eventsApi.js";
import { SELF_PROFILE_ID } from "./api/profilePicturesApi.js";
import useFamilyPeople from "./components/useFamilyPeople.js";
import { completedEventList, formatEventDate, occurrenceList } from "./eventDates.js";
import { useReminderClock } from "./eventReminders.js";
import { clockTime, isScheduleFor, istDate, personOf as personLabel, reminderText, repeatText, scheduleSections } from "./components/scheduleHelpers.mjs";
import { returnsBack } from "./components/documentReturn.js";
import "./EventsCalendarPage.css";
import "./SchedulesPage.css";

const COMPLETED_LIMIT = 100;
const shortDate = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric" });
const itemKey = (item) => `${item.eventId}-${item.occurrenceDate || ""}`;

const timeRange = ({ startTime, endTime }) =>
  clockTime(startTime) + (endTime && endTime !== startTime ? ` – ${clockTime(endTime)}` : "");

export default function SchedulesPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const fromCategories = location.state?.fromCategories === true;
  const profile = location.state?.selectedFamily;
  const today = istDate(useReminderClock());
  const [schedules, setSchedules] = useState([]);
  const members = useFamilyPeople();
  // Opened from the Home calendar for another day: that day gets its own tab.
  const day = location.state?.day && location.state.day !== today ? location.state.day : "";
  const tabs = [...(day ? [day] : []), "Today", "Upcoming", "Completed"];
  const [tab, setTab] = useState(day || "Today");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [reload, setReload] = useState(0);
  const [dialog, setDialog] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const openedRef = useRef(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadError("");
    listSchedules(controller.signal).then((data) => {
      if (!controller.signal.aborted) setSchedules(data);
    }).catch((failure) => {
      if (!controller.signal.aborted) setLoadError(failure.message);
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [reload]);

  // Opened from a notification or from Home.
  useEffect(() => {
    const { reminderEventId, reminderOccurrence, eventDate } = location.state || {};
    if (!reminderEventId || loading || loadError || openedRef.current === location.key) return;
    openedRef.current = location.key;
    const item = occurrenceList(schedules, eventDate, eventDate).find((entry) =>
      entry.eventId === reminderEventId && entry.occurrenceDate === reminderOccurrence);
    if (item) setDialog({ mode: "view", item });
    else setStatus("This schedule is no longer available.");
  }, [schedules, loading, loadError, location]);

  const visible = !profile || profile === "all-family" ? schedules
    : schedules.filter((item) => isScheduleFor(item, profile, SELF_PROFILE_ID));
  const sections = scheduleSections(visible, today);
  const completed = tab === "Completed" ? completedEventList(visible) : [];
  const own = sections.today.filter((item) => !item.shared);
  const doneCount = own.filter((item) => item.completed).length;

  const personOf = (item) => personLabel(item, members);
  const dayItems = day ? occurrenceList(visible, day, day) : [];

  function openDialog(next) {
    setError("");
    setDialog(next);
  }

  function replace(event) {
    setSchedules((current) => current.some((item) => item.eventId === event.eventId)
      ? current.map((item) => item.eventId === event.eventId ? event : item) : [...current, event]);
  }

  async function run(task) {
    if (busy) return;
    setBusy(true);
    setError("");
    setStatus("");
    try { await task(); } catch (failure) {
      setError(failure.message);
    } finally { setBusy(false); }
  }

  const toggleDone = (item) => run(async () => {
    const next = !item.completed;
    const { event } = await saveEvent({ completed: next }, item.eventId, item.occurrenceDate);
    replace(event);
    setDialog(null);
    setStatus(next ? `${item.title} marked as done.` : `${item.title} marked as not done.`);
  });

  const save = (form) => run(async () => {
    const { item, single } = dialog;
    const { event } = await saveEvent(form, item.eventId, single ? item.occurrenceDate : undefined);
    replace(event);
    setDialog(null);
    setStatus(item.eventId ? "Schedule updated."
      : `Schedule added.${form.startDate > today ? " You can find it in Upcoming." : ""}`);
  });

  const remove = (single) => run(async () => {
    const { item } = dialog;
    const result = await deleteEvent(item.eventId, single ? item.occurrenceDate : undefined);
    if (single) replace(result.event);
    else setSchedules((current) => current.filter(({ eventId }) => eventId !== item.eventId));
    setDialog(null);
    setStatus(single ? "Removed for this day." : "Schedule deleted.");
  });

  const canComplete = (item) => !item.shared && (item.recurrence === "none" || item.occurrenceDate && item.startDate <= today);

  const row = (item, { date = false, check = false } = {}) => (
    <li className={`fk-schedules-item${item.completed ? " is-done" : ""}`} key={itemKey(item)}>
      {check && canComplete(item) && <button type="button" className="fk-schedules-check" role="checkbox" disabled={busy}
        aria-checked={Boolean(item.completed)} aria-label={`${item.title} done`} onClick={() => toggleDone(item)}>
        {item.completed && <Check size={17} strokeWidth={3} aria-hidden="true" />}
      </button>}
      <button type="button" className="fk-schedules-open" onClick={() => openDialog({ mode: "view", item })}>
        <span className="fk-schedules-copy">
          <strong>{item.title}</strong>
          <span><UserRound size={12} aria-hidden="true" />{personOf(item)}</span>
          {item.recurrence !== "none" && <span><Repeat size={12} aria-hidden="true" />{repeatText(item)}</span>}
        </span>
        <span className="fk-schedules-when">
          {date && <time dateTime={item.startDate}>{shortDate.format(new Date(item.startDate))}</time>}
          <span>{clockTime(item.startTime)}</span>
          {item.reminderTime && !item.completed && <Bell size={13} role="img" aria-label="Reminder on" />}
        </span>
      </button>
    </li>
  );
  const list = (title, items, options) => items.length > 0 && <section className="fk-events-upcoming">
    <h2>{title}</h2>
    <ul className="fk-schedules-list">{items.map((item) => row(item, options))}</ul>
  </section>;
  const empty = (text) => <p className="fk-events-empty">{text}</p>;

  const item = dialog?.item;
  return <div className="fk-events-page fk-schedules-page">
    <main className="fk-events-content">
      <div className="fk-events-heading fk-glass-header fk-glass-sticky fk-glass-sticky--lift">
        <button type="button" aria-label={fromCategories ? "Back to Categories" : "Back to dashboard"}
          onClick={() => returnsBack(location.state) ? navigate(-1)
            : navigate(fromCategories ? "/categories" : "/my-family", { replace: true })}>
          <ChevronLeft size={24} strokeWidth={2.25} className="fk-back-icon" aria-hidden="true" />
        </button>
        <h1>Schedules</h1>
      </div>
      <div className="fk-events-filters" role="group" aria-label="Show schedules">
        {tabs.map((name) => <button type="button" key={name} className={tab === name ? "selected" : ""}
          aria-pressed={tab === name} onClick={() => setTab(name)}>{name === day ? shortDate.format(new Date(day)) : name}</button>)}
      </div>
      <button className="fk-events-create" type="button" disabled={loading || Boolean(loadError)} onClick={() => {
        setStatus("");
        const member = members.find(({ memberId }) => memberId === profile);
        openDialog({ mode: "edit", item: { startDate: tab === day && day > today ? day : today, ...(member && { memberId: member.memberId, memberName: member.name }) } });
      }}><ListPlus size={17} aria-hidden="true" />Create a New Schedule</button>
      {status && <p role="status">{status}</p>}
      {error && !dialog && <p role="alert" className="fk-events-error">{error}</p>}
      {loading ? <p role="status">Loading schedules…</p> : loadError ? (
        <p role="alert" className="fk-events-error">{loadError} <button type="button" onClick={() => setReload((count) => count + 1)}>Retry</button></p>
      ) : tab === day ? <>
        {list(formatEventDate(day), dayItems, { check: true })}
        {!dayItems.length && empty("Nothing scheduled for this day.")}
      </> : tab === "Today" ? <>
        {list("Overdue", sections.overdue, { date: true, check: true })}
        {list(own.length ? `Today · ${doneCount} of ${own.length} done` : "Today", sections.today, { check: true })}
        {!sections.overdue.length && !sections.today.length && empty("Nothing scheduled for today.")}
      </> : tab === "Upcoming" ? <>
        {list("Upcoming", sections.upcoming, { date: true })}
        {list("Ended", sections.ended, { date: true })}
        {!sections.upcoming.length && !sections.ended.length && empty("No upcoming schedules.")}
      </> : <>
        {list("Completed", completed.slice(0, COMPLETED_LIMIT), { date: true, check: true })}
        {completed.length > COMPLETED_LIMIT && <p>Showing the latest {COMPLETED_LIMIT}.</p>}
        {!completed.length && empty("Nothing completed yet.")}
      </>}
    </main>
    <FamilyBottomNav active="category" />
    {dialog?.mode === "edit" && <ScheduleForm initial={item} members={members} singleOccurrence={dialog.single}
      busy={busy} error={error} onSave={save} onClose={() => openDialog(null)} />}
    {dialog?.mode === "view" && <EventDialog title={item.title} busy={busy} onClose={() => openDialog(null)}>
      <p>{formatEventDate(item.startDate)} · {timeRange(item)} IST</p>
      <p>{personOf(item)} · {item.category}{!item.shared && ` · ${item.familyEvent ? "Shared with family" : "Private"}`}</p>
      {item.recurrence !== "none" && <p>{repeatText(item)}{item.repeatUntil && ` until ${formatEventDate(item.repeatUntil)}`}</p>}
      {item.reminderTime && <p>{reminderText(item)}</p>}
      <SnoozeReminder item={item} events={schedules} />
      {item.completed && <p role="status">Completed</p>}
      {item.notes && <p className="fk-events-notes">{item.notes}</p>}
      {error && <p role="alert" className="fk-events-error">{error}</p>}
      <div className="fk-events-dialog-actions">
        {canComplete(item) && <button type="button" className="fk-events-secondary" disabled={busy} onClick={() => toggleDone(item)}>
          {busy ? "Updating…" : item.completed ? "Undo completion" : "Mark as done"}</button>}
        <button type="button" className="fk-events-secondary" disabled={busy} onClick={() => openDialog(null)}>Close</button>
        {!item.shared && <>
          {item.noteId && <button type="button" className="fk-events-secondary" disabled={busy}
            onClick={() => navigate(`/notes/record?noteId=${encodeURIComponent(item.noteId)}`)}>Open note</button>}
          <button type="button" className="fk-events-secondary" disabled={busy} onClick={() => openDialog({ mode: "delete", item })}>Delete</button>
          {item.occurrenceDate && <button type="button" className="fk-events-secondary" disabled={busy}
            onClick={() => openDialog({ mode: "edit", item, single: true })}>Edit this day</button>}
          <button type="button" className="fk-events-primary" disabled={busy} onClick={() => openDialog({ mode: "edit",
            item: schedules.find(({ eventId }) => eventId === item.eventId) })}>{item.occurrenceDate ? "Edit all days" : "Edit"}</button>
        </>}
      </div>
    </EventDialog>}
    {dialog?.mode === "delete" && <EventDialog title="Delete schedule?" busy={busy} onClose={() => openDialog(null)}>
      <p>{item.title}</p>
      {error && <p role="alert" className="fk-events-error">{error}</p>}
      <div className="fk-events-dialog-actions">
        <button type="button" className="fk-events-secondary" disabled={busy} onClick={() => openDialog(null)}>Cancel</button>
        {item.occurrenceDate && <button type="button" className="fk-events-secondary" disabled={busy}
          onClick={() => remove(true)}>Delete this day</button>}
        <button type="button" className="fk-events-primary" disabled={busy}
          onClick={() => remove(false)}>{item.occurrenceDate ? "Delete all days" : "Delete schedule"}</button>
      </div>
    </EventDialog>}
  </div>;
}
