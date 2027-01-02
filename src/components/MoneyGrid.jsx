import { Coins, FolderOpen, HandCoins, Landmark, Layers, PiggyBank, ReceiptIndianRupee, TrendingUp } from "lucide-react";
import { Bank, Cards, Investments, Savings, Loans, Tax, Other } from "./MoneyIcons.jsx";
import ProfileAvatar from "./ProfileAvatar.jsx";
import SummaryCard from "./SummaryCard.jsx";
import { identityType } from "./savedDocumentRoute.mjs";
import "./MoneyGrid.css";

function Gold() {
  return <svg viewBox="-1 -3 46 42" fill="#ffc655" stroke="#a35c04" strokeWidth="1.6">
    <path d="M13 16l4-9h10l4 9zM2 28l4-9h10l4 9zM24 28l4-9h10l4 9z"/>
    <path stroke="white" d="M18 10h8M7 22h8M29 22h8"/>
  </svg>;
}

export const moneyGroups = [
  ["Bank Accounts", "Savings · Current · FD · RD", Bank, "#273fb7", /(?:bank|savings?|current) accounts?|bank statement|passbook|fixed deposit|recurring deposit|\b(?:fd|rd)\b/i],
  // Cards are counted from the Card Wallet, not from scanned documents.
  ["Cards", "Credit & Debit cards", Cards, "#cb560e"],
  ["Investments", "Mutual Funds · Stocks · Bonds", Investments, "#16934c", /invest|fund|stock|bond|etf|demat|equity/i],
  ["Saving Schemes", "PPF · NPS · CPS · EPF · SSY", Savings, "#d6166d", /saving|ppf|nps|cps|epf|ssy/i],
  ["Gold & Assets", "Gold · Silver · Digital Gold", Gold, "#dc8b13", /gold|silver|asset|jewel/i],
  ["Loans", "Home · Vehicle · Personal", Loans, "#095bc0", /loan|emi\b|mortgage/i],
  ["Income Tax", "Income · GST · TDS · Returns", Tax, "#086b81", /tax|gst|tds|itr|form 16|returns/i],
  ["Other Finance", "Other money documents", Other, "#562399"],
];

// Government small savings schemes: Post Office deposits, NSC, KVP, SCSS. Bank FD / RD stay in Bank Accounts.
const SMALL_SAVINGS = /\b(?:post office|india post)\b.*\b(?:deposit|time deposit|recurring|monthly income|mis|td|rd)\b|\b(?:post office|india post) (?:td|rd|mis)\b|\bnational savings certificate\b|\bNSC\b|\bkisan vikas patra\b|\bKVP\b|\bsenior citizens?'? savings scheme\b|\bSCSS\b|\bmonthly income scheme\b|\btime deposit\b/i;

export function moneyGroupOf(item) {
  if ([item.subcategory, item.title, item.fileName].some(value => SMALL_SAVINGS.test(value?.replace(/[_-]/g, " ") || "")))
    return "Saving Schemes";
  if (identityType(item) === "Bank Accounts") return "Bank Accounts";
  for (const value of [item.subcategory, item.title, item.fileName]) {
    const group = moneyGroups.find(([, , , , pattern]) => pattern?.test(value?.replace(/[_-]/g, " ") || ""));
    if (group) return group[0];
  }
  return "Other Finance";
}

function Border() {
  return <svg className="money-border" viewBox="0 0 330 146" fill="none" stroke="currentColor" aria-hidden="true">
    {[0, 1].map(i => <g key={i} transform={i ? "rotate(180 165 73)" : undefined}>
      {[9, 13, 17].map(y => <path key={y} strokeWidth=".9" opacity=".64" d={`M4 ${y}H326`}/>)}
      <path d="M6 25V123" strokeWidth="5" strokeDasharray="8 5" opacity=".42"/>
      {[17,313].map(x => <g key={x} transform={`translate(${x} 18)`}>
        {Array.from({length: 10}, (_, n) => <ellipse key={n} cy="-6" rx="3" ry="7" transform={`rotate(${36*n})`} opacity=".52"/>)}
      </g>)}
    </g>)}
  </svg>;
}

const SUMMARY_ICONS = { "Bank Accounts": Landmark, Investments: TrendingUp, "Saving Schemes": PiggyBank, "Gold & Assets": Coins, Loans: HandCoins,
  "Income Tax": ReceiptIndianRupee, "Other Finance": FolderOpen };

/** Summary of every Money document by group (cards are encrypted in the Card Wallet, so they are not counted). */
export function MoneySummary({ records, profiles, accent, onOpen }) {
  const unique = [...new Map(records.map(item => [item.documentId, item])).values()];
  const tiles = ["Bank Accounts", "Investments", "Saving Schemes", ...moneyGroups.map(([name]) => name)]
    .filter((name, index, all) => name !== "Cards" && all.indexOf(name) === index).map(name => {
      const count = unique.filter(item => moneyGroupOf(item) === name).length;
      return { id: name, label: name, count, Icon: SUMMARY_ICONS[name], onClick: count ? () => onOpen(name) : undefined };
    });
  return <SummaryCard name="Money Summary" accent={accent} members={profiles.filter(({ id }) => unique.some(({ memberId }) => memberId === id)).length}
    total={unique.length} tiles={tiles} />;
}

export function MoneyGrid({ records, cards, profiles, query, onOpen }) {
  return <div className="money-grid">
    {moneyGroups.map(([name, description, , color], index) => {
      const items = name === "Cards" ? cards || [] : records.filter(item => moneyGroupOf(item) === name);
      if (query && !items.length && !(name + " " + description).toLowerCase().includes(query)) return null;
      const holders = profiles.filter(p => items.some(item => item.memberId === p.id)).slice(0, 4);
      return <button key={name} type="button" style={{ "--ink": color }} onClick={() => onOpen(name)}>
        <Border/>
        <span className="money-icon" style={{backgroundPosition: `center ${index * 100 / 7}%`}} aria-hidden="true"/>
        <strong>{name}</strong>
        <span className="money-description">{description}</span>
        <span className="money-count"><Layers/>{items.length} {items.length === 1 ? "Record" : "Records"}</span>
        <span className="money-owners">{holders.map(p => <ProfileAvatar key={p.id} memberId={p.id}
          name={p.name || p.label} connectedPhotoUrl={p.connectedPhotoUrl} className="money-avatar"/>)}</span>
      </button>;
    })}
  </div>;
}
