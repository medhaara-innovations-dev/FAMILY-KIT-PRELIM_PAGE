/*
 * Bank Accounts — family summary (All Family view of Money → Bank Accounts).
 * Same layout as the Insurance summary: a summary card with one tile per account type and a card per member.
 */
import { ChevronRight } from "lucide-react";
import ProfileAvatar from "./ProfileAvatar.jsx";
import "./EducationDocuments.css";
import "./InsuranceSummary.css";

// Money → Bank Accounts tile colour.
const BANK_ACCENT = "#273fb7";
const KINDS = ["Savings", "Current", "Fixed Deposit", "Recurring Deposit", "Other"];
const ALWAYS = new Set(["Savings", "Fixed Deposit", "Recurring Deposit"]);
const LABELS = { "Fixed Deposit": "Fixed Deposit (FD)", "Recurring Deposit": "Recurring Deposit (RD)" };
const label = (kind) => LABELS[kind] || kind;
const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;

// Wording and types for the summary; other Money groups (e.g. Saving Schemes) pass their own.
const bankSummaryTerms = { id: "bank", title: "Bank Accounts Summary", has: "bank accounts", membersTitle: "Members with Bank Accounts",
  one: "Account", many: "Accounts", kinds: KINDS, always: ALWAYS, label, accent: BANK_ACCENT };

/**
 * accounts: records with kind and memberId (bankAccounts() output), or members for a record several people share;
 * profiles: family strip profiles, All Family included; onSelectKind: optional, makes a tile with records open its list.
 */
export default function BankSummary({ accounts, profiles, onSelectMember, onSelectKind, terms = bankSummaryTerms }) {
  const { kinds: KINDS, always: ALWAYS, label, one, many } = terms;
  const people = profiles.filter(({ id }) => id !== "all-family");
  const kinds = KINDS.filter((kind) => ALWAYS.has(kind) || accounts.some((account) => account.kind === kind));
  const owns = (account, id) => account.members ? account.members.includes(id) : account.memberId === id;
  const members = people.map((profile) => ({ profile, accounts: accounts.filter((account) => owns(account, profile.id)) }))
    .filter(({ accounts: own }) => own.length);
  const unassigned = accounts.filter((account) => !people.some(({ id }) => owns(account, id)));
  const cards = unassigned.length ? [...members, { profile: null, accounts: unassigned }] : members;
  const membersText = plural(members.length, "Member", "Members");
  // A part of a medical bundle (medicalRecords.mjs) counts under its own type but not again in totals.
  const whole = (list) => list.filter(({ part }) => !part).length;

  return <div className={`fk-ins-summary fk-bank-summary fk-summary--${terms.id}`} style={{ "--fk-section-accent": terms.accent }}>
    <h2 className="fk-cat-grid-heading">Results for All Family<small className="fk-cat-doc-total">{membersText}</small></h2>

    <section className="fk-ins-overview" aria-labelledby={`fk-${terms.id}-overview-title`}>
      <header className="fk-ins-overview-head">
        <span>
          <h3 id={`fk-${terms.id}-overview-title`}>{terms.title}</h3>
          <small>{members.length === 1 ? `1 Member has ${terms.has}` : `${members.length} Members have ${terms.has}`}</small>
        </span>
        <b>{plural(whole(accounts), one, many)}</b>
      </header>
      <div className="fk-ins-tiles">
        {kinds.map((kind) => {
          const count = accounts.filter((account) => account.kind === kind).length;
          const content = <><small>{label(kind)}</small><strong>{plural(count, one, many)}</strong></>;
          return count && onSelectKind
            ? <button key={kind} type="button" className="fk-ins-tile" onClick={() => onSelectKind(kind)}
              aria-label={`${label(kind)}: ${plural(count, one.toLowerCase(), many.toLowerCase())}`}>{content}</button>
            : <div key={kind} className="fk-ins-tile">{content}</div>;
        })}
      </div>
    </section>

    <section className="fk-education-records fk-ins-members" aria-labelledby={`fk-${terms.id}-members-title`}>
      <div className="fk-bank-members-head">
        <h3 id={`fk-${terms.id}-members-title`}>{terms.membersTitle}</h3>
        <span>{membersText}</span>
      </div>
      {cards.map(({ profile, accounts: own }) => {
        const name = profile ? profile.name || profile.label : "Not assigned";
        const head = <>
          {profile
            ? <ProfileAvatar memberId={profile.id} connectedPhotoUrl={profile.connectedPhotoUrl} name={name}
              className="fk-cat-document-tile-icon fk-education-member-avatar"><span aria-hidden="true">{name.charAt(0)}</span></ProfileAvatar>
            : <span className="fk-cat-document-tile-icon fk-education-member-avatar" aria-hidden="true">?</span>}
          <span className="fk-education-member-info">
            <strong>{name}</strong>
            <span className="fk-ins-member-meta">
              {profile?.name && <small className="fk-education-relationship">{profile.label}</small>}
              <b>{plural(whole(own), one, many)}</b>
            </span>
          </span>
        </>;
        return <section key={profile?.id || "unassigned"} className="fk-cat-document-group fk-education-member fk-ins-member">
          {profile ? <button type="button" className="fk-cat-document-tile" onClick={() => onSelectMember(profile.id)}>
            {head}<ChevronRight size={16} aria-hidden="true" /></button>
            : <div className="fk-cat-document-tile">{head}</div>}
          <ul className="fk-bank-kind-line">
            {KINDS.filter((kind) => own.some((account) => account.kind === kind)).map((kind) =>
              <li key={kind}>{label(kind)} — {own.filter((account) => account.kind === kind).length}</li>)}
          </ul>
        </section>;
      })}
    </section>
  </div>;
}
