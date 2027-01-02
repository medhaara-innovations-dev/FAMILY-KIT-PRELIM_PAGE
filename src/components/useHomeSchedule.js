import { useEffect, useState } from "react";
import { getStoredSessionSubject } from "../auth/sessionManager.js";
import { listEventsAndSchedules } from "../api/eventsApi.js";
import { scannerRequest } from "../api/documentScannerApi.js";
import { useReminderClock } from "../eventReminders.js";
import { homeSchedule, splitHomeSchedule } from "./homeSchedule.mjs";
import useDocuments from "./useDocuments.js";

const localDate = new Intl.DateTimeFormat("sv-SE");

// The last loaded items, in memory only and only for the signed-in account, so moving between Home and its View All
// screen shows them at once while they are checked again.
let last = {};
const remembered = () => last.subject && last.subject === getStoredSessionSubject() ? last : {};
function remember(part) {
  const subject = getStoredSessionSubject();
  if (subject) last = { ...remembered(), ...part, subject };
}

/** What Need Attention and Coming Up show, on Home and on its View All screen. */
export default function useHomeSchedule(enabled) {
  const { documents, error: documentError } = useDocuments(enabled, true, false, true);
  const [dueDocs, setDueDocs] = useState(() => remembered().dueDocs || []);
  const [dueStatus, setDueStatus] = useState("");
  const [events, setEvents] = useState(() => remembered().events || []);
  const [eventStatus, setEventStatus] = useState(() => remembered().events ? "" : "Loading events…");
  const clock = useReminderClock();
  const today = localDate.format(clock);

  useEffect(() => {
    if (!enabled || !documents) return;
    const controller = new AbortController();
    const { signal } = controller;
    const saved = documents.filter(doc => doc.scanStatus === "READY" && !doc.reviewPending);
    // Details normally come with the list; only those the service left out are asked for one by one.
    const loaded = saved.filter(doc => doc.extracted);
    const queue = saved.filter(doc => !doc.extracted);
    let failed = false;
    setDueStatus(queue.length && !remembered().dueDocs ? "Checking document due dates…" : "");
    async function load() {
      while (!signal.aborted && queue.length) {
        const doc = queue.shift();
        try {
          const details = await scannerRequest("/" + encodeURIComponent(doc.documentId), { signal });
          loaded.push({ ...doc, ...details });
        } catch {
          failed = true;
        }
      }
    }
    Promise.all(Array.from({ length: Math.min(4, queue.length) }, load)).then(() => {
      if (signal.aborted) return;
      setDueDocs(loaded);
      remember({ dueDocs: loaded });
      setDueStatus(failed ? "Some document due dates could not be checked." : "");
    });
    return () => controller.abort();
  }, [documents, enabled]);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const refresh = () => listEventsAndSchedules(controller.signal).then((list) => {
      if (controller.signal.aborted) return;
      setEvents(list);
      remember({ events: list });
      setEventStatus("");
    }).catch(() => {
      if (!controller.signal.aborted) setEventStatus("Unable to load events");
    });
    refresh();
    const onMessage = event => { if (event.data?.type === "familykit-push") refresh(); };
    const onResume = () => { if (!document.hidden) refresh(); };
    window.addEventListener("online", onResume);
    document.addEventListener("visibilitychange", onResume);
    navigator.serviceWorker?.addEventListener("message", onMessage);
    return () => {
      controller.abort();
      window.removeEventListener("online", onResume);
      document.removeEventListener("visibilitychange", onResume);
      navigator.serviceWorker?.removeEventListener("message", onMessage);
    };
  }, [enabled]);

  return { ...splitHomeSchedule(homeSchedule(events, dueDocs, today), today),
    clock, today, events, eventStatus, documents, documentError, dueDocs, dueStatus };
}
