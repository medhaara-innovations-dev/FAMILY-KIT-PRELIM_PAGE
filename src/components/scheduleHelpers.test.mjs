import test from "node:test";
import assert from "node:assert/strict";
import { completedEventList, occurrenceList, pastEventList } from "../eventDates.js";
import { getDueEventReminders, pendingReminders, reminderTopic } from "../../backend/FamilyKit-Push/reminders.js";
import { calendarItems, daySchedule, homeSchedule } from "./homeSchedule.mjs";
import { fromNote, noteLinks, noteReminderOf, noteReminderRecord, noteTitle } from "./noteHelpers.mjs";
import { activeSchedules, moveEventStart, reminderPassed, scheduleReminder, scheduleReminderChoice, scheduleReminderChoices, scheduleSections } from "./scheduleHelpers.mjs";

const today = "2027-01-02"; // Saturday
const item = (extra) => ({ eventId: "a", title: "Medicine", kind: "schedule", startDate: today, endDate: today,
  startTime: "09:00", endTime: "09:00", recurrence: "daily", reminderTime: "09:00", ...extra });
const dates = (event, from, to) => occurrenceList([event], from, to).map((entry) => entry.startDate);

test("daily and weekly repeats, last day, cancelled and moved days", () => {
  assert.deepEqual(dates(item(), "2026-12-30", "2027-01-04"), ["2027-01-02", "2027-01-03", "2027-01-04"]);
  assert.deepEqual(dates(item({ repeatUntil: "2027-01-03" }), today, "2027-02-01"), ["2027-01-02", "2027-01-03"]);
  const weekly = item({ recurrence: "weekly", weekdays: "135" });
  assert.deepEqual(dates(weekly, today, "2027-01-09"), ["2027-01-04", "2027-01-06", "2027-01-08"]);
  const changed = { ...weekly, exceptions: { "2027-01-04": { cancelled: true },
    "2027-01-06": { startDate: "2027-01-07", endDate: "2027-01-07", startTime: "10:00" } } };
  assert.deepEqual(dates(changed, today, "2027-01-09"), ["2027-01-07", "2027-01-08"]);
  assert.deepEqual(dates(item({ recurrence: "monthly", repeatUntil: "2027-02-10" }), today, "2027-06-01"), ["2027-01-02", "2027-02-02"]);
});

test("event reminders days before fire once, at the right minute", () => {
  const event = item({ kind: "special", recurrence: "none", startDate: "2027-01-05", endDate: "2027-01-05" });
  for (const [reminderDays, day] of [["", "05"], ["1", "04"], ["2", "03"], ["3", "02"]]) {
    const at = (time) => new Date(`2027-01-${day}T${time}+05:30`);
    const since = (now) => now.getTime() - 300000;
    assert.equal(pendingReminders([{ ...event, reminderDays }], at("08:59:00"), since(at("08:59:00"))).length, 0);
    assert.equal(pendingReminders([{ ...event, reminderDays }], at("09:00:30"), since(at("09:00:30"))).length, 1);
    assert.equal(pendingReminders([{ ...event, reminderDays }], at("09:06:00"), since(at("09:06:00"))).length, 0);
  }
  const week = { ...event, startDate: "2027-01-09", endDate: "2027-01-09", reminderDays: "7" };
  assert.equal(getDueEventReminders([week], new Date("2027-01-02T09:00:10+05:30"))[0].group, "Today");
});

test("existing reminder ids are unchanged, so nothing is re-sent", () => {
  const event = item({ kind: "reminder", recurrence: "none" });
  assert.equal(getDueEventReminders([event], new Date("2027-01-02T10:00:00+05:30"))[0].id,
    JSON.stringify(["a", "", today, "09:00"]));
});

test("missed days of a repeating schedule do not fill the bell, but midnight alerts are delivered", () => {
  const daily = item({ startDate: "2026-12-01", endDate: "2026-12-01", reminderTime: "23:59" });
  const now = new Date("2027-01-02T00:00:30+05:30");
  assert.equal(getDueEventReminders([daily], now).length, 0);
  assert.equal(pendingReminders([daily], now, now.getTime() - 300000).length, 1);
  assert.equal(getDueEventReminders([{ ...daily, reminderTime: "09:00" }], new Date("2027-01-02T10:00:00+05:30")).length, 1);
});

test("only the creator of a shared schedule is reminded", () => {
  const now = new Date("2027-01-02T09:00:30+05:30");
  assert.equal(getDueEventReminders([item({ shared: true })], now).length, 0);
  assert.equal(getDueEventReminders([item({ shared: true, kind: "special", recurrence: "none" })], now).length, 1);
});

