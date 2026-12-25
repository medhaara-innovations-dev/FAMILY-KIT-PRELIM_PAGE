import { useState } from "react";
import { ChevronRight, Info, UsersRound } from "lucide-react";
import ProfileAvatar from "./ProfileAvatar.jsx";
import { unknownPolicyType } from "./insurancePolicyTypes.mjs";
import "./InsuranceSummary.css";

const MAIN_TYPES = ["Life Insurance", "Health Insurance", "Vehicle Insurance"];
const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;
const lineLabel = (type) => type === "Vehicle Insurance" ? "Motor Insurance" : type === unknownPolicyType ? "Other Insurance" : type;
const tileLabel = (type) => lineLabel(type).replace(/\s+Insurance$/i, "");
const companies = (policies) => new Set(policies.map(({ insurer }) => insurer?.toLowerCase()).filter(Boolean)).size;
function order(types) {
  const rank = (type) => MAIN_TYPES.includes(type) ? MAIN_TYPES.indexOf(type) : type === unknownPolicyType ? 99 : 10;
  return [...types].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

/**
 * Insurance — family summary (All Family view of the Insurance subcategory).
 * policies: [{ id, type, insurer, members: [memberId], floater }] — one entry per policy, not per uploaded file.
 */
export default function InsuranceSummary({ policies, profiles, onSelectMember, onSelectType, accent }) {
  const [floaterInfo, setFloaterInfo] = useState(false);
  const types = order(new Set([...MAIN_TYPES, ...policies.map(({ type }) => type)]));
  const byType = (list, type) => list.filter((policy) => policy.type === type);
  const members = profiles.map((profile) => ({ profile, policies: policies.filter(({ members: ids }) => ids.includes(profile.id)) }))
    .filter(({ policies: own }) => own.length);
  const floaters = policies.filter(({ floater }) => floater);
  const covered = profiles.filter(({ id }) => floaters.some(({ members: ids }) => ids.includes(id))).map(({ label }) => label);

  function caption(list, type) {
    if (!list.length) return "No policy";
    if (type === "Health Insurance" && list.every(({ floater }) => floater)) return "Family Floater";
    const count = companies(list);
    return count ? plural(count, "Company", "Companies") : "";
  }

  return <div className="fk-ins-summary" style={accent ? { "--fk-section-accent": accent } : undefined}>
    <section className="fk-ins-overview" aria-labelledby="fk-ins-overview-title">
      <header className="fk-ins-overview-head">
        <span>
          <h3 id="fk-ins-overview-title">Family Insurance Summary</h3>
          <small>{members.length === 1 ? "1 Member has insurance" : `${members.length} Members have insurance`}</small>
        </span>
        <b>{plural(policies.length, "Policy", "Policies")}</b>
      </header>
      <div className="fk-ins-tiles">
        {types.map((type) => {
          const list = byType(policies, type);
          const content = <><small>{tileLabel(type)}</small><strong>{plural(list.length, "Policy", "Policies")}</strong><em>{caption(list, type)}</em></>;
          // A line with policies opens its policy list; an empty line stays a plain tile.
          return list.length && onSelectType
            ? <button key={type} type="button" className="fk-ins-tile" onClick={() => onSelectType(type)}
              aria-label={`${lineLabel(type)}: ${plural(list.length, "policy", "policies")}`}>{content}</button>
            : <div key={type} className="fk-ins-tile">{content}</div>;
        })}
      </div>
    </section>

    <section className="fk-education-records fk-ins-members" aria-labelledby="fk-ins-members-title">
      <h3 id="fk-ins-members-title">Family Members</h3>
      {!members.length && <p role="status">No insurance policies added yet.</p>}
      {members.map(({ profile, policies: own }) => <section key={profile.id} className="fk-cat-document-group fk-education-member fk-ins-member">
        <button type="button" className="fk-cat-document-tile" onClick={() => onSelectMember(profile.id)}>
          <ProfileAvatar memberId={profile.id} connectedPhotoUrl={profile.connectedPhotoUrl}
            name={profile.name || profile.label} className="fk-cat-document-tile-icon fk-education-member-avatar">
            <span aria-hidden="true">{(profile.name || profile.label || "?").charAt(0)}</span>
          </ProfileAvatar>
          <span className="fk-education-member-info">
            <strong>{profile.name || profile.label}</strong>
            <span className="fk-ins-member-meta">
              {profile.name && <small className="fk-education-relationship">{profile.label}</small>}
              <b>{plural(own.length, "Policy", "Policies")}</b>
            </span>
          </span>
          <ChevronRight size={16} aria-hidden="true" />
        </button>
        <ul className="fk-ins-lines">
          {order(new Set(own.map(({ type }) => type))).map((type) => {
            const list = byType(own, type);
            const count = companies(list);
            return <li key={type}>
              <strong>{lineLabel(type)}</strong> <span>— {plural(list.length, "Policy", "Policies")}</span>
              {list.some(({ floater }) => floater) && <span className="fk-ins-chip">Family Floater</span>}
              {count > 0 && <span className="fk-ins-companies">— {plural(count, "Company", "Companies")}</span>}
            </li>;
          })}
        </ul>
      </section>)}
    </section>

    {floaters.length > 0 && <section className="fk-ins-floater" aria-label="Family floater policies">
      <div className="fk-ins-floater-row">
        <UsersRound size={20} aria-hidden="true" />
        <strong>Family Floater (Health Insurance)</strong>
        <span>{plural(floaters.length, "Policy", "Policies")}</span>
        {covered.length > 0 && <span>Covers: {covered.join(", ")}</span>}
        <button type="button" aria-label="About family floater policies" aria-expanded={floaterInfo}
          onClick={() => setFloaterInfo((open) => !open)}><Info size={18} /></button>
      </div>
      {floaterInfo && <p>A family floater policy shares one sum insured across every family member it covers.</p>}
    </section>}
  </div>;
}
