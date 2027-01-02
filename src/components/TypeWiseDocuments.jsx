/*
 * Documents sections shown type-wise (Legal, Medical Records, Other Documents), in the Insurance / Money layout: All Family opens a summary
 * (a tile per type and a card per member); a tile opens every document of that type across the family. A member opens the
 * same summary with their counts and a card per type; a type opens their thumbnails, with Download / Share; a thumbnail opens
 * the full-screen viewer. Medical Records → Blood Donations has its own screen (BloodDonations.jsx).
 */
import { Award, ClipboardList, ClipboardPlus, Droplet, FileText, Flame, FlaskConical, Gavel, Handshake, HeartPulse, Home, Hospital, IdCard, Mail, Pill, Receipt, ScanLine, ScrollText,
  Smartphone, Stamp, Syringe, Tv, UsersRound, Wifi, Zap } from "lucide-react";
import { formatEventDate } from "../eventDates.js";
import BankSummary from "./BankSummary.jsx";
import { useBloodDonations } from "./BloodDonations.jsx";
import InsurancePolicyList from "./InsurancePolicyList.jsx";
import { LEGAL_ALWAYS, LEGAL_KINDS, legalKindOf, legalRows } from "./legalRecords.mjs";
import { bloodHistoryRows, MEDICAL_ALWAYS, MEDICAL_KINDS, medicalKindOf, medicalRows } from "./medicalRecords.mjs";
import { OTHER_ALWAYS, OTHER_KINDS, otherKindOf, otherRows } from "./otherRecords.mjs";
import { BILL_ALWAYS, BILL_KINDS, billKindOf, billRows } from "./billRecords.mjs";
import { printedDate } from "./typeWiseRecords.mjs";
import { BodyScanIcon } from "./SummaryCard.jsx";
import { TypeWiseMemberList, TypeWiseMemberSummary } from "./TypeWiseMember.jsx";

/*
 * Each section: its types (kinds), how documents become rows, the URL parameter of its type list, wording, and type icons
 * and accents (taken from existing FamilyKit colours).
 */
export const TYPE_WISE_SECTIONS = {
  Legal: {
    id: "legal", param: "legalType", kinds: LEGAL_KINDS, always: LEGAL_ALWAYS, kindOf: legalKindOf, rows: legalRows,
    title: "Legal Documents Summary", has: "legal documents", membersTitle: "Members with Legal Documents", typesTitle: "Legal Document Types",
    empty: "No legal documents added yet.", tabsLabel: "Legal document type", accentOf: "Legal",
    icons: { estate: ScrollText, attorney: Stamp, agreements: Handshake, notices: Gavel, guardianship: UsersRound, other: FileText },
    accents: { estate: "#844B06", attorney: "#2D0B84", agreements: "#283DC6", notices: "#C62828", guardianship: "#C62882", other: "#526F8B" },
  },
  "Medical Records": {
    id: "medical", param: "medicalType", kinds: MEDICAL_KINDS, always: MEDICAL_ALWAYS, kindOf: medicalKindOf, rows: medicalRows,
    title: "Medical Records Summary", has: "medical records", membersTitle: "Members with Medical Records", typesTitle: "Medical Record Types",
    empty: "No medical records added yet.", tabsLabel: "Medical record type", accentOf: "Health & Reports",
    icons: { prescriptions: Pill, labs: FlaskConical, imaging: ScanLine, discharge: Hospital, vaccination: Syringe, blood: Droplet, other: FileText },
    accents: { prescriptions: "#13A699", labs: "#283DC6", imaging: "#526F8B", discharge: "#C62882", vaccination: "#2D0B84", blood: "#C62882",
      other: "#844B06" },
    // The summary card's first three types, names and icons (owner's reference).
    tileOrder: ["labs", "imaging", "prescriptions", "blood", "vaccination", "discharge", "other"],
    tileLabels: { labs: "Reports" }, tileIcons: { labs: FileText, imaging: BodyScanIcon, prescriptions: ClipboardPlus, other: HeartPulse }, othersIcon: HeartPulse,
  },
  "Other Documents": {
    id: "other", param: "otherType", kinds: OTHER_KINDS, always: OTHER_ALWAYS, kindOf: otherKindOf, rows: otherRows,
    title: "Other Documents Summary", has: "other documents", membersTitle: "Members with Other Documents", typesTitle: "Other Document Types",
    empty: "No other documents added yet.", tabsLabel: "Document type", accentOf: "Documents",
    icons: { ids: IdCard, certificates: Award, letters: Mail, receipts: Receipt, forms: ClipboardList, other: FileText },
    accents: { ids: "#273FB7", certificates: "#844B06", letters: "#283DC6", receipts: "#13A699", forms: "#C62882", other: "#526F8B" },
  },
  // Documents → Bills stores the bill papers; the main Bills & Renewals category (category=1) is the live view.
  "Bills & Renewals": {
    id: "bills", param: "billKind", kinds: BILL_KINDS, always: BILL_ALWAYS, kindOf: billKindOf, rows: billRows,
    title: "Bills Summary", has: "bills", membersTitle: "Members with Bills", typesTitle: "Bill Types",
    empty: "No bills added yet.", tabsLabel: "Bill type", accentOf: "Bills & Renewals",
    icons: { power: Zap, water: Droplet, gas: Flame, internet: Wifi, tv: Tv, mobile: Smartphone, home: Home, other: Receipt },
    accents: { power: "#844B06", water: "#283DC6", gas: "#C62828", internet: "#13A699", tv: "#C62882", mobile: "#2D0B84", home: "#273FB7",
      other: "#526F8B" },
  },
};

