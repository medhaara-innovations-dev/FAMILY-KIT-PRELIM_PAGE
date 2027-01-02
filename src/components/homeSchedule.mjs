import { calendarHorizon, isNoteReminder, isSchedule, occurrenceList } from "../eventDates.js";
import { normalizedBirthDate } from "./extractedFieldDisplay.mjs";
import { OVERDUE_DAYS, dayNumber, missedPremiumDay, premiumDueDay, premiumPaidThrough } from "./insurancePremiumSchedule.mjs";
import { reviewDocumentRows } from "./reviewDocumentFields.mjs";
import { isRecurringBill, savedDocumentRoute } from "./savedDocumentRoute.mjs";

export function homeSchedule(events, documents, today) {
  const end = calendarHorizon(today, 30);
  const inRange = date => date >= today && date <= end;
  const items = occurrenceList(events, today, end).filter(event => inRange(event.startDate) && !event.completed && !isNoteReminder(event) &&
    // Schedules often repeat daily, so Home shows only the ones for today.
    (!isSchedule(event) || event.startDate === today))
    .map(event => event.shared || event.memberId
      ? { ...event, label: event.memberName || (event.shared ? "Shared by family" : "Family member") } : event);
  items.push(...dueItems(documents, items, today, inRange, calendarHorizon(today, -OVERDUE_DAYS)));
  return items.sort((a,b) => a.startDate.localeCompare(b.startDate));
}

// Overdue, today and tomorrow need attention; everything later is coming up. An item is never in both.
export function splitHomeSchedule(items, today) {
  const tomorrow = calendarHorizon(today, 1);
  return { attention: items.filter(item => item.startDate <= tomorrow), comingUp: items.filter(item => item.startDate > tomorrow) };
}

// Items in date order, under Overdue, Today, Tomorrow or their date.
export function groupHomeItems(items, today) {
  const names = { [today]: "Today", [calendarHorizon(today, 1)]: "Tomorrow" };
  const groups = [];
  for (const item of items) {
    const date = item.startDate < today ? "" : item.startDate;
    if (groups.at(-1)?.date !== date) groups.push({ date, name: date ? names[date] : "Overdue", items: [] });
    groups.at(-1).items.push(item);
  }
  return groups;
}

// Unpaid bills, premiums, renewals and expiries from saved documents, unless the calendar already has a reminder for one.
// From overdueFrom until today only what the member can mark as paid is kept: bills and insurance premiums.
function dueItems(documents, events, today, inRange, overdueFrom) {
  const items = [];
  const reminders = new Set(events.filter(item => item.kind === "reminder")
    .map(item => item.startDate + item.title.trim().toLowerCase()));
  for (const doc of documents) {
    if (doc.reviewPending || doc.customFields?.some(field => field.id === "familykit-bill-paid-date")) continue;
    const fields = doc.extracted || {};
    const title = doc.title || fields.title || doc.subcategory || doc.fileName || "Document";
    const dates = new Map();
    function add(value, label, payable) {
      const date = normalizedBirthDate(value);
      const overdue = payable && overdueFrom && date >= overdueFrom && date < today;
      if (date.length === 10 && (overdue || inRange(date)) && !dates.has(date)) dates.set(date, label);
    }
    if (fields.policy) {
      const policy = fields.policy;
      const terms = [policy, fields.documentType || doc.subcategory, fields.policyCaptions?.renewalDate, dayNumber(today),
        premiumPaidThrough(doc.customFields)];
      for (const due of [overdueFrom ? missedPremiumDay(...terms) : NaN, premiumDueDay(...terms)]) {
        if (Number.isFinite(due)) add(new Date(due * 86400000).toISOString().slice(0,10), "Insurance due", true);
      }
      add(policy.renewalDate, "Insurance renewal");
      add(policy.expiryDate, "Policy expiry");
    }
    for (const { label, fieldKey, path } of reviewDocumentRows(fields)) {
      if (path[0] === "policy") continue;
      const key = [label, fieldKey].join(" ").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[._-]/g," ");
      const value = path.reduce((node, part) => node?.[part], fields);
      if (/\b(due date|pay(?:ment)? by|last date (?:for|of) payment|pay before|due on)\b/i.test(key)) add(value,"Payment due",isRecurringBill(doc));
      else if (/\brenewal date\b/i.test(key)) add(value,"Renewal");
      else if (/\b(expiry date|expiration date|valid until|valid till)\b/i.test(key)) add(value,"Expiry");
    }
    for (const [startDate, label] of dates) {
      if (reminders.has(startDate + title.trim().toLowerCase())) continue;
      items.push({ startDate, title, label, kind:"reminder", eventId: "due-" + doc.documentId + startDate,
        route: isRecurringBill(doc)
          ? "/documents?" + new URLSearchParams({ section:"Bills & Renewals", category:"1", record:doc.documentId })
          // The Insurance cards are where a missed premium is marked as paid.
          : fields.policy && startDate < today && overdueFrom ? "/documents?section=Insurance&category=1" : savedDocumentRoute(doc) });
    }
  }
  return items;
}

// What the Home calendar marks with a dot between two dates.
export function calendarItems(all, documents, today, from, to) {
  const events = occurrenceList(all.filter(item => !isSchedule(item) && !isNoteReminder(item)), from, to);
  return { events, payments: dueItems(documents, events, today, date => date >= from && date <= to) };
}

// The one schedule worth showing for a day: today, the next one still to do, or else the latest one missed.
export function daySchedule(all, date, today, time) {
  const items = occurrenceList(all.filter(isSchedule), date, date);
  const open = items.filter(item => !item.completed);
  const next = date !== today ? open[0] : open.find(item => item.startTime >= time) || open.at(-1);
  return { total: items.length, next };
}
