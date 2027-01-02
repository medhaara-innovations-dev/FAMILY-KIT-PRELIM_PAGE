import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, ChartColumn, ChevronRight, CircleCheck, EllipsisVertical, Plus, Search, Settings, UserRound, UsersRound } from "lucide-react";
import { saveBudgetLimit } from "../api/budgetApi.js";
import { getStoredSessionSubject } from "../auth/sessionManager.js";
import { goBack } from "../components/documentReturn.js";
import { EventDialog } from "../components/EventDialog.jsx";
import FamilyBottomNav from "../components/FamilyBottomNav.jsx";
import { SELF_ID, amountText, leaveNotice, money, monthLabel, parseAmount, peekNotice, personName, shiftMonth, shortMoney, spentPercent, summarize } from "./budgetHelpers.mjs";
import { CategoryIcon, LoadStatus, MonthPicker, PersonAvatar, openMonth, useBudget, useBudgetPeople } from "./budgetShared.jsx";
import "../EventsCalendarPage.css";
import "./BudgetPage.css";

const TREND_MONTHS = 6;
const tabs = [["overview", "Overview"], ["members", "Members"], ["analysis", "Analysis"]];

function LimitDialog({ month, budget, onSaved, onClose }) {
  const [text, setText] = useState(budget ? amountText(budget.amountPaise) : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save(amountPaise) {
    setBusy(true);
    setError("");
    try {
      await saveBudgetLimit(month, amountPaise);
      onSaved();
    } catch (failure) {
      setError(failure.message);
      setBusy(false);
    }
  }
  return <EventDialog title="Set Budget" busy={busy} onClose={onClose}>
    <form className="fk-events-form" onSubmit={(event) => {
      event.preventDefault();
      const amount = parseAmount(text);
      if (amount) save(amount);
      else setError("Enter an amount, for example 60000.");
    }}>
      <label>Monthly budget (₹)<input inputMode="decimal" autoComplete="off" required value={text} onChange={(event) => { setError(""); setText(event.target.value); }} /></label>
      <small>Used from {monthLabel(month)} onwards, until you change it. If you share family expenses, your connected member sees this budget too.</small>
      {error && <p role="alert" className="fk-events-error">{error}</p>}
      <div className="fk-events-dialog-actions">
        {budget && <button type="button" className="fk-events-secondary" disabled={busy} onClick={() => save(0)}>Remove</button>}
        <button type="button" className="fk-events-secondary" disabled={busy} onClick={onClose}>Cancel</button>
        <button type="submit" className="fk-events-primary" disabled={busy}>{busy ? "Saving…" : "Save Budget"}</button>
      </div>
    </form>
  </EventDialog>;
}

function MonthlyOverview({ summary, budget, onSetBudget }) {
  const percent = spentPercent(summary.total, budget?.amountPaise);
  const balance = budget && budget.amountPaise - summary.total;
  return <section className="fk-budget-card fk-budget-overview" aria-label="Monthly budget overview">
    <h2><ChartColumn size={21} aria-hidden="true" />Monthly Budget Overview</h2>
    <dl>
      <div><dt>Total Budget</dt><dd>{budget ? money(budget.amountPaise)
        : <button type="button" className="fk-budget-link" onClick={onSetBudget}>Set budget</button>}</dd></div>
      <div><dt>Total Spent</dt><dd>{money(summary.total)}</dd></div>
      <div><dt>Balance</dt><dd className={budget ? "fk-budget-balance" : ""} data-over={balance < 0 || undefined}>{budget ? money(balance) : "–"}</dd></div>
    </dl>
    {budget && <div className="fk-budget-progress">
      <span role="progressbar" aria-label="Budget spent" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(percent, 100)} aria-valuetext={`${percent}% spent`}>
        <i style={{ width: `${Math.min(percent, 100)}%` }} data-over={percent > 100 || undefined} /></span>
      <small>{percent}% Spent</small>
    </div>}
  </section>;
}

