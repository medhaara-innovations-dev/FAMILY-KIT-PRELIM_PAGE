import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, FileText } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { DOCUMENT_SAVED } from "./api/documentsApi.js";
import { listPolicyNominees } from "./api/documentScannerApi.js";
import FamilyBottomNav from "./components/FamilyBottomNav.jsx";
import "./CategoriesPage.css";

export default function NomineesPage() {
  const navigate = useNavigate();
  const { state } = useLocation();
  const [nominees, setNominees] = useState(null);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setError("");
    listPolicyNominees(controller.signal).then((records) => {
      if (!controller.signal.aborted) setNominees(records);
    }).catch((failure) => {
      if (!controller.signal.aborted) setError(failure.message);
    });
    const reload = () => setRefresh((current) => current + 1);
    window.addEventListener(DOCUMENT_SAVED, reload);
    return () => {
      controller.abort();
      window.removeEventListener(DOCUMENT_SAVED, reload);
    };
  }, [refresh]);

  return <main className="fk-cat-page fk-cat-page--documents">
    <div className="fk-cat-container">
      <div className="fk-cat-top fk-glass-header">
        <header className="fk-cat-header">
          <button type="button" className="fk-cat-back" aria-label="Back to Categories"
            onClick={() => navigate("/categories", { state: { selectedFamily: state?.selectedFamily } })}>
            <ChevronLeft size={19} />
          </button>
          <h1>Nominees</h1>
        </header>
      </div>
      <section className="fk-cat-content" aria-label="Policy nominees">
        <div className="fk-cat-document-groups">
          {error ? <div className="fk-cat-document-group" role="alert"><p>{error}</p>
            <button type="button" onClick={() => setRefresh((current) => current + 1)}>Retry</button>
          </div> : nominees === null ? <p role="status">Loading nominees…</p>
            : nominees.length === 0 ? <p>No nominees were found on saved insurance policies.</p>
              : nominees.map(({ name, policies }, index) => <article key={`${name}:${index}`} className="fk-cat-document-group">
                <h3>{name}</h3>
                <p>{policies.length} {policies.length === 1 ? "policy" : "policies"}</p>
                <div className="fk-cat-document-groups">
                  {policies.map(({ documentId, title, insurer, relationship }) => <button type="button"
                    key={documentId} onClick={() => navigate({ pathname: "/documents",
                      search: new URLSearchParams({ section: "Insurance", record: documentId }).toString() })}>
                    <FileText size={19} aria-hidden="true" />
                    <span><strong>{title}</strong>
                      {(insurer || relationship) && <small style={{ display: "block" }}>
                        {[insurer, relationship].filter(Boolean).join(" · ")}
                      </small>}
                    </span>
                    <ChevronRight size={16} aria-hidden="true" />
                  </button>)}
                </div>
              </article>)}
        </div>
      </section>
    </div>
    <FamilyBottomNav active="category" />
  </main>;
}
