import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { ChevronLeft, CircleCheck, Copy, FileText, LockKeyhole, Share2, UserRound, X } from "lucide-react";
import { downloadDocument } from "./api/documentsApi.js";
import { downloadScan, listPolicyNominees, scannerRequest } from "./api/documentScannerApi.js";
import { CONNECTED_PROFILE_ID, connectionsEnabled, dependentProfileAction, familyConnection, listDependentProfiles,
  sharedDocumentActionUrl } from "./api/familyConnectionsApi.js";
import { getFamilyMember } from "./api/familyMembersApi.js";
import { SELF_PROFILE_ID } from "./api/profilePicturesApi.js";
import { getFamilyKitProfile } from "./auth/authService.js";
import { currentPinPass, requestPinPass } from "./auth/pinPass.js";
import { getStoredSessionSubject, getValidAccessToken, getVerifiedAccountContacts } from "./auth/sessionManager.js";
import { kycBankDocument } from "./CategoriesPage.jsx";
import { accountFields } from "./components/BankAccountCard.jsx";
import { goBack } from "./components/documentReturn.js";
import { typedFile, uniqueNames } from "./components/downloadOriginals.mjs";
import ProfileAvatar from "./components/ProfileAvatar.jsx";
import { FullDocumentViewer } from "./components/SavedDocumentPreview.jsx";
import { chosenItems, kycSections, kycText, MAX_FILES, nomineeItems } from "./components/shareKyc.mjs";
import useDocuments from "./components/useDocuments.js";
import useDocumentThumbnail from "./components/useDocumentThumbnail.js";
import { familyRelationshipLabel } from "./familyMemberOptions.js";
import "./FamilyMemberProfile.css";
import "./ShareKycPage.css";

/*
 * Share KYC for one family member: choose, review, then the phone's own share sheet. Nothing is selected to begin with.
 * The chosen files are read from the saved originals (which ask for the FamilyKit PIN), are kept only in this page's
 * memory, and are dropped after sharing or on leaving. No link is created and nothing saved is changed.
 */
const dateFormat = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium" });
const formatDate = (value) => { const date = new Date(value); return Number.isFinite(date.getTime()) ? dateFormat.format(date) : ""; };
const NONE = [];

/** Documents the connected account shared about this member, with what it allows. */
async function receivedDocuments(memberId, signal) {
  const { documents, member } = await dependentProfileAction("open", { memberId }, signal);
  return { member, documents: documents.map((item) => ({ ...item, documentId: item.id, sharedSource: { memberId, documentId: item.id } })) };
}
// A connected account can have no current document grant (404).
const receivedOrNone = (memberId, signal) => receivedDocuments(memberId, signal).then(({ documents }) => documents)
  .catch((error) => { if (error.status === 404) return []; throw error; });

async function loadMember(memberId, shared, signal) {
  if (shared) {
    const { member, documents } = await receivedDocuments(memberId, signal);
    return { profile: member, name: member.name, relation: member.relationship, photoUrl: member.photoUrl || null, received: documents };
  }
  if (memberId === SELF_PROFILE_ID) {
    const profile = await getFamilyKitProfile(await getValidAccessToken());
    const contacts = getVerifiedAccountContacts();
    const sources = connectionsEnabled ? await listDependentProfiles(signal).then(({ members }) => members
      .filter((member) => member.isRecipientProfile)).catch(() => []) : [];
    const received = await Promise.all(sources.map((member) => receivedOrNone(member.memberId, signal).catch(() => [])));
    return { profile: { ...profile, mobile: profile.mobile || contacts.mobile, email: contacts.email || profile.email },
      name: profile.yourName || "Me", relation: "Self", received: received.flat() };
  }
  const connection = connectionsEnabled ? (await familyConnection(signal).catch((error) => {
    if (memberId === CONNECTED_PROFILE_ID) throw error;
    return null;
  }))?.connection : null;
  if (memberId === CONNECTED_PROFILE_ID || connection?.linkedMemberId === memberId) {
    if (!connection) throw new Error("This connected profile is unavailable.");
    return { profile: connection, name: connection.name, relation: familyRelationshipLabel(connection),
      photoUrl: connection.photoUrl || null, received: await receivedOrNone(SELF_PROFILE_ID, signal) };
  }
  const member = await getFamilyMember(memberId);
  if (!member) throw new Error("This profile is unavailable.");
  return { profile: member, name: member.name, relation: familyRelationshipLabel(member), received: [] };
}