function Row({ icon, title, detail, amount, highlight, onClick }) {
  return <button type="button" className="fk-budget-row" data-highlight={highlight || undefined} onClick={onClick}>
    {icon}<span>{title}{detail && <em>{detail}</em>}</span><strong>{money(amount)}</strong><ChevronRight size={18} aria-hidden="true" />
  </button>;
}
const TypeIcon = ({ family }) => <span className="fk-budget-type-icon">{family ? <UsersRound size={21} aria-hidden="true" /> : <UserRound size={21} aria-hidden="true" />}</span>;

function Analysis({ summary, expenses, month, onMonth }) {
  const months = Array.from({ length: TREND_MONTHS }, (_, index) => shiftMonth(month, index - TREND_MONTHS + 1))
    .map((name) => ({ name, total: summarize(expenses, name).total }));
  const highest = Math.max(...months.map(({ total }) => total), 1);
  return <>
    <section className="fk-budget-card">
      <h2>Spending by category</h2>
      {summary.categories.length ? <ul className="fk-budget-bars">{summary.categories.map(({ name, amountPaise }) => <li key={name}>
        <span><CategoryIcon name={name} size={17} />{name}</span>
        <strong>{money(amountPaise)}<small>{Math.round(amountPaise / summary.total * 100)}%</small></strong>
        <i aria-hidden="true"><b style={{ width: `${amountPaise / summary.categories[0].amountPaise * 100}%` }} /></i>
      </li>)}</ul> : <p className="fk-budget-empty">No expenses in {monthLabel(month)}.</p>}
    </section>
    <section className="fk-budget-card">
      <h2>Last {TREND_MONTHS} months</h2>
      <div className="fk-budget-trend">{months.map(({ name, total }) => <button type="button" key={name} aria-label={`${monthLabel(name)}: ${money(total)}`}
        aria-current={name === month ? "true" : undefined} title={`${monthLabel(name)}: ${money(total)}`} onClick={() => onMonth(name)}>
        <small>{total ? shortMoney(total) : "–"}</small>
        <i><b style={{ height: `${total / highest * 100}%` }} /></i>
        <span>{monthLabel(name, "short")}</span>
      </button>)}</div>
    </section>
  </>;
}

