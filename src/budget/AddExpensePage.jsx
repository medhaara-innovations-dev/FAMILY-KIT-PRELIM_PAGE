import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, CalendarDays, ChevronDown, Paperclip, UserRound, UsersRound, X } from "lucide-react";
import { saveExpense, uploadAttachment } from "../api/budgetApi.js";
import { getStoredSessionSubject } from "../auth/sessionManager.js";
import { PDF_UPLOAD_LIMIT, compressPhoto, isPhotoName } from "../components/photoCompression.mjs";
import { istDate } from "../components/scheduleHelpers.mjs";
import { FAMILY_CATEGORIES, INDIVIDUAL_CATEGORIES, SELF_ID, amountText, leaveNotice, money, monthLabel, parseAmount, personIdOf, personName } from "./budgetHelpers.mjs";
import { CategoryIcon, PersonAvatar, useBudgetPeople } from "./budgetShared.jsx";
import "./BudgetPage.css";

const types = [
  ["individual", UserRound, "Individual Expense", "Expense for a specific family member", "(e.g., Mobile, Bike, Personal Shopping)"],
  ["family", UsersRound, "Family Expense", "Common expense for the family", "(e.g., Grocery, Electricity, Milk, Movies)"],
];

async function prepareFile(file) {
  if (file.type === "application/pdf") {
    if (file.size > PDF_UPLOAD_LIMIT) throw new Error("Choose a PDF of up to 10 MB.");
    return file;
  }
  if (!["image/jpeg", "image/png"].includes(file.type) || !isPhotoName(file.name)) throw new Error("Attach a JPG or PNG photo, or a PDF.");
  return compressPhoto(file).catch(() => { throw new Error("This photo could not be read. Choose another one."); });
}

/*
 * Type → member (Individual only) → details. Each step is a history entry, so the phone's Back returns one step; what was
 * entered stays in this component. `depth` counts the entries, so closing and saving return to the screen it was opened from.
 */