async function prepareDocument({ item, label }, name) {
  const url = item.sharedSource ? await sharedDocumentActionUrl(item.sharedSource, "share")
    : await (item.scanStatus ? downloadScan : downloadDocument)(item.documentId);
  const response = await fetch(url, { cache: "no-store" }).catch(() => null);
  if (!response?.ok) throw new Error("This document could not be opened.");
  const file = await typedFile(await response.blob(), `${label} - ${name}`, item.fileName, item.mime || item.contentType);
  return { file, url: URL.createObjectURL(file) };
}

async function prepareBankDetails({ items }) {
  // The full account number needs the same PIN as the bank documents.
  if (!currentPinPass() && !(await requestPinPass())) throw new Error("Enter your FamilyKit PIN to share these details.");
  const records = Object.fromEntries(await Promise.all(items.filter((item) => item.scanStatus === "READY")
    .map(async ({ documentId }) => [documentId, await scannerRequest(`/${encodeURIComponent(documentId)}`)])));
  const source = items.find(({ documentId }) => records[documentId]?.canRevealBankAccount);
  const number = source && (await scannerRequest(`/${encodeURIComponent(source.documentId)}/review`, { data: { action: "revealBankAccount" } })).number;
  if (!/^\d{6,24}$/.test(number || "")) throw new Error("The full account number is unavailable. Share the passbook or cheque instead.");
  const fields = accountFields(items, records);
  return { rows: [["Account holder", fields.holders], ["Bank", fields.bankName], ["Account number", number], ["IFSC", fields.ifsc],
    ["Branch", fields.branch], ["Account type", fields.accountType]].filter(([, value]) => value) };
}

function DocumentPreview({ file, url, label }) {
  const tile = useRef(null);
  const [open, setOpen] = useState(false);
  const item = useMemo(() => ({ documentId: url, fileName: file.name, mime: file.type }), [file, url]);
  const preview = useDocumentThumbnail(item, () => url, tile, true);
  return <>
    <button type="button" className="fk-kyc-preview" ref={tile} aria-label={`Open ${label}`} onClick={() => setOpen(true)}>
      {preview?.urls[0] ? <img src={preview.urls[0]} alt="" /> : <FileText size={22} aria-hidden="true" />}
    </button>
    {open && <FullDocumentViewer item={item} title={label} originalUrl={() => url} onClose={() => setOpen(false)} />}
  </>;
}

function KycOption({ item, checked, onToggle }) {
  return <label className="fk-kyc-option" data-unavailable={!item.available || undefined}>
    <input type="checkbox" checked={checked} disabled={!item.available} onChange={() => onToggle(item.id)} />
    <span><strong>{item.label}</strong><small>{item.detail}</small></span>
  </label>;
}

