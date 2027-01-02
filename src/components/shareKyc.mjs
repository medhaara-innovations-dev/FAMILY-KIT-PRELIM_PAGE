import { accountKind, bankAccounts, bankDocumentLabel } from "./bankAccounts.mjs";
import { maskedNumber } from "./identityRows.mjs";
import { documentSection, identitySection, identityType } from "./savedDocumentRoute.mjs";

/*
 * Share KYC: what can be chosen for one family member, and the text that is shared. Nothing is selected here or stored;
 * the page keeps the chosen ids in memory.
 */
const IDENTITY = [
  ["Aadhaar Card", "Aadhaar Card"], ["PAN Card", "PAN Card"], ["Passport", "Passport"],
  ["Driving Licence", "Driving Licence"], ["Voter Card", "Voter ID"],
];
const OTHER_IDENTITY = "Other identity documents";
const BANK_TYPES = ["Bank Accounts", "Bank Passbook"];
// Phones and browsers accept at most this many files in one share.
export const MAX_FILES = 10;

const clean = (value) => String(value ?? "").trim();

export function maskMobile(value) {
  const digits = clean(value).replace(/\D/g, "");
  return digits.length > 4 ? `•••••• ${digits.slice(-4)}` : "";
}

export function maskEmail(value) {
  const [name, domain] = clean(value).split("@");
  return name && domain ? `${name[0]}•••@${domain}` : "";
}

const text = (id, label, value, detail = value) => clean(value)
  ? { id, kind: "text", label, value: clean(value), detail, available: true }
  : { id, kind: "text", label, detail: "Not in the profile", available: false };

const missing = (id, label) => ({ id, kind: "document", label, detail: "Not added", available: false });

/** "cheque", "passbook" or "" (statements and deposit receipts are not on the KYC list). */
function bankProof(item, isBankDocument) {
  if (!BANK_TYPES.includes(identityType(item)) && !isBankDocument(item)) return "";
  if (/Deposit$/.test(accountKind(item.bankSummary?.accountType || "", [item]))) return "";
  return { "Cancelled Cheque": "cheque", "Bank Account": "passbook" }[bankDocumentLabel(item)] || "";
}

/**
 * documents: this member's saved documents. Received ones carry sharedSource and permissions.
 * isBankDocument(item): a bank proof filed under Money. formatDate(value): the date a document was added.
 */
export function kycSections({ profile, documents, isBankDocument = () => false, formatDate = () => "" }) {
  const entry = (item, label, type) => {
    const allowed = !item.sharedSource || item.permissions?.includes("share") === true;
    const suffix = item.identitySummary?.identifierSuffix || item.bankSummary?.suffix;
    const added = item.createdAt && formatDate(item.createdAt);
    return {
      id: `doc:${item.documentId}`, kind: "document", label, item, available: allowed,
      detail: !allowed ? "The owner has not allowed sharing"
        : (suffix && maskedNumber(type, suffix)) || (item.sharedSource ? "Shared with you" : added ? `Added ${added}` : "Saved document"),
    };
  };
  const orMissing = (items, id, label) => items.length ? items : [missing(id, label)];

  const identity = IDENTITY.flatMap(([type, label]) =>
    orMissing(documents.filter((item) => identityType(item) === type).map((item) => entry(item, label, type)), `none:${type}`, label));
  const listed = new Set([...IDENTITY.map(([type]) => type), ...BANK_TYPES]);
  const others = documents.filter((item) => (documentSection(item) === identitySection || item.category === identitySection)
    && !listed.has(identityType(item)) && !bankProof(item, isBankDocument));
  identity.push(...orMissing(others.map((item) => entry(item, clean(item.subcategory) || "Identity document", identityType(item))),
    `none:${OTHER_IDENTITY}`, "Other identity documents"));

  const proofs = documents.map((item) => [item, bankProof(item, isBankDocument)]).filter(([, kind]) => kind);
  const proofRows = (kind, label) => orMissing(proofs.filter(([, name]) => name === kind)
    .map(([item]) => entry(item, label, "Bank Accounts")), `none:${kind}`, label);
  const accounts = bankAccounts(proofs.map(([item]) => item).filter((item) => !item.sharedSource && item.scanStatus === "READY"), new Map(), []);
  const accountRows = accounts.map((account) => ({
    id: `bank:${account.items[0].documentId}`, kind: "bank", label: "Bank account details", items: account.items, available: true,
    detail: [account.title, account.items.map((item) => item.bankSummary?.suffix).find(Boolean)].filter(Boolean).join(" •••• "),
  }));

  return [
    { key: "identity", title: "Identity documents", items: identity },
    { key: "bank", title: "Bank documents", items: [
      ...proofRows("cheque", "Cancelled cheque"), ...proofRows("passbook", "Bank passbook"),
      ...(accountRows.length ? accountRows : [{ id: "none:bank", kind: "bank", label: "Bank account details", detail: "Not added", available: false }]),
    ] },
    { key: "contact", title: "Contact details", items: [
      text("mobile", "Mobile number", profile.mobile, maskMobile(profile.mobile)),
      text("email", "Email ID", profile.email, maskEmail(profile.email)),
    ] },
    { key: "personal", title: "Additional personal details", items: [
      text("height", "Height", profile.height && `${profile.height} cm`),
      text("weight", "Weight", profile.weight && `${profile.weight} kg`),
    ] },
  ];
}

/** Nominees named on this member's own policies. Listed only after the person asks for them. */
export function nomineeItems(groups, documents) {
  const own = new Set(documents.filter((item) => !item.sharedSource).map((item) => item.documentId));
  return groups.flatMap((group, index) => group.policies.filter(({ documentId }) => own.has(documentId)).map((policy) => {
    const value = [group.name, policy.relationship && `(${policy.relationship})`, policy.share && `· ${policy.share}`].filter(Boolean).join(" ");
    const plan = [policy.insurer, policy.title].filter(Boolean).join(" ");
    return { id: `nominee:${policy.documentId}:${index}`, kind: "text", label: `Nominee – ${plan}`, value, detail: value, available: true };
  }));
}

/** The selected items in list order; anything unavailable is never included. */
export const chosenItems = (items, ids) => items.filter((item) => item.available && ids.includes(item.id));

/** The readable details that go with the files. bank: Map(item id → [[label, value]]). Empty when only files are shared. */
export function kycText(name, chosen, bank = new Map()) {
  const details = chosen.filter(({ kind }) => kind === "text").map(({ label, value }) => `${label}: ${value}`);
  const accounts = chosen.filter(({ kind }) => kind === "bank").map(({ id, label }) =>
    [label, ...(bank.get(id) || []).map(([key, value]) => `${key}: ${value}`)].join("\n"));
  const parts = [details.join("\n"), ...accounts].filter(Boolean);
  return parts.length ? [`KYC details – ${name}`, ...parts].join("\n\n") : "";
}

export const shareKycPath = (memberId, shared = false) =>
  `/family/share-kyc?${new URLSearchParams({ memberId, ...(shared && { shared: "1" }) })}`;
