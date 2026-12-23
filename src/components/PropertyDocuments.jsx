import { useEffect, useState } from "react";
import { ChevronRight, Houses } from "lucide-react";
import { scannerRequest } from "../api/documentScannerApi.js";
import { SELF_PROFILE_ID } from "../api/profilePicturesApi.js";
import { FullDocumentViewer } from "./SavedDocumentPreview.jsx";
import WarrantyOriginals from "./WarrantyOriginals.jsx";
import VehicleRecordActions from "./VehicleRecordActions.jsx";
import "./PropertyDocuments.css";

function originalFormat(item) {
  const format = item.mime || item.contentType || "";
  if (format === "application/pdf" || /\.pdf$/i.test(item.fileName || "")) return "PDF";
  if (format.startsWith("image/") || /\.(?:jpe?g|png|webp|heic|gif|tiff?)$/i.test(item.fileName || "")) return "IMG";
  return "";
}

const originalName = (item) => item.propertyDocumentName;
const groupName = (card) => card.title;

export default function PropertyDocuments({ records, profiles, selfName, groupId, originalId, onOpen,
  originalUrl, actionsOpen, closeActions, onManage }) {
  const [loaded, setLoaded] = useState(null);
  const requestKey = JSON.stringify(records.filter((item) => item.scanStatus === "READY" && !item.sharedSource)
    .map(({ documentId, updatedAt }) => [documentId, updatedAt]));

  useEffect(() => {
    const controller = new AbortController();
    const ids = JSON.parse(requestKey);
    const details = new Map();
    let index = 0;
    async function load() {
      while (index < ids.length && !controller.signal.aborted) {
        const [id] = ids[index++];
        try {
          const { extracted } = await scannerRequest(`/${encodeURIComponent(id)}`, { signal: controller.signal });
          details.set(id, extracted);
        } catch {
          // Keep the saved document accessible if scan details are unavailable.
        }
      }
    }
    Promise.all(Array.from({ length: Math.min(4, ids.length) }, load)).then(() => {
      if (!controller.signal.aborted) setLoaded({ requestKey, details });
    });
    return () => controller.abort();
  }, [requestKey]);

  const groups = new Map();
  for (const item of records) {
    const extracted = item.sharedDetails?.extracted || (loaded?.requestKey === requestKey ? loaded.details.get(item.documentId) : undefined);
    const valueOf = (key) => String(extracted?.details?.find(({ fieldKey }) => fieldKey === key)?.value ?? "").trim();
    const identifier = valueOf("propertyId");
    const key = identifier && item.memberId
      ? JSON.stringify([item.memberId, identifier.toUpperCase()]) : item.documentId;
    const title = valueOf("propertyName") || valueOf("propertyType");
    const group = groups.get(key) || { memberId: item.memberId, title, originals: [] };
    group.title ||= title;
    group.originals.push({ item, name: extracted?.documentType || item.documentType ||
      item.title || item.subcategory || item.fileName });
    groups.set(key, group);
  }

  const entries = [...groups];
  const current = entries.find(([, group]) => group.originals.some(({ item }) => item.documentId === groupId));
  const active = current?.[1].originals.find(({ item }) => item.documentId === originalId);

  function renderCards(cards) {
    return <div className="fk-property-documents" aria-label="Property documents">
    {cards.map(([key, { memberId, title, originals }]) => {
      const profile = profiles.find(({ id }) => id === memberId);
      const isSelf = memberId === SELF_PROFILE_ID;
      const ownerName = isSelf ? selfName || profile?.name : profile?.name;
      const id = originals[0].item.documentId;
      return <article className="fk-property-documents-card" key={key}>
        <button className="fk-property-documents-heading" type="button"
          onClick={() => onOpen(id)}>
          <span className="fk-property-documents-icon"><Houses size={17} aria-hidden="true" /></span>
          <span className="fk-property-documents-identity">
            <strong>{title || originals[0].name}</strong>
            {profile && <small>{isSelf ? "Me" : profile.label}</small>}
            {ownerName && <span>{ownerName}</span>}
          </span>
          <ChevronRight size={16} aria-hidden="true" />
        </button>
        <div className="fk-property-documents-originals">
          {originals.slice(0, 2).map(({ item, name }) => {
            const format = originalFormat(item);
            return <button type="button" key={item.documentId} onClick={() => onOpen(id, item.documentId, name)}>
              <span>{name}</span>{format && <small>{format}</small>}
            </button>;
          })}
          {originals.length > 2 && <button type="button" className="fk-property-documents-more"
            onClick={() => onOpen(id)}>+{originals.length - 2} More</button>}
        </div>
      </article>;
    })}
    </div>;
  }

  if (!groupId) return renderCards(entries);
  if (!current || (originalId && !active)) {
    return <p role="status">{loaded?.requestKey === requestKey ? "This document is unavailable." : "Loading property documents…"}</p>;
  }
  const [key, { title, originals, memberId }] = current;
  const related = entries.filter(([otherKey]) => otherKey !== key);
  const owner = (memberId === SELF_PROFILE_ID ? selfName : profiles.find(({ id }) => id === memberId)?.name);
  const available = (active ? [active] : originals).map(({ item }) => item)
    .filter((item) => !item.sharedSource && !item.reviewPending);
  return <>
    {active ? <FullDocumentViewer key={active.item.documentId} item={active.item} title={active.name}
      originalUrl={originalUrl} onClose={() => onOpen(groupId)} /> :
    <WarrantyOriginals key={key} variant="fk-property-originals" resultsLabel={owner ? `${owner} Documents` : "Uploaded Originals"}
    group={{ card: { title: title || originals[0].name }, documents: originals.map(({ item, name }) =>
      ({ ...item, propertyDocumentName: name })) }}
    groupName={groupName} documentName={originalName} getOriginalUrl={originalUrl} onManage={onManage}
    others={[]} longPress onOpenOriginal={(item) => onOpen(groupId, item.documentId, originalName(item))}
    relatedContent={related.length > 0 && <>
      <div className="fk-warranty-results"><h2>Related Documents</h2>
        <span>{related.reduce((count, [, group]) => count + group.originals.length, 0)} documents</span></div>
      {renderCards(related)}
    </>} />}
    {actionsOpen && <VehicleRecordActions item={available.length === 1 ? available[0] : undefined}
      records={available.length === 1 ? undefined : available} documentLabel="Property document"
      onManage={onManage} onClose={closeActions} onRemoved={(id) => {
        if (id === groupId) onOpen(null);
        else if (id === originalId) onOpen(groupId);
      }} />}
  </>;
}
