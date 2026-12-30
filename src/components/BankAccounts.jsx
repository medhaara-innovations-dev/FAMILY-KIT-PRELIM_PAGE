import { useEffect, useState } from "react";
import { EllipsisVertical } from "lucide-react";
import { scannerRequest } from "../api/documentScannerApi.js";
import { downloadDocument } from "../api/documentsApi.js";
import { bankAccounts, bankDocumentLabel, maskedBankFields, matchingDocuments } from "./bankAccounts.mjs";
import SavedDocumentPreview from "./SavedDocumentPreview.jsx";
import BankFamilyList from "./BankFamilyList.jsx";
import BankSummary from "./BankSummary.jsx";
import InsuranceMemberPolicies from "./InsuranceMemberPolicies.jsx";
import { Landmark } from "lucide-react";
import BankAccountCard from "./BankAccountCard.jsx";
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

// Wording for the shared member screen (same layout as an Insurance member's policies).
const KINDS = ["Savings", "Current", "Fixed Deposit", "Recurring Deposit", "Other"];
const kindLabel = (kind) => ({ "Fixed Deposit": "Fixed Deposit (FD)", "Recurring Deposit": "Recurring Deposit (RD)" })[kind] || kind;
const accountCount = (count) => `${count} ${count === 1 ? "Account" : "Accounts"}`;
const bankTerms = {
  one: "Account", many: "Accounts", numberLabel: "A/c No", empty: "No bank accounts added yet.", section: "bank",
  lineLabel: kindLabel, chipLabel: kindLabel, rank: (kind) => KINDS.indexOf(kind), icon: () => Landmark,
  mark: (row) => row.badge || <Landmark size={20} />, groupTotal: (list) => accountCount(list.length),
  // Viewer strip: bank, plus the document kind when an account has more than one file.
  stripLabel: (item, row) => row.documents.length === 1 ? row.company : `${row.company} • ${bankDocumentLabel(item)}`,
};

// The eye on an account card reads the full number from the account's first filed document: the owner's saved review,
// or the sharing service for a shared profile's account (as Identity & Personal → Bank Accounts does).
function accountReveal(account) {
  const item = account.items.find((entry) => !entry.reviewPending
    && (entry.scanStatus === "READY" || entry.sharedDetails?.scanStatus === "READY"));
  if (!item || !account.suffix) return null;
  return { id: item.documentId, item, reveal: item.sharedSource ? "shared" : "revealBankAccount", type: "Bank Accounts", label: "account number" };
}

function BankOriginal({ item, onProfile, manage, upload, remove, onDeleted }) {
  const [actions, setActions] = useState(false);
  const label = bankDocumentLabel(item);
  const plain = !item.scanStatus && !item.sharedSource;
  return <section className="bank-original" aria-label={label}>
    <header><strong>{label}</strong>
      <button type="button" aria-label={label + " actions"} onClick={() => setActions(true)}><EllipsisVertical size={21}/></button>
    </header>
    <SavedDocumentPreview bankPreview item={item} title={label}
      originalUrl={plain ? () => downloadDocument(item.documentId) : undefined}
      profileActions={plain} onRemove={() => remove(item)}
      actionsOpen={actions} onActionsClose={() => setActions(false)}
      onProfile={() => onProfile(item)} onManage={manage(item)} onReplace={upload} onDeleted={onDeleted}/>
  </section>;
}

export default function BankAccounts({ records, profiles, record, query, open, summary, onSelectMember, member, viewerActions, ...actions }) {
  const { details, loading } = useBankFields(records);
  const accounts = bankAccounts(records, details, profiles);
  const current = record && accounts.find(account => account.items.some(item => item.documentId === record.documentId));
  const originals = current ? matchingDocuments(current, query) : [];
  const count = originals.length;
  if (loading) return <p role="status">Loading bank accounts…</p>;
  if (record && !current) return <p role="status">This account is unavailable.</p>;
  // All Family opens the family summary; a selected member (or a search) keeps the account list.
  if (!current && summary && accounts.length && !query) return <div className="bank-records bank-family">
    <BankSummary accounts={accounts} profiles={profiles} onSelectMember={onSelectMember} />
  </div>;
  // A selected member opens their accounts, grouped by type; an account opens its documents in the full-screen viewer,
  // with the account card (number, IFSC, branch, edit) under the viewer's ⋮ → Account Details.
  if (!current && member && accounts.length && !query) return <div className="bank-records bank-family">
    <InsuranceMemberPolicies key={member} terms={bankTerms} thumbnailCards thumbnailPage="bank" {...viewerActions}
      viewerAction={{ label: "Account Details", icon: Landmark, onSelect: (item) => open(item) }}
      name={profiles.find(({ id }) => id === member)?.name || profiles.find(({ id }) => id === member)?.label || "Family member"}
      policies={accounts.map((account) => ({
        id: account.items[0].documentId, type: account.kind, company: account.title, badge: account.initials, account,
        // The member is already selected, so the holder's name is not repeated; joint accounts still say so.
        plan: [account.type || kindLabel(account.kind), account.pending ? "Review pending" : account.joint && "Joint"]
          .filter(Boolean).join(" • "),
        // Only the last four digits are stored; the screen masks everything before them.
        number: account.suffix ? `•••• ${account.suffix}` : "", documents: account.items.filter((item) => !item.reviewPending),
        reveal: accountReveal(account),
      }))}
      onOpen={({ account }) => {
        // An account still waiting for review resumes the review instead.
        if (!account.pending) return false;
        open(account.items.find((item) => item.reviewPending));
        return true;
      }} />
  </div>;
  if (!current) return <div className="bank-records bank-family">
    <BankFamilyList accounts={accounts} profiles={profiles} query={query} open={open} upload={actions.upload} />
  </div>;
  return <div className="bank-records">
    <BankAccountCard account={current} onDeleted={actions.onDeleted}/>
    <div className="bank-total">
      <strong>Documents</strong>
      <span>{count} {count === 1 ? "document" : "documents"}</span>
    </div>
    <div className="bank-expanded bank-documents">
      {originals.map(item => <BankOriginal key={item.documentId} item={item} {...actions}/>)}
      {!count && <p role="status">{query ? "No matching documents." : "No bank documents yet."}</p>}
    </div>
  </div>;
}
