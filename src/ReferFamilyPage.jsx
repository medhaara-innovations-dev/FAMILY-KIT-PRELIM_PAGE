import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, CheckCircle2, Clock3, Copy, History, Share2 } from "lucide-react";
import { createInvitation, invitationShareUrl } from "./api/familyConnectionsApi.js";
import { RELATIONSHIPS } from "./familyMemberOptions.js";
import "./ReferFamilyPage.css";
import familyArtwork from "./assets/images/family.png";

export default function ReferFamilyPage() {
  const [message, setMessage] = useState("");
  const [link, setLink] = useState("");
  const [relationship, setRelationship] = useState("");
  const [reverseRelationship, setReverseRelationship] = useState("");
  const [busy, setBusy] = useState(false);
  const relationships = [...RELATIONSHIPS, "Parent", "Child", "Sibling", "Grandchild"];
  async function generateLink() {
    if (!relationship || !reverseRelationship || busy) return;
    setBusy(true); setMessage("");
    try {
      const invitation = await createInvitation({ relationship, reverseRelationship });
      setLink(invitationShareUrl(invitation.token, invitation.previewId));
      setMessage("Connection invitation created. Share this link with your family member.");
    } catch (error) { setMessage(error.message || "Unable to create an invitation."); }
    finally { setBusy(false); }
  }
  const copy = async () => {
    try { await navigator.clipboard.writeText(link); setMessage("Referral link copied."); }
    catch { setMessage("Copy is unavailable. Select the link and copy it."); }
  };
  const share = async () => {
    if (typeof navigator.share !== "function") return copy();
    try { await navigator.share({ title: "Join my FamilyKit family", text: "Join me on FamilyKit.", url: link }); }
    catch (error) { if (error.name !== "AbortError") setMessage("Unable to open sharing."); }
  };
  return <main className="fk-referral-page">
    <header className="fk-referral-header">
      <Link to="/my-profile" aria-label="Back to Profile & Settings"><ArrowLeft size={21} /></Link>
      <h1>Refer a Family</h1><Link className="fk-referral-history-link" to="/refer-family/history" aria-label="Referral history"><History size={20} /></Link>
    </header>
    <section className="fk-referral-hero" aria-label="Invite family">
      <img className="fk-referral-artwork" src={familyArtwork} alt="Family gathered together" />
      <h2>Let&apos;s bring more families together!</h2>
      <p>Share FamilyKit with someone you care about and help them keep family life organised.</p>
      {!link && <div className="fk-referral-relationships"><label className="fk-referral-label">How is this person related to you?<select value={relationship} onChange={(event) => setRelationship(event.target.value)}><option value="">Choose relationship</option>{relationships.map((value) => <option key={value}>{value}</option>)}</select></label><label className="fk-referral-label">How should they see you?<select value={reverseRelationship} onChange={(event) => setReverseRelationship(event.target.value)}><option value="">Choose relationship</option>{relationships.map((value) => <option key={value}>{value}</option>)}</select></label><button className="fk-referral-primary" type="button" disabled={busy || !relationship || !reverseRelationship} onClick={generateLink}>Create invitation link</button></div>}
      {link && <><label className="fk-referral-label" htmlFor="referral-link">Invitation link</label><div className="fk-referral-link-row"><input id="referral-link" readOnly value={link} onFocus={(event) => event.target.select()} /><button type="button" onClick={copy} aria-label="Copy referral link"><Copy size={18} /></button></div><button className="fk-referral-primary" type="button" onClick={share}><Share2 size={18} /> Share invitation</button></>}
      {message && <p className="fk-referral-status" role="status">{message}</p>}
      <small>The invited family will create their own separate FamilyKit account.</small>
    </section>
  </main>;
}

export function ReferFamilyHistoryPage() {
  return <main className="fk-referral-page"><header className="fk-referral-header"><Link to="/refer-family" aria-label="Back to Refer a Family"><ArrowLeft size={21} /></Link><h1>Refer History</h1><span /></header><section className="fk-referral-history"><div className="fk-referral-stats"><article><CheckCircle2 size={22} /><strong>0</strong><span>Joined members</span></article><article><Clock3 size={22} /><strong>0</strong><span>Exploring</span></article></div><h2>Sent invitations</h2><p className="fk-referral-empty">Your referral activity will appear here when members sign up through your link.</p></section></main>;
}
