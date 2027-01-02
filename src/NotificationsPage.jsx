import FamilyBottomNav from "./components/FamilyBottomNav.jsx";

import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import {
  ChevronLeft,
  ListFilter,
  CalendarClock,
  AlarmClock,
  } from "lucide-react";

import { listEventsAndSchedules } from "./api/eventsApi.js";
import { formatEventDate, isNoteReminder, isSchedule } from "./eventDates.js";
import { bellReminders, getDueEventReminders, getReadReminderIds, markRemindersRead, snoozeText, useReminderClock } from "./eventReminders.js";
import useSnoozes from "./components/useSnoozes.js";
import { SnoozeChoices } from "./components/SnoozeReminder.jsx";
import { EventDialog } from "./components/EventDialog.jsx";
import "./EventsCalendarPage.css";
import "./NotificationsPage.css";
import { goBack } from "./components/documentReturn.js";

// =====================================================
// BOTTOM NAVIGATION ITEM
// =====================================================

// =====================================================
// NOTIFICATIONS PAGE
// =====================================================

export default function NotificationsPage() {
  const navigate = useNavigate();

  const hasSession = Boolean(sessionStorage.getItem("familykit_access_token") ||
    sessionStorage.getItem("familykit_refresh_token"));
  const [tab, setTab] = useState("all");
  const [events, setEvents] = useState([]);
  const [read, setRead] = useState(getReadReminderIds);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const now = useReminderClock();
  const target = new URLSearchParams(window.location.search).get("open");
  const { snoozes, change } = useSnoozes(hasSession);
  const [snoozing, setSnoozing] = useState(null);
  const [snoozeError, setSnoozeError] = useState("");
  const openedTarget = useRef(null);
  useEffect(() => {
    const refresh = e => { if (e.data?.type === "familykit-push") setRetry(value => value + 1); };
    navigator.serviceWorker?.addEventListener("message", refresh);
    return () => navigator.serviceWorker?.removeEventListener("message", refresh);
  }, []);

  useEffect(() => {
    if (!hasSession) {
      if (target) sessionStorage.setItem("familykit_pending_notice", target);
      navigate("/login", { replace: true });
      return;
    }
    const routes = { family: "/family", documents: "/documents", scanner: "/documents/scanner", settings: "/notification-settings", emergency: "/emergency-access" };
    if (Object.hasOwn(routes, target)) {
      navigate(routes[target], { replace: true });
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setError("");
    listEventsAndSchedules(controller.signal).then((records) => {
      if (!controller.signal.aborted) {
        setEvents(records);
        setRead(getReadReminderIds());
      }
    }).catch((failure) => {
      if (!controller.signal.aborted) setError(failure.message);
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [hasSession, navigate, retry, target]);

  useEffect(() => {
    // "snooze-…" comes from More times on an alert: show the choices instead of opening the reminder.
    const [, more, tag] = /^(snooze-)?([0-9a-f]{64})$/.exec(target || "") || [];
    if (!tag || !events.length || openedTarget.current === target) return;
    let active = true;
    const encoder = new TextEncoder();
    for (const item of getDueEventReminders(events, new Date(), 30, true)) {
      crypto.subtle.digest("SHA-256", encoder.encode(item.id)).then(bytes => {
        const key = Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, "0")).join("");
        if (!active || key !== tag) return;
        openedTarget.current = target;
        if (more) setSnoozing(item);
        else openReminder(item, true);
      });
    }
    return () => { active = false; };
  }, [events, target]);

  const reminders = bellReminders(events, now, snoozes);
  const isUnread = ({ readId, snoozedUntil }) => !snoozedUntil && !read.has(readId);
  const visible = reminders.filter((item) => tab === "all" || (tab === "unread" && isUnread(item)));

  function cancelSnooze(id) {
    setSnoozeError("");
    change(id).catch((failure) => setSnoozeError(failure.message));
  }

  function openReminder({ id, readId = id, event }, replace = false) {
    setRead(markRemindersRead([readId]));
    if (isNoteReminder(event)) {
      navigate(`/notes/record?noteId=${encodeURIComponent(event.noteId)}`, { replace });
      return;
    }
    navigate(isSchedule(event) ? "/schedules" : "/events", { replace, state: {
      eventDate: event.startDate, reminderEventId: event.eventId,
      reminderOccurrence: event.occurrenceDate,
    } });
  }

  if (!hasSession) return null;

  return (
    <div className="fk-notif-page">
      <div className="fk-notif-shell">

        {/* ==========================================
            FIXED TOP SECTION
            ========================================== */}

        <div className="fk-notif-fixed-top fk-glass-header fk-glass-sticky">

          {/* HEADER */}

          <header className="fk-notif-header">
            <button
              type="button"
              className="fk-notif-round"
              aria-label="Go back"
              onClick={() => goBack(navigate)}
            >
              <ChevronLeft size={24} strokeWidth={2.25} className="fk-back-icon" aria-hidden="true" />
            </button>

            <h1>Notifications</h1>

            <button
              type="button"
              className="fk-notif-round fk-notif-filter"
              aria-label="Show unread notifications"
              onClick={() => setTab("unread")}
            >
              <ListFilter size={15} />
            </button>
          </header>

          {/* ==========================================
              ALL / UNREAD / UPDATES TABS
              ========================================== */}

          <div
            className="fk-notif-tabs"
            role="tablist"
            aria-label="Notification filters"
          >
            {[
              ["all", "All"],
              ["unread", "Unread"],
            ].map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={tab === value}
                className={`fk-notif-tab ${
                  tab === value ? "is-active" : ""
                }`}
                onClick={() => setTab(value)}
              >
                {label}
              </button>
            ))}
          </div>

          {/* ==========================================
              FIXED TODAY ROW
              ========================================== */}

          <div className="fk-notif-today-row">
            <span>Today</span>

            <button
              type="button"
              onClick={() => setRead(markRemindersRead(reminders.filter(isUnread).map(({ readId }) => readId)))}
            >
              Mark all as read
            </button>
          </div>
        </div>

        {/* ==========================================
            SCROLLABLE NOTIFICATIONS ONLY
            ========================================== */}

        <main
          className="fk-notif-scroll"
          aria-label="Notification cards"
          key={tab}
        >
          {snoozeError && <p className="fk-notif-empty" role="alert">{snoozeError}</p>}

          {/* TODAY NOTIFICATIONS */}

          {visible
            .filter((item) => item.group === "Today")
            .map((item) => (
              <NotificationCard
                key={item.id}
                item={item}
                now={now} unread={isUnread(item)} onOpen={() => openReminder(item)}
                onSnooze={() => setSnoozing(item)} onCancel={() => cancelSnooze(item.id)}
              />
            ))}

          {/* EARLIER SECTION */}

          {visible.some(
            (item) => item.group === "Earlier"
          ) && (
            <h2 className="fk-notif-earlier">
              Earlier
            </h2>
          )}

          {/* EARLIER NOTIFICATIONS */}

          {visible
            .filter((item) => item.group === "Earlier")
            .map((item) => (
              <NotificationCard
                key={item.id}
                item={item}
                now={now} unread={isUnread(item)} onOpen={() => openReminder(item)}
                onSnooze={() => setSnoozing(item)} onCancel={() => cancelSnooze(item.id)}
              />
            ))}

          {/* EMPTY STATE */}

          {loading && <p className="fk-notif-empty" role="status">Loading reminders…</p>}
          {error && <p className="fk-notif-empty" role="alert">{error}{" "}
            <button type="button" onClick={() => setRetry((count) => count + 1)}>Retry</button>
          </p>}
          {!loading && !error && visible.length === 0 && (
            <p className="fk-notif-empty">
              No notifications here yet.
            </p>
          )}
        </main>
      </div>

      {/* ==========================================
          FIXED BOTTOM NAVIGATION
          ========================================== */}

      <FamilyBottomNav active="home" />

      {snoozing && <EventDialog title="Remind me again" onClose={() => setSnoozing(null)}>
        <div className="fk-snooze-sheet">
          <p>{snoozing.event.title}</p>
          <SnoozeChoices now={now} onChoose={async (choice) => { await change(snoozing.id, choice); setSnoozing(null); }} />
          <div className="fk-events-dialog-actions">
            <button type="button" className="fk-events-secondary" onClick={() => setSnoozing(null)}>Close</button>
          </div>
        </div>
      </EventDialog>}
    </div>
  );
}

