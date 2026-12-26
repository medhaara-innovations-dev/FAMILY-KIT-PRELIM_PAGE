import { canonicalCategory } from "./documentCategoryLabels.mjs";
import { calendarHorizon, occurrenceList } from "../eventDates.js";
import { normalizedBirthDate } from "./extractedFieldDisplay.mjs";
import { dayNumber, premiumDueDay, premiumPaidThrough } from "./insurancePremiumSchedule.mjs";
import { reviewDocumentRows } from "./reviewDocumentFields.mjs";
import { savedDocumentRoute } from "./savedDocumentRoute.mjs";

export function homeSchedule(events, documents, today) {
  const end = calendarHorizon(today, 30);
  const inRange = date => date >= today && date <= end;
  const items = occurrenceList(events, today, end).filter(event => inRange(event.startDate) && !event.completed);
  const reminders = new Set(items.filter(item => item.kind === "reminder")
    .map(item => item.startDate + item.title.trim().toLowerCase()));
  for (const doc of documents) {
    if (doc.reviewPending || doc.customFields?.some(field => field.id === "familykit-bill-paid-date")) continue;
    const fields = doc.extracted || {};
    const title = doc.title || fields.title || doc.subcategory || doc.fileName || "Document";
    const dates = new Map();
    function add(value, label) {
      const date = normalizedBirthDate(value);
      if (date.length === 10 && inRange(date) && !dates.has(date)) dates.set(date, label);
    }
    if (fields.policy) {
      const policy = fields.policy;
      const due = premiumDueDay(policy, fields.documentType || doc.subcategory, fields.policyCaptions?.renewalDate, dayNumber(today),
        premiumPaidThrough(doc.customFields));
      if (Number.isFinite(due)) add(new Date(due * 86400000).toISOString().slice(0,10), "Insurance due");
      add(policy.renewalDate, "Insurance renewal");
      add(policy.expiryDate, "Policy expiry");
    }
    for (const { label, fieldKey, path } of reviewDocumentRows(fields)) {
      if (path[0] === "policy") continue;
      const key = [label, fieldKey].join(" ").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[._-]/g," ");
      const value = path.reduce((node, part) => node?.[part], fields);
      if (/\b(due date|pay(?:ment)? by|last date (?:for|of) payment|pay before|due on)\b/i.test(key)) add(value,"Payment due");
      else if (/\brenewal date\b/i.test(key)) add(value,"Renewal");
      else if (/\b(expiry date|expiration date|valid until|valid till)\b/i.test(key)) add(value,"Expiry");
    }
    for (const [startDate, label] of dates) {
      if (reminders.has(startDate + title.trim().toLowerCase())) continue;
      items.push({ startDate, title, label, kind:"reminder", eventId: "due-" + doc.documentId + startDate,
        route: canonicalCategory(doc.category) === "Invoice & Warranties"
          ? "/documents?" + new URLSearchParams({ section:"Invoice & Warranties", category:"1", record:doc.documentId })
          : savedDocumentRoute(doc) });
    }
  }
  return items.sort((a,b) => a.startDate.localeCompare(b.startDate));
}
