import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Copy, History, Share2 } from "lucide-react";
import "./ReferFamilyPage.css";
import familyArtwork from "./assets/images/family.png";

export default function ReferFamilyPage() {
  const [message, setMessage] = useState("");
  const [link, setLink] = useState("");
  function generateLink() {
    setLink(new URL("/", window.location.origin).href);
    setMessage("Invitation link ready to share.");
  }
  const copy = async () => {
    try { await navigator.clipboard.writeText(link); setMessage("Referral link copied."); }
    catch { setMessage("Copy is unavailable. Select the link and copy it."); }
  };
  const share = async () => {
    if (typeof navigator.share !== "function") return copy();
    try { await navigator.share({ title: "Discover FamilyKit", text: "Organise your family's important records with FamilyKit.", url: link }); }
    catch (error) { if (error.name !== "AbortError") setMessage("Unable to open sharing."); }
  };
  return <main className="fk-referral-page">
    <header className="fk-referral-header">
      <Link to="/my-profile" aria-label="Back to Profile & Settings"><ArrowLeft size={21} /></Link>
      <h1>Refer a Family</h1><Link className="fk-referral-history-link" to="/refer-family/history" aria-label="Referral history"><History size={20} /></Link>
    </header>
    <section className="fk-referral-hero" aria-label="Refer FamilyKit">
      <img className="fk-referral-artwork" src={familyArtwork} alt="Family gathered together" />
      <h2>Let&apos;s bring more families together!</h2>
      <p>Share FamilyKit with friends, neighbours, colleagues or anyone you care about and help them keep family life organised.</p>
      {!link && <button className="fk-referral-primary" type="button" onClick={generateLink}>Create invitation link</button>}
      {link && <><label className="fk-referral-label" htmlFor="referral-link">Invitation link</label><div className="fk-referral-link-row"><input id="referral-link" readOnly value={link} onFocus={(event) => event.target.select()} /><button type="button" onClick={copy} aria-label="Copy referral link"><Copy size={18} /></button></div><button className="fk-referral-primary" type="button" onClick={share}><Share2 size={18} /> Share invitation</button></>}
      {message && <p className="fk-referral-status" role="status">{message}</p>}
      <small>The invited family will create their own separate FamilyKit account.</small>
    </section>
  </main>;
}

export function ReferFamilyHistoryPage() {
  return <main className="fk-referral-page"><header className="fk-referral-header"><Link to="/refer-family" aria-label="Back to Refer a Family"><ArrowLeft size={21} /></Link><h1>Refer History</h1><span /></header><section className="fk-referral-history"><h2>Sent invitations</h2><p className="fk-referral-empty">Universal invitation links can be shared with anyone. Individual referrals and sign-ups are not currently tracked.</p></section></main>;
}
