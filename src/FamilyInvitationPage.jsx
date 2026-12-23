import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { getStoredAccessToken } from "./auth/sessionManager.js";
import { connectionsEnabled, forgetInvitation, pendingInvitation, previewInvitation, rememberInvitation, updateInvitation } from "./api/familyConnectionsApi.js";
import "./FamilyMembersPage.css";
import "./RecipientInvitation.css";
import familyArt from "./assets/images/Smiling Family with Purple Tablet.png";
import { UsersRound, LockKeyhole, FileText, HeartPulse, Landmark, ReceiptText, BadgeCheck, HandHelping, ShieldCheck, Bell } from "lucide-react";

const reviewFields = [
  ["yourName", "Full name"], ["dateOfBirth", "Date of birth", "date"], ["height", "Height (cm)"],
  ["weight", "Weight (kg)"], ["bloodGroup", "Blood group"], ["address", "Address"],
];

function isExpiredInvitation(error) {
  return error.status === 404 && error.message === "This invitation is unavailable or has expired.";
}

function UnavailableInvitation({ expired, inviterName }) {
  return <main className="fk-recipient-invite fk-expired-invite">
    <div className="fk-recipient-brand"><img src="/icons/familykit-192.png" alt="" />FamilyKit</div>
    <section className="fk-expired-invite-content">
      <div className="fk-expired-illustration" aria-hidden="true">
        <div className="fk-expired-cloud" />
        <div className="fk-expired-hourglass">
          <div className="fk-expired-glass"><div className="fk-expired-sand" /></div>
          <span className="fk-expired-cap fk-expired-cap-top" />
          <span className="fk-expired-cap fk-expired-cap-bottom" />
        </div>
        <div className="fk-expired-rays"><i /><i /><i /></div>
        <div className="fk-expired-alert">!</div>
      </div>
      <h1>{expired ? "This invitation has expired!" : "This invitation is unavailable."}</h1>
      <p>This invitation link is no longer active. Ask {inviterName || "the person who invited you"} to send you a new invitation to join their family.</p>
      <Link className="fk-expired-back" to="/" replace onClick={forgetInvitation}>Back to FamilyKit</Link>
    </section>
  </main>;
}

