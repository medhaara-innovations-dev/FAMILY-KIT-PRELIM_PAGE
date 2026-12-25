/*
 * Card Wallet — Bank Accounts-style layout, opened from Documents → Money → Cards.
 * All Family: a summary card (Credit / Debit tiles) and a card per member; a member: their cards grouped by type.
 * Everything is computed on the device from the already-decrypted cards: nothing is sent, stored or exported,
 * and only the last four digits are shown. Opening a card goes to the existing card detail (reveal, auto-hide).
 */
import { ChevronRight, CreditCard } from "lucide-react";
import ProfileAvatar from "../components/ProfileAvatar.jsx";
import InsuranceMemberPolicies from "../components/InsuranceMemberPolicies.jsx";
import { ownerOf } from "./familyOwners.js";
import { cardName, expiryTag } from "./CardFamilyList.jsx";
import "../CategoriesPage.css";
import "../components/EducationDocuments.css";
import "../components/InsuranceSummary.css";
import "../components/FamilyGroupList.css";

const CARDS_ACCENT = "#cb560e"; // Money → Cards tile colour
const UNASSIGNED = "unassigned";
const MAIN = ["Credit", "Debit"];
const digits = (value) => String(value || "").replace(/\D/g, "");
const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;
const typeOf = (entry) => String(entry.card.cardType || "").trim() || "Other";
const typeLabel = (type) => `${type} Cards`;
const order = (types) => [...types].sort((a, b) => {
  const rank = (type) => MAIN.includes(type) ? MAIN.indexOf(type) : type === "Other" ? 99 : 10;
  return rank(a) - rank(b) || a.localeCompare(b);
});
function initials(bank) {
  const words = String(bank || "").replace(/\b(bank|card|cards|ltd|limited|of|the)\b/gi, " ").trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "•";
  return words.length === 1 ? words[0].slice(0, 5).toUpperCase() : words.slice(0, 3).map((word) => word[0]).join("").toUpperCase();
}

const cardTerms = {
  one: "Card", many: "Cards", numberLabel: "Card No", empty: "No cards added yet.", section: "card",
  lineLabel: typeLabel, chipLabel: (type) => type, rank: (type) => MAIN.includes(type) ? MAIN.indexOf(type) : type === "Other" ? 99 : 10,
  icon: () => CreditCard, mark: (row) => row.badge, groupTotal: (list) => plural(list.length, "Card", "Cards"),
};

