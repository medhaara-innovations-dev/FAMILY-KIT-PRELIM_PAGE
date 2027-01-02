/*
 * Documents → Money → Investments, Gold & Assets, Loans, Income Tax and Other Finance, in the Bank Accounts layout:
 * All Family opens a summary (a tile per type and a card per member); a member opens their records grouped by type;
 * a record opens its documents in the full-screen viewer, with the saved record under ⋮ → "<Group> Details".
 */
import { BriefcaseBusiness, Car, ChartLine, ChartPie, Coins, FileCheck, FileText, FolderOpen, Gem, GraduationCap, HandCoins, House, Mail, Medal, Receipt,
  ReceiptIndianRupee, ScrollText, TrendingUp, UserRound } from "lucide-react";
import BankSummary from "./BankSummary.jsx";
import InsuranceMemberPolicies from "./InsuranceMemberPolicies.jsx";

// Summary card icons; a kind without one uses its group's icon.
const TILE_ICONS = { ETF: ChartLine, "Mutual Funds": ChartPie, Bonds: ScrollText, Stocks: TrendingUp, Gold: Gem, Silver: Medal, Home: House, Vehicle: Car,
  Education: GraduationCap, "Gold Loan": Gem, Business: BriefcaseBusiness, Personal: UserRound, "Form 16": FileText, "Tax Paid": Receipt,
  Statements: FileText, Receipts: Receipt, Certificates: FileCheck, Letters: Mail };
const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;
const text = (item) => [item.subcategory, item.documentType, item.title, item.fileName].filter(Boolean).join(" ").replace(/[_-]+/g, " ");
const docKind = (item) => {
  const value = text(item);
  return [["Passbook", /\bpassbook\b/i], ["Statement", /\bstatement\b/i], ["Acknowledgement", /\backnowledge?ment\b/i],
    ["Sanction Letter", /\bsanction\b/i], ["Certificate", /\bcertificate\b/i], ["Invoice", /\binvoice\b|\bbill\b/i],
    ["Receipt", /\breceipt\b|\bchallan\b/i]].find(([, pattern]) => pattern.test(value))?.[0] || "Document";
};
const suffixOf = (item) => String(item.identitySummary?.identifierSuffix || "").match(/[A-Z0-9]{4}$/i)?.[0] || "";
// "AY 2024-25", "FY 2023-24" or "2024-2025" in the title or file name, as an assessment / financial year.
const yearOf = (item) => {
  const match = text(item).match(/\b(A\.?Y|F\.?Y|assessment year|financial year)?\.?\s*[:-]?\s*(20\d\d)\s*[-–/ ]\s*(20)?(\d\d)\b/i);
  // The second year must follow the first ("2024-25"), so dates such as "2024-12" are not taken as years.
  if (!match || (Number(match[2].slice(2)) + 1) % 100 !== Number(match[4])) return "";
  const prefix = /^f/i.test(match[1] || "") ? "FY" : "AY";
  return `${prefix} ${match[2]}-${match[4]}`;
};
const BANKS = "SBI|State Bank of India|ICICI|HDFC|Axis|Kotak|PNB|Punjab National Bank|Canara|Bank of Baroda|Union Bank|Indian Bank|IDFC|Yes Bank|IndusInd|Federal Bank";

