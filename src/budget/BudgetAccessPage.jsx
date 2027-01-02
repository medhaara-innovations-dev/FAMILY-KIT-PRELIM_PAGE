import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronLeft, ChevronRight, UserRound, UsersRound } from "lucide-react";
import { getBudgetAccess, saveBudgetAccess } from "../api/budgetApi.js";
import { RETURN_BACK, goBack } from "../components/documentReturn.js";
import { Member, Switch } from "../components/AccessPermissionsPanel.jsx";
import useConnectedFamilyMember from "../components/useConnectedFamilyMember.js";
import "./BudgetPage.css";

const rows = [
  ["individual", UserRound, "My individual expenses", "Expenses you add for yourself, and for family members without their own account. Off: only you see them."],
  ["family", UsersRound, "Family expenses", "Common expenses you add, and the monthly budget you set."],
];

// Access & Permissions → Budget. Each change is saved at once and applies to past and future expenses.
export default function BudgetAccessPage() {
  const navigate = useNavigate();
  const connected = useConnectedFamilyMember();
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    getBudgetAccess(controller.signal).then((result) => { if (!controller.signal.aborted) setData(result); })
      .catch((failure) => { if (!controller.signal.aborted) setMessage(failure.message); });
    return () => controller.abort();
  }, []);

  async function change(name) {
    setBusy(true);
    setMessage("");
    try {
      setData(await saveBudgetAccess({ ...data.access, [name]: !data.access[name] }));
      setMessage("Access changes saved.");
    } catch (failure) { setMessage(failure.message); } finally { setBusy(false); }
  }
  const name = connected?.name || "Your connected member";

  return <main className="fk-access-page">
    <div className="fk-access-panel fk-budget-access">
      <header className="fk-glass-header fk-glass-sticky fk-glass-sticky--lift">
        <button aria-label="Back" onClick={() => goBack(navigate, "/access-permissions")}><ChevronLeft size={24} strokeWidth={2.25} className="fk-back-icon" aria-hidden="true" /></button>
        <h1>Budget</h1>
        <p>Choose which family members can view the expenses you add.</p>
      </header>
      {message && <p role="status">{message}</p>}
      {!data ? !message && <p role="status">Loading access settings…</p> : !data.connected ? <div className="fk-connected-selection-empty">
        <p>No family members connected yet. Your expenses are visible only to you.</p>
        <button type="button" onClick={() => navigate("/family?view=list", { state: { openFamilyInvitation: true, [RETURN_BACK]: true } })}>Connect family member <ChevronRight size={18} aria-hidden="true" /></button>
      </div> : <>
        {connected && <div className="fk-access-person"><Member member={connected} /></div>}
        <section className="fk-access-scopes">
          <div className="fk-access-heading"><h2>{name} can view</h2></div>
          {rows.map(([id, Icon, label, hint]) => <div className="fk-access-row" key={id}>
            <span className="fk-access-label"><span><Icon size={19} aria-hidden="true" /></span><span>{label}<small>{hint}</small></span></span>
            <Switch label={label} value={data.access[id]} disabled={busy} onClick={() => change(id)} />
          </div>)}
        </section>
        <p>An expense you add under {name}’s name is always shared with them. What you can see of their expenses is their choice. No one else can open your private expenses.</p>
      </>}
    </div>
  </main>;
}
