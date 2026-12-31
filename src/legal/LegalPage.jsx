import { useEffect } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { ChevronLeft } from "lucide-react";
import familyKitLogo from "../assets/images/familykit-logo.svg";
import { COMPANY, EFFECTIVE_DATE, POLICIES, policyById } from "./policyContent.js";
import "./LegalPage.css";

// "**bold**" and "[label](/path)" inside policy text.
function Rich({ text }) {
  return text.split(/(\*\*[^*]+\*\*|\[[^\]]+\]\(\/[^)]*\))/g).map((part, index) => {
    const bold = part.match(/^\*\*(.+)\*\*$/);
    if (bold) return <strong key={index}>{bold[1]}</strong>;
    const link = part.match(/^\[([^\]]+)\]\((\/[^)]*)\)$/);
    if (link) return <Link key={index} to={link[2]}>{link[1]}</Link>;
    return part;
  });
}

function Block({ block }) {
  if (block.h) return <h2>{block.h}</h2>;
  if (block.p) return <p><Rich text={block.p} /></p>;
  if (block.ul || block.ol) {
    const List = block.ul ? "ul" : "ol";
    return <List>{(block.ul || block.ol).map((item) => <li key={item}><Rich text={item} /></li>)}</List>;
  }
  const [header, ...rows] = block.table;
  return <div className="fk-legal-table"><table>
    <thead><tr>{header.map((cell, index) => <th key={index} scope="col">{cell}</th>)}</tr></thead>
    <tbody>{rows.map((row) => <tr key={row[0]}>{row.map((cell, index) => index === 0
      ? <th key={index} scope="row"><Rich text={cell} /></th> : <td key={index}><Rich text={cell} /></td>)}</tr>)}</tbody>
  </table></div>;
}

/** /legal/:policyId — Privacy Policy, Terms of Service, Refund Policy, Cookie Settings, Grievance Redressal. Public. */
export default function LegalPage() {
  const { policyId } = useParams();
  const navigate = useNavigate();
  const policy = policyById(policyId);
  useEffect(() => {
    if (!policy) return;
    document.title = `${policy.title} · FamilyKit`;
    window.scrollTo(0, 0);
    return () => { document.title = "FamilyKit"; };
  }, [policy]);
  if (!policy) return <Navigate to="/legal/privacy" replace />;

  return <div className="fk-legal-page">
    <header className="fk-legal-header">
      <button type="button" className="fk-legal-back" aria-label="Go back"
        onClick={() => window.history.state?.idx ? navigate(-1) : navigate("/")}>
        <ChevronLeft size={22} strokeWidth={2.25} aria-hidden="true" />
      </button>
      <Link to="/" className="fk-legal-brand"><img src={familyKitLogo} alt="" />FamilyKit</Link>
    </header>
    <nav className="fk-legal-nav" aria-label="Policies">
      {POLICIES.map(({ id, title }) => <Link key={id} to={`/legal/${id}`} aria-current={id === policy.id ? "page" : undefined}>{title}</Link>)}
    </nav>
    <main className="fk-legal-content">
      <h1>{policy.title}</h1>
      <p className="fk-legal-date">Effective date: {EFFECTIVE_DATE}</p>
      <p className="fk-legal-intro"><Rich text={policy.intro} /></p>
      {policy.blocks.map((block, index) => <Block block={block} key={index} />)}
    </main>
    <footer className="fk-legal-footer">© 2026 {COMPANY}. All rights reserved. Made in India.</footer>
  </div>;
}