export default function ShareKycPage() {
  const navigate = useNavigate();
  const { state } = useLocation();
  const [params, setParams] = useSearchParams();
  const memberId = params.get("memberId") || SELF_PROFILE_ID;
  const shared = params.get("shared") === "1";
  const reviewing = params.get("step") === "review";
  const hasSession = Boolean(getStoredSessionSubject());
  const [member, setMember] = useState(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [selected, setSelected] = useState(NONE);
  const [nominees, setNominees] = useState(null); // null until asked for
  const [nomineeError, setNomineeError] = useState("");
  const [prepared, setPrepared] = useState({}); // item id -> { status, file, url, rows, error }
  const [shareError, setShareError] = useState("");
  const [notice, setNotice] = useState("");
  const [done, setDone] = useState(null); // { text } after the share sheet was used
  const held = useRef({}); // what `prepared` holds, readable outside rendering
  const alive = useRef(true);
  const ownsDocuments = hasSession && !shared && memberId !== CONNECTED_PROFILE_ID;
  const { documents: saved, error: documentError } = useDocuments(ownsDocuments, true);

  const profilePath = shared ? `/family/shared?${new URLSearchParams({ memberId })}`
    : memberId === SELF_PROFILE_ID ? "/my-family" : `/family/profile?${new URLSearchParams({ memberId })}`;

  useEffect(() => { if (!hasSession) navigate("/login", { replace: true }); }, [hasSession, navigate]);
  useEffect(() => {
    if (!hasSession) return undefined;
    const controller = new AbortController();
    setMember(null);
    setError("");
    loadMember(memberId, shared, controller.signal).then((result) => { if (!controller.signal.aborted) setMember(result); })
      .catch((failure) => { if (!controller.signal.aborted) setError(failure.message || "Unable to open this profile."); });
    return () => controller.abort();
  }, [hasSession, memberId, shared, attempt]);

  const update = useCallback((next) => {
    held.current = next;
    if (alive.current) setPrepared(next);
  }, []);
  const drop = useCallback((keep = []) => {
    const next = {};
    for (const [id, entry] of Object.entries(held.current)) {
      if (keep.includes(id)) next[id] = entry;
      else if (entry.url) URL.revokeObjectURL(entry.url);
    }
    update(next);
  }, [update]);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; drop(); };
  }, [drop]);

  const ready = member && (!ownsDocuments || saved);
  const documents = useMemo(() => {
    if (!ready) return NONE;
    const own = ownsDocuments ? saved.filter((item) => item.memberId === memberId && !item.reviewPending) : [];
    const ids = new Set(own.map(({ documentId }) => documentId));
    // A received document that is the same as a saved one is listed once.
    return [...own, ...member.received.filter(({ duplicateOf }) => !duplicateOf?.some((id) => ids.has(id)))];
  }, [ready, ownsDocuments, saved, member, memberId]);
  const sections = useMemo(() => ready ? kycSections({ profile: member.profile, documents, isBankDocument: kycBankDocument, formatDate }) : NONE,
    [ready, member, documents]);
  const chosen = chosenItems([...sections.flatMap(({ items }) => items), ...(nominees || NONE)], selected);
  const fileItems = chosen.filter(({ kind }) => kind === "document");
  const name = member?.name || "";

  const toggle = (id) => setSelected((current) => current.includes(id) ? current.filter((value) => value !== id) : [...current, id]);

  async function showNominees() {
    setNomineeError("");
    try { setNominees(nomineeItems(await listPolicyNominees(), documents)); }
    catch (failure) { setNomineeError(failure.message); }
  }
  function hideNominees() {
    setSelected((current) => current.filter((id) => !id.startsWith("nominee:")));
    setNominees(null);
  }

  /* Review: read the chosen files and bank details before Share, because the share sheet must open within the tap. */
  const chosenRef = useRef(chosen);
  chosenRef.current = chosen;
  const loading = useRef(false);
  const prepare = useCallback(async () => {
    if (loading.current) return;
    loading.current = true;
    const nextItem = () => chosenRef.current.find(({ id, kind }) => kind !== "text" && !held.current[id]);
    async function one(item) {
      update({ ...held.current, [item.id]: { status: "loading" } });
      const result = await (item.kind === "bank" ? prepareBankDetails(item) : prepareDocument(item, name))
        .then((value) => ({ status: "ready", ...value }), (failure) => ({ status: "error", error: failure.message }));
      if (alive.current && chosenRef.current.some(({ id }) => id === item.id)) update({ ...held.current, [item.id]: result });
      else {
        if (result.url) URL.revokeObjectURL(result.url);
        const { [item.id]: _removed, ...rest } = held.current;
        update(rest);
      }
      return result.status === "ready";
    }
    try {
      // The first one alone, so the PIN is asked for once; the rest together, a few at a time.
      let item = nextItem();
      if (item && !(await one(item))) {
        update({ ...held.current, ...Object.fromEntries(chosenRef.current.filter(({ id, kind }) => kind !== "text" && !held.current[id])
          .map(({ id }) => [id, { status: "error", error: "Not opened yet." }])) });
      }
      const worker = async () => { while (alive.current && (item = nextItem())) await one(item); };
      await Promise.all([worker(), worker(), worker()]);
    } finally { loading.current = false; }
  }, [name, update]);

  const chosenKey = chosen.map(({ id }) => id).join("|");
  useEffect(() => {
    if (!ready) return;
    drop(chosenRef.current.map(({ id }) => id));
    if (reviewing && chosenRef.current.length) void prepare();
  }, [ready, reviewing, chosenKey, prepare, drop]);

  useEffect(() => {
    if (!reviewing) { setDone(null); setShareError(""); setNotice(""); }
    window.scrollTo(0, 0);
  }, [reviewing]);
  // Review with nothing chosen (the page was reloaded, or every item was removed): back to choosing.
  useEffect(() => {
    if (!reviewing || done || chosen.length || !ready) return;
    const next = new URLSearchParams(params);
    next.delete("step");
    setParams(next, { replace: true, state });
  }, [reviewing, done, chosen.length, ready, params, setParams, state]);

  function openReview() {
    const next = new URLSearchParams(params);
    next.set("step", "review");
    setParams(next, { state: { ...state, kycReview: true } });
  }
  function retry() {
    update(Object.fromEntries(Object.entries(held.current).filter(([, entry]) => entry.status !== "error")));
    void prepare();
  }
  const leave = () => {
    if (!reviewing) goBack(navigate, profilePath);
    else if (state?.kycReview) navigate(done && state.fromProfile ? -2 : -1);
    else navigate(profilePath, { replace: true });
  };

  const waiting = chosen.filter(({ id, kind }) => kind !== "text" && prepared[id]?.status !== "ready");
  const failed = waiting.some(({ id }) => prepared[id]?.status === "error");
  const details = waiting.length ? "" : kycText(name, chosen, new Map(chosen.filter(({ kind }) => kind === "bank").map(({ id }) => [id, prepared[id].rows])));
  const tooMany = fileItems.length > MAX_FILES;

  async function share() {
    setShareError("");
    const files = uniqueNames(fileItems.map(({ id }) => prepared[id].file));
    const data = { title: "KYC details", ...(files.length && { files }), ...(details && { text: details }) };
    if (typeof navigator.share !== "function" || (files.length && !navigator.canShare?.(data))) {
      setShareError(files.length ? "This device or browser cannot share these files. Open FamilyKit on your phone to share them."
        : "Sharing is unavailable in this browser. Copy the details instead.");
      return;
    }
    try {
      await navigator.share(data);
      setDone({ text: details, files: files.length > 0 });
      setSelected(NONE);
      setNominees(null);
      drop();
    } catch (failure) {
      if (failure.name !== "AbortError") setShareError("The share options could not be opened. Please try again.");
    }
  }
  async function copyDetails(value) {
    try { await navigator.clipboard.writeText(value); setNotice("Details copied."); }
    catch { setNotice("Unable to copy the details."); }
  }

  if (!hasSession) return null;
  const copyButton = (value) => <button type="button" className="fk-kyc-secondary" onClick={() => copyDetails(value)}>
    <Copy size={16} aria-hidden="true" /> Copy details</button>;
  const hasAadhaar = chosen.some(({ label, kind }) => kind === "document" && label === "Aadhaar Card");

  return <div className="fk-profile-page fk-kyc-page">
    <header className="fk-profile-header fk-glass-header">
      <button type="button" aria-label={reviewing && !done ? "Back to selection" : "Back to profile"} onClick={leave}>
        <ChevronLeft size={24} strokeWidth={2.25} className="fk-back-icon" aria-hidden="true" />
      </button>
      <h1>{reviewing ? done ? "Share KYC" : "Review & Share" : "Share KYC"}</h1>
    </header>
    <main className="fk-profile-main fk-kyc-main">
      {(error || documentError) && !ready ? <div className="fk-kyc-note" role="alert"><p>{error || documentError}</p>
        {error && <button type="button" className="fk-kyc-secondary" onClick={() => setAttempt(attempt + 1)}>Try again</button>}</div>
        : !ready ? <p role="status">Loading KYC details…</p> : <>
        <section className="fk-kyc-member" aria-label="Family member">
          <ProfileAvatar className="fk-kyc-photo" memberId={memberId} name={name} connectedPhotoUrl={member.photoUrl}><UserRound size={26} /></ProfileAvatar>
          <div><h2>{name}</h2><p>{member.relation}</p></div>
        </section>

        {done ? <section className="fk-kyc-card fk-kyc-done">
          <CircleCheck size={40} aria-hidden="true" />
          <h2>Sent to the app you chose</h2>
          <p>Finish sending it there. FamilyKit created no link and kept no extra copy.</p>
          {done.text && done.files && <p>If the written details are missing in that app, copy and paste them.</p>}
          {done.text && copyButton(done.text)}
          <button type="button" className="fk-kyc-primary" onClick={leave}>Back to profile</button>
        </section>

        : !reviewing ? <>
          <p className="fk-kyc-intro">Choose what to share. Nothing is selected for you.</p>
          {sections.map(({ key, title, items }) => <fieldset className="fk-kyc-card" key={key}>
            <legend>{title}</legend>
            {items.map((item) => <KycOption key={item.id} item={item} checked={item.available && selected.includes(item.id)} onToggle={toggle} />)}
          </fieldset>)}
          {ownsDocuments && <section className="fk-kyc-card fk-kyc-nominee" aria-labelledby="fk-kyc-nominee">
            <h2 id="fk-kyc-nominee">Nominee information</h2>
            <p>Not part of KYC. Add it only if a bank or insurer has asked for nominee details.</p>
            {nominees?.map((item) => <KycOption key={item.id} item={item} checked={selected.includes(item.id)} onToggle={toggle} />)}
            {nominees?.length === 0 && <p>No nominees are recorded in {name}’s saved policies.</p>}
            {nomineeError && <p role="alert">{nomineeError}</p>}
            <button type="button" className="fk-kyc-secondary" onClick={nominees ? hideNominees : showNominees}>
              {nominees ? "Remove nominee details" : "Nominee details were asked for"}</button>
          </section>}
          <div className="fk-kyc-bar">
            <span role="status">{chosen.length} selected</span>
            <button type="button" className="fk-kyc-primary" disabled={!chosen.length} onClick={openReview}>Review</button>
          </div>
        </>

        : <>
          <p className="fk-kyc-intro">Only these {chosen.length === 1 ? "details" : `${chosen.length} items`} will be shared. Tap a picture to check it.</p>
          <ul className="fk-kyc-card fk-kyc-review">
            {chosen.map((item) => {
              const entry = prepared[item.id];
              return <li key={item.id}>
                {item.kind === "document" && (entry?.status === "ready" ? <DocumentPreview file={entry.file} url={entry.url} label={item.label} />
                  : <span className="fk-kyc-preview"><FileText size={22} aria-hidden="true" /></span>)}
                <div>
                  <strong>{item.label}</strong>
                  {item.kind === "bank" && entry?.rows ? <dl>{entry.rows.map(([label, value]) => <div key={label}><dt>{label}</dt>
                    <dd>{label === "Account number" ? `•••• ${value.slice(-4)}` : value}</dd></div>)}</dl>
                    : <small>{item.kind === "text" ? item.value : item.detail}</small>}
                  {item.kind !== "text" && (!entry || entry.status === "loading") && <small role="status">Opening…</small>}
                  {entry?.status === "error" && <small role="alert">{entry.error}</small>}
                </div>
                <button type="button" className="fk-kyc-remove" aria-label={`Remove ${item.label}`} onClick={() => toggle(item.id)}>
                  <X size={18} aria-hidden="true" /></button>
              </li>;
            })}
          </ul>
          <button type="button" className="fk-kyc-secondary" onClick={leave}>Add more</button>
          <div className="fk-kyc-note">
            <LockKeyhole size={16} aria-hidden="true" />
            <div>
              {chosen.some(({ kind }) => kind !== "text") && <p>Numbers are hidden here, but the shared {fileItems.length ? "documents" : "details"} show them in full.</p>}
              {hasAadhaar && <p>Share Aadhaar only when it is really needed. If a masked Aadhaar is accepted, share that instead.</p>}
              <p>{memberId === SELF_PROFILE_ID && !shared ? "Share only with someone you trust." : `Share only with ${name}’s permission and with someone you trust.`}</p>
            </div>
          </div>
          {details && fileItems.length > 0 && <div className="fk-kyc-note"><Copy size={16} aria-hidden="true" />
            <div><p>Some apps, such as WhatsApp, may leave out written details when files are attached. You can copy and paste them.</p>{copyButton(details)}</div></div>}
          {shareError && <div className="fk-kyc-note" role="alert"><p>{shareError}</p></div>}
          {shareError && details && !fileItems.length && copyButton(details)}
          {tooMany && <p role="alert">Up to {MAX_FILES} documents can be shared at once. Remove {fileItems.length - MAX_FILES}.</p>}
          <div className="fk-kyc-bar">
            <span role="status">{waiting.length && !failed ? "Preparing…" : `${chosen.length} ${chosen.length === 1 ? "item" : "items"}`}</span>
            {failed ? <button type="button" className="fk-kyc-primary" onClick={retry}>Try again</button>
              : <button type="button" className="fk-kyc-primary" disabled={!chosen.length || waiting.length > 0 || tooMany} onClick={share}>
                <Share2 size={17} aria-hidden="true" /> Share</button>}
          </div>
        </>}
        <p role="status" className="fk-kyc-notice">{notice}</p>
      </>}
    </main>
  </div>;
}
