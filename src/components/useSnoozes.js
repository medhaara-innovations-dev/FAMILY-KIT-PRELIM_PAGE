import { useCallback, useEffect, useState } from "react";
import { getStoredSessionSubject } from "../auth/sessionManager.js";
import { pushRequest } from "../api/pushApi.js";

// Snoozes of the signed-in account ({ id, until }), in memory only and shared by the screens that show reminders.
let current = { subject: null, list: [] };
const screens = new Set();

function publish(subject, list) {
  if (subject !== getStoredSessionSubject()) return;
  current = { subject, list };
  for (const update of screens) update(list);
}
const known = () => current.subject === getStoredSessionSubject() ? current.list : [];

async function request(action, data, signal) {
  const subject = getStoredSessionSubject();
  const { snoozes } = await pushRequest(action, data, signal);
  if (!signal?.aborted && Array.isArray(snoozes)) publish(subject, snoozes);
}

/** change(id, choice) snoozes a reminder (snoozeChoices in reminders.js); without a choice it cancels the snooze. */
export default function useSnoozes(enabled = true) {
  const [snoozes, setSnoozes] = useState(known);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    screens.add(setSnoozes);
    // Without an answer the reminders still show, only not as snoozed.
    const refresh = () => request("snoozes", {}, controller.signal).catch(() => {});
    const onMessage = (event) => { if (event.data?.type === "familykit-push") refresh(); };
    const onResume = () => { if (!document.hidden) refresh(); };
    refresh();
    document.addEventListener("visibilitychange", onResume);
    navigator.serviceWorker?.addEventListener("message", onMessage);
    return () => {
      controller.abort();
      screens.delete(setSnoozes);
      document.removeEventListener("visibilitychange", onResume);
      navigator.serviceWorker?.removeEventListener("message", onMessage);
    };
  }, [enabled]);
  const change = useCallback((id, choice) => request(choice ? "snooze" : "unsnooze", { id, choice }), []);
  return { snoozes, change };
}
