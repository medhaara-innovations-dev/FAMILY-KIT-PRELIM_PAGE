/*
 * Card Wallet list grouped by family member: a summary, family filter chips and expandable groups.
 * Everything here is computed on the device from the decrypted cards.
 */
import { useMemo, useState } from "react";
import { ChevronDown, CreditCard } from "lucide-react";
import ProfileAvatar from "../components/ProfileAvatar.jsx";
import { ownerOf } from "./familyOwners.js";
import "../components/FamilyGroupList.css";

const UNASSIGNED = "unassigned";
const digits = value => String(value || "").replace(/\D/g, "");

/** "SBI" + "Credit" → "SBI Credit Card"; a trailing "Card" in the bank name is not repeated. */
export function cardName(card) {
  const bank = String(card.bank || "").trim().replace(/\s+cards?$/i, "") || card.bank || "Card";
  return `${bank} ${card.cardType ? `${card.cardType} Card` : "Card"}`;
}

function initials(bank) {
  const words = String(bank || "").replace(/\b(bank|card|cards|ltd|limited|of|the)\b/gi, " ").trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "•";
  if (words.length === 1) return words[0].slice(0, 5).toUpperCase();
  return words.slice(0, 3).map(word => word[0]).join("").toUpperCase();
}

/** "Expired" or "Expires soon" (within 30 days of the end of the expiry month), else null. */
export function expiryTag(expiry, today = new Date()) {
  const match = /^(0[1-9]|1[0-2])\/(\d{2})$/.exec(expiry || "");
  if (!match) return null;
  const end = new Date(2000 + Number(match[2]), Number(match[1]), 0, 23, 59, 59); // last day of the month
  const days = (end - today) / 86400000;
  return days < 0 ? "Expired" : days <= 30 ? "Expires soon" : null;
}

const typeCount = (cards, type) => cards.filter(entry => entry.card.cardType === type).length;

function Counts({ cards }) {
  return <span className="fk-cards-counts">
    {[["Debit", "fk-cards-debit"], ["Credit", "fk-cards-credit"]].map(([type, className]) => typeCount(cards, type) > 0 &&
      <span key={type} className={className}><CreditCard aria-hidden="true" /><b>{typeCount(cards, type)}</b> {type}</span>)}
  </span>;
}

export default function CardFamilyList({ entries, owners, onOpen }) {
  const [filter, setFilter] = useState("all");
  const [open, setOpen] = useState(null); // null = default (first group open)

  const groups = useMemo(() => {
    const byOwner = new Map();
    for (const entry of entries) {
      const id = (!entry.damaged && ownerOf(entry.card, owners)) || UNASSIGNED;
      byOwner.set(id, [...(byOwner.get(id) || []), entry]);
    }
    const known = owners.filter(owner => byOwner.has(owner.id))
      .map(owner => ({ id: owner.id, owner, cards: byOwner.get(owner.id) }));
    return byOwner.has(UNASSIGNED) ? [...known, { id: UNASSIGNED, owner: null, cards: byOwner.get(UNASSIGNED) }] : known;
  }, [entries, owners]);

  const visible = filter === "all" ? groups : groups.filter(group => group.id === filter);
  const openIds = open ?? new Set(visible.slice(0, 1).map(group => group.id));
  const allOpen = visible.length > 0 && visible.every(group => openIds.has(group.id));
  const toggle = id => setOpen(() => {
    const next = new Set(openIds);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const cards = visible.flatMap(group => group.cards);
  const chips = owners.filter(owner => groups.some(group => group.id === owner.id));

  return <>
    <section className="fk-cards-summary" aria-label="Card summary">
      <span className="fk-cards-art" aria-hidden="true"><i /><i /></span>
      <span><b>{typeCount(cards, "Debit")}</b>Debit Cards</span>
      <span><b>{typeCount(cards, "Credit")}</b>Credit Cards</span>
      <span className="fk-cards-total"><b>{cards.length}</b>Total Cards</span>
    </section>

    {chips.length > 1 && <div className="fk-cards-chips" role="group" aria-label="Show cards of">
      <button type="button" aria-pressed={filter === "all"} onClick={() => { setFilter("all"); setOpen(null); }}>All Family</button>
      {chips.map(owner => <button key={owner.id} type="button" aria-pressed={filter === owner.id}
        onClick={() => { setFilter(owner.id); setOpen(new Set([owner.id])); }}>
        <ProfileAvatar memberId={owner.id} name={owner.name || owner.label} connectedPhotoUrl={owner.photoUrl} className="fk-cards-avatar" />
        {owner.id === owners[0]?.id ? "Me" : owner.relation}
      </button>)}
    </div>}

    <div className="fk-cards-heading">
      <h2>Cards by Family Member</h2>
      {visible.length > 1 && <button type="button" className="fk-wallet-link"
        onClick={() => setOpen(allOpen ? new Set() : new Set(visible.map(group => group.id)))}>
        {allOpen ? "Collapse all" : "Expand all"}</button>}
    </div>

    {visible.map(({ id, owner, cards: list }) => {
      const expanded = openIds.has(id);
      const name = owner ? owner.name || (owner.id === owners[0]?.id ? "Me" : owner.relation) : "Not assigned";
      return <section key={id} className={`fk-cards-group${expanded ? " is-open" : ""}`}>
        <button type="button" className="fk-cards-group-head" aria-expanded={expanded} onClick={() => toggle(id)}>
          {owner
            ? <ProfileAvatar memberId={owner.id} name={name} connectedPhotoUrl={owner.photoUrl} className="fk-cards-avatar fk-cards-avatar-lg" />
            : <span className="fk-cards-avatar fk-cards-avatar-lg fk-cards-unassigned" aria-hidden="true">?</span>}
          <span className="fk-cards-who"><strong>{name}</strong><small>{list.length} {list.length === 1 ? "Card" : "Cards"}</small></span>
          <Counts cards={list} />
          <ChevronDown className="fk-cards-chevron" aria-hidden="true" />
        </button>
        <div className="fk-cards-group-body" inert={!expanded}>
          <div>
            {list.map(entry => {
              const tag = !entry.damaged && expiryTag(entry.card.expiry);
              const last4 = digits(entry.card.number).slice(-4);
              return <button key={entry.itemId} type="button" className="fk-cards-row" disabled={entry.damaged}
                onClick={() => onOpen(entry.itemId)}>
                <span className={`fk-cards-badge${initials(entry.card.bank).length > 4 ? " is-long" : ""}`} aria-hidden="true">
                  {entry.damaged ? "!" : initials(entry.card.bank)}</span>
                <span className="fk-cards-row-text">
                  <strong>{entry.damaged ? "Unreadable card" : cardName(entry.card)}</strong>
                  <small>{[entry.card.network, last4 && `•••• ${last4}`].filter(Boolean).join(" · ") || entry.card.cardType}</small>
                </span>
                {tag && <em className={tag === "Expired" ? "is-expired" : undefined}>{tag}</em>}
                <ChevronDown className="fk-cards-row-arrow" aria-hidden="true" />
              </button>;
            })}
          </div>
        </div>
      </section>;
    })}
  </>;
}