// kinds: [kind, short label (tiles / chips), full name (group headers), how it is recognised]; the last kind catches the rest.
export const MONEY_GROUPS = {
  Investments: {
    id: "investment", accent: "#16934c", icon: TrendingUp, one: "Holding", many: "Holdings", has: "investments",
    details: "Investment Details", numberLabel: "Folio / A/c", always: ["Mutual Funds", "Stocks"],
    kinds: [
      ["ETF", "ETF", "Exchange Traded Funds (ETF)", /\betf\b|exchange traded/i],
      ["Mutual Funds", "Mutual Funds", "Mutual Funds", /mutual fund|\bmf\b|\bsip\b|folio|\bcams\b|kfin/i],
      ["Bonds", "Bonds", "Bonds & Debentures", /\bbonds?\b|debenture|\bsgb\b/i],
      ["Stocks", "Stocks", "Stocks & Demat", /stock|shares?\b|equity|demat|contract note|holding/i],
      ["Other", "Other", "Other Investments", /./],
    ],
    provider: new RegExp(`\\b(Zerodha|Groww|Upstox|Angel One|ICICI Direct|HDFC Securities|Kotak Securities|Paytm Money|CAMS|KFintech|NSDL|CDSL|${BANKS}|Nippon|Aditya Birla|Mirae|Parag Parikh|Tata|UTI|Franklin|DSP|Quant|Motilal Oswal)\\b`, "i"),
    company: (kind, provider, short) => provider ? `${provider} ${kind === "Other" ? "Investment" : short}` : null,
  },
  "Gold & Assets": {
    id: "gold", accent: "#dc8b13", icon: Coins, one: "Asset", many: "Assets", has: "gold & assets",
    details: "Asset Details", numberLabel: "Ref No", always: ["Gold"],
    kinds: [
      ["Digital Gold", "Digital Gold", "Digital Gold", /digital gold|safegold|augmont|mmtc/i],
      ["Gold", "Gold", "Gold & Jewellery", /gold|jewel/i],
      ["Silver", "Silver", "Silver", /silver/i],
      ["Other", "Other", "Other Assets", /./],
    ],
    provider: /\b(Tanishq|Malabar|Kalyan|Joyalukkas|CaratLane|GRT|Lalithaa|Bhima|PC Jeweller|Senco|PhonePe|Paytm|Google Pay|MMTC|SafeGold|Augmont)\b/i,
    company: (kind, provider, short) => provider ? `${provider} ${short}` : null,
  },
  Loans: {
    id: "loan", accent: "#095bc0", icon: HandCoins, one: "Loan", many: "Loans", has: "loans",
    details: "Loan Details", numberLabel: "Loan A/c", always: ["Home", "Vehicle", "Personal"],
    kinds: [
      ["Home", "Home", "Home Loans", /home loan|housing loan|mortgage|\bhousing\b/i],
      ["Vehicle", "Vehicle", "Vehicle Loans", /(?:vehicle|car|auto|two wheeler|bike) loan/i],
      ["Education", "Education", "Education Loans", /education loan|student loan/i],
      ["Gold Loan", "Gold Loan", "Gold Loans", /gold loan/i],
      ["Business", "Business", "Business Loans", /business loan|\bmsme\b|mudra/i],
      ["Personal", "Personal", "Personal Loans", /personal loan/i],
      ["Other", "Other", "Other Loans", /./],
    ],
    provider: new RegExp(`\\b(${BANKS}|Bajaj Finance|Bajaj Finserv|LIC Housing|Tata Capital|Muthoot|Manappuram|Mahindra Finance|Shriram|PNB Housing|Aditya Birla)\\b`, "i"),
    company: (kind, provider) => provider ? `${provider} ${kind === "Other" ? "Loan" : kind === "Gold Loan" ? "Gold Loan" : `${kind} Loan`}` : null,
  },
  "Income Tax": {
    id: "tax", accent: "#086b81", icon: ReceiptIndianRupee, one: "Record", many: "Records", has: "tax records",
    details: "Tax Details", numberLabel: "Ref No", always: ["ITR", "Form 16"], byYear: true,
    kinds: [
      ["ITR", "ITR", "Income Tax Returns (ITR)", /\bitr\b|income tax return|return of income/i],
      ["TDS", "TDS", "TDS Certificates", /\btds\b|form ?16 ?a\b/i],
      ["Form 16", "Form 16", "Form 16", /form ?16\b/i],
      ["26AS / AIS", "26AS / AIS", "Form 26AS / AIS", /26 ?as\b|\bais\b|\btis\b|annual information/i],
      ["GST", "GST", "GST", /\bgst/i],
      ["Tax Paid", "Tax Paid", "Tax Payments", /challan|advance tax|self assessment|tax paid/i],
      ["Other", "Other", "Other Tax Documents", /./],
    ],
    company: (kind, provider, short, year) => year ? `${short} ${year}` : null, // e.g. "ITR AY 2024-25"
  },
  "Other Finance": {
    id: "finance", accent: "#562399", icon: FolderOpen, one: "Record", many: "Records", has: "finance documents",
    details: "Document Details", numberLabel: "Ref No", always: [], single: true,
    kinds: [
      ["Statements", "Statements", "Statements", /statement/i],
      ["Receipts", "Receipts", "Receipts & Invoices", /receipt|invoice|\bbill\b/i],
      ["Certificates", "Certificates", "Certificates", /certificate/i],
      ["Letters", "Letters", "Letters & Notices", /letter|notice/i],
      ["Other", "Other", "Other Documents", /./],
    ],
    company: () => null,
  },
};

