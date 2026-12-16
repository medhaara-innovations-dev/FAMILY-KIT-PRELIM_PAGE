import { useSearchParams, Link } from "react-router-dom";
import { BookOpen, ChevronLeft, ChevronRight, ClipboardList, Headset, Info, MessageSquare, ShieldCheck, TriangleAlert } from "lucide-react";
import "./MyProfile.css";
import FamilyKitWalkthrough from "./FamilyKitWalkthrough.jsx";

const groups = [
  [
    ["how", "How FamilyKit Works", BookOpen],
    ["contact", "Contact Support", Headset, "In-app support messaging is currently unavailable."],
    ["privacy", "Privacy Policy", ShieldCheck, "The Privacy Policy is currently unavailable in the app."],
    ["terms", "Terms of Service", ClipboardList, "The Terms of Service are currently unavailable in the app."],
    ["about", "About FamilyKit", Info, "FamilyKit helps families organise profiles, documents, events, notes, and important contacts."],
  ],
  [
    ["report", "Report a Problem", TriangleAlert, "In-app problem reporting is currently unavailable."],
    ["feedback", "Feedback", MessageSquare, "In-app feedback is currently unavailable."],
  ],
];

export default function HelpSupportPage() {
  const [params, setParams] = useSearchParams();
  const topic = groups.flat().find(([id]) => id === params.get("topic"));
  if (topic?.[0] === "how") return <FamilyKitWalkthrough stepParam={params.get("step")} />;

  return <main className="fk-help-page">
    <div className="fk-help-shell">
      <header className="fk-help-header">
        <Link to={topic ? "/help-support" : "/my-profile"} aria-label={topic ? "Back to Help & Support" : "Back to Profile & Settings"}>
          <ChevronLeft size={19} aria-hidden="true" />
        </Link>
        <h1>{topic?.[1] || "Help & Support"}</h1>
      </header>
      {topic ? <section className="fk-settings-card fk-help-topic"><p>{topic[3]}</p></section>
        : groups.map((group) => <section className="fk-settings-card fk-help-group" key={group[0][0]}>
          {group.map(([id, title, Icon]) => <button type="button" className="fk-settings-row" key={id}
            onClick={() => setParams({ topic: id })}>
            <span className="fk-settings-row-icon"><Icon size={16} aria-hidden="true" /></span>
            <span className="fk-settings-row-copy"><strong>{title}</strong></span>
            <ChevronRight size={17} aria-hidden="true" />
          </button>)}
        </section>)}
    </div>
  </main>;
}
