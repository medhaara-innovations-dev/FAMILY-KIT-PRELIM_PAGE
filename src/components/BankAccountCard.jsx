import { useEffect, useRef, useState } from "react";
import { EllipsisVertical, Eye, EyeOff, Landmark, Pencil, Share2, Trash2 } from "lucide-react";
import { scannerRequest } from "../api/documentScannerApi.js";
import { deleteDocument, DOCUMENT_SAVED } from "../api/documentsApi.js";

const REVEAL_MS = 30000;
const FORM = [
  ["holders", "Account holder name"], ["bankName", "Bank name"], ["accountType", "Type of account"],
  ["ifsc", "IFSC code"], ["branch", "Branch"], ["bankAddress", "Branch address"], ["micr", "MICR code"],
];
const TYPES = ["Savings", "Current", "Salary", "Fixed Deposit", "Recurring Deposit", "NRE", "NRO"];

const owned = item => !item.sharedSource;
const scanned = item => owned(item) && !item.reviewPending && item.scanStatus === "READY";

/** Saved scan details for each of the account's own documents (shared ones carry theirs). */
function useAccountRecords(items) {
  const key = JSON.stringify(items.filter(scanned).map(item => [item.documentId, item.revision, item.updatedAt]));
  const [state, setState] = useState({ key: "", records: {} });
  useEffect(() => {
    const controller = new AbortController();
    Promise.all(JSON.parse(key).map(([id]) => scannerRequest("/" + encodeURIComponent(id), { signal: controller.signal })
      .then(record => [id, record]).catch(() => null)))
      .then(results => { if (!controller.signal.aborted) setState({ key, records: Object.fromEntries(results.filter(Boolean)) }); });
    return () => controller.abort();
  }, [key]);
  return [state.key === key ? state.records : {}, records => setState(current => ({ ...current, records }))];
}

export function accountFields(items, records) {
  const fields = {};
  for (const item of items) {
    const rows = (records[item.documentId]?.extracted || item.sharedDetails?.extracted)?.details || [];
    for (const { fieldKey, value } of rows) if (value && !fields[fieldKey]) fields[fieldKey] = String(value);
  }
  return fields;
}

const groupDigits = number => number.replace(/(\d{4})(?=\d)/g, "$1 ");