/** One row per record: a record's documents (same member, type and account suffix / tax year) grouped together. */
export function moneyGroupRows(records, config) {
  const groups = new Map();
  for (const item of records) {
    const kind = config.kinds.find(([, , , pattern]) => pattern.test(text(item)))[0];
    const suffix = config.byYear ? "" : suffixOf(item);
    const year = config.byYear ? yearOf(item) : "";
    const join = !config.single && (suffix || year);
    const key = join ? JSON.stringify([item.memberId, kind, join]) : item.documentId;
    const group = groups.get(key) || { kind, suffix, year, memberId: item.memberId, items: [] };
    group.items.push(item);
    groups.set(key, group);
  }
  return [...groups.values()].map(({ kind, suffix, year, memberId, items }) => {
    const [, short, full] = config.kinds.find(([value]) => value === kind);
    const ready = items.filter((item) => !item.reviewPending);
    const provider = config.provider && items.map((item) => text(item).match(config.provider)?.[0]).find(Boolean) || "";
    const titled = items[0].title || items[0].subcategory;
    return { id: items[0].documentId, kind, type: kind, memberId, items, documents: ready, pending: items.length > ready.length,
      company: config.company(kind, provider, short, year) || (config.single || kind === "Other" ? titled || full : full),
      plan: [ready.length > 1 ? plural(ready.length, "document", "documents") : ready[0] && docKind(ready[0]),
        items.length > ready.length && "Review pending"].filter(Boolean).join(" • "),
      number: suffix ? `•••• ${suffix}` : "" };
  });
}

export default function MoneyGroupSummary({ group, records, profiles, member, onSelectMember, onOpenRecord, onResume, viewerActions }) {
  const config = MONEY_GROUPS[group];
  const { kinds, one, many, icon: Icon } = config;
  const order = kinds.map(([kind]) => kind);
  const short = (kind) => kinds.find(([value]) => value === kind)?.[1] || kind;
  const rows = moneyGroupRows(records, config);
  if (!member) return <div className="bank-records bank-family">
    <BankSummary accounts={rows} profiles={profiles} onSelectMember={onSelectMember} terms={{
      id: config.id, title: `${group} Summary`, has: config.has, membersTitle: `Members with ${group}`, one, many,
      kinds: order, always: new Set(config.always), label: short, accent: config.accent,
      icon: Icon, icons: TILE_ICONS }} />
  </div>;
  return <div className="bank-records bank-family" style={{ "--fk-section-accent": config.accent }}>
    <InsuranceMemberPolicies key={member} thumbnailCards thumbnailPage={config.id === "tax" ? "tax" : "blank"} {...viewerActions}
      name={profiles.find(({ id }) => id === member)?.name || profiles.find(({ id }) => id === member)?.label || "Family member"}
      policies={rows}
      terms={{
        one, many, section: config.id, empty: `No ${config.has} added yet.`,
        // The number line shows only when the record carries one.
        numberLabel: (row) => row?.number ? config.numberLabel : "",
        lineLabel: (kind) => kinds.find(([value]) => value === kind)?.[2] || kind, chipLabel: short,
        rank: (kind) => order.indexOf(kind), icon: () => Icon, mark: () => <Icon size={20} />,
        groupTotal: (list) => plural(list.length, one, many),
        stripLabel: (item, row) => row.documents.length === 1 ? row.company : `${row.company} • ${docKind(item)}`,
      }}
      viewerAction={{ label: config.details, icon: Icon, onSelect: onOpenRecord }}
      onOpen={(row) => {
        // A record still waiting for review resumes the review instead.
        if (!row.pending && row.documents.length) return false;
        onResume(row.items.find((item) => item.reviewPending) || row.items[0]);
        return true;
      }} />
  </div>;
}
