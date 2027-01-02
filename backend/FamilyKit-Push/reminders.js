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

// Snooze: "remind me again later". It belongs to one person and never changes the event.
export const snoozeChoices = { "10m": "10 minutes", "1h": "1 hour", evening: "This evening, 6 PM", tomorrow: "Tomorrow, 9 AM" };

const IST = 330 * 60000;
const istDate = value => new Date(value + IST).toISOString().slice(0, 10);

/** When a snooze chosen now ends, in milliseconds, or null when the choice is not possible (this evening after 6 PM). */
export function snoozeUntil(choice, now) {
  const at = now.getTime();
  if (choice === "10m") return at + 10 * 60000;
  if (choice === "1h") return at + 60 * 60000;
  if (choice === "tomorrow") return Date.parse(calendarHorizon(istDate(at), 1) + "T09:00:00+05:30");
  const evening = Date.parse(istDate(at) + "T18:00:00+05:30");
  return choice === "evening" && evening > at ? evening : null;
}

export function snoozeText(until, now) {
  const [hour, minute] = new Date(until + IST).toISOString().slice(11, 16).split(":");
  const time = `${hour % 12 || 12}:${minute} ${hour < 12 ? "AM" : "PM"}`;
  return istDate(until) === istDate(now.getTime()) ? time : `tomorrow, ${time}`;
}

// A reminder at most 30 days old can be snoozed until tomorrow. One that was completed, deleted or given another
// time is no longer found under its id, which also ends its snooze.
const snoozable = (events, now) => getDueEventReminders(events, now, 32, true);

/** The bell's reminders with their snoozes ({ id, until }). After a snooze the reminder is new again, so its read mark changes. */
export function bellReminders(events, now, snoozes = [], every = false) {
  const ends = new Map(snoozes.map(({ id, until }) => [id, until]));
  const shown = new Set(getDueEventReminders(events, now, 30, every).map(({ id }) => id));
  const order = item => item.returned ? new Date(item.returned + IST).toISOString().slice(0, 16) : `${item.date}T${item.event.reminderTime}`;
  return snoozable(events, now).filter(({ id }) => shown.has(id) || ends.has(id)).map(item => {
    const until = ends.get(item.id);
    if (!until) return { ...item, readId: item.id };
    if (until > now.getTime()) return { ...item, readId: item.id, snoozedUntil: until };
    return { ...item, readId: `${item.id}@${until}`, returned: until, group: istDate(until) === istDate(now.getTime()) ? "Today" : "Earlier" };
  }).sort((a, b) => order(b).localeCompare(order(a)));
}

/** Reminders whose snooze ended between since and now. */
export function endedSnoozes(events, now, since, snoozes) {
  const ended = new Map(snoozes.filter(({ until }) => until >= since && until <= now.getTime()).map(({ id, until }) => [id, until]));
  if (!ended.size) return [];
  return snoozable(events, now).filter(({ id }) => ended.has(id)).map(item => ({ ...item, until: ended.get(item.id) }));
}
