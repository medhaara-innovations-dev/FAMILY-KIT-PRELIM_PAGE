import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ChevronLeft, Search, Sparkles, FileText, CarFront, ShieldCheck, UsersRound,
  UserRoundCheck, ChevronRight, Copy, FileClock, FileSearch, Phone, RotateCw,
} from "lucide-react";
import FamilyBottomNav from "./components/FamilyBottomNav.jsx";
import { DOCUMENT_SAVED } from "./api/documentsApi.js";
import { loadSmartInsights } from "./components/loadSmartInsights.js";
import "./SmartSuggestionsPage.css";

const icons = {
  compare: FileSearch, missing: FileText, duplicate: Copy, expired: FileClock,
  profile: UserRoundCheck, insurance: ShieldCheck, vehicle: CarFront, access: UsersRound, contacts: Phone,
};

function InsightCard({ insight }) {
  const navigate = useNavigate();
  const { kind, title, text, who, links } = insight;
  const Icon = icons[kind];
  return <article className="fk-ss-card">
    <div className="fk-ss-card-main">
      <div className="fk-ss-card-icon"><Icon size={21} aria-hidden="true" /></div>
      <div className="fk-ss-card-copy">
        {who && <strong>{who}</strong>}
        <h3>{title}</h3>
        <p>{text}</p>
      </div>
    </div>
    <div className="fk-ss-card-footer">
      {links.map(({ label, path }, i) => {
        const repeated = links.filter(link => link.label === label).length > 1;
        return <button type="button" key={path} onClick={() => navigate(path)}>
          {label}{repeated && " " + (i + 1)}<ChevronRight size={16} aria-hidden="true" />
        </button>;
      })}
    </div>
  </article>;
}

export default function SmartSuggestionsPage() {
  const navigate = useNavigate();
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(false);
  const refresh = () => setRevision(value => value + 1);

  useEffect(() => {
    const controller = new AbortController();
    setResult(null);
    setError(false);
    loadSmartInsights(controller.signal).then(data => {
      if (!controller.signal.aborted) setResult(data);
    }).catch(err => {
      if (controller.signal.aborted) return;
      if (err.name === "SessionExpiredError") navigate("/login", { replace: true });
      else setError(true);
    });
    window.addEventListener(DOCUMENT_SAVED, refresh);
    return () => {
      controller.abort();
      window.removeEventListener(DOCUMENT_SAVED, refresh);
    };
  }, [navigate, revision]);

  return <div className="fk-ss-page">
    <div className="fk-ss-shell">
      <header className="fk-ss-header fk-glass-header fk-glass-sticky">
        <button type="button" className="fk-ss-header-button" aria-label="Go back"
          onClick={() => window.history.state?.idx ? navigate(-1) : navigate("/my-family", { replace: true })}>
          <ChevronLeft size={24} strokeWidth={2.25} className="fk-back-icon" aria-hidden="true" />
        </button>
        <h1>Smart Insights</h1>
        <button type="button" className="fk-ss-search-button" aria-label="Search" onClick={() => navigate("/search")}><Search size={17} /></button>
      </header>
      <main className="fk-ss-list" aria-label="Smart Insights">
        {error ? <div className="fk-ss-status" role="alert">Couldn’t load your insights. <button onClick={refresh}>Try again</button></div>
          : !result && <p className="fk-ss-status" role="status">Checking your family records…</p>}
        {result && <>
          <section className="fk-ss-summary">
            <h2><Sparkles size={18} aria-hidden="true" /> Your weekly summary
              <button onClick={refresh} aria-label="Refresh insights"><RotateCw size={17} /></button>
            </h2>
            <p>Based on records saved in your account.</p>
            <dl>
              <div><dt>Records</dt><dd>{result.total}</dd></div>
              <div><dt>Added in 7 days</dt><dd>{result.recent}</dd></div>
              <div><dt>To review</dt><dd>{result.findings.length}</dd></div>
            </dl>
          </section>
          {result.unavailable.length > 0 && <div role="status" className="fk-ss-status">
            Partial results. Couldn’t check {result.unavailable.join(", ")}. <button onClick={refresh}>Retry</button>
          </div>}
          {result.findings.length > 0 ? <h2 className="fk-ss-section">Worth reviewing</h2>
            : !result.unavailable.length && <p className="fk-ss-status">No issues found in the details available for comparison.</p>}
          {result.findings.map((item, i) => <InsightCard insight={item} key={i} />)}
          {result.overview.length > 0 && <h2 className="fk-ss-section">Family overview</h2>}
          {result.overview.map((item, i) => <InsightCard insight={item} key={i} />)}
        </>}
      </main>
    </div>
    <FamilyBottomNav active="home" />
  </div>;
}