/** Bank account card: bank, holder, type, IFSC, branch and the masked account number, with Edit and Delete in ⋮. */
export default function BankAccountCard({ account, onDeleted }) {
  const [records, setRecords] = useAccountRecords(account.items);
  const fields = accountFields(account.items, records);
  const editable = account.items.filter(item => records[item.documentId]?.extracted?.documentType === "Bank Details");
  const revealFrom = account.items.find(item => records[item.documentId]?.canRevealBankAccount);
  const mine = account.items.filter(owned);
  const [number, setNumber] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [mode, setMode] = useState(""); // "", "edit" or "delete"
  const [form, setForm] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const menuRef = useRef();
  const timer = useRef();

  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (!menuOpen) return;
    const close = event => { if (!menuRef.current?.contains(event.target)) setMenuOpen(false); };
    const escape = event => { if (event.key === "Escape") setMenuOpen(false); };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", escape); };
  }, [menuOpen]);

  const holder = fields.holders || account.holder;
  const ownership = fields.ownership || (account.joint ? "Joint" : "");
  const suffix = account.suffix || String(fields["account number"] || "").match(/\d{4}$/)?.[0];
  const title = account.name || account.title;

  async function run(action) {
    setBusy(true);
    setError("");
    setStatus("");
    try { await action(); } catch (failure) { setError(failure.message || "Something went wrong. Try again."); } finally { setBusy(false); }
  }

  function toggleNumber() {
    if (number) { setNumber(""); clearTimeout(timer.current); return; }
    run(async () => {
      const result = await scannerRequest(`/${encodeURIComponent(revealFrom.documentId)}/review`, { data: { action: "revealBankAccount" } });
      if (typeof result.number !== "string" || !/^[0-9]{6,24}$/.test(result.number)) throw new Error("The full account number is unavailable.");
      setNumber(result.number);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setNumber(""), REVEAL_MS);
    });
  }

  function share() {
    const lines = [
      holder && `Account holder: ${holder}`,
      fields.bankName || account.title ? `Bank: ${fields.bankName || account.title}` : "",
      number ? `Account number: ${number}` : suffix ? `Account number: ending ${suffix}` : "",
      fields.ifsc && `IFSC: ${fields.ifsc}`,
      fields.branch && `Branch: ${fields.branch}`,
      account.type && `Account type: ${account.type}`,
    ].filter(Boolean).join("\n");
    run(async () => {
      if (typeof navigator.share === "function") {
        try { await navigator.share({ title, text: lines }); return; } catch (failure) { if (failure.name === "AbortError") return; }
      }
      await navigator.clipboard.writeText(lines);
      setStatus("Account details copied.");
    });
  }

  function startEdit() {
    setForm(Object.fromEntries([...FORM.map(([key]) => [key, fields[key] || (key === "holders" ? account.holder : key === "bankName" ? account.title : "")]),
      ["ownership", ownership]]));
    setMode("edit");
  }

  function save(event) {
    event.preventDefault();
    run(async () => {
      const updates = Object.fromEntries(Object.entries(form).map(([key, value]) => [key, String(value || "").trim()]));
      const next = { ...records };
      for (const item of editable) {
        const record = records[item.documentId];
        next[item.documentId] = await scannerRequest(`/${encodeURIComponent(item.documentId)}/review`, {
          data: { action: "updateBankDetails", revision: record.customFieldsRevision, fields: updates },
        });
      }
      setRecords(next);
      setMode("");
      setStatus("Account details saved.");
      window.dispatchEvent(new Event(DOCUMENT_SAVED));
    });
  }

  function remove() {
    run(async () => {
      for (const item of mine) await deleteDocument(item.documentId);
      onDeleted?.();
    });
  }

  const set = key => event => setForm(current => ({ ...current, [key]: event.target.value }));

  return <section className="bank-card-detail" aria-label={title}>
    <div className="bank-card" style={{ "--bank": account.color }}>
      <div className="bank-card-top">
        <span className="bank-card-logo">{account.initials || <Landmark size={18} aria-hidden="true" />}</span>
        <span className="bank-card-title">
          <strong>{title}</strong>
          <span className="bank-card-tags">
            {account.kind !== "Other" && <small>{account.kind === "Savings" || account.kind === "Current" ? account.kind : account.kind.replace(" Deposit", " deposit")}</small>}
            {ownership && <small>{ownership}</small>}
          </span>
        </span>
        {mine.length > 0 && <div className="bank-card-menu" ref={menuRef}>
          <button type="button" aria-label="Account actions" aria-haspopup="menu" aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}>
            <EllipsisVertical size={20} aria-hidden="true" /></button>
          {menuOpen && <div role="menu" className="bank-card-menu-list">
            {editable.length > 0 && <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); startEdit(); }}>
              <Pencil size={15} aria-hidden="true" /> Edit</button>}
            <button type="button" role="menuitem" className="bank-card-menu-danger" onClick={() => { setMenuOpen(false); setMode("delete"); }}>
              <Trash2 size={15} aria-hidden="true" /> Delete</button>
          </div>}
        </div>}
      </div>

      <div className="bank-card-number">
        <small>Account number</small>
        <span>
          <strong className={number ? "bank-card-selectable" : undefined}>{number ? groupDigits(number) : suffix ? `•••• •••• ${suffix}` : "—"}</strong>
          {revealFrom && <button type="button" disabled={busy} aria-pressed={Boolean(number)}
            aria-label={number ? "Hide account number" : "Show account number"} onClick={toggleNumber}>
            {number ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}</button>}
        </span>
      </div>

      <dl className="bank-card-codes">
        <div><dt>IFSC</dt><dd className="bank-card-selectable">{fields.ifsc || "—"}</dd></div>
        <div><dt>Branch</dt><dd>{fields.branch || "—"}</dd></div>
      </dl>

      <div className="bank-card-holder">
        <small>Account holder</small>
        <p>{holder || "—"}{account.relation && <span className="bank-card-pill">{account.relation}</span>}</p>
      </div>
    </div>

    {number && <p className="bank-card-note" role="status">Long-press the number to copy it. It hides automatically in 30 seconds.</p>}
    {fields.bankAddress && <p className="bank-card-address"><small>Branch address</small>{fields.bankAddress}</p>}

    {mode === "delete" ? <div className="bank-card-confirm" role="alertdialog" aria-label="Delete this account">
      <p>Delete {title} and its {mine.length === 1 ? "document" : `${mine.length} documents`}? This cannot be undone.
        {mine.length < account.items.length ? " Documents shared with you stay." : ""}</p>
      <div className="bank-card-actions">
        <button type="button" className="bank-card-secondary" disabled={busy} onClick={() => setMode("")}>Cancel</button>
        <button type="button" className="bank-card-danger" disabled={busy} onClick={remove}>{busy ? "Deleting…" : "Delete account"}</button>
      </div>
    </div> : mode === "edit" ? <form className="bank-card-form" onSubmit={save}>
      <p className="bank-card-form-note">Account number •••• {suffix || "—"} comes from the scanned document and cannot be edited.</p>
      {FORM.map(([key, label]) => <label key={key}>{label}
        <input value={form[key] || ""} onChange={set(key)} list={key === "accountType" ? "bank-card-types" : undefined}
          maxLength={key === "ifsc" ? 11 : key === "micr" ? 9 : 200} inputMode={key === "micr" ? "numeric" : undefined}
          autoCapitalize={key === "ifsc" ? "characters" : undefined} />
      </label>)}
      <datalist id="bank-card-types">{TYPES.map(type => <option key={type} value={type} />)}</datalist>
      <label>Ownership
        <select value={form.ownership || ""} onChange={set("ownership")}>
          <option value="">Not stated</option><option value="Single">Single</option><option value="Joint">Joint</option>
        </select>
      </label>
      <div className="bank-card-actions">
        <button type="button" className="bank-card-secondary" disabled={busy} onClick={() => setMode("")}>Cancel</button>
        <button className="bank-card-primary" disabled={busy}>{busy ? "Saving…" : "Save changes"}</button>
      </div>
    </form> : <button type="button" className="bank-card-share" disabled={busy} onClick={share}>
      <Share2 size={16} aria-hidden="true" /> Share account details</button>}

    {status && !error && <p className="bank-card-note" role="status">{status}</p>}
    {error && <p className="bank-card-error" role="alert">{error}</p>}
  </section>;
}
