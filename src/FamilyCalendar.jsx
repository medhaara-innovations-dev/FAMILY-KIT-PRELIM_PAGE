
import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { calendarDate, formatEventDate } from "./eventDates.js";
import { calendarItems, daySchedule } from "./components/homeSchedule.mjs";
import { clockTime, istNow } from "./components/scheduleHelpers.mjs";
import "./FamilyCalendar.css";

const TIME_ZONE = "Asia/Kolkata";

const formatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const monthFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC",
  month: "long",
  year: "numeric",
});

function indianDate() {
  const parts = Object.fromEntries(
    formatter
      .formatToParts(new Date())
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, Number(part.value)])
  );

  return {
    year: parts.year,
    month: parts.month - 1,
    day: parts.day,
  };
}

const dayFormatter = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" });

function DayItem({ item, detail, onOpen }) {
  return (
    <button type="button" className="fk-calendar-item" onClick={() => onOpen(item)}>
      <strong>{item.title}</strong><small>{detail}</small>
    </button>
  );
}

// The important things on one day: what to pay, the events, and a single schedule.
function DaySummary({ date, today, events, payments, schedule, status, onOpen, onOpenSchedules, onAddEvent }) {
  const eventTime = (item) => item.completed ? "Completed" : item.allDay ? "All day"
    : item.startDate < date ? "Ongoing" : clockTime(item.startTime);
  return (
    <section className="fk-calendar-summary" aria-live="polite" aria-label={`Plans for ${formatEventDate(date)}`}>
      <h3>{date === today && "Today, "}{dayFormatter.format(new Date(date))}</h3>
      {payments.length > 0 && <><h4>Payments and renewals</h4>
        {payments.map((item) => <DayItem key={item.eventId} item={item} detail={item.label} onOpen={onOpen} />)}</>}
      {events.length > 0 && <><h4>Events</h4>
        {events.map((item) => <DayItem key={item.eventId + (item.occurrenceDate || "")} item={item} detail={eventTime(item)} onOpen={onOpen} />)}</>}
      {schedule.total > 0 && <><h4>Schedules</h4>
        {schedule.next ? <DayItem item={schedule.next} detail={clockTime(schedule.next.startTime)} onOpen={onOpen} />
          : <p>{schedule.total === 1 ? "Done" : `All ${schedule.total} done`}</p>}
        {(schedule.total > 1 || !schedule.next) && <button type="button" className="fk-calendar-more" onClick={() => onOpenSchedules(date)}>
          {schedule.total > 1 ? `View all ${schedule.total} schedules` : "View schedule"} <ChevronRight size={15} aria-hidden="true" />
        </button>}</>}
      {!payments.length && !events.length && !schedule.total && !status && <p>Nothing planned.</p>}
      {status && <p role="status">{status}</p>}
      <button type="button" className="fk-calendar-more" onClick={() => onAddEvent(date)}><Plus size={15} aria-hidden="true" /> Add event</button>
    </section>
  );
}

function monthKey(date) {
  return date.year * 12 + date.month;
}

function fromMonthKey(key) {
  return {
    year: Math.floor(key / 12),
    month: ((key % 12) + 12) % 12,
  };
}