/** entries: decrypted Card Wallet entries ({ itemId, card, damaged }); owners: useFamilyOwners() list (self first). */
export default function CardSummaryList({ entries, owners, member, onMember, onOpen }) {
  const profiles = owners.map((owner, index) => ({ id: owner.id, name: owner.name, label: index === 0 ? "Me" : owner.relation,
    connectedPhotoUrl: owner.photoUrl }));
  const ownerId = (entry) => (!entry.damaged && ownerOf(entry.card, owners)) || UNASSIGNED;
  const members = profiles.map((profile) => ({ profile, cards: entries.filter((entry) => ownerId(entry) === profile.id) }))
    .filter(({ cards }) => cards.length);
  const unassigned = entries.filter((entry) => ownerId(entry) === UNASSIGNED);
  const types = order(new Set([...MAIN, ...entries.map(typeOf)]));
  // Cards without an owner (or unreadable ones) get their own "Not assigned" list so they stay reachable.
  const unassignedProfile = { id: UNASSIGNED, name: "", label: "Not assigned" };
  const selected = member && [...profiles, ...(unassigned.length ? [unassignedProfile] : [])].find(({ id }) => id === member);
  const chips = members.map(({ profile }) => profile);

  const strip = <div className="fk-cards-chips fk-card-summary-chips" role="group" aria-label="View records of">
    <button type="button" aria-pressed={!selected} onClick={() => onMember(null)}>All Family</button>
    {chips.map((profile) => <button key={profile.id} type="button" aria-pressed={selected?.id === profile.id} onClick={() => onMember(profile.id)}>
      <ProfileAvatar memberId={profile.id} name={profile.name || profile.label} connectedPhotoUrl={profile.connectedPhotoUrl} className="fk-cards-avatar" />
      {profile.label}
    </button>)}
  </div>;

  if (selected) {
    const own = entries.filter((entry) => ownerId(entry) === selected.id);
    return <div className="fk-card-summary" style={{ "--fk-section-accent": CARDS_ACCENT }}>
      {strip}
      <InsuranceMemberPolicies key={selected.id} terms={cardTerms} footer={false} name={selected.name || selected.label}
        policies={own.map((entry) => {
          const last4 = digits(entry.card.number).slice(-4);
          const tag = !entry.damaged && expiryTag(entry.card.expiry);
          return { id: entry.itemId, type: typeOf(entry), company: entry.damaged ? "Unreadable card" : cardName(entry.card),
            badge: entry.damaged ? "!" : initials(entry.card.bank), entry,
            plan: [entry.card.network, entry.card.expiry && `Exp ${entry.card.expiry}`, tag].filter(Boolean).join(" • "),
            number: last4 ? `•••• ${last4}` : "", documents: [] };
        })}
        onOpen={({ entry }) => { if (!entry.damaged) onOpen(entry.itemId); return true; }} />
    </div>;
  }

  const cards = unassigned.length ? [...members, { profile: unassignedProfile, cards: unassigned }] : members;
  return <div className="fk-ins-summary fk-bank-summary fk-card-summary" style={{ "--fk-section-accent": CARDS_ACCENT }}>
    {strip}
    <h2 className="fk-cat-grid-heading">Results for All Family<small className="fk-cat-doc-total">{plural(members.length, "Member", "Members")}</small></h2>

    <section className="fk-ins-overview" aria-labelledby="fk-card-overview-title">
      <header className="fk-ins-overview-head">
        <span>
          <h3 id="fk-card-overview-title">Cards Summary</h3>
          <small>{members.length === 1 ? "1 Member has cards" : `${members.length} Members have cards`}</small>
        </span>
        <b>{plural(entries.length, "Card", "Cards")}</b>
      </header>
      <div className="fk-ins-tiles">
        {types.map((type) => <div key={type} className="fk-ins-tile">
          <small>{typeLabel(type)}</small>
          <strong>{plural(entries.filter((entry) => typeOf(entry) === type).length, "Card", "Cards")}</strong>
        </div>)}
      </div>
    </section>

    <section className="fk-education-records fk-ins-members" aria-labelledby="fk-card-members-title">
      <div className="fk-bank-members-head">
        <h3 id="fk-card-members-title">Members with Cards</h3>
        <span>{plural(members.length, "Member", "Members")}</span>
      </div>
      {cards.map(({ profile, cards: own }) => {
        const known = profile.id !== UNASSIGNED;
        const name = profile.name || profile.label;
        const head = <>
          {known
            ? <ProfileAvatar memberId={profile.id} connectedPhotoUrl={profile.connectedPhotoUrl} name={name}
              className="fk-cat-document-tile-icon fk-education-member-avatar"><span aria-hidden="true">{name.charAt(0)}</span></ProfileAvatar>
            : <span className="fk-cat-document-tile-icon fk-education-member-avatar" aria-hidden="true">?</span>}
          <span className="fk-education-member-info">
            <strong>{name}</strong>
            <span className="fk-ins-member-meta">
              {known && profile.name && <small className="fk-education-relationship">{profile.label}</small>}
              <b>{plural(own.length, "Card", "Cards")}</b>
            </span>
          </span>
        </>;
        return <section key={profile.id} className="fk-cat-document-group fk-education-member fk-ins-member">
          <button type="button" className="fk-cat-document-tile" onClick={() => onMember(profile.id)}>
            {head}<ChevronRight size={16} aria-hidden="true" /></button>
          <ul className="fk-bank-kind-line">
            {order(new Set(own.map(typeOf))).map((type) =>
              <li key={type}>{type} — {own.filter((entry) => typeOf(entry) === type).length}</li>)}
          </ul>
        </section>;
      })}
    </section>
  </div>;
}
