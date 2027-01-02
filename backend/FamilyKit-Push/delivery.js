import { createHash, ECDH } from "node:crypto";
import { isNoteReminder } from "./eventDates.js";
import { pendingReminders, reminderTopic, topics } from "./reminders.js";

export const hash = value => createHash("sha256").update(value).digest("hex");

export function validEndpoint(value) {
  if (typeof value !== "string" || value.length > 2048 || !URL.canParse(value)) return false;
  const url = new URL(value);
  return url.href === value && url.protocol === "https:" && !url.port && !url.username &&
    !url.password && !url.hash && url.pathname.length > 1 &&
    (["fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com"].includes(url.hostname)
      || url.hostname.endsWith(".notify.windows.com") || url.hostname.endsWith(".push.apple.com"));
}

export function validSubscription(subscription) {
  if (!validEndpoint(subscription?.endpoint)) return false;
  const { auth, p256dh } = subscription.keys || {};
  if (!/^[\w-]{22}$/.test(auth) || !/^[\w-]{87}$/.test(p256dh)) return false;
  try {
    const point = Buffer.from(p256dh, "base64url");
    return point[0] === 4 && ECDH.convertKey(point, "prime256v1").equals(point);
  } catch { return false; }
}

export function validTopics(selected) {
  return Array.isArray(selected) && selected.length <= Object.keys(topics).length &&
    selected.every(key => typeof key === "string" && Object.hasOwn(topics, key));
}

const dayText = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" });

// The words of an alert on a phone whose owner chose to see details: title, date and time, never the notes.
export function reminderDetails(event, now) {
  const title = (event.title || "").slice(0, 120);
  if (isNoteReminder(event)) return { title, text: "Note reminder" };
  const today = new Date(now.getTime() + 330 * 60000).toISOString().slice(0, 10);
  const days = (Date.parse(event.startDate) - Date.parse(today)) / 86400000;
  const day = days === 0 ? "Today" : days === 1 ? "Tomorrow" : dayText.format(new Date(event.startDate)).replace(",", "");
  const [hour, minute] = (event.startTime || "").split(":");
  const time = event.allDay || !minute ? "all day" : `${hour % 12 || 12}:${minute} ${hour < 12 ? "AM" : "PM"}`;
  return { title, text: [`${day}, ${time}`, days > 1 && `in ${days} days`, event.shared && "Shared by family"].filter(Boolean).join(" · ") };
}

export function dueMessages(events, device, now) {
  const since = Math.max(device.since, now.getTime() - 5 * 60000);
  return pendingReminders(events, now, since)
    .filter(({ event }) => device.topics.includes(reminderTopic(event)))
    .map(({ id, event }) => ({ topic: reminderTopic(event), tag: hash(id),
      ...(device.details === true && event.title && reminderDetails(event, now)) }));
}

export function changes(previous, current, selected) {
  return Object.keys(current).filter(topic => selected.includes(topic) && previous?.[topic] &&
    (["scans", "suggestions"].includes(topic) ? current[topic].some(value => !previous[topic].includes(value))
      : previous[topic] !== current[topic]))
    .map(topic => ({ topic, tag: hash(topic + previous[topic] + current[topic]) }));
}
