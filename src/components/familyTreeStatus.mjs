import { calendarHorizon, occurrenceList } from "../eventDates.js";

export const treeStatuses = [
  { id: "good", label: "All good" },
  { id: "review", label: "Needs review" },
  { id: "overdue", label: "Overdue" },
];

export function familyTreeStatus(documents, events, ownerId, today) {
  const status = new Map();
  function add(memberId, value) {
    if (!memberId) return;
    if (!status.has(memberId)) status.set(memberId, new Set());
    status.get(memberId).add(value);
  }

  for (const item of documents) {
    for (const reason of item.reasons || []) {
      const value = reason.code === "expiry"
        ? (reason.label === "Expired" ? "overdue" : "review")
        : ["review", "validation"].includes(reason.code) ? "review" : null;
      if (!value) continue;
      for (const memberId of [item.memberId, ...(item.linkedMemberIds || [])]) add(memberId, value);
    }
  }

  // Personal Events belong to the signed-in account. Family-wide reminders
  // have no individual assignee in the Events API.
  const personal = events.filter((event) => !event.familyEvent && !event.eventId?.startsWith("shared-") &&
    (event.kind === "reminder" || event.reminderTime) && !event.completed);
  const tomorrow = calendarHorizon(today, 1);
  const first = personal.reduce((date, event) => event.startDate < date ? event.startDate : date, today);
  for (const event of occurrenceList(personal, first, tomorrow)) {
    if (!event.completed && event.startDate <= tomorrow) {
      add(ownerId, event.endDate < today ? "overdue" : "review");
    }
  }
  return status;
}

export function summarizeTreeStatus(members, snapshot, complete) {
  const counts = { good: 0, review: 0, overdue: 0 };
  const byProfile = new Map();
  for (const member of members) {
    if (!member.attentionMemberId) continue;
    const active = snapshot?.get(member.attentionMemberId);
    if (!active?.size && !complete) continue;
    const statuses = active?.size ? treeStatuses.filter(({ id }) => active.has(id)) : [treeStatuses[0]];
    byProfile.set(member.id, statuses);
    for (const { id } of statuses) counts[id] += 1;
  }
  return { byProfile, counts };
}
