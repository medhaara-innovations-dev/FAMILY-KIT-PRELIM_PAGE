import { useState } from "react";
import { ChevronRight, UserRound } from "lucide-react";
import { insuranceLineLabel } from "./insurancePolicyTypes.mjs";
import EducationDocumentViewer from "./EducationDocumentViewer.jsx";
import "./EducationDocuments.css";
import "./InsuranceSummary.css";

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

/**
 * Insurance — every policy of one line (Life, Health, Motor…) across the family, opened from the summary tiles.
 * policies: [{ id, type, company, plan, number, members: [profileId], documents }]; types: lines that have policies.
 * profiles: family strip profiles in strip order ({ id, name, label }). Tapping a policy opens its original directly.
 */
export default function InsurancePolicyList({ type, types, policies, profiles, onType, accent, originalUrl,
  onProfile, onDelete, onManage, onManageRecords, canManage }) {
  const [viewing, setViewing] = useState(null);
  const rankOf = (id) => { const index = profiles.findIndex((profile) => profile.id === id); return index < 0 ? 999 : index; };
  const insured = (policy) => [...policy.members].sort((a, b) => rankOf(a) - rankOf(b))
    .map((id) => profiles.find((profile) => profile.id === id)).filter(Boolean);
  // Listed by member (family strip order), then company.
  const list = policies.filter((policy) => policy.type === type).map((policy) => ({ ...policy, people: insured(policy) }))
    .sort((a, b) => rankOf(a.people[0]?.id) - rankOf(b.people[0]?.id) || a.company.localeCompare(b.company));
  const records = list.flatMap(({ documents }) => documents);
  const policyOf = (item) => list.find(({ documents }) => documents.includes(item));
  const who = (policy) => {
    const [first, ...rest] = policy?.people || [];
    if (!first) return "";
    return `${first.name || first.label}${rest.length ? ` +${rest.length}` : ""}`;
  };
  const color = ACCENTS[type] || accent;

  return <section className="fk-ins-line-page" aria-label={`${insuranceLineLabel(type)} policies`} style={color ? { "--fk-line-accent": color } : undefined}>
    <div className="fk-ins-line-tabs" role="tablist" aria-label="Insurance type">
      {types.map((value) => {
        const count = policies.filter((policy) => policy.type === value).length;
        return <button key={value} type="button" role="tab" aria-selected={value === type} onClick={() => value !== type && onType(value)}>
          <strong>{tabLabel(value)}</strong><span>{plural(count, "Policy", "Policies")}</span>
        </button>;
      })}
    </div>

    <h3 className="fk-ins-line-heading">{insuranceLineLabel(type)} Policies <span>({list.length})</span></h3>

    <div className="fk-ins-line-list">
      {list.map((policy) => {
        const [first, ...rest] = policy.people;
        return <button key={policy.id} type="button" className="fk-ins-line-card" onClick={() => setViewing(policy.documents[0].documentId)}>
          <span className="fk-ins-policy-mark" aria-hidden="true">{initials(policy.company)}</span>
          <span className="fk-ins-line-text">
            <strong>{policy.plan || policy.company}</strong>
            {policy.plan && policy.plan !== policy.company && <small className="fk-ins-line-company">{policy.company}</small>}
            {first && <span className="fk-ins-line-member">
              <UserRound size={14} aria-hidden="true" />
              <span>{first.name || first.label}</span>
              {first.name && <em>{first.label}</em>}
              {rest.length > 0 && <small>+{rest.length} more</small>}
            </span>}
            <small>Policy No: <b>{masked(policy.number)}</b></small>
          </span>
          <ChevronRight size={18} aria-hidden="true" />
        </button>;
      })}
    </div>

    {viewing && records.length > 0 && <EducationDocumentViewer records={records} startId={viewing}
      originalUrl={originalUrl} onClose={() => setViewing(null)}
      titleOf={(item) => policyOf(item)?.company || "Insurance Document"}
      subtitle={(item) => { const policy = policyOf(item); return `${who(policy)} • Policy No: ${masked(policy?.number)}`; }}
      labelOf={(item) => policyOf(item)?.company || "Document"}
      onProfile={onProfile} onDelete={onDelete} onManage={onManage} onManageRecords={onManageRecords} canManage={canManage} />}
  </section>;
}
