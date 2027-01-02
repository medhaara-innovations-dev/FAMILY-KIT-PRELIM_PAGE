import { useEffect, useState } from "react";
import { BusFront, CarFront, ChevronRight, ClipboardCheck, FileText, Luggage, Plane, ShieldCheck, TrainFront } from "lucide-react";
import { scannerRequest } from "../api/documentScannerApi.js";
import { SELF_PROFILE_ID } from "../api/profilePicturesApi.js";
import { registrationKey } from "./VehicleOriginals.jsx";
import SummaryCard from "./SummaryCard.jsx";
import AssetDetail from "./AssetDetail.jsx";
import WarrantyOriginals from "./WarrantyOriginals.jsx";
import { FullDocumentViewer } from "./SavedDocumentPreview.jsx";

const peopleIn = (records, profiles) => profiles.filter(({ id }) => records.some(({ document }) => document.memberId === id)).length;
const tilesOf = (records, kinds) => {
  const known = kinds.flatMap(([, types]) => types);
  return [...kinds.map(([label, types, Icon]) => ({ id: label, label, Icon, count: records.filter(({ type }) => types.includes(type)).length })),
    { id: "others", label: "Others", Icon: FileText, count: records.filter(({ type }) => !known.includes(type)).length }];
};

/** Summary of the Travel & Trips documents by kind. */
function TravelSummary({ records, profiles, accent }) {
  return <SummaryCard name="Travel and Trips Summary" accent={accent} members={peopleIn(records, profiles)} total={records.length}
    tiles={tilesOf(records, [["Flights", ["Flight Ticket", "Boarding Pass"], Plane], ["Trains", ["Train Ticket"], TrainFront], ["Buses", ["Bus Ticket"], BusFront]])} />;
}

/** Summary of every Vehicle & Travel document by kind, above the Vehicle and Travel & Trips folders. */
export function VehicleTravelSummary({ records, profiles, accent }) {
  const vehicles = records.filter(({ group }) => group === "vehicle");
  const travel = records.length - vehicles.length;
  const [registrations, insurance, others] = tilesOf(vehicles, [["RC", ["Registration Certificate"], ClipboardCheck],
    ["Insurance", ["Vehicle Insurance"], ShieldCheck]]);
  return <SummaryCard name="Vehicle and Travel Summary" accent={accent} members={peopleIn(records, profiles)} total={records.length}
    tiles={[registrations, insurance, { id: "travel", label: "Travel", Icon: Luggage, count: travel }, others]} />;
}

const groupTitle = (card) => card.title;
const originalTitle = (item) => item.originalTitle;

/**
 * viewerActions: the shared record viewer actions; an open Travel & Trips group lists its documents as the approved
 * thumbnail cards with Download / Share and the full-screen viewer (AssetDetail). Vehicle groups keep the Uploaded Originals.
 */
