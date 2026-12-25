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

/** accounts: bankAccounts() output (each has kind and memberId); profiles: family strip profiles, All Family included. */
export default function BankSummary({ accounts, profiles, onSelectMember }) {
  const people = profiles.filter(({ id }) => id !== "all-family");
  const kinds = KINDS.filter((kind) => ALWAYS.has(kind) || accounts.some((account) => account.kind === kind));
  const members = people.map((profile) => ({ profile, accounts: accounts.filter(({ memberId }) => memberId === profile.id) }))
    .filter(({ accounts: own }) => own.length);
  const unassigned = accounts.filter(({ memberId }) => !people.some(({ id }) => id === memberId));
  const cards = unassigned.length ? [...members, { profile: null, accounts: unassigned }] : members;
  const membersText = plural(members.length, "Member", "Members");

  return <div className="fk-ins-summary fk-bank-summary" style={{ "--fk-section-accent": BANK_ACCENT }}>
    <h2 className="fk-cat-grid-heading">Results for All Family<small className="fk-cat-doc-total">{membersText}</small></h2>

    <section className="fk-ins-overview" aria-labelledby="fk-bank-overview-title">
      <header className="fk-ins-overview-head">
        <span>
          <h3 id="fk-bank-overview-title">Bank Accounts Summary</h3>
          <small>{members.length === 1 ? "1 Member has bank accounts" : `${members.length} Members have bank accounts`}</small>
        </span>
        <b>{plural(accounts.length, "Account", "Accounts")}</b>
      </header>
      <div className="fk-ins-tiles">
        {kinds.map((kind) => <div key={kind} className="fk-ins-tile">
          <small>{label(kind)}</small>
          <strong>{plural(accounts.filter((account) => account.kind === kind).length, "Account", "Accounts")}</strong>
        </div>)}
      </div>
    </section>

    <section className="fk-education-records fk-ins-members" aria-labelledby="fk-bank-members-title">
      <div className="fk-bank-members-head">
        <h3 id="fk-bank-members-title">Members with Bank Accounts</h3>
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
              <b>{plural(own.length, "Account", "Accounts")}</b>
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
