import { calendarHorizon, occurrenceList } from "../eventDates.js";

const DAY_MINUTES = 1440;
const istFormat = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Kolkata", dateStyle: "short", timeStyle: "short" });

export const istNow = (now = new Date()) => istFormat.format(now).replace(" ", "T");
export const istDate = (now) => istNow(now).slice(0, 10);

export const reminderDayChoices = [
  ["", "On the day"], ["1", "1 day before"], ["2", "2 days before"], ["3", "3 days before"], ["7", "1 week before"],
];

export const scheduleReminderChoices = [
  ["", "No reminder"], ["0", "At the time"], ["10", "10 minutes before"], ["60", "1 hour before"],
  ["1440", "1 day before"], ["2880", "2 days before"], ["4320", "3 days before"],
];

const minutesOf = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

// Moving an event's start keeps its length, and the end never comes before the start.
export function moveEventStart(form, changes) {
  const next = { ...form, ...changes };
  if (!next.endDate || next.endDate < next.startDate) next.endDate = next.startDate;
  if (next.allDay || next.endDate !== next.startDate || !next.startTime || !next.endTime) return next;
  if (form.endDate === form.startDate && form.startTime && form.endTime >= form.startTime) {
    const end = Math.min(minutesOf(next.startTime) + minutesOf(form.endTime) - minutesOf(form.startTime), DAY_MINUTES - 1);
    next.endTime = `${String(Math.floor(end / 60)).padStart(2, "0")}:${String(end % 60).padStart(2, "0")}`;
  } else if (next.endTime < next.startTime) next.endTime = next.startTime;
  return next;
}

// A schedule reminder is chosen relative to its start, and saved as a clock time and days before.
export function scheduleReminder(startTime, before) {
  if (before === "") return { reminderTime: "", reminderDays: "" };
  const total = minutesOf(startTime) - Number(before);
  const days = Math.max(0, Math.ceil(-total / DAY_MINUTES));
  const minutes = total + days * DAY_MINUTES;
  return {
    reminderTime: `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`,
    reminderDays: days ? String(days) : "",
  };
}

export function scheduleReminderChoice({ startTime, reminderTime, reminderDays }) {
  if (!reminderTime) return "";
  return String(minutesOf(startTime) - minutesOf(reminderTime) + Number(reminderDays || 0) * DAY_MINUTES);
}

export function reminderText({ reminderTime, reminderDays }) {
  const day = reminderDays ? reminderDayChoices.find(([value]) => value === reminderDays)?.[1] : "";
  return day ? `Reminder ${day}, ${reminderTime} IST` : `Reminder at ${reminderTime} IST`;
}

// Only a one-time item can have a reminder that will never come.
export function reminderPassed({ startDate, recurrence, reminderTime, reminderDays }, now) {
  if (recurrence !== "none" || !startDate || !reminderTime) return false;
  return `${calendarHorizon(startDate, -Number(reminderDays || 0))}T${reminderTime}` < istNow(now);
}

const weekdayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const weekdayOf = (date) => String(new Date(date).getUTCDay());

export function repeatText({ recurrence, weekdays, startDate }) {
  if (recurrence === "daily") return "Every day";
  if (recurrence === "weekly") {
    const days = weekdays || weekdayOf(startDate);
    return days.length === 7 ? "Every day" : [...days].map((day) => weekdayNames[day]).join(", ");
  }
  if (recurrence === "monthly") return "Every month";
  return recurrence === "yearly" ? "Every year" : "Once";
}

export function nextOccurrence(schedule, from) {
  // A year ahead covers every repeat, including one day a month.
  return occurrenceList([schedule], from, calendarHorizon(from, 366)).find((item) => item.startDate >= from);
}

// What the three tabs show. Each repeating schedule appears once in Upcoming, with its next date.
export function scheduleSections(schedules, today) {
  const todayItems = occurrenceList(schedules, today, today);
  const overdue = schedules.filter((item) => item.recurrence === "none" && !item.completed && item.startDate < today);
  const upcoming = [];
  const ended = [];
  const tomorrow = calendarHorizon(today, 1);
  for (const schedule of schedules) {
    if (schedule.recurrence === "none" && schedule.startDate <= today) continue;
    const next = schedule.recurrence === "none" ? schedule : nextOccurrence(schedule, tomorrow);
    if (next) {
      if (!next.completed || next.recurrence !== "none") upcoming.push(next);
    } else if (!todayItems.some(({ eventId }) => eventId === schedule.eventId)) ended.push(schedule);
  }
  const byDate = (a, b) => `${a.startDate}${a.startTime}`.localeCompare(`${b.startDate}${b.startTime}`);
  return { today: todayItems, overdue: overdue.sort(byDate), upcoming: upcoming.sort(byDate), ended };
}

export function activeSchedules(schedules, today) {
  return schedules.filter((item) => item.recurrence === "none" ? !item.completed : nextOccurrence(item, today));
}

export function personOf(item, members = []) {
  const name = members.find(({ memberId }) => memberId === item.memberId)?.name || item.memberName;
  if (item.shared) return name ? `${name} · Shared by family` : "Shared by family";
  return item.memberId ? name || "Family member" : "You (Self)";
}

export function eventProblem(form) {
  const time = (value) => form.allDay ? "" : value;
  return !form.title.trim() || (form.endDate || form.startDate) + time(form.endTime) < form.startDate + time(form.startTime)
    ? "Enter a title and an end date and time on or after the start." : "";
}

export function clockTime(time) {
  const [hour, minute] = time.split(":").map(Number);
  return `${hour % 12 || 12}:${String(minute).padStart(2, "0")} ${hour < 12 ? "AM" : "PM"}`;
}

export const isScheduleFor = (item, profileId, selfId) => !item.shared && (item.memberId || selfId) === profileId;
