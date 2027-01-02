import { formatEventDate, isNoteReminder, isSchedule } from "../eventDates.js";
import { clockTime, nextOccurrence, repeatText } from "./scheduleHelpers.mjs";

const UNTITLED = "Untitled Note"; // What the Notes API stores when the title is empty.
const TITLE_LIMIT = 120;
const COPY_LIMIT = 2000; // The longest notes field on an event or schedule.

export const savedNoteTitle = (note) => note.title && note.title !== UNTITLED ? note.title : "";

// A note without a title is called by its first line.
export function noteTitle(note) {
  const firstLine = (note.content || "").split("\n").map((line) => line.trim()).find(Boolean) || UNTITLED;
  return (savedNoteTitle(note) || firstLine).slice(0, TITLE_LIMIT);
}

export const noteReminderOf = (items, noteId) => items.find((item) => isNoteReminder(item) && item.noteId === noteId);

export const noteReminderRecord = (note, { date, time }) => ({
  title: noteTitle(note), startDate: date, endDate: date, startTime: time, endTime: time, allDay: false,
  kind: "note", category: "Notes", recurrence: "none", reminderTime: time, noteId: note.noteId,
});

// The form values when a note becomes an event or a schedule. The note itself is kept.
export const fromNote = (note, startDate) => ({
  title: noteTitle(note), notes: note.content.slice(0, COPY_LIMIT), startDate, noteId: note.noteId,
});

// Events and schedules made from a note, with the date to open each one on.
export function noteLinks(items, noteId, today) {
  return items.filter((item) => item.noteId === noteId && !isNoteReminder(item) && !item.shared).map((item) => {
    const open = item.recurrence === "none" ? item : nextOccurrence(item, today) || nextOccurrence(item, item.startDate) || item;
    const type = isSchedule(item) ? "Schedule" : "Event";
    const time = item.allDay ? "all day" : clockTime(open.startTime);
    return { item: open, path: isSchedule(item) ? "/schedules" : "/events",
      label: item.recurrence === "none" ? `${type} on ${formatEventDate(item.startDate)}, ${time}` : `${type} · ${repeatText(item)}, ${time}` };
  });
}
