/*
 * Bank Accounts list grouped by family member: a summary strip, expandable member groups and one
 * row per account. Family filtering comes from the Money page's "View Records of" chips.
 */
import { useState } from "react";
import { ChevronDown, Landmark } from "lucide-react";
import ProfileAvatar from "./ProfileAvatar.jsx";
import { matchingDocuments } from "./bankAccounts.mjs";
import "./FamilyGroupList.css";

const UNASSIGNED = "unassigned";
const isDeposit = kind => kind === "Fixed Deposit" || kind === "Recurring Deposit";

function initials(account) {
  if (account.initials) return account.initials.slice(0, 5);
  return "";
}

function Counts({ accounts }) {
  const savings = accounts.filter(account => account.kind === "Savings").length;
  const current = accounts.filter(account => account.kind === "Current").length;
  const deposits = accounts.filter(account => isDeposit(account.kind)).length;
  return <span className="fk-cards-counts">
    {[["Savings", savings, "fk-cards-debit"], ["Current", current, "fk-cards-credit"], ["Deposits", deposits, "fk-cards-credit"]]
      .filter(([, count]) => count > 0).slice(0, 2)
      .map(([label, count, className]) => <span key={label} className={className}><Landmark aria-hidden="true" /><b>{count}</b> {label}</span>)}
  </span>;
}

export default function BankFamilyList({ accounts, profiles, query, open, upload }) {
  const [expanded, setExpanded] = useState(null); // null = default (first group open)
  const visible = accounts.filter(account => matchingDocuments(account, query).length);
  const people = profiles.filter(profile => profile.id !== "all-family");

  const groups = (() => {
    const byMember = new Map();
    for (const account of visible) {
      const id = people.some(profile => profile.id === account.memberId) ? account.memberId : UNASSIGNED;
      byMember.set(id, [...(byMember.get(id) || []), account]);
    }
    const known = people.filter(profile => byMember.has(profile.id))
      .map(profile => ({ id: profile.id, profile, accounts: byMember.get(profile.id) }));
    return byMember.has(UNASSIGNED) ? [...known, { id: UNASSIGNED, profile: null, accounts: byMember.get(UNASSIGNED) }] : known;
  })();

  const openIds = expanded ?? new Set(groups.slice(0, 1).map(group => group.id));
  const allOpen = groups.length > 0 && groups.every(group => openIds.has(group.id));
  const toggle = id => setExpanded(() => {
    const next = new Set(openIds);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const count = kind => visible.filter(account => kind(account.kind)).length;

  if (!accounts.length) return <div className="fk-cards-empty">
    <Landmark size={28} aria-hidden="true" />
    <p>No bank accounts yet. Scan a passbook, statement, cancelled cheque or deposit receipt and it will appear here.</p>
    {upload && <button type="button" className="fk-cards-empty-action" onClick={upload}>Scan a bank document</button>}
  </div>;

  return <>
    <section className="fk-cards-summary" aria-label="Bank account summary">
      <span className="fk-cards-art fk-bank-art" aria-hidden="true"><Landmark /></span>
      <span><b>{count(kind => kind === "Savings")}</b>Savings</span>
      <span><b>{count(kind => kind === "Current")}</b>Current</span>
      <span><b>{count(isDeposit)}</b>Deposits</span>
      <span className="fk-cards-total"><b>{visible.length}</b>Total Accounts</span>
    </section>

    <div className="fk-cards-heading">
      <h2>Accounts by Family Member</h2>
      {groups.length > 1 && <button type="button" className="fk-cards-expand"
        onClick={() => setExpanded(allOpen ? new Set() : new Set(groups.map(group => group.id)))}>
        {allOpen ? "Collapse all" : "Expand all"}</button>}
    </div>

    {!visible.length && <p role="status">No matching accounts.</p>}

    {groups.map(({ id, profile, accounts: list }) => {
      const isOpen = openIds.has(id);
      const name = profile ? profile.name || profile.label : "Not assigned";
      return <section key={id} className={`fk-cards-group${isOpen ? " is-open" : ""}`}>
        <button type="button" className="fk-cards-group-head" aria-expanded={isOpen} onClick={() => toggle(id)}>
          {profile
            ? <ProfileAvatar memberId={profile.id} name={name} connectedPhotoUrl={profile.connectedPhotoUrl} className="fk-cards-avatar fk-cards-avatar-lg" />
            : <span className="fk-cards-avatar fk-cards-avatar-lg fk-cards-unassigned" aria-hidden="true">?</span>}
          <span className="fk-cards-who"><strong>{name}</strong><small>{list.length} {list.length === 1 ? "Account" : "Accounts"}</small></span>
          <Counts accounts={list} />
          <ChevronDown className="fk-cards-chevron" aria-hidden="true" />
        </button>
        <div className="fk-cards-group-body" inert={!isOpen}>
          <div>
            {list.map(account => {
              const documents = account.items.length;
              const badge = initials(account);
              return <button key={account.items[0].documentId} type="button" className="fk-cards-row"
                onClick={() => open(account.items.find(item => item.reviewPending) || account.items[0])}>
                <span className={`fk-cards-badge${badge.length > 4 ? " is-long" : ""}`} aria-hidden="true">
                  {badge || <Landmark size={18} />}</span>
                <span className="fk-cards-row-text">
                  <strong>{account.name}</strong>
                  <small>{[account.suffix && `•••• ${account.suffix}`, `${documents} ${documents === 1 ? "document" : "documents"}`]
                    .filter(Boolean).join(" · ")}</small>
                  <small className="fk-bank-kinds">{account.documentKinds.join(" · ")}</small>
                </span>
                {account.pending ? <em>Review pending</em> : account.joint && <em>Joint</em>}
                <ChevronDown className="fk-cards-row-arrow" aria-hidden="true" />
              </button>;
            })}
          </div>
        </div>
      </section>;
    })}
  </>;
}