test("family is reminded early and at the start of a shared event", () => {
  const shared = item({ kind: "special", recurrence: "none", startDate: "2027-01-05", endDate: "2027-01-05", startTime: "18:00",
    reminderTime: "10:00", reminderDays: "3", shared: true, familyEvent: true });
  const sent = (event, at) => { const now = new Date(at + "+05:30"); return pendingReminders([event], now, now.getTime() - 300000).length; };
  assert.equal(sent(shared, "2027-01-02T10:00:30"), 1);
  assert.equal(sent(shared, "2027-01-05T18:00:30"), 1);
  assert.equal(sent(shared, "2027-01-05T10:00:30"), 0);
  // A reminder on the day itself stays the creator's own.
  assert.equal(sent({ ...shared, reminderDays: "" }, "2027-01-05T10:00:30"), 0);
  assert.equal(sent({ ...shared, reminderDays: "", reminderTime: undefined }, "2027-01-05T18:00:30"), 1);
  assert.equal(sent({ ...shared, completed: true }, "2027-01-02T10:00:30"), 0);
  assert.equal(sent({ ...shared, kind: "schedule" }, "2027-01-02T10:00:30"), 0);
  const both = getDueEventReminders([shared], new Date("2027-01-05T19:00:00+05:30"));
  assert.equal(new Set(both.map(({ id }) => id)).size, 2);
});

test("relative reminders round trip, including across midnight", () => {
  assert.deepEqual(scheduleReminder("00:05", "10"), { reminderTime: "23:55", reminderDays: "1" });
  assert.deepEqual(scheduleReminder("09:00", "4320"), { reminderTime: "09:00", reminderDays: "3" });
  for (const startTime of ["00:00", "00:30", "09:00", "23:59"]) for (const [value] of scheduleReminderChoices) {
    assert.equal(scheduleReminderChoice({ startTime, ...scheduleReminder(startTime, value) }), value);
  }
});

test("warns only when a one-time reminder is already past", () => {
  const now = new Date("2027-01-02T12:00:00+05:30");
  const event = item({ recurrence: "none", startDate: "2027-01-04", reminderDays: "3" });
  assert.equal(reminderPassed(event, now), true);
  assert.equal(reminderPassed({ ...event, reminderDays: "1" }, now), false);
  assert.equal(reminderPassed({ ...event, recurrence: "daily" }, now), false);
});

test("29 February repeats on 28 February in other years", () => {
  const leap = item({ kind: "special", recurrence: "yearly", startDate: "2024-02-29", endDate: "2024-02-29" });
  assert.deepEqual(dates(leap, "2024-01-01", "2028-12-31"),
    ["2024-02-29", "2025-02-28", "2026-02-28", "2027-02-28", "2028-02-29"]);
});

test("past events include unmarked ones, newest first, with old repeats limited to a year", () => {
  const event = (eventId, startDate, extra) => item({ eventId, kind: "special", recurrence: "none", startDate, endDate: startDate, ...extra });
  const list = pastEventList([
    event("wedding", "2025-06-01"), event("done", "2026-12-20", { completed: true }), event("today", today),
    event("doneEarly", "2027-01-09", { completed: true }), event("trip", "2026-12-30", { endDate: "2027-01-03" }),
    event("birthday", "1960-12-25", { recurrence: "yearly", completedOccurrences: { "2020-12-25": true } }),
  ], today);
  assert.deepEqual(list.map((entry) => [entry.eventId, entry.startDate, Boolean(entry.completed)]), [
    ["doneEarly", "2027-01-09", true], ["birthday", "2026-12-25", false], ["done", "2026-12-20", true],
    ["wedding", "2025-06-01", false], ["birthday", "2020-12-25", true]]);
});

test("the end of an event follows its start", () => {
  const form = { startDate: today, endDate: today, startTime: "09:00", endTime: "10:30", allDay: false };
  const end = (changes, from = form) => { const next = moveEventStart(from, changes); return [next.endDate, next.endTime]; };
  assert.deepEqual(end({ startTime: "18:00" }), [today, "19:30"]);
  assert.deepEqual(end({ startTime: "23:30" }), [today, "23:59"]);
  assert.deepEqual(end({ startDate: "2027-01-05" }), ["2027-01-05", "10:30"]);
  assert.deepEqual(end({ startTime: "18:00" }, { ...form, endDate: "2027-01-03" }), ["2027-01-03", "10:30"]);
  assert.deepEqual(end({ startDate: "2027-01-03" }, { ...form, endDate: "2027-01-03", endTime: "08:00" }), ["2027-01-03", "09:00"]);
});

