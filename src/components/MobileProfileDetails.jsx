import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Copy, Eye, EyeOff, Phone, Share2, ShieldCheck } from "lucide-react";
import { FacebookLogo, InstagramLogo, LinkedInLogo, WhatsAppLogo } from "./ReferenceIcons.jsx";
import { normalizeSocialProfileUrl } from "../socialProfileLinks.js";
import { getDialNumber, getWhatsAppUrl } from "./whatsAppUrl.js";
import "./MobileProfileDetails.css";

const birthDateFormat = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

export function getBirthDetails(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value ?? "")) return null;

  const birthDate = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(birthDate.getTime()) || !birthDate.toISOString().startsWith(value)) {
    return null;
  }

  const today = new Date();
  const birthdayThisYear = (birthDate.getUTCMonth() + 1) * 100 + birthDate.getUTCDate();
  const todayMonthAndDay = (today.getMonth() + 1) * 100 + today.getDate();
  const age = today.getFullYear() - birthDate.getUTCFullYear() -
    (todayMonthAndDay < birthdayThisYear ? 1 : 0);

  return age >= 0 ? { date: birthDateFormat.format(birthDate), age } : null;
}

export default function MobileProfileDetails({ member }) {
  const birth = getBirthDetails(member.dateOfBirth);
  const rows = [
    [["DOB", birth?.date || member.dateOfBirth], ["Age", birth && `${birth.age} yrs old`]],
    [["Height", member.height && `${member.height} cm`], ["Weight", member.weight && `${member.weight} kg`]],
    [["Blood Type", member.bloodGroup]],
  ];

  return (
    <div className="fk-mobile-profile-details">
      {rows.map((fields) => (
        <dl className="fk-mobile-profile-detail-row" key={fields[0][0]}>
          {fields.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value || "–"}</dd>
            </div>
          ))}
        </dl>
      ))}
    </div>
  );
}

// A shown number hides itself again after this long, and when the app goes to the background.
const SHOWN_MS = 30_000;

/** Contact: View, Copy, WhatsApp and Call. The number itself shows only after View. */
function ProfileContactRow({ mobile }) {
  const number = getDialNumber(mobile);
  const whatsappUrl = getWhatsAppUrl(mobile);
  const [shown, setShown] = useState(false);
  const [copied, setCopied] = useState("");

  useEffect(() => {
    if (!shown) return undefined;
    const hide = () => setShown(false);
    const onVisibility = () => { if (document.visibilityState === "hidden") hide(); };
    const timer = setTimeout(hide, SHOWN_MS);
    document.addEventListener("visibilitychange", onVisibility);
    return () => { clearTimeout(timer); document.removeEventListener("visibilitychange", onVisibility); };
  }, [shown]);
  useEffect(() => {
    if (!copied) return undefined;
    const timer = setTimeout(() => setCopied(""), 2500);
    return () => clearTimeout(timer);
  }, [copied]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(number);
      setCopied("Mobile number copied.");
    } catch {
      setCopied("Unable to copy the number.");
    }
  }

  return <div className="fk-profile-contact" role="group" aria-label="Contact">
    <span>Contact<span aria-hidden="true"> :</span></span>
    <button type="button" disabled={!number} aria-expanded={shown} aria-label={shown ? "Hide mobile number" : "View mobile number"}
      onClick={() => setShown(!shown)}>
      {shown ? <EyeOff size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}{shown ? "Hide" : "View"}
    </button>
    <button type="button" disabled={!number} aria-label="Copy mobile number" onClick={copy}><Copy size={16} aria-hidden="true" />Copy</button>
    {whatsappUrl
      ? <a href={whatsappUrl} target="_blank" rel="noopener noreferrer" aria-label="WhatsApp"><WhatsAppLogo size={22} /></a>
      : <button type="button" disabled aria-label="WhatsApp unavailable"><WhatsAppLogo size={22} /></button>}
    {number
      ? <a href={`tel:${number}`} aria-label="Call"><Phone size={19} aria-hidden="true" /></a>
      : <button type="button" disabled aria-label="Call unavailable"><Phone size={19} aria-hidden="true" /></button>}
    {shown && number && <strong>{number}</strong>}
    {!number && <small>No mobile number saved</small>}
    <small role="status">{copied}</small>
  </div>;
}

function SocialProfileAction({ field, label, Icon, value }) {
  const url = normalizeSocialProfileUrl(field, value);
  return url ? (
    <a href={url} target="_blank" rel="noopener noreferrer" aria-label={label}>
      <Icon aria-hidden="true" />
    </a>
  ) : (
    <button type="button" disabled aria-label={`${label} profile link unavailable`}>
      <Icon aria-hidden="true" />
    </button>
  );
}

/** kycPath: the Share KYC screen for this member. canShare: this profile's link can be shared (the separate Share button). */
export function MobileProfileActions({ mobile, profile = {}, canShare = true, documentTotal, kycPath }) {
  const [shareStatus, setShareStatus] = useState("");

  async function shareProfile() {
    setShareStatus("");
    const url = new URL(window.location.pathname, window.location.origin);
    const memberId = new URLSearchParams(window.location.search).get("memberId");
    if (memberId) url.searchParams.set("memberId", memberId);
    try {
      if (navigator.share) {
        await navigator.share({ title: "FamilyKit profile", url: url.href });
        return;
      }
      await navigator.clipboard.writeText(url.href);
      setShareStatus("Profile link copied.");
    } catch (error) {
      if (error.name !== "AbortError") setShareStatus("Unable to share the profile link.");
    }
  }

  return (
    <>
    <ProfileContactRow mobile={mobile} />
    <div className="fk-mobile-profile-actions">
      <div className="fk-profile-document-count" aria-label={documentTotal == null ? "Total documents unavailable" : `Total documents: ${documentTotal}`}>
        <small>Total Documents</small>
        <strong aria-hidden="true">{documentTotal ?? "–"}</strong>
      </div>
      <div className="fk-profile-social-actions" aria-label="Social actions">
        <SocialProfileAction field="instagramUrl" label="Instagram" Icon={InstagramLogo} value={profile.instagramUrl} />
        <SocialProfileAction field="facebookUrl" label="Facebook" Icon={FacebookLogo} value={profile.facebookUrl} />
        <SocialProfileAction field="linkedinUrl" label="LinkedIn" Icon={LinkedInLogo} value={profile.linkedinUrl} />
      </div>
      <div className="fk-profile-direct-actions">
        {canShare && <button type="button" onClick={shareProfile} aria-label="Share profile">
          <Share2 size={16} aria-hidden="true" />
        </button>}
        <Link className="fk-profile-share-kyc" to={kycPath} state={{ fromProfile: true }}>
          <ShieldCheck size={17} aria-hidden="true" />Share KYC
        </Link>
      </div>
      {shareStatus && <p className="fk-profile-share-status" role="status">{shareStatus}</p>}
    </div>
    </>
  );
}