export default function BudgetPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const hasSession = Boolean(getStoredSessionSubject());
  const month = openMonth(params);
  const tab = tabs.find(([id]) => id === params.get("tab"))?.[0] || "overview";
  const people = useBudgetPeople();
  const { data, error, retry } = useBudget(month, TREND_MONTHS);
  const [notice, setNotice] = useState(peekNotice);
  const [limitOpen, setLimitOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menu = useRef(null);
  useEffect(() => { leaveNotice(null); }, []);
  useEffect(() => { if (!hasSession) navigate("/login", { replace: true }); }, [hasSession, navigate]);
  useEffect(() => {
    if (!menuOpen) return;
    const close = (event) => { if (event.key === "Escape" || event.type === "pointerdown" && !menu.current?.contains(event.target)) setMenuOpen(false); };
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", close);
    return () => { window.removeEventListener("pointerdown", close); window.removeEventListener("keydown", close); };
  }, [menuOpen]);
  if (!hasSession) return null;

  const change = (next) => { setNotice(null); setParams({ tab, month, ...next }, { replace: true }); };
  const openList = (filter = {}) => navigate(`/budget/expenses?${new URLSearchParams({ month, ...filter })}`);
  const summary = data && summarize(data.expenses, month, people);
  const menuItem = (label, action) => <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); action(); }}>{label}</button>;
  const familyRow = (title, highlight) => <Row icon={<TypeIcon family />} title={title} amount={summary.family} highlight={highlight} onClick={() => openList({ scope: "family" })} />;

  return <div className="fk-budget-page">
    <header className="fk-budget-header">
      <div className="fk-budget-bar">
        <button type="button" className="fk-budget-round" aria-label="Back" onClick={() => goBack(navigate, "/categories")}><ArrowLeft size={20} aria-hidden="true" /></button>
        <div><h1>Budget</h1><p>Manage Individual & Family Expenses</p></div>
        <button type="button" className="fk-budget-round" aria-label="Search expenses" onClick={() => openList({ search: "1" })}><Search size={19} aria-hidden="true" /></button>
        <span className="fk-budget-menu" ref={menu}>
          <button type="button" className="fk-budget-round" aria-label="More options" aria-haspopup="menu" aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}><EllipsisVertical size={19} aria-hidden="true" /></button>
          {menuOpen && <span role="menu">
            {menuItem("Set budget", () => setLimitOpen(true))}
            {menuItem("Reports", () => openList())}
            {menuItem("Budget access", () => navigate("/access-permissions/budget"))}
          </span>}
        </span>
      </div>
      <div className="fk-budget-tabs" role="group" aria-label="Budget views">{tabs.map(([id, label]) => <button type="button" key={id}
        aria-pressed={tab === id} onClick={() => change({ tab: id })}>{label}</button>)}</div>
    </header>
    <main className="fk-budget-content">
      <MonthPicker month={month} onChange={(next) => change({ month: next })} />
      <LoadStatus data={data} error={error} retry={retry} />
      {summary && tab === "overview" && <>
        <MonthlyOverview summary={summary} budget={data.budget} onSetBudget={() => setLimitOpen(true)} />
        {notice ? <>
          <h2 className="fk-budget-heading">Spending Summary</h2>
          <Row icon={<TypeIcon />} title="Individual (All Members)" amount={summary.individual} onClick={() => change({ tab: "members" })} />
          {familyRow("Family (Common)")}
          <p role="status" className="fk-budget-success"><CircleCheck size={22} aria-hidden="true" /><span><strong>{notice.title}</strong>{notice.text}</span></p>
        </> : <div className="fk-budget-split">
          <button type="button" onClick={() => change({ tab: "members" })}><TypeIcon />
            <span>Individual<small>({people.length} {people.length === 1 ? "Member" : "Members"})</small><strong>{money(summary.individual)}</strong></span><ChevronRight size={17} aria-hidden="true" /></button>
          <button type="button" onClick={() => openList({ scope: "family" })}><TypeIcon family />
            <span>Family<small>(Common)</small><strong>{money(summary.family)}</strong></span><ChevronRight size={17} aria-hidden="true" /></button>
        </div>}
        <h2 className="fk-budget-heading">Quick Actions</h2>
        <div className="fk-budget-actions">
          <button type="button" className="fk-budget-primary" onClick={() => navigate("/budget/add", { state: { depth: 1 } })}><Plus size={18} aria-hidden="true" />Add Expense</button>
          <button type="button" onClick={() => setLimitOpen(true)}><Settings size={20} aria-hidden="true" />Set Budget</button>
          <button type="button" onClick={() => openList()}><ChartColumn size={20} aria-hidden="true" />Reports</button>
        </div>
      </>}
      {summary && tab === "members" && <>
        <section className="fk-budget-card fk-budget-members">
          <h2>Individual Expenses (Member-wise)</h2>
          {summary.members.map((person) => <Row key={person.memberId} icon={<PersonAvatar person={person} />} amount={person.amountPaise}
            title={personName(person)} detail={person.memberId === SELF_ID && person.name ? "Me" : ""}
            onClick={() => openList({ scope: "individual", member: person.memberId })} />)}
        </section>
        {familyRow("Family Expenses (Common)", true)}
        <div className="fk-budget-total">
          <p><span>Total Family Expenditure</span><strong>{money(summary.total)}</strong></p>
          <small>= Individual ({money(summary.individual)}) + Family ({money(summary.family)})</small>
        </div>
      </>}
      {summary && tab === "analysis" && <Analysis summary={summary} expenses={data.expenses} month={month} onMonth={(next) => change({ month: next })} />}
      {summary && <p className="fk-budget-privacy">Totals include only the expenses you can see: your own, family expenses and those shared with you.</p>}
    </main>
    <FamilyBottomNav active="category" />
    {limitOpen && <LimitDialog month={month} budget={data?.budget} onClose={() => setLimitOpen(false)} onSaved={() => { setLimitOpen(false); retry(); }} />}
  </div>;
}
