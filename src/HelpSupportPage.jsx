import { Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { useRef, useState } from "react";
import { BookOpen, ChevronLeft, ChevronRight, ClipboardList, Headset, Info, MessageSquare, ShieldCheck, TriangleAlert } from "lucide-react";
import "./MyProfile.css";
import FamilyKitWalkthrough from "./FamilyKitWalkthrough.jsx";
import { Check, Star } from "lucide-react";
import ReportProblemPage from "./ReportProblemPage.jsx";
import SupportConfirmation from "./components/SupportConfirmation.jsx";
import BackLink from "./components/BackLink.jsx";
import { sendFeedback } from "./api/familyConnectionsApi.js";

const groups = [
  [
    ["how", "How FamilyKit Works", BookOpen],
    ["contact", "Contact Support", Headset, "In-app support messaging is currently unavailable."],
    ["privacy", "Privacy Policy", ShieldCheck, null, "/legal/privacy"],
    ["terms", "Terms of Service", ClipboardList, null, "/legal/terms"],
    ["about", "About FamilyKit", Info, "FamilyKit helps families organise profiles, documents, events, notes, and important contacts."],
  ],
  [
    ["report", "Report a Problem", TriangleAlert],
    ["feedback", "Feedback", MessageSquare],
  ],
];

const ratings = ["Bad", "Okay", "Good", "Very Good", "Excellent"];
const feedbackTags = ["Easy to use", "Helpful reminders", "Needs improvement", "Organised Documents"];
const feedbackLimit = 500;

function FeedbackForm() {
  const [rating, setRating] = useState(0);
  const [thoughts, setThoughts] = useState("");
  const [tags, setTags] = useState([]);
  const [publicConsent, setPublicConsent] = useState(false);
  const [displayName, setDisplayName] = useState("");
  const [confirmation, setConfirmation] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [reference, setReference] = useState("");
  const firstStar = useRef(null);

  return <form className="fk-feedback-form" onSubmit={async (event) => {
    event.preventDefault();
    if (!rating || sending) return;
    if (publicConsent && displayName.trim().length < 2) {
      setError("Enter the name to show with your review, or untick the website option.");
      return;
    }
    setSending(true);
    setError("");
    try {
      const result = await sendFeedback({ rating, tags, ...(thoughts.trim() && { thoughts }), publicConsent,
        ...(publicConsent && { displayName }) });
      setReference(result.reference || "");
      setConfirmation(true);
      setRating(0);
      setThoughts("");
      setTags([]);
      setPublicConsent(false);
      setDisplayName("");
    } catch (failure) {
      setError(failure.status && failure.status < 500 && failure.status !== 404 && failure.status !== 401
        ? failure.message : "We couldn’t send your feedback. Check your connection and try again.");
    } finally {
      setSending(false);
    }
  }}>
    <p>We’d love to hear what you think about FamilyKit.</p>
    <fieldset>
      <legend>How would you rate your experience?</legend>
      <div className="fk-feedback-rating">
        <div className="fk-feedback-stars">
          {ratings.map((label, index) => {
            const value = index + 1;
            return <label key={label}>
              <input ref={index === 0 ? firstStar : undefined} type="radio" name="experience" value={value} checked={rating === value}
                aria-label={`${value} ${value === 1 ? "star" : "stars"}, ${label}`}
                onChange={() => setRating(value)} />
              <Star size={23} fill={rating >= value ? "currentColor" : "none"}
                data-filled={rating >= value} aria-hidden="true" />
            </label>;
          })}
        </div>
        <strong aria-live="polite">{ratings[rating - 1] || "Select a rating"}</strong>
      </div>
    </fieldset>
    <label className="fk-feedback-thoughts">
      <strong>Share your thoughts</strong>
      <textarea value={thoughts} maxLength={feedbackLimit} onChange={(event) => setThoughts(event.target.value)}
        placeholder="FamilyKit is really helpful for keeping our family organized. The reminders are great!" />
      <small>{thoughts.length}/{feedbackLimit}</small>
    </label>
    <fieldset>
      <legend>Quick Tags <span>(Optional)</span></legend>
      <div className="fk-feedback-tags">
        {feedbackTags.map((tag) => {
          const selected = tags.includes(tag);
          return <button type="button" key={tag} aria-pressed={selected} onClick={() =>
            setTags((previous) => selected ? previous.filter((item) => item !== tag) : [...previous, tag])}>
            {selected && <Check size={13} aria-hidden="true" />}{tag}
          </button>;
        })}
      </div>
    </fieldset>
    <div className="fk-feedback-consent">
      <label>
        <input type="checkbox" checked={publicConsent} onChange={(event) => { setPublicConsent(event.target.checked); setError(""); }} />
        <span>FamilyKit can show my rating and comment on its website <small>(Optional)</small></span>
      </label>
      {publicConsent && <>
        <label className="fk-feedback-display-name">
          <strong>Name to show</strong>
          <input type="text" required maxLength={40} autoComplete="off" value={displayName}
            onChange={(event) => setDisplayName(event.target.value)} placeholder="e.g., Priya S., Hyderabad" />
        </label>
        <p>We review every comment before it appears. Your email and account details are never shown. To remove it later, write to support.</p>
      </>}
    </div>
    {error && <p className="fk-report-error" role="alert">{error}</p>}
    <button type="submit" className="fk-feedback-send" disabled={!rating || sending}>{sending ? "Sending…" : "Send Feedback"}</button>
    <SupportConfirmation open={confirmation} title="Thank you for your feedback"
      message={`Our team reads every message.${reference ? ` Your reference: ${reference}` : ""}`} onClose={() => {
        setConfirmation(false);
        setReference("");
        firstStar.current?.focus({ preventScroll: true });
      }} />
  </form>;
}

export default function HelpSupportPage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const topic = groups.flat().find(([id]) => id === params.get("topic"));
  if (topic?.[4]) return <Navigate to={topic[4]} replace />;
  if (topic?.[0] === "how") return <FamilyKitWalkthrough stepParam={params.get("step")} />;
  if (topic?.[0] === "report") return <ReportProblemPage />;

  return <main className="fk-help-page">
    <div className="fk-help-shell">
      <header className="fk-help-header fk-glass-header fk-glass-sticky fk-glass-sticky--lift">
        <BackLink to={topic ? "/help-support" : "/my-profile"} aria-label={topic ? "Back to Help & Support" : "Back to Profile & Settings"}>
          <ChevronLeft size={24} strokeWidth={2.25} className="fk-back-icon" aria-hidden="true" />
        </BackLink>
        <h1>{topic?.[1] || "Help & Support"}</h1>
      </header>
      {topic?.[0] === "feedback" ? <FeedbackForm />
        : topic ? <section className="fk-settings-card fk-help-topic"><p>{topic[3]}</p></section>
        : groups.map((group) => <section className="fk-settings-card fk-help-group" key={group[0][0]}>
          {group.map(([id, title, Icon, , page]) => <button type="button" className="fk-settings-row" key={id}
            onClick={() => page ? navigate(page) : setParams({ topic: id })}>
            <span className="fk-settings-row-icon"><Icon size={16} aria-hidden="true" /></span>
            <span className="fk-settings-row-copy"><strong>{title}</strong></span>
            <ChevronRight size={17} aria-hidden="true" />
          </button>)}
        </section>)}
    </div>
  </main>;
}
