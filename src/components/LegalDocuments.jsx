/*
 * Documents → Legal, in the Insurance / Money layout: All Family opens a summary (a tile per legal type and a card per
 * member); a tile opens every document of that type across the family; a member opens their documents grouped by type,
 * with Download / Share; a document opens the full-screen viewer.
 */
import { FileText, Gavel, Handshake, ScrollText, Stamp, UsersRound } from "lucide-react";
import { formatEventDate } from "../eventDates.js";
import BankSummary from "./BankSummary.jsx";
import { normalizedBirthDate } from "./extractedFieldDisplay.mjs";
import InsuranceMemberPolicies from "./InsuranceMemberPolicies.jsx";
import InsurancePolicyList from "./InsurancePolicyList.jsx";
import { LEGAL_ALWAYS, LEGAL_KINDS } from "./legalRecords.mjs";

const ICONS = { estate: ScrollText, attorney: Stamp, agreements: Handshake, notices: Gavel, guardianship: UsersRound, other: FileText };
// Type accents taken from existing FamilyKit colours (Legal, brand purple, Education, Legal Notices red, Health & Reports, Vehicles).
const ACCENTS = { estate: "#844B06", attorney: "#2D0B84", agreements: "#283DC6", notices: "#C62828", guardianship: "#C62882", other: "#526F8B" };
const ORDER = LEGAL_KINDS.map(([id]) => id);
const fullName = (kind) => LEGAL_KINDS.find(([id]) => id === kind)?.[1] || "Legal Documents";
const shortName = (kind) => LEGAL_KINDS.find(([id]) => id === kind)?.[2] || "Other";
const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;
const mark = (row) => { const Icon = ICONS[row.type] || FileText; return <Icon size={20} />; };
const withDate = (row) => {
  const date = normalizedBirthDate(row.date || "");
  return { ...row, plan: [row.plan, date.length === 10 ? formatEventDate(date) : row.date].filter(Boolean).join(" • ") };
};
const numberLabel = (row) => row?.number ? "Ref No" : "";

/**
 * rows: legalRows() output; profiles: family strip profiles (All Family included); member: selected profile id or null;
 * kind: the open type list, if any; onResume(item) reopens a document still waiting for review.
 */
export default function LegalDocuments({ rows, profiles, member, kind, onSelectMember, onSelectKind, onResume, accent, viewerActions }) {
  const people = profiles.filter(({ id }) => id !== "all-family");
  const ready = rows.filter(({ pending }) => !pending).map(withDate);
  const kinds = ORDER.filter((id) => ready.some(({ type }) => type === id));

  if (kind && !member) {
    return <InsurancePolicyList key={kind} type={kind} types={kinds} policies={ready} profiles={people} onType={(value) => onSelectKind(value, true)}
      accent={accent} {...viewerActions} terms={{
        one: "Document", many: "Documents", numberLabel, lineLabel: fullName, tabLabel: shortName, accents: ACCENTS, mark,
        tabsLabel: "Legal document type", nameFirst: true, heading: fullName, stripLabel: (item, row) => row?.company || "Document",
      }} />;
  }

  if (!member) {
    return <div className="bank-records bank-family">
      <BankSummary accounts={rows.map((row) => ({ ...row, kind: row.type }))} profiles={profiles} onSelectMember={onSelectMember}
        onSelectKind={(value) => onSelectKind(value)} terms={{
          id: "legal", title: "Legal Documents Summary", has: "legal documents", membersTitle: "Members with Legal Documents",
          one: "Document", many: "Documents", kinds: ORDER, always: new Set(LEGAL_ALWAYS), label: shortName, accent }} />
    </div>;
  }

  const name = people.find(({ id }) => id === member)?.name || people.find(({ id }) => id === member)?.label || "Family member";
  return <div className="bank-records bank-family" style={accent ? { "--fk-section-accent": accent } : undefined}>
    <InsuranceMemberPolicies key={member} {...viewerActions} name={name}
      policies={rows.filter(({ members }) => members.includes(member)).map(withDate)}
      terms={{
        one: "Document", many: "Documents", section: "legal", empty: "No legal documents added yet.", numberLabel,
        lineLabel: fullName, chipLabel: shortName, rank: (value) => ORDER.indexOf(value), icon: (value) => ICONS[value] || FileText,
        mark, groupTotal: (list) => plural(list.length, "Document", "Documents"), stripLabel: (item, row) => row.company,
      }}
      onOpen={(row) => {
        // A document still waiting for review resumes the review instead.
        if (!row.pending) return false;
        onResume(row.items[0]);
        return true;
      }} />
  </div>;
}
