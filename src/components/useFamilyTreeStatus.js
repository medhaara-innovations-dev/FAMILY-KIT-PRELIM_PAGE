import { useEffect, useState } from "react";
import { scannerAvailable, scannerRequest } from "../api/documentScannerApi.js";
import { DOCUMENT_SAVED } from "../api/documentsApi.js";
import { listEvents } from "../api/eventsApi.js";
import { familyTreeStatus } from "./familyTreeStatus.mjs";

const indiaDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Kolkata" });

export default function useFamilyTreeStatus(ownerId) {
  const [snapshot, setSnapshot] = useState(null);
  const [complete, setComplete] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => {
    if (!ownerId) return;
    let controller;
    let timer;
    async function refresh() {
      clearTimeout(timer);
      controller?.abort();
      controller = new AbortController();
      const { signal } = controller;
      let pending = false;
      try {
        const [documents, events] = await Promise.allSettled([
          scannerAvailable ? scannerRequest("?attention=1", { signal }) : Promise.reject(new Error("Scanner unavailable")),
          listEvents(signal),
        ]);
        if (signal.aborted) return;
        const validDocuments = Array.isArray(documents.value?.attention);
        const validEvents = Array.isArray(events.value);
        setSnapshot(familyTreeStatus(validDocuments ? documents.value.attention : [],
          validEvents ? events.value : [], ownerId, indiaDate.format(new Date())));
        setComplete(validDocuments && validEvents);
        setError(!validDocuments || !validEvents);
        pending = documents.value?.pending;
      } catch {
        if (!signal.aborted) {
          setSnapshot(null);
          setComplete(false);
          setError(true);
        }
      } finally {
        if (!signal.aborted) timer = setTimeout(refresh, pending ? 3000 : 30000);
      }
    }
    refresh();
    window.addEventListener(DOCUMENT_SAVED, refresh);
    window.addEventListener("focus", refresh);
    return () => {
      controller?.abort();
      clearTimeout(timer);
      window.removeEventListener(DOCUMENT_SAVED, refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [ownerId]);
  return { snapshot, complete, error };
}
