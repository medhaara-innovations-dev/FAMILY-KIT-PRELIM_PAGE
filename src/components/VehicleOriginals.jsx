import { useEffect, useState } from "react";
import { CarFront } from "lucide-react";
import { scannerRequest } from "../api/documentScannerApi.js";
import { isVehicleRegistration, vehicleRecordTitle } from "./VehicleRecordCard.jsx";
import WarrantyOriginals from "./WarrantyOriginals.jsx";

const registrationField = /^(?:vehicle\s*)?registration\s*(?:number|no\.?|id)$|^(?:reg(?:n)?\.?|vehicle)\s*(?:number|no\.?)$/i;

export function registrationKey(extracted) {
  const row = (extracted?.details || []).find(({ fieldKey, label }) =>
    registrationField.test(fieldKey || "") || registrationField.test(label?.trim() || ""));
  const value = typeof row?.value === "string" ? row.value.toUpperCase().replace(/[\s-]+/g, "") : "";
  return /^(?=.*[A-Z])(?=.*\d)[A-Z0-9]{6,14}$/.test(value) ? value : "";
}

export const isPucDocument = (item) => /\bPUC(?:C)?\b|pollution under control/i.test(item.documentType || item.subcategory || "");

function documentName(item) {
  if (isVehicleRegistration(item)) return "Registration Certificate";
  if (isPucDocument(item)) return "PUC Certificate";
  return item.documentType || item.subcategory || item.fileName;
}

export function vehicleOriginalGroups(records, details) {
  const groups = new Map();
  for (const item of records.filter(isVehicleRegistration)) {
    const extracted = item.sharedDetails?.extracted || details[item.documentId];
    const plate = registrationKey(extracted);
    const key = plate && item.memberId ? JSON.stringify([item.memberId, plate]) : item.documentId;
    const original = { ...item, documentType: extracted?.documentType };
    const group = groups.get(key);
    if (group) group.documents.push(original);
    else groups.set(key, {
      card: { id: item.documentId, title: vehicleRecordTitle(item, extracted), device: { memberId: item.memberId } },
      documents: [original],
    });
  }
  for (const item of records) {
    if (isVehicleRegistration(item) || !item.memberId) continue;
    const extracted = item.sharedDetails?.extracted || details[item.documentId];
    const plate = registrationKey(extracted);
    if (plate) groups.get(JSON.stringify([item.memberId, plate]))?.documents.push({ ...item, documentType: extracted?.documentType });
  }
  return [...groups.values()];
}

const groupName = (card) => card.title;

export default function VehicleOriginals({ records, vehicleId, onOpenGroup, profileLabel }) {
  const [loaded, setLoaded] = useState(null);
  const requestKey = JSON.stringify(records.filter(item => !item.sharedSource).map(({ documentId, updatedAt }) => [documentId, updatedAt]));
  useEffect(() => {
    const request = new AbortController();
    const ids = JSON.parse(requestKey).map(([id]) => id);
    async function load() {
      const details = Object.create(null);
      let next = 0;
      let incomplete = false;
      async function worker() {
        while (next < ids.length && !request.signal.aborted) {
          const id = ids[next++];
          try {
            details[id] = (await scannerRequest(`/${encodeURIComponent(id)}`, { signal: request.signal })).extracted;
          } catch {
            incomplete = true;
          }
        }
      }
      await Promise.all(Array.from({ length: Math.min(ids.length, 4) }, worker));
      if (!request.signal.aborted) setLoaded({ requestKey, details, incomplete });
    }
    void load();
    return () => request.abort();
  }, [requestKey]);

  if (loaded?.requestKey !== requestKey) return <p role="status">Loading vehicle records...</p>;
  const groups = vehicleOriginalGroups(records, loaded.details);
  const group = groups.find((item) => item.documents.some(({ documentId }) => documentId === vehicleId));
  if (!group) return <p role="status">This vehicle is unavailable for the selected profile.</p>;
  return <>
    {loaded.incomplete && <p role="status">Some vehicle details could not load.</p>}
    <WarrantyOriginals key={vehicleId} group={group} others={groups.filter((item) => item !== group)}
      onOpenGroup={onOpenGroup} profileLabel={profileLabel} groupName={groupName} documentName={documentName}
      GroupIcon={CarFront} variant="fk-vehicle-originals" />
  </>;
}