test("sections, home and counts", () => {
  const all = [
    item({ eventId: "daily", completedOccurrences: { [today]: true } }),
    item({ eventId: "late", recurrence: "none", startDate: "2026-12-30", endDate: "2026-12-30" }),
    item({ eventId: "soon", recurrence: "none", startDate: "2027-01-05", endDate: "2027-01-05" }),
    item({ eventId: "over", startDate: "2026-12-01", endDate: "2026-12-01", repeatUntil: "2026-12-10" }),
  ];
  const ids = (list) => list.map(({ eventId }) => eventId);
  const sections = scheduleSections(all, today);
  assert.deepEqual([ids(sections.today), ids(sections.overdue), ids(sections.upcoming), ids(sections.ended)],
    [["daily"], ["late"], ["daily", "soon"], ["over"]]);
  assert.equal(sections.upcoming[0].startDate, "2027-01-03");
  assert.deepEqual(ids(activeSchedules(all, today)), ["daily", "late", "soon"]);
  assert.deepEqual(ids(completedEventList(all)), ["daily"]);
  assert.deepEqual(ids(homeSchedule([item({ eventId: "x" }), all[2]], [], today)), ["x"]);
  assert.deepEqual([{}, { memberId: "m1", memberName: "Dad" }, { shared: true }].map((extra) =>
    homeSchedule([item(extra)], [], today)[0].label), [undefined, "Dad", "Shared by family"]);
});

test("calendar day: dots, payments and one schedule", () => {
  const bill = { documentId: "b", title: "Electricity", category: "Bills & Renewals", extracted: { dueDate: "10/01/2027" } };
  const all = [
    item({ eventId: "event", kind: "special", recurrence: "none", startDate: "2027-01-10", endDate: "2027-01-11" }),
    item({ eventId: "morning", completedOccurrences: {} }), item({ eventId: "evening", startTime: "17:00" }),
    item({ eventId: "note", kind: "note", recurrence: "none", noteId: "n" }),
  ];
  const month = calendarItems(all, [bill, { ...bill, documentId: "later", extracted: { dueDate: "10/03/2027" } }], today, "2027-01-01", "2027-01-31");
  assert.deepEqual(month.events.map(({ eventId }) => eventId), ["event"]);
  assert.deepEqual(month.payments.map(({ startDate, label }) => [startDate, label]), [["2027-01-10", "Payment due"]]);
  assert.equal(calendarItems(all, [{ ...bill, extracted: { dueDate: "10/03/2027" } }], today, "2027-03-01", "2027-03-31").payments.length, 1);
  const pick = (time, list = all, date = today) => { const { next, total } = daySchedule(list, date, today, time); return [next?.eventId, total]; };
  assert.deepEqual(pick("08:00"), ["morning", 2]);
  assert.deepEqual(pick("15:00"), ["evening", 2]);
  assert.deepEqual(pick("20:00"), ["evening", 2]);
  assert.deepEqual(pick("20:00", all, "2027-01-05"), ["morning", 2]);
  assert.deepEqual(pick("08:00", all.slice(1, 3).map((entry) => ({ ...entry, completedOccurrences: { [today]: true } }))), [undefined, 2]);
  assert.deepEqual(homeSchedule([all[3]], [], today), []);
});

test("notes: titles, reminders and links", () => {
  const note = { noteId: "n", title: "Untitled Note", content: "\n Renovation idea \nkitchen" };
  assert.equal(noteTitle(note), "Renovation idea");
  assert.equal(noteTitle({ ...note, title: "House" }), "House");
  assert.equal(fromNote({ ...note, content: "x".repeat(5000) }, today).notes.length, 2000);
  const record = { eventId: "r", ...noteReminderRecord(note, { date: today, time: "10:00" }) };
  const [due] = getDueEventReminders([record], new Date("2027-01-02T10:00:30+05:30"));
  assert.equal(reminderTopic(due.event), "notes");
  const items = [record, item({ eventId: "s", noteId: "n" }), item({ eventId: "e", kind: "special", recurrence: "none", noteId: "n" }), item({ eventId: "other" })];
  assert.equal(noteReminderOf(items, "n").eventId, "r");
  assert.deepEqual(noteLinks(items, "n", today).map(({ label, path }) => [label, path]), [
    ["Schedule · Every day, 9:00 AM", "/schedules"], ["Event on 2 Jan 2027, 9:00 AM", "/events"]]);
});