export default function AddExpensePage() {
  const navigate = useNavigate();
  const { state } = useLocation();
  const [params] = useSearchParams();
  const hasSession = Boolean(getStoredSessionSubject());
  const people = useBudgetPeople();
  const editing = state?.expense;
  const today = istDate();
  const [form, setForm] = useState(() => editing ? { ...editing, memberId: editing.member?.id || SELF_ID, amount: amountText(editing.amountPaise) } : {
    id: crypto.randomUUID(), expenseType: "individual", memberId: state?.memberId || SELF_ID, category: "", title: "", amount: "", date: today, notes: "", attachment: null });
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const fileInput = useRef(null);
  const wanted = params.get("step");
  // A reload empties the form, so a new expense starts from the first step again.
  const [reloaded, setReloaded] = useState(!editing && Boolean(wanted));
  const step = ["type", "member", "details"].includes(wanted) && !reloaded ? wanted : editing ? "details" : "type";
  const individual = form.expenseType === "individual";

  useEffect(() => { if (!hasSession) navigate("/login", { replace: true }); }, [hasSession, navigate]);
  useEffect(() => {
    if (!reloaded) return;
    setReloaded(false);
    navigate("/budget/add", { replace: true, state });
  }, [reloaded]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { window.scrollTo({ top: 0, behavior: "instant" }); }, [step]);
  if (!hasSession) return null;

  const update = (values) => { setError(""); setForm((current) => ({ ...current, ...values })); };
  const exit = () => state?.depth ? navigate(-state.depth) : navigate("/budget", { replace: true });
  const back = () => state?.depth || window.history.state?.idx > 0 ? navigate(-1) : exit();
  const openStep = (next) => navigate(`/budget/add?step=${next}`, { state: { ...state, depth: (state?.depth || 0) + 1 } });
  const selectedId = personIdOf({ member: { id: form.memberId, name: "" } }, people);
  const person = people.find(({ memberId }) => memberId === selectedId)
    || { memberId: form.memberId, name: editing?.member?.name || "Family member", outside: true };
  const categories = individual ? INDIVIDUAL_CATEGORIES : FAMILY_CATEGORIES;

  async function save(event) {
    event.preventDefault();
    const amountPaise = parseAmount(form.amount);
    if (!amountPaise) return setError("Enter an amount, for example 1000.");
    setBusy(true);
    setError("");
    try {
      const attachment = file ? await uploadAttachment(file) : form.attachment;
      if (file) { setFile(null); setForm((current) => ({ ...current, attachment })); }
      const { expense } = await saveExpense({ id: form.id, expenseType: form.expenseType, ...(individual && { memberId: form.memberId }),
        category: form.category, title: form.title, amountPaise, date: form.date, notes: form.notes, attachment }, editing?.expenseId);
      leaveNotice({ title: editing ? "Expense updated successfully" : "Expense added successfully",
        text: `${money(expense.amountPaise)} (${expense.title} – ${individual ? personName(person) : "Family"})`
          + (expense.date.startsWith(today.slice(0, 7)) ? "" : ` in ${monthLabel(expense.date.slice(0, 7))}`) });
      exit();
    } catch (failure) {
      setError(failure.message);
      setBusy(false);
    }
  }

  async function pickFile(event) {
    const [picked] = event.target.files;
    event.target.value = "";
    if (!picked) return;
    setError("");
    try { setFile(await prepareFile(picked)); } catch (failure) { setError(failure.message); }
  }

  const title = step === "member" ? "Add Individual Expense" : editing ? "Edit Expense" : "Add Expense";
  const attached = file || form.attachment;
  return <div className="fk-budget-page fk-budget-flow">
    <main className="fk-budget-sheet">
      <header>
        <button type="button" aria-label="Back" disabled={busy} onClick={back}><ArrowLeft size={22} aria-hidden="true" /></button>
        <h1>{title}</h1>
        <button type="button" aria-label="Close" disabled={busy} onClick={exit}><X size={23} aria-hidden="true" /></button>
      </header>
      {step === "type" && <form onSubmit={(event) => { event.preventDefault(); openStep(individual ? "member" : "details"); }}>
        <fieldset><legend>What type of expense is this?</legend>
          {types.map(([id, Icon, name, hint, examples]) => <label className="fk-budget-choice fk-budget-type" key={id}>
            <span className="fk-budget-choice-icon"><Icon size={34} strokeWidth={1.7} aria-hidden="true" /></span>
            <span><strong>{name}</strong>{hint}<small>{examples}</small></span>
            <input type="radio" name="type" checked={form.expenseType === id} onChange={() => update({ expenseType: id,
              ...(form.expenseType !== id && !(id === "family" ? FAMILY_CATEGORIES : INDIVIDUAL_CATEGORIES).includes(form.category) && { category: "" }) })} />
          </label>)}
        </fieldset>
        <button type="submit" className="fk-budget-submit">Continue</button>
      </form>}
      {step === "member" && <form onSubmit={(event) => { event.preventDefault(); openStep("details"); }}>
        <fieldset className="fk-budget-people"><legend>Select Family Member</legend>
          {people.map((item) => <label className="fk-budget-choice" key={item.memberId}>
            <PersonAvatar person={item} />
            <span><strong>{personName(item)}</strong><small>{item.relation}</small></span>
            <input type="radio" name="member" checked={selectedId === item.memberId} onChange={() => update({ memberId: item.memberId })} />
          </label>)}
        </fieldset>
        <p className="fk-budget-privacy">{selectedId === SELF_ID ? "Private: only you can see it, unless you allow it in Access & Permissions."
          : `You can see it, and ${personName(person)} can too once connected with their own FamilyKit account.`}</p>
        <button type="submit" className="fk-budget-submit">Continue</button>
      </form>}
      {step === "details" && <form className="fk-budget-form" onSubmit={save}>
        {individual ? <div className="fk-budget-for"><PersonAvatar person={person} /><strong>{personName(person)}</strong>{selectedId === SELF_ID && person.name && <em>Me</em>}
          {editing && <button type="button" className="fk-budget-link" disabled={busy} onClick={() => openStep("type")}>Change</button>}</div>
          : <div className="fk-budget-for fk-budget-for--family"><UsersRound size={32} strokeWidth={1.7} aria-hidden="true" /><span><strong>Family Expense</strong><small>(Common for all members)</small></span>
            {editing && <button type="button" className="fk-budget-link" disabled={busy} onClick={() => openStep("type")}>Change</button>}</div>}
        <label>Category *<span className="fk-budget-field"><CategoryIcon name={form.category} />
          <select required value={form.category} onChange={(event) => update({ category: event.target.value })}>
            <option value="" disabled>Select a category</option>
            {[...new Set([...categories, form.category])].filter(Boolean).map((name) => <option key={name}>{name}</option>)}
          </select><ChevronDown size={20} aria-hidden="true" /></span></label>
        <label>Expense Title *<input required maxLength={120} autoComplete="off" placeholder={individual ? "Bike – Fuel" : "Monthly Grocery"} value={form.title} onChange={(event) => update({ title: event.target.value })} /></label>
        <label>Amount *<span className="fk-budget-field"><b aria-hidden="true">₹</b>
          <input required inputMode="decimal" autoComplete="off" maxLength={15} placeholder="0" value={form.amount} onChange={(event) => update({ amount: event.target.value })} /></span></label>
        <label>Date *<span className="fk-budget-field"><CalendarDays size={20} aria-hidden="true" />
          <input type="date" required min="2000-01-01" max={today} value={form.date} onChange={(event) => update({ date: event.target.value })} /></span></label>
        <label>Notes (Optional)<textarea rows={1} maxLength={1000} value={form.notes} onChange={(event) => update({ notes: event.target.value })} /></label>
        <input ref={fileInput} type="file" hidden accept="image/jpeg,image/png,application/pdf" onChange={pickFile} />
        {attached ? <p className="fk-budget-file"><Paperclip size={17} aria-hidden="true" /><span>{attached.name}</span>
          <button type="button" aria-label="Remove attachment" disabled={busy} onClick={() => { setFile(null); update({ attachment: null }); }}><X size={18} aria-hidden="true" /></button></p>
          : <button type="button" className="fk-budget-attach" disabled={busy} onClick={() => fileInput.current.click()}><Paperclip size={17} aria-hidden="true" />Add attachment (Optional)</button>}
        {error && <p role="alert" className="fk-budget-error">{error}</p>}
        <button type="submit" className="fk-budget-submit" disabled={busy}>{busy ? "Saving…" : editing ? "Save Changes" : "Save Expense"}</button>
      </form>}
    </main>
  </div>;
}
