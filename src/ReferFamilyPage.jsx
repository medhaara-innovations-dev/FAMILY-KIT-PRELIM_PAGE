import { useState } from "react";
import { Link } from "react-router-dom";
import { Copy, History, Share2, ChevronLeft } from "lucide-react";
import { createReferral } from "./api/familyConnectionsApi.js";
import "./ReferFamilyPage.css";
import familyArtwork from "./assets/images/family.png";
import BackLink from "./components/BackLink.jsx";

export default function ReferFamilyPage() {
  const [message, setMessage] = useState("");
  const [link, setLink] = useState("");
  const [inviterName, setInviterName] = useState("");
  const [busy, setBusy] = useState(false);
  async function generateLink() {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      const referral = await createReferral();
      setLink(referral.url);
      setInviterName(referral.inviterName);
      setMessage("Invitation link ready to share.");
    } catch (error) { setMessage(error.message || "Unable to create an invitation."); }
    finally { setBusy(false); }
  }
  const copy = async () => {
    try { await navigator.clipboard.writeText(link); setMessage("Referral link copied."); }
    catch { setMessage("Copy is unavailable. Select the link and copy it."); }
  };
  const share = async () => {
    if (typeof navigator.share !== "function") return copy();
    try { await navigator.share({ title: `${inviterName} invited you to FamilyKit`, text: `${inviterName} invites you to discover FamilyKit. Organise your family's important records in your own account.`, url: link }); }
    catch (error) { if (error.name !== "AbortError") setMessage("Unable to open sharing."); }
  };
  return <main className="fk-referral-page">
    <header className="fk-referral-header fk-glass-header fk-glass-sticky">
      <BackLink to="/my-profile" aria-label="Back to Profile & Settings"><ChevronLeft size={24} strokeWidth={2.25} className="fk-back-icon" aria-hidden="true" /></BackLink>
      <h1>Refer a Family</h1><Link className="fk-referral-history-link" to="/refer-family/history" aria-label="Referral history"><History size={20} /></Link>
    </header>
    <section className="fk-referral-hero" aria-label="Refer FamilyKit">
      <img className="fk-referral-artwork" src={familyArtwork} alt="Family gathered together" />
      <h2>Let&apos;s bring more families together!</h2>
      <p>Share FamilyKit with friends, neighbours, colleagues or anyone you care about and help them keep family life organised.</p>
      {!link && <><p>Your profile name will appear on the invitation preview.</p><button className="fk-referral-primary" type="button" disabled={busy} onClick={generateLink}>{busy ? "Creating link…" : "Create invitation link"}</button></>}
      {link && <><label className="fk-referral-label" htmlFor="referral-link">Invitation link</label><div className="fk-referral-link-row"><input id="referral-link" readOnly value={link} onFocus={(event) => event.target.select()} /><button type="button" onClick={copy} aria-label="Copy referral link"><Copy size={18} /></button></div><button className="fk-referral-primary" type="button" onClick={share}><Share2 size={18} /> Share invitation</button></>}
      {message && <p className="fk-referral-status" role="status">{message}</p>}
      <small>The invited family will create their own separate FamilyKit account.</small>
    </section>
  </main>;
}

export function ReferFamilyHistoryPage() {
  return <main className="fk-referral-page"><header className="fk-referral-header fk-glass-header fk-glass-sticky"><BackLink to="/refer-family" aria-label="Back to Refer a Family"><ChevronLeft size={24} strokeWidth={2.25} className="fk-back-icon" aria-hidden="true" /></BackLink><h1>Refer History</h1><span /></header><section className="fk-referral-history"><h2>Sent invitations</h2><p className="fk-referral-empty">Universal invitation links can be shared with anyone. Individual referrals and sign-ups are not currently tracked.</p></section></main>;
}