export default function FamilyInvitationPage() {
  const navigate = useNavigate();
  const [token] = useState(() => new URLSearchParams(location.hash.slice(1)).get("token") || pendingInvitation());
  const [invitation, setInvitation] = useState(null);
  const [error, setError] = useState("");
  const [expired, setExpired] = useState(false);
  const signedIn = Boolean(getStoredAccessToken());
  const [review, setReview] = useState(null);
  const [reviewError, setReviewError] = useState("");
  const [values, setValues] = useState({});
  const [shared, setShared] = useState({});
  const [busy, setBusy] = useState(false);
  const [accepted, setAccepted] = useState(false);
  useEffect(() => {
    if (!accepted) return;
    const timer = window.setTimeout(() => navigate("/family", { replace: true }), 2000);
    return () => window.clearTimeout(timer);
  }, [accepted, navigate]);

  useEffect(() => {
    if (!connectionsEnabled || !token) return;
    let active = true;
    if (location.hash) history.replaceState(history.state, "", "/?invite=1");
    previewInvitation(token).then((result) => {
      if (active) {
        rememberInvitation(token);
        setInvitation(result);
      }
    }).catch((cause) => { if (active) { forgetInvitation(); setExpired(isExpiredInvitation(cause)); setError(cause.message); } });
    return () => { active = false; };
  }, [token]);

  useEffect(() => {
    if (!invitation || !signedIn) return;
    let active = true;
    updateInvitation("review", token).then((result) => {
      if (!active) return;
      setReview(result);
      setValues(result.profile || {});
    }).catch((failure) => { if (active) { if (isExpiredInvitation(failure)) setExpired(true); setReviewError(failure.message); } });
    return () => { active = false; };
  }, [invitation, signedIn, token]);

  async function respond(action) {
    setBusy(true);
    setError("");
    try {
      const profile = Object.fromEntries(reviewFields.filter(([field]) => shared[field] && values[field]?.trim())
        .map(([field]) => [field, values[field]]));
      await updateInvitation(action, token, action === "accept" && review?.reviewRequired
        ? { reviewed: true, profile } : undefined);
      forgetInvitation();
      if (action === "accept") setAccepted(true);
      else navigate("/family", { replace: true });
    } catch (cause) {
      if (isExpiredInvitation(cause)) setExpired(true);
      setError(cause.message);
    } finally {
      setBusy(false);
    }
  }

  if (accepted) return (
    <main className="fk-connected-screen">
      <section role="status">
        <svg viewBox="0 0 220 176" aria-hidden="true">
          <g fill="none" strokeWidth="9" strokeLinecap="round">
            <g className="fk-connected-rays" stroke="#e6ff45">
              <path d="M139 12v23m19 12 17-13m1 41h22M27 99H5m34 25-17 13m40 0v22" />
            </g>
            <rect className="fk-connected-left" x="51" y="59" width="84" height="54" rx="27" stroke="#e6ff45" />
            <rect className="fk-connected-right" x="83" y="59" width="84" height="54" rx="27" stroke="#2d0b84" />
          </g>
          <g className="fk-connected-check">
            <circle cx="180" cy="143" r="24" fill="#2d0b84" />
            <path d="m170 143 7 7 14-14" fill="none" stroke="white" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
          </g>
        </svg>
        <h1>You’re Connected!</h1>
        <p>You’ve successfully joined the invited family on FamilyKit.</p>
      </section>
    </main>
  );

  if (expired || !token || !connectionsEnabled) return <UnavailableInvitation expired={expired} inviterName={invitation?.inviterName} />;

  if (token && connectionsEnabled && invitation) return (
    <main className="fk-recipient-invite">
      <div className="fk-recipient-brand"><img src="/icons/familykit-192.png" alt="" />FamilyKit</div>
      <div className="fk-recipient-art" aria-hidden="true">
        <svg viewBox="41 0 513 425" role="presentation">
          <image href={familyArt} x="41" y="44" width="513" height="357" />
          <path fill="#e7d9fa" d="M41 377 Q110 378 183 410 Q282 399 351 383 Q442 364 554 391 V425 H41Z" />
          <path fill="#efe5fb" d="M41 377 Q103 378 187 410 L41 425Z" />
          {[
            [BadgeCheck, 86, 208, "#d41069", "#fbecf4"],
            [ReceiptText, 128, 138, "#bf9900", "#faf7ec"],
            [HandHelping, 202, 79, "#00aaa3", "#eef9f8"],
            [FileText, 292, 52, "#168bde", "#edf5fb"],
            [Bell, 375, 69, "#de650e", "#fcf3ed"],
            [Landmark, 451, 114, "#2938e8", "#f0effb"],
            [HeartPulse, 507, 180, "#ed168b", "#faedf6"],
          ].map(([Icon, x, y, color, fill]) => (
            <g key={x} transform={`translate(${x} ${y})`}>
              <rect className="fk-invite-icon-tile" x="-23" y="-23" width="46" height="46" rx="13" fill={fill} stroke="white" />
              {Icon === HandHelping ? <>
                <Icon x="-12" y="-4" width="24" height="18" color={color} />
                <ShieldCheck x="0" y="-12" width="11" height="11" color={color} />
              </> : <Icon x="-12" y="-12" width="24" height="24" strokeWidth="1.7" color={color} />}
            </g>
          ))}
        </svg>
      </div>
      <h1>You are invited to join a family</h1>
      <p>{invitation.inviterName} has invited you to connect on FamilyKit.</p>
      <div className="fk-recipient-relation">
        <UsersRound aria-hidden="true" />
        <div>They’ll appear in My Family as your<strong>{invitation.relationship}</strong></div>
      </div>
      <p className="fk-recipient-privacy"><LockKeyhole size={14} aria-hidden="true" />Your personal documents remain private unless you give access.</p>
      {signedIn ? (
        <div className="fk-recipient-response">
          {reviewError ? <p role="alert">{reviewError}</p> : !review && <p role="status">Checking profile review...</p>}
          {review?.reviewRequired && <>
            <h2>Review your profile details</h2>
            <p>Choose which suggested edits to save to your profile. You can also keep the details already in your account. Your verified sign-in details stay the same.</p>
            {reviewFields.map(([field, label, type]) => <div key={field}>
              <label>{label}
                <input type={type || "text"} value={values[field] || ""}
                  onChange={(event) => setValues({ ...values, [field]: event.target.value })} />
              </label>
              <label>
                <input type="checkbox" checked={Boolean(shared[field])}
                  onChange={(event) => setShared({ ...shared, [field]: event.target.checked })} />
                Save {label.toLowerCase()}
              </label>
            </div>)}
          </>}
          <button type="button" disabled={busy || !review} onClick={() => respond("accept")}>Accept Invitation</button>
          <button type="button" disabled={busy} onClick={() => respond("decline")}>Decline Invitation</button>
        </div>
      ) : <nav aria-label="Invitation options"><Link to="/signup">Sign up</Link><Link to="/login">Login</Link><Link to="/">Back to FamilyKit</Link></nav>}
      {error && <p role="alert">{error}</p>}
    </main>
  );
  return (
    <main className="fk-family-page">
      <section className="fk-family-main fk-family-invitation-page">
        <h1>FamilyKit invitation</h1>
        {!token || !connectionsEnabled ? <p>This invitation is unavailable.</p> :
          !error && <p role="status">Checking invitation...</p>}
        {error && <p role="alert">{error}</p>}
        <Link to="/">Back to FamilyKit</Link>
      </section>
    </main>
  );
}
