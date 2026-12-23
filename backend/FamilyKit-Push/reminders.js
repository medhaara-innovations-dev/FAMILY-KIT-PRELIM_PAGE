import { calendarHorizon, occurrenceList } from "./eventDates.js";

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

export function reminderTopic(event) {
  if (event.shared || event.familyEvent) return "family";
  return categoryTopics[event.category] || (event.kind === "reminder" ? "tasks" : "events");
}

export function getDueEventReminders(events, now, days = 30) {
  const local = new Date(now.getTime() + 330 * 60000).toISOString();
  const today = local.slice(0, 10);
  const time = local.slice(11, 16);
  const earliest = calendarHorizon(today, 1 - days);
  return occurrenceList(events, earliest, today)
    // A shared event exposes its schedule only. Never use the owner's personal alert time.
    .map(event => event.shared ? { ...event, reminderTime: event.allDay ? "09:00" : event.startTime } : event)
    .filter(event => !event.completed && event.reminderTime && event.startDate >= earliest &&
      (event.startDate < today || event.reminderTime <= time))
    .map(event => ({
      event,
      id: JSON.stringify([event.eventId, event.occurrenceDate || "", event.startDate, event.reminderTime]),
      group: event.startDate === today ? "Today" : "Earlier",
    }))
    .sort((a, b) => b.event.startDate.localeCompare(a.event.startDate) ||
      b.event.reminderTime.localeCompare(a.event.reminderTime));
}

export function pendingReminders(events, now, since) {
  return getDueEventReminders(events, now, 2).filter(({ event }) => {
    const at = Date.parse(event.startDate + "T" + event.reminderTime + ":00+05:30");
    return at >= since && at <= now.getTime();
  });
}
