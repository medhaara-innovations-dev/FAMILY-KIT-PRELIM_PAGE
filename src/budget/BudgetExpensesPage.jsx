import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, Download, Paperclip, Plus, Search } from "lucide-react";
import { attachmentUrl, deleteExpense } from "../api/budgetApi.js";
import { saveDocumentFile } from "../api/documentsApi.js";
import { getStoredSessionSubject } from "../auth/sessionManager.js";
import { goBack } from "../components/documentReturn.js";
import { EventDialog } from "../components/EventDialog.jsx";
import FamilyBottomNav from "../components/FamilyBottomNav.jsx";
import { FullDocumentViewer } from "../components/SavedDocumentPreview.jsx";
import { formatEventDate } from "../eventDates.js";
import { expensesCsv, filterExpenses, leaveNotice, money, nameFor, peekNotice, personName } from "./budgetHelpers.mjs";
import { CategoryIcon, LoadStatus, MonthPicker, openMonth, useBudget, useBudgetPeople } from "./budgetShared.jsx";
import "../EventsCalendarPage.css";
import "./BudgetPage.css";

// Expenses of one month: all of them (Reports), family ones, or one member's.
export default function BudgetExpensesPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const hasSession = Boolean(getStoredSessionSubject());
  const month = openMonth(params);
  const scope = params.get("scope");
  const member = params.get("member");
  const people = useBudgetPeople();
  const { data, error, retry } = useBudget(month, 1);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const [viewing, setViewing] = useState(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const [status, setStatus] = useState(() => peekNotice()?.title || "");
  useEffect(() => { leaveNotice(null); }, []);
  useEffect(() => { if (!hasSession) navigate("/login", { replace: true }); }, [hasSession, navigate]);
  if (!hasSession) return null;

  const items = data ? filterExpenses(data.expenses, { month, scope, member, query, people }) : [];
  const total = items.reduce((sum, { amountPaise }) => sum + amountPaise, 0);
  const person = member && people.find(({ memberId }) => memberId === member);
  const title = member ? person ? personName(person) : data?.expenses.find((item) => item.member?.id === member)?.member.name || "Individual Expenses"
    : scope === "family" ? "Family Expenses" : scope === "individual" ? "Individual Expenses" : params.get("search") ? "Search Expenses" : "Reports";
  const days = [...new Set(items.map(({ date }) => date))];
  const show = (item) => { setFailure(""); setConfirming(false); setStatus(""); setOpen(item); };

  async function remove() {
    setBusy(true);
    setFailure("");
    try {
      await deleteExpense(open.expenseId);
      setOpen(null);
      setStatus("Expense deleted.");
      retry();
    } catch (reason) { setFailure(reason.message); } finally { setBusy(false); }
  }

  return <div className="fk-budget-page">
    <header className="fk-budget-header">
      <div className="fk-budget-bar">
        <button type="button" className="fk-budget-round" aria-label="Back" onClick={() => goBack(navigate, "/budget")}><ArrowLeft size={20} aria-hidden="true" /></button>
        <div><h1>{title}</h1></div>
        <button type="button" className="fk-budget-round" aria-label="Add expense" onClick={() => navigate("/budget/add", { state: { depth: 1, ...(person && { memberId: person.memberId }) } })}><Plus size={20} aria-hidden="true" /></button>
      </div>
      <label className="fk-budget-search"><Search size={18} aria-hidden="true" />
        <input type="search" aria-label="Search expenses" placeholder="Search title, category or member" autoFocus={params.get("search") === "1"} value={query} onChange={(event) => setQuery(event.target.value)} /></label>
    </header>
    <main className="fk-budget-content">
      <MonthPicker month={month} onChange={(next) => { setStatus(""); setParams((current) => { current.set("month", next); return current; }, { replace: true }); }} />
      {status && <p role="status" className="fk-budget-message">{status}</p>}
      <LoadStatus data={data} error={error} retry={retry} />
      {data && <>
        <div className="fk-budget-total"><p><span>{items.length} {items.length === 1 ? "expense" : "expenses"}</span><strong>{money(total)}</strong></p></div>
        {days.map((day) => <section className="fk-budget-card" key={day}><h2>{formatEventDate(day)}</h2>
          {items.filter(({ date }) => date === day).map((item) => <button type="button" className="fk-budget-row" key={`${item.mine}:${item.expenseId}`} onClick={() => show(item)}>
            <span className="fk-budget-type-icon"><CategoryIcon name={item.category} /></span>
            <span>{item.title}<small>{nameFor(item, people)} · {item.category}{!item.mine && " · Shared with you"}</small></span>
            {item.attachment && <Paperclip size={15} role="img" aria-label="Has attachment" />}<strong>{money(item.amountPaise)}</strong></button>)}
        </section>)}
        {!items.length && <p className="fk-budget-empty">{query ? "No expenses match your search." : "No expenses in this month."}</p>}
        {items.length > 0 && <button type="button" className="fk-budget-download" onClick={() => saveDocumentFile(
          new Blob([expensesCsv(items, people)], { type: "text/csv;charset=utf-8" }), `FamilyKit expenses ${month}.csv`)}><Download size={18} aria-hidden="true" />Download as spreadsheet (CSV)</button>}
      </>}
    </main>
    <FamilyBottomNav active="category" />
    {open && !viewing && <EventDialog title={confirming ? "Delete expense?" : open.title} busy={busy} onClose={() => setOpen(null)}>
      <p><strong>{money(open.amountPaise)}</strong>{confirming && ` · ${open.title}`}</p>
      {confirming ? <p>This cannot be undone.{open.attachment && " Its attachment is deleted too."}</p> : <>
        <p>{formatEventDate(open.date)} · {nameFor(open, people)} · {open.category}</p>
        <p>{!open.mine ? "Shared with you" : { private: "Private, unless you allow it in Access & Permissions", member: "Visible to you and this member", family: "Shared as a family expense" }[open.visibility]}</p>
        {open.notes && <p className="fk-events-notes">{open.notes}</p>}
        {open.attachment && <p><button type="button" className="fk-events-secondary" onClick={() => setViewing(open)}><Paperclip size={16} aria-hidden="true" /> {open.attachment.name}</button></p>}
      </>}
      {failure && <p role="alert" className="fk-events-error">{failure}</p>}
      <div className="fk-events-dialog-actions">
        <button type="button" className="fk-events-secondary" disabled={busy} onClick={() => confirming ? setConfirming(false) : setOpen(null)}>{confirming ? "Cancel" : "Close"}</button>
        {open.mine && (confirming ? <button type="button" className="fk-events-primary" disabled={busy} onClick={remove}>{busy ? "Deleting…" : "Delete expense"}</button> : <>
          <button type="button" className="fk-events-secondary" onClick={() => setConfirming(true)}>Delete</button>
          <button type="button" className="fk-events-primary" onClick={() => navigate("/budget/add", { state: { depth: 1, expense: open } })}>Edit</button></>)}
      </div>
    </EventDialog>}
    {viewing && <FullDocumentViewer title={viewing.title} onClose={() => setViewing(null)} originalUrl={() => attachmentUrl(viewing)}
      item={{ documentId: viewing.attachment.id, fileName: viewing.attachment.name, mime: viewing.attachment.type }} />}
  </div>;
}
