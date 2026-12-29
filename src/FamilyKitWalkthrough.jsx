import { useLayoutEffect } from "react";
import { Link } from "react-router-dom";
import { AlignLeft, Bell, Bot, Camera, CarFront, Check, ChevronLeft, ChevronRight, CircleCheck, FileText, Folder, HeartPulse, Image, LayoutGrid, Scan, Search, ShieldCheck, Sparkles, Users } from "lucide-react";
import familyArt from "./assets/images/Smiling Family with Purple Tablet.png";
import "./FamilyKitWalkthrough.css";

const steps = [
  { title: "Scan or Upload", Icon: Camera, description: "Upload documents, bills, policies, certificates and other family information." },
  { title: "AI Understands", Icon: Sparkles, description: "FamilyKit AI reads it, identifies the type, extracts the details and links it to the right family member." },
  { title: "Review & Verify", Icon: CircleCheck, description: "Check the extracted details against the original, and correct anything that needs attention." },
  { title: "Organised & Ready", Icon: LayoutGrid, description: "Your confirmed information is organised for authorised family members, with reminders where they apply." },
];

function stepPath(step) {
  return step ? `/help-support?topic=how&step=${step}` : "/help-support?topic=how";
}

function Illustration({ step }) {
  return <div className={`fk-walk-art fk-walk-art--${step}`} aria-hidden="true">
    <span className="fk-walk-art-halo" />
    {step === 1 && <>
      <Scan className="fk-walk-art-scan" size={156} strokeWidth={1.1} />
      <span className="fk-walk-art-paper"><i /><i /><i /><i /></span>
      <span className="fk-walk-art-badge"><Camera size={29} /></span>
    </>}
    {step === 2 && <>
      <Sparkles className="fk-walk-art-sparkles" size={34} />
      <span className="fk-walk-art-robot"><Bot size={68} /></span>
      <span className="fk-walk-art-report"><i /><i /><CircleCheck size={28} /></span>
    </>}
    {step === 3 && <>
      <span className="fk-walk-art-paper"><i /><i /><i /><i /></span>
      <span className="fk-walk-art-search"><Search size={78} strokeWidth={2.5} /><Check size={27} strokeWidth={3} /></span>
      <Sparkles className="fk-walk-art-sparkles" size={30} />
    </>}
    {step === 4 && <>
      <span className="fk-walk-art-file"><CarFront size={27} /></span>
      <span className="fk-walk-art-file"><ShieldCheck size={27} /></span>
      <span className="fk-walk-art-file"><HeartPulse size={27} /></span>
      <span className="fk-walk-art-folder" />
      <span className="fk-walk-art-badge"><Bell size={28} /></span>
    </>}
  </div>;
}

function Checklist({ rows, checked }) {
  return <ul className="fk-walk-checklist">
    {rows.map(([Icon, label]) => <li key={label}>
      <span><Icon size={16} aria-hidden="true" /></span><strong>{label}</strong>
      {checked && <Check size={15} aria-label="Checked" />}
    </li>)}
  </ul>;
}

export default function FamilyKitWalkthrough({ stepParam }) {
  const step = /^[1-4]$/.test(stepParam || "") ? Number(stepParam) : 0;
  const current = steps[step - 1];
  useLayoutEffect(() => { window.scrollTo({ top: 0, behavior: "instant" }); }, [step]);
  return <main className="fk-walk-page">
    <div className={`fk-walk-shell${step ? " fk-walk-shell--step" : ""}`}>
      <header className="fk-walk-header fk-glass-header fk-glass-sticky">
        <Link className="fk-walk-back" to={step ? stepPath(step - 1) : "/help-support"} aria-label={step ? "Previous screen" : "Back to Help & Support"}>
          <ChevronLeft size={24} strokeWidth={2.25} className="fk-back-icon" aria-hidden="true" />
        </Link>
        {step ? <div>
          <p>Step {step} of {steps.length}</p>
          <div className="fk-walk-progress" aria-hidden="true">
            {steps.map(({ title }, index) => <i key={title} data-active={index + 1 === step} />)}
          </div>
        </div> : <h1>How FamilyKit Works</h1>}
      </header>
      <div key={step} className="fk-walk-stage">
      {!step ? <>
        <p className="fk-walk-intro"><strong>You add it. We organize it.</strong><br />
          Everything important to your family, organized in four simple steps.</p>
        <img className="fk-walk-family" src={familyArt} alt="Family gathered around a tablet" />
        <ol className="fk-walk-overview">
          {steps.map(({ title, Icon }, index) => <li key={title}>
            <span><Icon size={16} aria-hidden="true" /></span>
            <div><small>Step -0{index + 1}</small><strong>{title}</strong></div>
          </li>)}
        </ol>
        <Link className="fk-walk-primary" to={stepPath(1)}>See How it works <ChevronRight size={16} aria-hidden="true" /></Link>
      </> : <>
        <Illustration step={step} />
        <h1 className="fk-walk-step-title">{current.title}</h1>
        <p className="fk-walk-description">{current.description}</p>
        {step === 1 && <ul className="fk-walk-methods">
          {[[Camera, "Scan"], [Folder, "PDF"], [Image, "Upload"]].map(([Icon, label]) =>
            <li key={label}><Icon size={23} aria-hidden="true" /><strong>{label}</strong></li>)}
        </ul>}
        {step === 2 && <Checklist checked rows={[[FileText, "Document type"], [AlignLeft, "Important details"], [Users, "Links to the right family member"]]} />}
        {step === 3 && <dl className="fk-walk-checklist fk-walk-example">
          {[["Document", "Policy Document"], ["Member", "Dad"], ["Policy No.", "TPL12345678"]].map(([label, value]) =>
            <div key={label}><dt>{label}</dt><dd>{value}</dd><CircleCheck size={17} aria-label="Verified" /></div>)}
        </dl>}
        {step === 4 && <Checklist rows={[[Folder, "Everything in one place"], [Bell, "Timely reminders"], [Users, "Access for the right members"]]} />}
        {step === steps.length ? <Link className="fk-walk-primary" to="/my-family">Explore FamilyKit</Link>
          : <nav className="fk-walk-navigation" aria-label="Walkthrough steps">
            <Link to={stepPath(step - 1)}><ChevronLeft size={16} aria-hidden="true" /> Previous</Link>
            <Link className="fk-walk-primary" to={stepPath(step + 1)}>Next <ChevronRight size={16} aria-hidden="true" /></Link>
          </nav>}
      </>}
      </div>
    </div>
  </main>;
}
