import { calendarHorizon, isNoteReminder, isSchedule, occurrenceList } from "./eventDates.js";

export const topics = {
  tasks: "Tasks and personal reminders",
  events: "Calendar events",
  work: "Work",
  health: "Health and appointments",
  occasions: "Birthdays, anniversaries and festivals",
  family: "Family events",
  bills: "Bills and renewals",
  insurance: "Insurance",
  documents: "Document reminders",
  notes: "Notes",
  sharing: "Document access changes",
  connections: "Family connections",
  scans: "Scan results",
  updates: "App Updates",
  suggestions: "Smart Suggestions",
};

export const notificationGroups = {
  reminders: ["tasks", "events", "work", "health", "occasions", "family", "bills", "insurance", "documents", "notes"],
  updates: ["updates"],
  suggestions: ["suggestions"],
};

const categoryTopics = {
  Work: "work", Health: "health", Birthday: "occasions", Anniversary: "occasions",
  Festival: "occasions", Family: "family", Insurance: "insurance",
  Bills: "bills", Documents: "documents", Notes: "notes",
};

// The longest "days before" choice; the Events API accepts 1, 2, 3 or 7.
const MAX_DAYS_BEFORE = 7;

export function reminderTopic(event) {
  if (isSchedule(event)) return "tasks";
  if (isNoteReminder(event)) return "notes";
  if (event.shared || event.familyEvent) return "family";
  return categoryTopics[event.category] || (event.kind === "reminder" ? "tasks" : "events");
}

// every: also return missed days of repeating schedules, which the bell hides so a daily
// schedule does not fill the list.
export function getDueEventReminders(events, now, days = 30, every = false) {
  const local = new Date(now.getTime() + 330 * 60000).toISOString();
  const today = local.slice(0, 10);
  const time = local.slice(11, 16);
  const earliest = calendarHorizon(today, 1 - days);
  // A shared schedule is visible to family, but only its creator is reminded.
  const own = events.filter(event => !(event.shared && isSchedule(event)));
  return occurrenceList(own, earliest, calendarHorizon(today, MAX_DAYS_BEFORE))
    // Family is alerted when a shared event starts, and also on the earlier day if its creator chose one.
    // The creator's own alert time on the day of the event stays private.
    .flatMap(event => event.shared ? [
      { ...event, reminderTime: event.allDay ? "09:00" : event.startTime, reminderDays: "" },
      ...(event.reminderDays ? [event] : []),
    ] : event)
    .filter(event => !event.completed && event.reminderTime)
    .map(event => ({
      event,
      date: event.reminderDays ? calendarHorizon(event.startDate, -Number(event.reminderDays)) : event.startDate,
      id: JSON.stringify([event.eventId, event.occurrenceDate || "", event.startDate, event.reminderTime,
        ...(event.reminderDays ? [event.reminderDays] : [])]),
    }))
    .filter(({ event, date }) => date >= earliest && (date < today || date === today && event.reminderTime <= time) &&
      (every || date === today || !isSchedule(event) || event.recurrence === "none"))
    .map(item => ({ ...item, group: item.date === today ? "Today" : "Earlier" }))
    .sort((a, b) => b.date.localeCompare(a.date) ||
      b.event.reminderTime.localeCompare(a.event.reminderTime));
}

export function pendingReminders(events, now, since) {
  return getDueEventReminders(events, now, 2, true).filter(({ event, date }) => {
    const at = Date.parse(date + "T" + event.reminderTime + ":00+05:30");
    return at >= since && at <= now.getTime();
  });
}