const withDate = (row) => {
  const date = printedDate(row.date);
  return { ...row, plan: [row.plan, date ? formatEventDate(date) : row.date].filter(Boolean).join(" • ") };
};
const numberLabel = (row) => row?.number ? "Ref No" : "";

/**
 * section: a TYPE_WISE_SECTIONS entry; rows: its rows() output; profiles: family strip profiles (All Family included);
 * member: selected profile id or null; kind: the open type, if any (All Family: the family's list; a member: their
 * thumbnails); onResume(item) reopens a document still in review; onOpenMemberKind(kind): a type opened from a member's
 * summary; ownIds: the profiles blood donations can be added for (Medical Records).
 */
export default function TypeWiseDocuments({ section, rows, profiles, member, kind, onSelectMember, onSelectKind, onOpenMemberKind, onResume,
  accent, viewerActions, ownIds }) {
  const medicalMember = section.id === "medical" && Boolean(member);
  const { donations } = useBloodDonations(medicalMember && !kind);
  const { kinds: KINDS, icons, accents } = section;
  const order = KINDS.map(([id]) => id);
  const fullName = (value) => KINDS.find(([id]) => id === value)?.[1] || "Documents";
  const shortName = (value) => KINDS.find(([id]) => id === value)?.[2] || "Other";
  const mark = (row) => { const Icon = icons[row.type] || FileText; return <Icon size={20} />; };
  const people = profiles.filter(({ id }) => id !== "all-family");
  const ready = rows.filter(({ pending }) => !pending).map(withDate);
  const kinds = order.filter((id) => ready.some(({ type }) => type === id));

  if (kind && !member) {
    return <InsurancePolicyList key={kind} type={kind} types={kinds} policies={ready} profiles={people} onType={(value) => onSelectKind(value, true)}
      accent={accent} {...viewerActions} terms={{
        one: "Document", many: "Documents", numberLabel, lineLabel: fullName, tabLabel: shortName, accents, mark,
        tabsLabel: section.tabsLabel, nameFirst: true, thumbnails: true, heading: fullName, stripLabel: (item, row) => row?.company || "Document",
      }} />;
  }

  if (!member) {
    return <div className="bank-records bank-family">
      <BankSummary accounts={rows.map((row) => ({ ...row, kind: row.type }))} profiles={profiles} onSelectMember={onSelectMember}
        onSelectKind={(value) => onSelectKind(value)} terms={{
          id: section.id, title: section.title, has: section.has, membersTitle: section.membersTitle,
          one: "Document", many: "Documents", kinds: section.tileOrder || order, always: new Set(section.always), label: shortName, accent,
          icon: FileText, icons: { ...icons, ...section.tileIcons }, tileLabels: section.tileLabels, othersIcon: section.othersIcon }} />
    </div>;
  }

  const name = people.find(({ id }) => id === member)?.name || people.find(({ id }) => id === member)?.label || "Family member";
  if (kind) {
    return <TypeWiseMemberList key={`${member}:${kind}`} rows={rows.filter(({ members, type }) => type === kind && members.includes(member))}
      name={name} title={fullName(kind)} typeAccent={accents[kind]} empty={`No ${fullName(kind).toLowerCase()} for ${name} yet.`}
      onResume={onResume} viewerActions={viewerActions} />;
  }
  // Blood Donations counts donations added without a certificate too, as its own screen does.
  let blood = null;
  if (medicalMember) {
    const certificates = rows.filter(({ type, members }) => type === "blood" && members.includes(member))
      .map((row) => ({ id: row.id, item: row.items[0], memberId: member, pending: row.pending, date: printedDate(row.date), place: row.place }));
    const history = bloodHistoryRows(certificates, donations || [], ownIds?.has(member) ? new Set([member]) : new Set());
    blood = { donations: history.length, certificates: history.filter(({ item, pending }) => item && !pending).length,
      last: history.filter(({ pending }) => !pending).find(({ date }) => date)?.date, canAdd: Boolean(ownIds?.has(member)) };
  }
  return <TypeWiseMemberSummary key={member} section={section} rows={rows} member={member} name={name} accent={accent}
    onOpenKind={onOpenMemberKind} blood={blood} />;
}
