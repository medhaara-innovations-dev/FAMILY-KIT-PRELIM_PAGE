// Shared by the calendar UI and scheduled Web Push delivery.
const DAY = 86400000;

export function calendarDate(year, month, day) {
  return `${String(year).padStart(4, "0")}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export const isSchedule = (event) => event.kind === "schedule";
// A reminder set on a note. It only alerts; it is never listed as an event or a schedule.
export const isNoteReminder = (event) => event.kind === "note";

const monthIndex = (date) => date.getUTCFullYear() * 12 + date.getUTCMonth();

// Occurrences that were edited on their own, including ones moved to another date.
function addExceptions(results, { exceptions, completedOccurrences, ...base }, from, to) {
  for (const [occurrenceDate, change] of Object.entries(exceptions || {})) {
    if (base.repeatUntil && occurrenceDate > base.repeatUntil) continue;
    if (!change.cancelled && change.startDate <= to && change.endDate >= from) {
      results.push({ ...base, ...change, recurrence: base.recurrence, occurrenceDate, completed: Boolean(completedOccurrences?.[occurrenceDate]) });
    }
  }
}

export function occurrenceList(events, from, to, repeatLimit = to) {
  const results = [];
  for (const event of events) {
    const { exceptions, completedOccurrences, ...base } = event;
    if (base.recurrence === "none") {
      if (base.startDate <= to && base.endDate >= from) results.push(base);
      continue;
    }
    const start = Date.parse(base.startDate);
    const duration = Date.parse(base.endDate) - start;
    const limit = base.repeatUntil && base.repeatUntil < repeatLimit ? base.repeatUntil : repeatLimit;
    if (base.recurrence === "daily" || base.recurrence === "weekly") {
      const weekdays = base.recurrence === "daily" ? "0123456" : base.weekdays || String(new Date(start).getUTCDay());
      const lastDay = Date.parse(limit);
      for (let value = Math.max(start, Date.parse(from) - duration); value <= lastDay; value += DAY) {
        if (!weekdays.includes(new Date(value).getUTCDay())) continue;
        const date = new Date(value).toISOString().slice(0, 10);
        if (exceptions?.[date]) continue;
        results.push({ ...base, startDate: date, endDate: new Date(value + duration).toISOString().slice(0, 10),
          occurrenceDate: date, completed: Boolean(completedOccurrences?.[date]) });
      }
      addExceptions(results, event, from, to);
      continue;
    }
    const first = monthIndex(new Date(start));
    const earliest = monthIndex(new Date(Date.parse(from) - duration));
    const last = monthIndex(new Date(limit));
    const step = base.recurrence === "monthly" ? 1 : 12;
    const firstOccurrence = first + Math.max(0, Math.ceil((earliest - first) / step)) * step;
    for (let index = firstOccurrence; index <= last; index += step) {
      const year = Math.floor(index / 12);
      const month = index % 12;
      const originalDay = Number(base.startDate.slice(8));
      const endOfMonth = new Date(0);
      endOfMonth.setUTCFullYear(year, month + 1, 0);
      const lastDay = endOfMonth.getUTCDate();
      // A date the month does not have, such as 29 February, falls on its last day.
      const date = calendarDate(year, month, Math.min(originalDay, lastDay));
      const dateValue = Date.parse(date);
      if (date > limit || exceptions?.[date]) continue;
      const endDate = new Date(dateValue + duration).toISOString().slice(0, 10);
      if (endDate >= from) results.push({ ...base, startDate: date, endDate, occurrenceDate: date, completed: Boolean(completedOccurrences?.[date]) });
    }
    addExceptions(results, event, from, to);
  }
  return results.sort((a, b) => `${a.startDate}${a.startTime}`.localeCompare(`${b.startDate}${b.startTime}`));
}

export function completedEventList(events) {
  return events.flatMap((event) => {
    if (event.recurrence === "none") return event.completed ? [event] : [];
    return Object.keys(event.completedOccurrences || {}).flatMap((originalDate) => {
      const date = event.exceptions?.[originalDate]?.startDate || originalDate;
      return occurrenceList([event], date, date)
        .filter((item) => item.occurrenceDate === originalDate && item.completed);
    });
  }).sort((a, b) => b.startDate.localeCompare(a.startDate));
}

// Everything marked done, plus events that are over. Repeats that were never marked done go back
// one year, so a birthday saved with its birth year does not add an entry for every year since.
export function pastEventList(events, today) {
  const over = events.flatMap((event) => event.recurrence === "none" ? [event]
    : occurrenceList([event], calendarHorizon(today, -366), calendarHorizon(today, -1)))
    .filter((event) => !event.completed && event.endDate < today);
  return [...completedEventList(events), ...over]
    .sort((a, b) => `${b.startDate}${b.startTime}`.localeCompare(`${a.startDate}${a.startTime}`));
}

export function calendarHorizon(date, days) {
  return new Date(Date.parse(date) + days * DAY).toISOString().slice(0, 10);
}

export function countEventEntries(events, today) {
  let firstDate = today;
  for (const event of events) {
    if (event.startDate < firstDate) firstDate = event.startDate;
    for (const change of Object.values(event.exceptions || {})) {
      if (!change.cancelled && change.startDate < firstDate) firstDate = change.startDate;
    }
  }
  return occurrenceList(events, firstDate, "9999-12-31", calendarHorizon(today, 366)).length;
}

export function formatEventDate(date) {
  return new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(date));
}