export default function FamilyCalendar({ items, documents, status, onClose, onOpen, onOpenSchedules, onAddEvent }) {
  const [today, setToday] = useState(indianDate);

  const [selectedMonth, setSelectedMonth] = useState(
    () => monthKey(indianDate())
  );

  const [followingToday, setFollowingToday] = useState(true);
  const [pickedDate, setPickedDate] = useState("");

  const dialogRef = useRef(null);
  const todayRef = useRef(today);

  // Keep the calendar synchronized with Indian time.
  useEffect(() => {
    const refresh = () => {
      const next = indianDate();
      const previous = todayRef.current;

      if (
        next.year !== previous.year ||
        next.month !== previous.month ||
        next.day !== previous.day
      ) {
        todayRef.current = next;
        setToday(next);

        // Automatically switch months unless the user
        // has manually navigated to another month.
        if (followingToday) {
          setSelectedMonth(monthKey(next));
        }
      }
    };

    refresh();

    const interval = window.setInterval(refresh, 15000);

    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [followingToday]);

  // Close when Escape is pressed.
  useEffect(() => {
    const handleKey = (event) => {
      if (event.key === "Escape") {
        onClose();
      }
    };

    document.addEventListener("keydown", handleKey);
    dialogRef.current?.focus();

    return () => {
      document.removeEventListener("keydown", handleKey);
    };
  }, [onClose]);

  const { year, month } = fromMonthKey(selectedMonth);

  const firstDay = new Date(
    Date.UTC(year, month, 1)
  ).getUTCDay();

  const daysInMonth = new Date(
    Date.UTC(year, month + 1, 0)
  ).getUTCDate();
  const now = istNow();
  const todayKey = now.slice(0, 10);
  const monthPrefix = calendarDate(year, month, 1).slice(0, 7);
  // Opens on today; another month shows its summary once a date is tapped.
  const selectedDate = pickedDate || (todayKey.startsWith(monthPrefix) ? todayKey : "");
  const monthItems = calendarItems(items, documents, todayKey, calendarDate(year, month, 1), calendarDate(year, month, daysInMonth));
  const eventsOn = (date) => monthItems.events.filter((event) => event.startDate <= date && event.endDate >= date);
  const paymentsOn = (date) => monthItems.payments.filter((item) => item.startDate === date);

  const totalCells =
    Math.ceil((firstDay + daysInMonth) / 7) * 7;

  const cells = Array.from(
    { length: totalCells },
    (_, index) => {
      const day = index - firstDay + 1;

      return day >= 1 && day <= daysInMonth
        ? day
        : null;
    }
  );

  function navigateMonth(delta) {
    setFollowingToday(false);
    setPickedDate("");
    setSelectedMonth((current) => current + delta);
  }

  function handleOutsidePointerDown(event) {
    if (event.target === event.currentTarget) {
      onClose();
    }
  }

  return (
    <div
      className="fk-calendar-backdrop"
      onPointerDown={handleOutsidePointerDown}
    >
      <section
        ref={dialogRef}
        tabIndex={-1}
        className="fk-calendar-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="FamilyKit calendar"
      >
        <header className="fk-calendar-header">
          <button
            type="button"
            aria-label="Previous month"
            onClick={() => navigateMonth(-1)}
          >
            <ChevronLeft size={21} />
          </button>

          <h2>
            {monthFormatter.format(
              new Date(Date.UTC(year, month, 1))
            )}
          </h2>

          <button
            type="button"
            aria-label="Next month"
            onClick={() => navigateMonth(1)}
          >
            <ChevronRight size={21} />
          </button>
        </header>

        <div
          className="fk-calendar-weekdays"
          aria-hidden="true"
        >
          {[
            "Sun",
            "Mon",
            "Tue",
            "Wed",
            "Thu",
            "Fri",
            "Sat",
          ].map((day) => (
            <span key={day}>{day}</span>
          ))}
        </div>

        <div className="fk-calendar-grid">
          {cells.map((day, index) => {
            const date = day === null ? "" : calendarDate(year, month, day);
            const hasEvent = date && eventsOn(date).length > 0;
            const hasPayment = date && paymentsOn(date).length > 0;
            const isToday =
              day !== null &&
              year === today.year &&
              month === today.month &&
              day === today.day;

            return (
              <div
                key={index}
                className="fk-calendar-cell"
              >
                {day !== null && (
                  <button
                    type="button"
                    className={
                      isToday
                        ? "fk-calendar-day fk-calendar-today"
                        : "fk-calendar-day"
                    }
                    aria-label={`${formatEventDate(date)}${hasEvent ? ", has events" : ""}${hasPayment ? ", has payments or renewals" : ""}`}
                    aria-pressed={date === selectedDate}
                    aria-current={
                      isToday ? "date" : undefined
                    }
                    onClick={() => setPickedDate(date)}
                  >
                    {day}
                    {(hasEvent || hasPayment) && <span className="fk-calendar-dots" aria-hidden="true">
                      {hasEvent && <i />}{hasPayment && <i className="is-payment" />}
                    </span>}
                  </button>
                )}
              </div>
            );
          })}
        </div>
        <p className="fk-calendar-legend" aria-hidden="true"><i /> Event <i className="is-payment" /> Payment or renewal</p>
        {selectedDate && <DaySummary date={selectedDate} today={todayKey} events={eventsOn(selectedDate)}
          payments={paymentsOn(selectedDate)} schedule={daySchedule(items, selectedDate, todayKey, now.slice(11))}
          status={status} onOpen={onOpen} onOpenSchedules={onOpenSchedules} onAddEvent={onAddEvent} />}
      </section>
    </div>
  );
}
