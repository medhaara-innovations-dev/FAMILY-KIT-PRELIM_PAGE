import { Baby, BadgeCheck, Bike, Fingerprint, Globe, IdCard, IndianRupee, Landmark, UsersRound } from "lucide-react";

const symbols = {
  "Birth Certificate": Baby,
  "Driving Licence": Bike,
  "Bank Passbook": Landmark,
  "Bank Accounts": Landmark,
  "Ration Card": UsersRound,
  "Voter Card": Fingerprint,
  "Income Certificate": IndianRupee,
  "Caste Certificate": BadgeCheck,
};

export default function IdentityDocumentIcon({ type }) {
  if (type === "Aadhaar Card") return <svg viewBox="0 0 32 32" aria-hidden="true">
    <path d="m5 19-3-1 2-3 2 1 1-5 4 1 2-5 3 3 4-4 2 5 4-1 1 5 3 1-1 4"
      fill="#efaf19" />
    <path d="M5 22c4-12 18-14 23 0M8 22c4-9 14-12 18 0M11 22c3-7 10-8 12 0M14 22c2-4 5-5 6 0"
      fill="none" stroke="#bd1f2b" strokeWidth="1.5" strokeLinecap="round" />
    <text x="16" y="29" textAnchor="middle" fill="#bd1f2b" fontSize="5.2" fontWeight="700">AADHAAR</text>
  </svg>;
  if (type === "Passport") return <svg viewBox="0 0 32 32" aria-hidden="true">
    <rect x="8" y="4" width="16" height="24" rx="2" fill="none" stroke="currentColor" strokeWidth="2" />
    <Globe x="10" y="8" size={12} />
    <path d="M13 24h6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
  </svg>;
  const Symbol = Object.hasOwn(symbols, type) ? symbols[type] : null;
  if (!Symbol) return <IdCard aria-hidden="true" />;
  const certificate = type.endsWith("Certificate");
  return <svg viewBox="0 0 32 32" aria-hidden="true">
    <rect x="3" y="6" width="26" height="19" rx="4" fill="none" stroke="currentColor" strokeWidth="2" />
    <Symbol x="6" y="10" size={12} />
    <path d="M21 12h4m-4 5h4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    {certificate && <BadgeCheck x="19" y="17" size={12} fill="var(--bg)" />}
  </svg>;
}
