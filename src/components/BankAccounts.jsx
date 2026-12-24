import { useEffect, useState } from "react";
import { ChevronDown, ChevronRight, Ellipsis, Landmark } from "lucide-react";
import { scannerRequest } from "../api/documentScannerApi.js";
import { downloadDocument } from "../api/documentsApi.js";
import { bankAccounts, bankDocumentLabel, maskedBankFields, matchingDocuments } from "./bankAccounts.mjs";
import SavedDocumentPreview from "./SavedDocumentPreview.jsx";
import BankFamilyList from "./BankFamilyList.jsx";
import "./BankAccounts.css";

// Older scanner responses contain the masked fields only on the individual record.
function useBankFields(records) {
  const key = JSON.stringify(records.filter(item => !item.bankSummary && !item.sharedSource &&
    !item.reviewPending && item.scanStatus === "READY").map(item => [item.documentId, item.revision, item.updatedAt]));
  const [result, setResult] = useState(null);
  useEffect(() => {
    const pending = JSON.parse(key);
    if (!pending.length) return;
    const controller = new AbortController();
    const { signal } = controller;
    const details = new Map();
    async function load() {
      while (pending.length && !signal.aborted) {
        const [id] = pending.shift();
        try {
          const { extracted } = await scannerRequest("/" + encodeURIComponent(id), { signal });
          details.set(id, maskedBankFields(extracted));
        } catch {
          // Keep the original accessible even when its extracted fields are unavailable.
        }
      }
    }
    Promise.all(Array.from({length: Math.min(pending.length, 4)}, load)).then(() => {
      if (!signal.aborted) setResult({ key, details });
    });
    return () => controller.abort();
  }, [key]);
  return { details: result?.key === key ? result.details : new Map(), loading: key !== "[]" && result?.key !== key };
}

function AccountRow({ account, expanded, onClick }) {
  const { title, initials, color, holder, relation, suffix, type } = account;
  return <button type="button" className="bank-row" aria-expanded={expanded} onClick={onClick}>
    <span className="bank-logo" style={{backgroundColor: color}}>{initials || <Landmark size={20}/>}</span>
    <span className="bank-summary">
      <span><strong>{title}</strong>{type && <small>{type}</small>}</span>
      {holder && holder !== relation && <span>{holder}</span>}
      <span><em>{relation}</em>{suffix && <span className="bank-number">•••• •••• {suffix}</span>}</span>
    </span>
    {expanded ? <ChevronDown size={18}/> : <ChevronRight size={18}/>}
  </button>;
}

function BankOriginal({ item, onProfile, manage, upload, remove, onDeleted }) {
  const [actions, setActions] = useState(false);
  const label = bankDocumentLabel(item);
  const plain = !item.scanStatus && !item.sharedSource;
  return <section className="bank-original" aria-label={label}>
    <header><strong>{label}</strong>
      <button type="button" aria-label={label + " actions"} onClick={() => setActions(true)}><Ellipsis size={21}/></button>
    </header>
    <SavedDocumentPreview bankPreview item={item} title={label}
      originalUrl={plain ? () => downloadDocument(item.documentId) : undefined}
      profileActions={plain} onRemove={() => remove(item)}
      actionsOpen={actions} onActionsClose={() => setActions(false)}
      onProfile={() => onProfile(item)} onManage={manage(item)} onReplace={upload} onDeleted={onDeleted}/>
  </section>;
}

export default function BankAccounts({ records, profiles, record, query, label, open, ...actions }) {
  const { details, loading } = useBankFields(records);
  const [expanded, setExpanded] = useState(true);
  const accounts = bankAccounts(records, details, profiles);
  const current = record && accounts.find(account => account.items.some(item => item.documentId === record.documentId));
  const visible = accounts.filter(account => matchingDocuments(account, query).length);
  const originals = current ? matchingDocuments(current, query) : [];
  const count = current ? originals.length : visible.reduce((total, account) => total + matchingDocuments(account, query).length, 0);
  if (loading) return <p role="status">Loading bank accounts…</p>;
  if (record && !current) return <p role="status">This account is unavailable.</p>;
  if (!current) return <div className="bank-records bank-family">
    <BankFamilyList accounts={accounts} profiles={profiles} query={query} open={open} upload={actions.upload} />
  </div>;
  return <div className="bank-records">
    <div className="bank-total">
      {current ? <strong>All Documents</strong> : "Results for " + (label === "All Family" ? "all Family" : label)}
      <span>{count} {count === 1 ? "document" : "documents"}</span>
    </div>
    {current ? <div className="bank-expanded">
      <AccountRow account={current} expanded={expanded} onClick={() => setExpanded(value => !value)}/>
      <div hidden={!expanded}>
        {originals.map(item => <BankOriginal key={item.documentId} item={item} {...actions}/>)}
      </div>
    </div> : visible.map(account => <AccountRow key={account.items[0].documentId} account={account}
      onClick={() => open(account.items[0])}/>)}
    {!count && <p role="status">{query ? "No matching documents." : "No bank documents yet."}</p>}
  </div>;
}