export default function VehicleTravelGroups({ records, mode, activeId, originalId, profiles, selfName, onOpen, originalUrl, onManage,
  viewerActions, accent, familyProfiles = [] }) {
  const [loaded, setLoaded] = useState(null);
  const requestKey = JSON.stringify(records.filter(({ document }) =>
    document.scanStatus === "READY" && !document.sharedSource && !document.reviewPending)
    .map(({ document }) => [document.documentId, document.updatedAt]));

  useEffect(() => {
    const controller = new AbortController();
    const ids = JSON.parse(requestKey);
    const details = new Map();
    let index = 0;
    async function load() {
      while (index < ids.length && !controller.signal.aborted) {
        const [id] = ids[index++];
        try {
          const result = await scannerRequest(`/${encodeURIComponent(id)}`, { signal: controller.signal });
          details.set(id, result.extracted);
        } catch {
          // The saved original remains available when extraction details cannot be loaded.
        }
      }
    }
    Promise.all(Array.from({ length: Math.min(4, ids.length) }, load)).then(() => {
      if (!controller.signal.aborted) setLoaded({ requestKey, details });
    });
    return () => controller.abort();
  }, [requestKey]);

  if (loaded?.requestKey !== requestKey) return <p role="status">Loading documents…</p>;

  const vehicle = mode === "vehicle";
  const Icon = vehicle ? CarFront : Plane;
  const groups = new Map();
  for (const { document, type } of records) {
    const extracted = document.sharedDetails?.extracted || loaded.details.get(document.documentId);
    const valueOf = (key) => String(extracted?.details?.find(({ fieldKey }) => fieldKey === key)?.value ?? "").trim();
    const registration = vehicle ? registrationKey(extracted) : "";
    const reference = vehicle ? registration : (valueOf("tripId") || valueOf("itineraryId") || valueOf("tripReference"));
    const key = reference && document.memberId
      ? JSON.stringify([document.memberId, reference.toUpperCase()]) : document.documentId;
    const model = valueOf("model");
    const manufacturer = valueOf("manufacturer");
    const vehicleName = model ? [!model.toLowerCase().startsWith(manufacturer.toLowerCase()) && manufacturer, model]
      .filter(Boolean).join(" ") : "";
    const title = vehicle ? vehicleName : valueOf("tripName");
    const name = extracted?.documentType || document.documentType || document.subcategory || document.title || document.fileName;
    const group = groups.get(key) || {
      memberId: document.memberId, registration, title, owner: "", documents: [],
      card: { id: document.documentId },
    };
    group.title ||= title;
    group.owner ||= vehicle ? valueOf("ownerName") : "";
    group.documents.push({ ...document, originalTitle: name ||
      (type && /^[A-Z]/.test(type) ? type : vehicle ? "Vehicle document" : "Travel document") });
    groups.set(key, group);
  }

  const entries = [...groups.values()];
  for (const group of entries) {
    const first = group.documents[0];
    const title = group.title || first.title || first.originalTitle;
    group.card.title = group.registration ? `${title} ••• ${group.registration.slice(-4)}` : title;
  }
  const active = entries.find(({ documents }) => documents.some(({ documentId }) => documentId === activeId));
  if (originalId) {
    const original = active?.documents.find(({ documentId }) => documentId === originalId);
    return original ? <FullDocumentViewer key={original.documentId} item={original} title={originalTitle(original)}
      originalUrl={originalUrl} onClose={() => onOpen(active.card)} />
      : <p role="status">This document is unavailable for the selected group.</p>;
  }
  if (activeId && !vehicle) {
    return active ? <AssetDetail key={active.card.id} title={active.card.title} Icon={Plane} facts={null} heading="Travel Documents"
      documents={active.documents} documentName={originalTitle} viewerSubtitle={originalTitle} thumbnailCards {...viewerActions} />
      : <p role="status">This group is unavailable for the selected profile.</p>;
  }
  if (activeId) {
    return active ? <WarrantyOriginals key={active.card.id} group={active} others={[]} variant="fk-vehicle-travel-originals"
      groupName={groupTitle} documentName={originalTitle} getOriginalUrl={originalUrl} longPress onManage={onManage}
      onOpenOriginal={(item) => onOpen(active.card, item)} />
      : <p role="status">This group is unavailable for the selected profile.</p>;
  }

  const summary = !vehicle && <TravelSummary records={records} profiles={familyProfiles} accent={accent} />;
  return <>{summary}<div className="fk-member-document-cards" data-folder="vehicle-travel" aria-label={vehicle ? "Vehicle document groups" : "Travel document groups"}>
    {entries.map(({ card, documents, memberId, owner }) => {
      const profile = profiles.find(({ id }) => id === memberId);
      const name = owner || (memberId === SELF_PROFILE_ID ? selfName : profile?.name);
      const relationship = profile?.label === "Me" ? "Self" : profile?.label;
      return <button key={card.id} type="button" className="fk-member-document-card" onClick={() => onOpen(card)}>
        <span className="fk-member-document-heading">
          <span className="fk-member-document-icon"><Icon size={17} aria-hidden="true" /></span>
          <span className="fk-member-document-identity">
            <strong>{card.title}</strong>
            {profile?.label && <small>{profile.label}</small>}
            {(name || relationship) && <span>{[name, relationship].filter(Boolean).join(" · ")}</span>}
          </span>
          <ChevronRight size={16} aria-hidden="true" />
        </span>
        <span className="fk-member-document-originals">
          {documents.slice(0, 2).map((item) => {
            const types = [item.mime, item.contentType];
            const pdf = types.some((value) => /^application\/pdf\b/i.test(value || "")) || /\.pdf$/i.test(item.fileName || "");
            const image = types.some((value) => /^image\//i.test(value || "")) || /\.(?:jpe?g|png|webp|avif|heic|heif|gif|bmp|tiff?)$/i.test(item.fileName || "");
            return <span key={item.documentId} className="fk-warranty-other-file">
              {item.originalTitle}{(pdf || image) && <small>{pdf ? "PDF" : "IMG"}</small>}
            </span>;
          })}
          {documents.length > 2 && <small className="fk-member-document-more">+{documents.length - 2} More</small>}
        </span>
      </button>;
    })}
  </div></>;
}
