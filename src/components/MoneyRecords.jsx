import { useState, useRef } from "react";
import { ChevronDown, ChevronRight, ListFilter, X, EllipsisVertical } from "lucide-react";
import { moneyGroups } from "./MoneyGrid.jsx";
import "./MoneyRecords.css";

const options = {
  Cards: ["Credit Card", "Debit Card"],
  Investments: ["Mutual Funds", "Stocks", "Bonds", "ETFs", "Other"],
  Loans: ["Home Loan", "Personal Loan", "Vehicle Loan", "Other Loans"],
  "Gold & Assets": ["Digital Gold", "Digital Silver", "Silver", "Gold"],
  "Income Tax": ["Income Tax (ITR)", "GST", "Property", "TDS", "Other Taxes"],
  "Other Finance": ["Receipt", "Other"],
};
const rules = {
  Cards: [/credit/i, /debit/i],
  Investments: [/fund/i, /stock|demat|share/i, /bond/i, /etf/i],
  Loans: [/home|housing/i, /personal/i, /vehicle|car loan/i],
  "Gold & Assets": [/digital gold/i, /digital silver/i, /silver/i, /gold/i],
  "Income Tax": [/itr|income tax/i, /gst/i, /property/i, /tds/i],
  "Other Finance": [/receipt|reciept/i],
};
function info(item, group) {
  const title = item.title || item.fileName || item.subcategory || group;
  const text = [title,item.subcategory,item.fileName].join(" ").replace(/[_-]/g," ");
  const bank = text.match(/\b(SBI|ICICI|HDFC|Axis|Kotak|PNB|Canara)\b/i)?.[0].toUpperCase();
  const index = rules[group]?.findIndex(rule => rule.test(text));
  const type = options[group]?.[index] || (group === "Cards" ? "Debit Card" : options[group]?.at(-1)) || item.subcategory || group;
  return { title, bank, type };
}

export function MoneySort({ group, value, select }) {
  const dialog = useRef(null);
  if (!options[group] || group === "Cards") return null;
  return <>
    <button className="fk-cat-search-btn" type="button" aria-label="Sort by categories" onClick={() => dialog.current.showModal()}><ListFilter size={17}/></button>
    <dialog className="money-sort" ref={dialog}>
      <header>Sort By Categories<button aria-label="Close" onClick={() => dialog.current.close()}><X size={16}/></button></header>
      {["All", ...options[group]].map(label => <button key={label} aria-pressed={value === label}
        onClick={() => { select(label); dialog.current.close(); }}>{label}</button>)}
    </dialog>
  </>;
}

function Summary({ item, group, profiles, onClick, expanded }) {
  const { title, bank, type } = info(item, group);
  const profile = profiles.find(p => p.id === item.memberId);
  const [, , Icon, color] = moneyGroups.find(([name]) => name === group);
  const suffix = String(item.identitySummary?.identifierSuffix || "").slice(-4);
  const logo = bank && (group === "Loans" || group === "Bank Accounts" || expanded);
  return <button className="money-row" type="button" style={{"--tone":color}} onClick={onClick}>
    {logo ? <b style={{background: ({HDFC:"#eb691f",ICICI:"#321087"})[bank] || "#0063cf"}}>{bank}</b> : <b><Icon/></b>}
    <span><strong>{title}</strong> <small>{type}</small>
      <span>{item.identitySummary?.holderName || profile?.name || profile?.label}</span>
      <em>{profile?.label || "Family"}</em> {suffix && <span>•••• •••• {suffix}</span>}
    </span>
    {expanded ? <ChevronDown/> : <ChevronRight/>}
  </button>;
}

export function MoneyRecords({ group, records, profiles, filter, select, open, record, actions, children, label }) {
  const [expanded,setExpanded] = useState(true);
  if (!group) return children;
  const cards = group === "Cards";
  const visible = records?.filter(item => filter === "All" || info(item,group).type === filter);
  if (record) return <div className="money-detail">
    <Summary item={record} profiles={profiles} group={group} expanded={expanded} onClick={() => setExpanded(!expanded)}/>
    <div hidden={!expanded}>
      <header>{record.subcategory || record.title || group}
        {record.scanStatus && <button aria-label="Document actions" onClick={actions}><EllipsisVertical size={20}/></button>}
      </header>
      {children}
    </div>
  </div>;
  return <div className="money-results">
    {cards ? <div className="money-tabs">{options.Cards.map(type => <button key={type} aria-pressed={filter === type} onClick={() => select(type)}>{type}</button>)}</div>
      : <div className="money-total">Results for {filter === "All" ? label : filter}<span>{visible.length} {group === "Bank Accounts" ? "documents" : "records"}</span></div>}
    {visible.map(item => <Summary key={item.documentId} item={item} group={group} profiles={profiles} onClick={() => open(item)}/>)}
    {!visible.length && <p role="status">No records found.</p>}
  </div>;
}