// =====================================================
// NOTIFICATION CARD
// =====================================================

function NotificationCard({ item, now, unread, onOpen, onSnooze, onCancel }) {
  return (
    <div className="fk-notif-reminder">
      <button type="button" className="fk-notif-card fk-notif-reminder-card" onClick={onOpen}>
        <span className="fk-notif-card-icon violet"><CalendarClock size={16} aria-hidden="true" /></span>
        <span className="fk-notif-card-copy">
          <strong>{item.event.title}</strong>
          <small>{isSchedule(item.event) ? "Schedule" : isNoteReminder(item.event) ? "Note" : "Event"} {item.event.reminderDays
            ? <>on {formatEventDate(item.event.startDate)} · reminder {formatEventDate(item.date)}, {item.event.reminderTime} IST</>
            : <>reminder · {formatEventDate(item.event.startDate)} · {item.event.reminderTime} IST</>}</small>
          {item.snoozedUntil && <small className="fk-notif-snoozed">Snoozed until {snoozeText(item.snoozedUntil, now)}</small>}
        </span>
      </button>
      <button type="button" className="fk-notif-snooze" aria-label={`${item.snoozedUntil ? "Cancel snooze" : "Snooze"}: ${item.event.title}`}
        onClick={item.snoozedUntil ? onCancel : onSnooze}>
        {item.snoozedUntil ? "Cancel" : <><AlarmClock size={14} aria-hidden="true" />Snooze</>}
      </button>
      {unread && <span className="fk-notif-unread-dot" aria-label="Unread" />}
    </div>
  );
}
