import { useRef, useState } from "react";
import { ChevronRight, UserRound } from "lucide-react";
import { insuranceLineLabel } from "./insurancePolicyTypes.mjs";
import EducationDocumentViewer from "./EducationDocumentViewer.jsx";
import "./EducationDocuments.css";
import "./InsuranceSummary.css";
import { useReopenDocument } from "./documentReturn.js";
import useDocumentThumbnail from "./useDocumentThumbnail.js";
import RecordListActions from "./RecordListActions.jsx";

// Subtle line accents taken from existing FamilyKit category colours (brand purple, Health & Reports, Vehicles);
// any other line uses the Insurance section colour.
const ACCENTS = { "Life Insurance": "#2D0B84", "Health Insurance": "#C62882", "Vehicle Insurance": "#526F8B" };
const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;
const tabLabel = (type) => insuranceLineLabel(type).replace(/\s+Insurance$/i, "");
const initials = (name) => (name || "?").replace(/[^\p{L}\p{N} ]/gu, " ").trim().split(/\s+/).slice(0, 2)
  .map((word) => word.charAt(0)).join("").toUpperCase() || "?";
const masked = (number) => {
  const value = String(number || "").replace(/\s/g, "");
  if (!value) return "Not available";
  return value.length > 4 ? `•••• ${value.slice(-4)}` : value;
};

// A record's first page for thumbnail-card lists, or its mark until the page loads (or when it has none).
// pagePick: which page to show (useDocumentThumbnail); page 1 when not given.
export function RecordThumb({ item, originalUrl, children, pagePick = null }) {
  const box = useRef(null);
  const preview = useDocumentThumbnail(item, originalUrl, box, true, pagePick);
  const [broken, setBroken] = useState(false);
  const url = preview?.urls?.[0];
  return <span ref={box} className="fk-edu-thumb fk-ins-line-thumb" aria-hidden="true">
    {url && !broken ? <img src={url} alt="" draggable="false" onError={() => setBroken(true)} /> : children}
  </span>;
}

// Wording for the screen; other sections (e.g. Vehicles) pass their own. thumbnails: show each record as the approved
// thumbnail card (its first page instead of the mark, no arrow).
const insuranceListTerms = { one: "Policy", many: "Policies", numberLabel: "Policy No", lineLabel: insuranceLineLabel, tabLabel,
  accents: ACCENTS, mark: (policy) => initials(policy.company), tabsLabel: "Insurance type" };

/**
 * Insurance — every policy of one line (Life, Health, Motor…) across the family, opened from the summary tiles.
 * policies: [{ id, type, company, plan, number, members: [profileId], documents }]; types: lines that have policies.
 * profiles: family strip profiles in strip order ({ id, name, label }). Tapping a policy opens its original directly.
 */
