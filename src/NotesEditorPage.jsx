
import { useEffect, useRef, useState } from "react";
import {
  useNavigate,
  useLocation,
  useParams,
} from "react-router-dom";

import {
  ChevronLeft,
  Save,
  FileText,
  AlertCircle,
} from "lucide-react";

import { createNote, getNote, updateNote } from "./api/notesApi";
import { deleteEvent, listEventsAndSchedules, saveEvent } from "./api/eventsApi.js";
import { calendarHorizon } from "./eventDates.js";
import { noteReminderOf, noteReminderRecord, savedNoteTitle } from "./components/noteHelpers.mjs";
import { istDate, reminderPassed } from "./components/scheduleHelpers.mjs";

import "./NotesEditorPage.css";
import "./EventsCalendarPage.css";
import "./NotesDetailsPage.css";

export default function NotesEditorPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const fromCategories = location.state?.fromCategories === true;
  const routeSearch = useLocation().search;
  const noteId = useParams().noteId || new URLSearchParams(routeSearch).get("noteId");

  const isEditing = Boolean(noteId);

  const [noteText, setNoteText] = useState("");
  const [noteTitle, setNoteTitle] = useState("");
  // null while the saved reminder is unknown, so saving never changes a reminder that could not be loaded.
  const [reminder, setReminder] = useState(isEditing ? null : { on: false, date: "", time: "09:00" });
  const [original, setOriginal] = useState({ title: "", text: "", reminder });

  const [loading, setLoading] = useState(isEditing);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [showUnsavedPopup, setShowUnsavedPopup] =
    useState(false);

  const savedReminderRef = useRef(null);
  const savedIdRef = useRef(noteId);
  const leavingRef = useRef(false);
  const dirtyRef = useRef(false);

  const sameReminder = JSON.stringify(reminder) === JSON.stringify(original.reminder);
  const isDirty = noteText !== original.text || noteTitle !== original.title || !sameReminder;

  dirtyRef.current = isDirty;

  // =====================================================
  // LOAD EXISTING NOTE FROM DYNAMODB
  // =====================================================

  useEffect(() => {
    if (!isEditing) return;

    let active = true;

    async function loadExistingNote() {
      setLoading(true);
      setError("");

      try {
        const result = await getNote(noteId);

        if (!active) return;

        const savedNote = result.note || result;

        if (!savedNote || !savedNote.noteId) {
          throw new Error("Note not found.");
        }

        const savedContent = savedNote.content || "";

        setNoteText(savedContent);
        setNoteTitle(savedNoteTitle(savedNote));
        setOriginal({ title: savedNoteTitle(savedNote), text: savedContent, reminder: null });
        setLoading(false);

        const found = await listEventsAndSchedules()
          .then((items) => noteReminderOf(items, noteId) || { off: true }, () => null);
        if (!active || !found) return;
        savedReminderRef.current = found.off ? null : found;
        const loaded = found.off ? { on: false, date: "", time: "09:00" }
          : { on: true, date: found.startDate, time: found.reminderTime };
        setReminder(loaded);
        setOriginal((previous) => ({ ...previous, reminder: loaded }));
      } catch (err) {
        if (!active) return;

        setError(
          err.message || "Unable to load this note."
        );
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    loadExistingNote();

    return () => {
      active = false;
    };
  }, [isEditing, noteId]);

  // =====================================================
  // WARN BEFORE REFRESH OR TAB CLOSE
  // =====================================================

  useEffect(() => {
    const handleBeforeUnload = (event) => {
      if (
        dirtyRef.current &&
        !leavingRef.current
      ) {
        event.preventDefault();
        event.returnValue = "";
      }
    };

    window.addEventListener(
      "beforeunload",
      handleBeforeUnload
    );

    return () => {
      window.removeEventListener(
        "beforeunload",
        handleBeforeUnload
      );
    };
  }, []);

  // =====================================================
  // HANDLE BROWSER / ANDROID BACK
  // =====================================================

  useEffect(() => {
    const guardId = `notes-editor-${Date.now()}`;

    window.history.pushState(
      { ...window.history.state, familyKitNotesGuard: guardId },
      ""
    );

    const handlePopState = () => {
      if (leavingRef.current) return;

      if (dirtyRef.current) {
        window.history.pushState(
          { ...window.history.state, familyKitNotesGuard: guardId },
          ""
        );

        setShowUnsavedPopup(true);
      } else {
        leavingRef.current = true;

        navigate("/notes", {
          replace: true,
          state: { fromCategories },
        });
      }
    };

    window.addEventListener(
      "popstate",
      handlePopState
    );

    return () => {
      window.removeEventListener(
        "popstate",
        handlePopState
      );
    };
  }, [navigate, fromCategories]);

  // =====================================================
  // APP BACK BUTTON
  // =====================================================

  const handleBack = () => {
    if (isDirty) {
      setShowUnsavedPopup(true);
      return;
    }

    leavingRef.current = true;

    navigate("/notes", {
      replace: true,
      state: { fromCategories },
    });
  };

  // =====================================================
  // SAVE THE NOTE, THEN ITS REMINDER
  // =====================================================

  const handleSave = async () => {
    if (saving) return;
    if (!noteText.trim()) {
      setError("Please write your note before saving.");
      return;
    }
    if (reminder?.on && (!reminder.date || !reminder.time)) {
      setError("Choose a date and time for the reminder.");
      return;
    }

    setSaving(true);
    setError("");
    let noteSaved = false;
    try {
      const fields = { title: noteTitle.trim(), content: noteText.trim() };
      // After a failed reminder the note already exists, so trying again updates it.
      const { note } = savedIdRef.current ? await updateNote(savedIdRef.current, fields) : await createNote(fields);
      savedIdRef.current = note.noteId;
      noteSaved = true;

      const saved = savedReminderRef.current;
      if (reminder?.on) {
        const record = noteReminderRecord(note, reminder);
        if (!saved || ["title", "startDate", "reminderTime"].some((key) => saved[key] !== record[key])) {
          savedReminderRef.current = (await saveEvent(record, saved?.eventId)).event;
        }
      } else if (reminder && saved) {
        await deleteEvent(saved.eventId);
        savedReminderRef.current = null;
      }

      leavingRef.current = true;
      navigate(`/notes/record?noteId=${encodeURIComponent(note.noteId)}`, {
        replace: true,
        state: { fromCategories, message: isEditing ? "Note updated." : "Note saved." },
      });
    } catch (err) {
      setError(noteSaved ? "Your note is saved, but its reminder is not. Please try again."
        : err.message || "Unable to save your note. Please try again.");
      setSaving(false);
    }
  };

  // =====================================================
  // DISCARD UNSAVED CHANGES
  // =====================================================

  const handleDiscard = () => {
    leavingRef.current = true;
    setShowUnsavedPopup(false);

    navigate("/notes", {
      replace: true,
      state: { fromCategories },
    });
  };

  return (
    <main className="fk-note-editor-page">
      <div className="fk-note-editor-container">

        <header className="fk-note-editor-header fk-glass-header fk-glass-sticky">
          <button
            type="button"
            className="fk-note-editor-back"
            onClick={handleBack}
            aria-label="Back to My Notes"
          >
            <ChevronLeft size={24} strokeWidth={2.25} className="fk-back-icon" aria-hidden="true" />
          </button>

          <h1>
            {isEditing ? "Edit Notes" : "Add Notes Today"}
          </h1>
        </header>

        {loading ? (
          <section className="fk-note-editor-card">
            <p>Loading your saved note...</p>
          </section>
        ) : error && !noteText ? (
          <section className="fk-note-editor-card">
            <p role="alert">{error}</p>

            <button
              type="button"
              onClick={() => navigate("/notes", { state: { fromCategories } })}
            >
              Back to My Notes
            </button>
          </section>
        ) : (
          <>
            <section className="fk-note-editor-card">
              <div className="fk-note-editor-label">
                <FileText size={20} />
                <h2>
                  {isEditing
                    ? "Edit Your Notes"
                    : "Write Your Notes"}
                </h2>
              </div>

              <input
                className="fk-note-editor-title"
                aria-label="Title"
                placeholder="Title (optional)"
                value={noteTitle}
                onChange={(event) => setNoteTitle(event.target.value)}
                maxLength={120}
              />

              <textarea
                className="fk-note-editor-textarea"
                aria-label="Note"
                placeholder="Start writing your thoughts, important information or ideas here..."
                value={noteText}
                onChange={(event) => {
                  setNoteText(event.target.value);
                  setError("");
                }}
                maxLength={10000}
              />

              <div className="fk-note-editor-character-count">
                {noteText.length} / 10000 characters
              </div>
            </section>

            <section className="fk-note-editor-card fk-note-editor-reminder fk-events-form">
              {reminder ? <>
                <label className="fk-events-toggle">
                  <span>Remind me</span>
                  <input type="checkbox" role="switch" checked={reminder.on} onChange={(event) => setReminder({
                    ...reminder, on: event.target.checked, date: reminder.date || calendarHorizon(istDate(), 1),
                  })} />
                </label>
                {reminder.on && <>
                  <div className="fk-events-form-grid">
                    <label>Date<input type="date" value={reminder.date}
                      onChange={(event) => setReminder({ ...reminder, date: event.target.value })} /></label>
                    <label>Time (IST)<input type="time" value={reminder.time}
                      onChange={(event) => setReminder({ ...reminder, time: event.target.value })} /></label>
                  </div>
                  <small>{reminderPassed({ startDate: reminder.date, reminderTime: reminder.time, recurrence: "none" })
                    ? "This reminder time has already passed, so no phone alert will be sent."
                    : "Phone alerts are available in Profile & Settings → Manage Notifications."}</small>
                </>}
              </> : <small role="status">The reminder is loading or unavailable. Saving will not change it.</small>}
            </section>

            {error && (
              <p role="alert" style={{ color: "#b42323" }}>
                {error}
              </p>
            )}

            <button
              type="button"
              className="fk-note-editor-continue"
              onClick={handleSave}
              disabled={saving || !noteText.trim()}
            >
              <Save size={19} />
              {saving ? "Saving..." : isEditing ? "Save Changes" : "Save Note"}
            </button>
          </>
        )}
      </div>

      {showUnsavedPopup && (
        <div className="fk-note-details-modal-overlay">
          <div
            className="fk-note-details-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="editor-unsaved-title"
          >
            <div className="fk-note-details-modal-icon warning">
              <AlertCircle size={34} />
            </div>

            <h2 id="editor-unsaved-title">
              Note unsaved!
            </h2>

            <p>Do you want to go back?</p>

            <div className="fk-note-details-modal-actions">
              <button
                type="button"
                className="fk-note-details-modal-secondary"
                onClick={() =>
                  setShowUnsavedPopup(false)
                }
              >
                No
              </button>

              <button
                type="button"
                className="fk-note-details-modal-primary"
                onClick={handleDiscard}
              >
                Yes
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
