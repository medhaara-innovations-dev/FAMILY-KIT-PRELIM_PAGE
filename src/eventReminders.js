import { useEffect, useState } from "react";
import { getStoredSessionSubject } from "./auth/sessionManager.js";
export { bellReminders, getDueEventReminders, snoozeChoices, snoozeText, snoozeUntil } from "../backend/FamilyKit-Push/reminders.js";

const storagePrefix = "familykit_event_reminders_read:";

export function useReminderClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const refresh = () => setNow(new Date());
    const timer = window.setInterval(refresh, 15000);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, []);
  return now;
}

function readKey() {
  const subject = getStoredSessionSubject();
  return subject ? storagePrefix + subject : null;
}

export function getReadReminderIds() {
  const key = readKey();
  try {
    const ids = key ? JSON.parse(sessionStorage.getItem(key)) : null;
    return new Set(Array.isArray(ids) ? ids : []);
  } catch {
    return new Set();
  }
}

export function markRemindersRead(ids) {
  const read = getReadReminderIds();
  for (const id of ids) read.add(id);
  const key = readKey();
  if (key) {
    try {
      sessionStorage.setItem(key, JSON.stringify([...read]));
    } catch {
      // The current screen can still update if session storage is unavailable.
    }
  }
  return read;
}
