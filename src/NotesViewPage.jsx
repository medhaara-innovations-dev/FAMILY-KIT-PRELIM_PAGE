
import { useEffect, useState } from "react";
import {
  useLocation,
  useNavigate,
  useParams,
} from "react-router-dom";

import {
  ChevronLeft,
  SquarePen,
  CalendarDays,
  ListTodo,
  Trash2,
  Bell,
  AlertCircle,
} from "lucide-react";

import { deleteNote, getNote } from "./api/notesApi";
import { deleteEvent, listEventsAndSchedules, saveEvent } from "./api/eventsApi.js";
import { EventDialog, EventForm } from "./components/EventDialog.jsx";
import ScheduleForm from "./components/ScheduleForm.jsx";
import useFamilyPeople from "./components/useFamilyPeople.js";
import { fromNote, noteLinks, noteReminderOf, noteTitle } from "./components/noteHelpers.mjs";
import { clockTime, eventProblem, istDate, istNow } from "./components/scheduleHelpers.mjs";
import { formatEventDate } from "./eventDates.js";
import { getStoredAccessToken, getStoredRefreshToken } from "./auth/sessionManager.js";
import "./EventsCalendarPage.css";
import "./SchedulesPage.css";
import "./NotesViewPage.css";

export default function NotesViewPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const fromCategories = location.state?.fromCategories === true;
  const routeSearch = useLocation().search;
  const noteId = useParams().noteId || new URLSearchParams(routeSearch).get("noteId");

  const [note, setNote] = useState(null);
  // Events, schedules and the reminder that belong to this note; null while they are unknown.
  const [items, setItems] = useState(null);
  const [itemsError, setItemsError] = useState("");
  const [dialog, setDialog] = useState("");
  const [busy, setBusy] = useState(false);
  const [dialogError, setDialogError] = useState("");
  const [status, setStatus] = useState(location.state?.message || "");
  const members = useFamilyPeople();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!getStoredAccessToken() && !getStoredRefreshToken()) {
      navigate("/login", { replace: true });
      return;
    }

    let active = true;

    async function loadNote() {
      setLoading(true);
      setError("");

      try {
        const result = await getNote(noteId);

        if (!active) return;

        const savedNote = result.note || result;

        if (!savedNote || !savedNote.noteId) {
          throw new Error("Note not found.");
        }

        setNote(savedNote);
      } catch (err) {
        if (active) {
          setError(
            err.message || "Unable to load your note."
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    if (noteId) {
      loadNote();
      listEventsAndSchedules().then((data) => { if (active) setItems(data); })
        .catch(() => { if (active) setItemsError("Unable to load this note's reminder and links."); });
    } else {
      setError("Invalid note ID.");
      setLoading(false);
    }

    return () => {
      active = false;
    };
  }, [noteId, navigate]);

  const handleBack = () => {
    navigate("/notes", { state: { fromCategories } });
  };

  const handleEdit = () => {
    navigate(
      `/notes/record/edit?noteId=${encodeURIComponent(noteId)}`,
      { state: { fromCategories } }
    );
  };

  const today = istDate();
  const reminder = items && noteReminderOf(items, noteId);
  const links = items ? noteLinks(items, noteId, today) : [];

  function openDialog(next) {
    setDialogError("");
    setStatus("");
    setDialog(next);
  }

  async function run(task) {
    if (busy) return;
    setBusy(true);
    setDialogError("");
    try { await task(); } catch (failure) {
      setDialogError(failure.message);
    } finally { setBusy(false); }
  }

  function convert(form) {
    const problem = dialog === "event" && eventProblem(form);
    if (problem) {
      setDialogError(problem);
      return;
    }
    run(async () => {
      const { event } = await saveEvent(form);
      setItems((current) => [...(current || []), event]);
      setStatus(dialog === "event" ? "Event created. Your note is kept." : "Schedule created. Your note is kept.");
      setDialog("");
    });
  }

  // The reminder goes first, so a deleted note can never send an alert.
  const remove = () => run(async () => {
    const saved = noteReminderOf(items || await listEventsAndSchedules(), noteId);
    if (saved) {
      await deleteEvent(saved.eventId);
      setItems((current) => current?.filter(({ eventId }) => eventId !== saved.eventId));
    }
    await deleteNote(noteId);
    navigate("/notes", { replace: true, state: { fromCategories } });
  });

  return (
    <main className="fk-note-view-page">
      <div className="fk-note-view-container">

        {/* HEADER */}
        <header className="fk-note-view-header fk-glass-header fk-glass-sticky">
          <button
            type="button"
            className="fk-note-view-icon-button"
            onClick={handleBack}
            aria-label="Back to All Entries"
          >
            <ChevronLeft size={24} strokeWidth={2.25} className="fk-back-icon" aria-hidden="true" />
          </button>

          <h1>My Notes</h1>

          <button
            type="button"
            className="fk-note-view-icon-button"
            onClick={handleEdit}
            disabled={loading || !note}
            aria-label="Edit note"
            title="Edit note"
          >
            <SquarePen size={21} />
          </button>
        </header>

        {loading ? (
          <p className="fk-note-view-status">
            Loading your note...
          </p>
        ) : error ? (
          <div
            className="fk-note-view-error"
            role="alert"
          >
            <AlertCircle size={20} />
            <span>{error}</span>
          </div>
        ) : note ? (
          <div className="fk-note-view-content">

            {status && <p role="status">{status}</p>}

            {/* SAVED NOTE */}
            <section className="fk-note-view-section">
              <p className="fk-note-view-label">
                {note.createdDate
                  ? `Created on ${note.createdDate}`
                  : "Your saved note"}
              </p>

              <h2 className="fk-note-view-title">{noteTitle(note)}</h2>

              <div className="fk-note-view-note-box">
                {note.content || "No content available."}
              </div>
            </section>

            {/* REMINDER AND LINKS */}

            {reminder && (
              <button type="button" className="fk-note-view-link" onClick={handleEdit}>
                <Bell size={16} aria-hidden="true" />
                <span>
                  {`${reminder.startDate}T${reminder.reminderTime}` >= istNow() ? "Reminder on" : "Reminded on"}{" "}
                  {formatEventDate(reminder.startDate)}, {clockTime(reminder.reminderTime)}
                </span>
              </button>
            )}
            {links.map(({ item, path, label }) => (
              <button type="button" className="fk-note-view-link" key={item.eventId}
                onClick={() => navigate(path, { state: { eventDate: item.startDate, reminderEventId: item.eventId,
                  reminderOccurrence: item.occurrenceDate } })}>
                {path === "/schedules" ? <ListTodo size={16} aria-hidden="true" /> : <CalendarDays size={16} aria-hidden="true" />}
                <span>{label}</span>
              </button>
            ))}
            {itemsError && <p role="alert">{itemsError}</p>}

            {/* ACTIONS */}

            <section className="fk-note-view-section fk-note-view-actions" aria-labelledby="fk-note-convert">
              <h2 id="fk-note-convert">Convert to</h2>
              <div>
                <button type="button" onClick={() => openDialog("event")}><CalendarDays size={18} aria-hidden="true" />Event</button>
                <button type="button" onClick={() => openDialog("schedule")}><ListTodo size={18} aria-hidden="true" />Schedule</button>
              </div>
              <button type="button" className="is-delete" onClick={() => openDialog("delete")}><Trash2 size={17} aria-hidden="true" />Delete note</button>
            </section>

          </div>
        ) : null}
      </div>

      {dialog === "event" && <EventForm initial={fromNote(note, today)} members={members}
        busy={busy} error={dialogError} onSave={convert} onClose={() => openDialog("")} />}
      {dialog === "schedule" && <ScheduleForm initial={fromNote(note, today)} members={members}
        busy={busy} error={dialogError} onSave={convert} onClose={() => openDialog("")} />}
      {dialog === "delete" && <EventDialog title="Delete note?" busy={busy} onClose={() => openDialog("")}>
        <p>{noteTitle(note)}</p>
        <p>This cannot be undone.{reminder && " Its reminder is deleted too."}{links.length > 0 && " Events and schedules made from it stay."}</p>
        {dialogError && <p role="alert" className="fk-events-error">{dialogError}</p>}
        <div className="fk-events-dialog-actions">
          <button type="button" className="fk-events-secondary" disabled={busy} onClick={() => openDialog("")}>Cancel</button>
          <button type="button" className="fk-events-primary" disabled={busy} onClick={remove}>{busy ? "Deleting…" : "Delete note"}</button>
        </div>
      </EventDialog>}
    </main>
  );
}