export default function InsurancePolicyList({ type, types, policies, profiles, onType, accent, originalUrl,
  onProfile, onDelete, onManage, onManageRecords, canManage, terms = insuranceListTerms }) {
  const { one, many, numberLabel, lineLabel } = terms;
  const numberName = (policy) => typeof numberLabel === "function" ? numberLabel(policy) : numberLabel;
  const [viewing, setViewing] = useState(null);
  const rankOf = (id) => { const index = profiles.findIndex((profile) => profile.id === id); return index < 0 ? 999 : index; };
  const insured = (policy) => [...policy.members].sort((a, b) => rankOf(a) - rankOf(b))
    .map((id) => profiles.find((profile) => profile.id === id)).filter(Boolean);
  // Listed by member (family strip order), then company.
  const list = policies.filter((policy) => policy.type === type).map((policy) => ({ ...policy, people: insured(policy) }))
    .sort((a, b) => rankOf(a.people[0]?.id) - rankOf(b.people[0]?.id) || a.company.localeCompare(b.company));
  const records = list.flatMap(({ documents }) => documents);
  // Back from View Profile reopens the document that was open.
  useReopenDocument(records.map(({ documentId }) => documentId), setViewing);
  const policyOf = (item) => list.find(({ documents }) => documents.includes(item));
  const who = (policy) => {
    const [first, ...rest] = policy?.people || [];
    if (!first) return "";
    return `${first.name || first.label}${rest.length ? ` +${rest.length}` : ""}`;
  };
  const color = terms.accents?.[type] || accent;
  // Download / Share for the whole family's list, as on each member's screen: the picker names each document with
  // whose it is, and downloaded files carry the member's name too.
  const pickRows = list.flatMap((policy) => policy.documents.map((item) => ({ id: item.documentId, item, name: policy.company, policy })));
  const pickLabel = ({ policy }) => [who(policy), numberName(policy) && policy.number ? `${numberName(policy)}: ${masked(policy.number)}` : policy.plan]
    .filter(Boolean).join(" • ");

  return <section className="fk-ins-line-page" aria-label={`${lineLabel(type)} ${many.toLowerCase()}`} style={color ? { "--fk-line-accent": color } : undefined}>
    <div className="fk-ins-line-tabs" role="tablist" aria-label={terms.tabsLabel}>
      {types.map((value) => {
        const count = policies.filter((policy) => policy.type === value).length;
        return <button key={value} type="button" role="tab" aria-selected={value === type} onClick={() => value !== type && onType(value)}>
          <strong>{terms.tabLabel(value)}</strong><span>{terms.countText ? terms.countText(value, count) : plural(count, one, many)}</span>
        </button>;
      })}
    </div>

    <h3 className="fk-ins-line-heading">{terms.heading ? terms.heading(type) : `${lineLabel(type)} ${many}`} <span>({list.length})</span></h3>

    <div className="fk-ins-line-list">
      {list.map((policy) => {
        const [first, ...rest] = policy.people;
        // Insurance leads with the plan name; sections such as Vehicles lead with the record's name.
        const [main, sub] = terms.nameFirst ? [policy.company, policy.plan]
          : [policy.plan || policy.company, policy.plan && policy.plan !== policy.company ? policy.company : ""];
        return <button key={policy.id} type="button" className={`fk-ins-line-card${terms.thumbnails ? " fk-ins-line-card--thumb" : ""}`}
          onClick={() => setViewing(policy.documents[0].documentId)}>
          {terms.thumbnails ? <RecordThumb item={policy.documents[0]} originalUrl={originalUrl} pagePick={policy.page || null}>{terms.mark(policy)}</RecordThumb>
            : <span className="fk-ins-policy-mark" aria-hidden="true">{terms.mark(policy)}</span>}
          <span className="fk-ins-line-text">
            <strong>{main}</strong>
            {sub && <small className="fk-ins-line-company">{sub}</small>}
            {first && <span className="fk-ins-line-member">
              <UserRound size={14} aria-hidden="true" />
              <span>{first.name || first.label}</span>
              {first.name && <em>{first.label}</em>}
              {rest.length > 0 && <small>+{rest.length} more</small>}
            </span>}
            {numberName(policy) && <small>{numberName(policy)}: <b>{masked(policy.number)}</b></small>}
          </span>
          {!terms.thumbnails && <ChevronRight size={18} aria-hidden="true" />}
        </button>;
      })}
    </div>

    {viewing && records.length > 0 && <EducationDocumentViewer records={records} startId={viewing}
      originalUrl={originalUrl} onClose={() => setViewing(null)}
      titleOf={(item) => policyOf(item)?.company || "Document"}
      subtitle={(item) => { const policy = policyOf(item);
        return numberName(policy) ? `${who(policy)} • ${numberName(policy)}: ${masked(policy?.number)}` : who(policy); }}
      labelOf={(item) => terms.stripLabel?.(item, policyOf(item)) || policyOf(item)?.company || "Document"}
      startPageOf={(item) => policyOf(item)?.page}
      onProfile={onProfile} onDelete={onDelete} onManage={onManage} onManageRecords={onManageRecords} canManage={canManage} />}

    <RecordListActions rows={pickRows} pickLabel={pickLabel} viewing={null} onCloseViewer={() => {}} originalUrl={originalUrl}
      viewer={{ titleOf: (item) => policyOf(item)?.company || "Document",
        replaceNameOf: (item) => [policyOf(item)?.company || "Document", who(policyOf(item))].filter(Boolean).join(" · ") }} />
  </section>;
}
