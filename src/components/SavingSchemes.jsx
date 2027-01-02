/*
 * Money → Saving Schemes, same layout as Bank Accounts: All Family opens a summary (tiles per scheme type and a card
 * per member); a member opens their schemes grouped by type; a scheme opens its documents in the full-screen viewer,
 * with the existing scheme record under ⋮ → Scheme Details.
 */
import { PiggyBank } from "lucide-react";
import BankSummary from "./BankSummary.jsx";
import InsuranceMemberPolicies from "./InsuranceMemberPolicies.jsx";

// Short tile/chip label, full name for group headers, and how the scheme is recognised.
const SCHEMES = [
  ["PPF", "Public Provident Fund (PPF)", /\bppf\b|public provident fund/i],
  ["EPF", "Employees' Provident Fund (EPF)", /\bepf\b|employees'? provident fund|\buan\b|\bepfo\b/i],
  ["NPS", "National Pension System (NPS)", /\bnps\b|national pension/i],
  ["CPS", "Contributory Pension Scheme (CPS)", /\bcps\b|contributory pension/i],
  ["SSY", "Sukanya Samriddhi Yojana (SSY)", /\bssy\b|sukanya samriddhi/i],
  ["SCSS", "Senior Citizens' Savings Scheme (SCSS)", /senior citizens?'? savings scheme|\bscss\b/i],
  ["NSC", "National Savings Certificate (NSC)", /national savings certificate|\bnsc\b/i],
  ["KVP", "Kisan Vikas Patra (KVP)", /kisan vikas patra|\bkvp\b/i],
  ["Post Office", "Post Office Deposits", /post office|india post|time deposit|monthly income scheme|\bmis\b/i],
  ["Other", "Other Schemes", /./],
];
const KINDS = SCHEMES.map(([kind]) => kind);
const fullName = (kind) => SCHEMES.find(([value]) => value === kind)?.[1] || kind;
const PROVIDER = /\b(SBI|State Bank of India|ICICI|HDFC|Axis|Kotak|PNB|Punjab National Bank|Canara|Bank of Baroda|Union Bank|Indian Bank|India Post|Post Office|EPFO|NSDL|Protean|KFintech)\b/i;
const text = (item) => [item.subcategory, item.documentType, item.title, item.fileName].filter(Boolean).join(" ").replace(/[_-]+/g, " ");
const docKind = (item) => /\bpassbook\b/i.test(text(item)) ? "Passbook" : /\bstatement\b/i.test(text(item)) ? "Statement"
  : /\bcertificate\b/i.test(text(item)) ? "Certificate" : /\breceipt\b/i.test(text(item)) ? "Receipt" : "Document";
const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;

const summaryTerms = { id: "scheme", title: "Saving Schemes Summary", has: "saving schemes", membersTitle: "Members with Saving Schemes",
  one: "Scheme", many: "Schemes", kinds: KINDS, always: new Set(["PPF", "EPF", "NPS"]), label: (kind) => kind,
  icon: PiggyBank, accent: "#d6166d" }; // Money → Saving Schemes tile colour

const memberTerms = {
  one: "Scheme", many: "Schemes", numberLabel: "A/c No", empty: "No saving schemes added yet.", section: "saving",
  lineLabel: fullName, chipLabel: (kind) => kind, rank: (kind) => KINDS.indexOf(kind), icon: () => PiggyBank,
  mark: (row) => row.kind === "Post Office" ? "PO" : row.kind === "Other" ? <PiggyBank size={20} /> : row.kind,
  groupTotal: (list) => plural(list.length, "Scheme", "Schemes"),
  stripLabel: (item, row) => row.documents.length === 1 ? row.company : `${row.company} • ${docKind(item)}`,
};

/** One row per scheme: its documents grouped by type and the account's last four digits (when recorded). */
export function schemeRows(records) {
  const groups = new Map();
  for (const item of records) {
    const kind = SCHEMES.find(([, , pattern]) => pattern.test(text(item)))[0];
    const suffix = String(item.identitySummary?.identifierSuffix || "").match(/\d{4}$/)?.[0] || "";
    const key = suffix ? JSON.stringify([item.memberId, kind, suffix]) : item.documentId;
    const group = groups.get(key) || { kind, suffix, memberId: item.memberId, items: [] };
    group.items.push(item);
    groups.set(key, group);
  }
  return [...groups.values()].map(({ kind, suffix, memberId, items }) => {
    const ready = items.filter((item) => !item.reviewPending);
    const provider = items.map((item) => text(item).match(PROVIDER)?.[0]).find(Boolean) || "";
    return { id: items[0].documentId, kind, type: kind, memberId, items, documents: ready, pending: items.length > ready.length,
      // The group header already names the scheme, so a row leads with its provider ("SBI PPF", "India Post SSY").
      company: kind === "Other" ? items[0].title || items[0].subcategory || fullName(kind)
        : provider ? `${provider} ${kind === "Post Office" ? "Deposit" : kind}` : fullName(kind),
      plan: [ready.length > 1 ? plural(ready.length, "document", "documents") : ready[0] && docKind(ready[0]),
        items.length > ready.length && "Review pending"].filter(Boolean).join(" • "),
      number: suffix ? `•••• ${suffix}` : "" };
  });
}

export default function SavingSchemes({ records, profiles, member, onSelectMember, onOpenRecord, onResume, viewerActions }) {
  const rows = schemeRows(records);
  if (!member) return <div className="bank-records bank-family">
    <BankSummary accounts={rows} profiles={profiles} onSelectMember={onSelectMember} terms={summaryTerms} />
  </div>;
  return <div className="bank-records bank-family">
    <InsuranceMemberPolicies key={member} terms={memberTerms} thumbnailCards thumbnailPage="blank" {...viewerActions}
      name={profiles.find(({ id }) => id === member)?.name || profiles.find(({ id }) => id === member)?.label || "Family member"}
      policies={rows}
      viewerAction={{ label: "Scheme Details", icon: PiggyBank, onSelect: onOpenRecord }}
      onOpen={(row) => {
        // A scheme still waiting for review resumes the review instead.
        if (!row.pending && row.documents.length) return false;
        onResume(row.items.find((item) => item.reviewPending) || row.items[0]);
        return true;
      }} />
  </div>;
}
