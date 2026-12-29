import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AlertTriangle, Copy, CreditCard, Eye, EyeOff, KeyRound, LifeBuoy, ShieldCheck, UserCheck } from "lucide-react";
import { familyConnection } from "../api/familyConnectionsApi.js";
import {
  cancelEmergency, declineEmergency, deleteEmergencyGrant, downloadEmergencyBlob, getEmergency, openEmergencyAccess,
  putEmergencyGrant, putEmergencyIdentity, requestEmergency, saveVaultItem,
} from "../api/vaultApi.js";
import { blobContext, decryptBytes, decryptItem, encryptItem, exportVaultKeyBytes } from "./vaultCrypto.js";
import { createIdentity, fingerprintOf, openVaultKey, safetyCode, sealVaultKey } from "./emergencyCrypto.js";
import { lockSession, sessionKey } from "./vaultSession.js";
import { Field, Header, useBusy, useVaultItems } from "./vaultShared.jsx";
import "../MyProfile.css";
import "./CardWalletPage.css";
import { goBack } from "../components/documentReturn.js";

const WAIT_OPTIONS = [1, 3, 7, 14];
const REVEAL_MS = 30 * 1000;
const CLIPBOARD_MS = 30 * 1000;
const when = value => value ? new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value)) : "";
const days = count => `${count} day${count === 1 ? "" : "s"}`;
const digits = value => String(value || "").replace(/\D/g, "");

// --------------------------------------------------------------- owner side

function OwnerSection({ info, name, vault, reload }) {
  const [wait, setWait] = useState(7);
  const [phrase, setPhrase] = useState("");
  const [checked, setChecked] = useState(false);
  const [removing, setRemoving] = useState(false);
  const { busy, error, run } = useBusy();
  const grant = info.asOwner;

  if (!info.connected) {
    return <section className="fk-wallet-card">
      <h2><UserCheck size={18} aria-hidden="true" /> Your trusted contact</h2>
      <p>Connect a family member in FamilyKit first. Your trusted contact must be the person you are connected with.</p>
    </section>;
  }

  if (grant && grant.status !== "stale") {
    return <section className="fk-wallet-card">
      <h2><UserCheck size={18} aria-hidden="true" /> Your trusted contact</h2>
      {grant.status === "requested" && <div className="fk-emergency-alert" role="alert">
        <AlertTriangle size={18} aria-hidden="true" />
        <p><strong>{name} asked for emergency access on {when(grant.requestedAt)}.</strong> They will be able to open your vault on {when(grant.releaseAt)} unless you decline.</p>
      </div>}
      {grant.status === "released" && <div className="fk-emergency-alert" role="alert">
        <AlertTriangle size={18} aria-hidden="true" />
        <p><strong>{name} can open your vault now</strong> (since {when(grant.releaseAt)}). Remove them below to stop access.</p>
      </div>}
      <dl className="fk-wallet-rows">
        <div><dt>Contact</dt><dd>{name}</dd></div>
        <div><dt>Waiting period</dt><dd>{days(grant.waitDays)}</dd></div>
        <div><dt>Safety code</dt><dd>{safetyCode(grant.contactFingerprint)}</dd></div>
      </dl>
      <p className="fk-wallet-note">If {name} asks for access, you get a notification and have {days(grant.waitDays)} to decline. After that they can view (not change) your cards and passwords.</p>
      {error && <p role="alert" className="fk-wallet-error">{error}</p>}
      <div className="fk-wallet-actions">
        {grant.status === "requested" && <button type="button" className="fk-wallet-primary" disabled={busy}
          onClick={() => run(async () => { await declineEmergency(); await reload(); })}>Decline request</button>}
        {removing ? <button type="button" className="fk-wallet-danger" disabled={busy}
          onClick={() => run(async () => { await deleteEmergencyGrant(); setRemoving(false); await reload(); })}>Confirm remove</button>
          : <button type="button" className="fk-wallet-secondary fk-wallet-link-danger" onClick={() => setRemoving(true)}>Remove trusted contact</button>}
      </div>
    </section>;
  }

  if (!info.peerIdentity) {
    return <section className="fk-wallet-card">
      <h2><UserCheck size={18} aria-hidden="true" /> Your trusted contact</h2>
      {grant?.status === "stale" && <p className="fk-wallet-error">{name}’s secure key changed, so your old setup no longer works.</p>}
      <p>To make {name} your trusted contact, ask them to open <strong>Emergency access</strong> in FamilyKit once, with their own vault unlocked. That creates a secure key on their phone. Then come back here.</p>
      <button type="button" className="fk-wallet-secondary" onClick={() => run(reload)} disabled={busy}>Check again</button>
    </section>;
  }

  const code = safetyCode(info.peerIdentity.fingerprint);
  return <form className="fk-wallet-card" onSubmit={event => {
    event.preventDefault();
    run(async () => {
      const raw = await exportVaultKeyBytes(vault.header, phrase);
      try {
        const envelope = await sealVaultKey(raw, info.peerIdentity.publicKey, info.peerIdentity.fingerprint);
        await putEmergencyGrant({ waitDays: wait, contactFingerprint: info.peerIdentity.fingerprint, envelope });
      } finally {
        raw.fill(0);
      }
      setPhrase("");
      await reload();
    });
  }}>
    <h2><UserCheck size={18} aria-hidden="true" /> Add {name} as your trusted contact</h2>
    {grant?.status === "stale" && <p className="fk-wallet-error">{name}’s secure key changed. Check the new safety code and add them again.</p>}
    <p>In an emergency, {name} can ask to open your vault. You get a notification and can decline during the waiting period. After it ends, they can view your cards and passwords but not change them.</p>
    <div className="fk-emergency-code"><span>Safety code</span><strong>{code}</strong></div>
    <label className="fk-wallet-check"><input type="checkbox" checked={checked} onChange={event => setChecked(event.target.checked)} />
      {name} sees the same code on their Emergency access page.</label>
    <Field label="Waiting period" hint="Longer is safer against misuse; shorter is faster in a real emergency.">
      <select value={wait} onChange={event => setWait(Number(event.target.value))}>
        {WAIT_OPTIONS.map(option => <option key={option} value={option}>{days(option)}</option>)}</select>
    </Field>
    <Field label="Your vault passphrase" hint="Needed to seal a copy of your vault key that only their phone can open.">
      <input type="password" autoComplete="current-password" value={phrase} onChange={event => setPhrase(event.target.value)} required />
    </Field>
    {error && <p role="alert" className="fk-wallet-error">{error}</p>}
    <button className="fk-wallet-primary" disabled={busy || !checked}>{busy ? "Sealing…" : "Add trusted contact"}</button>
  </form>;
}

// ------------------------------------------------------------- contact side

function ContactSection({ info, name, onOpen, reload }) {
  const [confirming, setConfirming] = useState(false);
  const { busy, error, run } = useBusy();
  const access = info.asContact;
  const myCode = info.myIdentity && safetyCode(info.myIdentity.fingerprint);
  if (!info.connected) return null;

  return <section className="fk-wallet-card">
    <h2><LifeBuoy size={18} aria-hidden="true" /> {access ? `${name}’s vault` : "If someone trusts you"}</h2>
    {myCode && <div className="fk-emergency-code"><span>Your safety code</span><strong>{myCode}</strong></div>}
    {!access && <p>{name} has not made you their trusted contact. If they do, they will check that they see the safety code above.</p>}
    {access?.status === "stale" && <p className="fk-wallet-error">Your secure key changed (for example, after resetting your vault). Ask {name} to add you again.</p>}
    {access?.status === "pending" && <>
      <p>{name} made you their trusted contact. In an emergency you can ask to open their vault. They will be notified and have {days(access.waitDays)} to decline.</p>
      {confirming ? <div className="fk-emergency-alert" role="alert">
        <AlertTriangle size={18} aria-hidden="true" />
        <p>Only ask in a real emergency. {name} will be told right away.</p>
      </div> : null}
      <div className="fk-wallet-actions">
        {confirming && <button type="button" className="fk-wallet-secondary" onClick={() => setConfirming(false)}>Cancel</button>}
        <button type="button" className={confirming ? "fk-wallet-danger" : "fk-wallet-primary"} disabled={busy}
          onClick={() => confirming ? run(async () => { await requestEmergency(); setConfirming(false); await reload(); }) : setConfirming(true)}>
          {confirming ? "Yes, request access" : "Request emergency access"}</button>
      </div>
    </>}
    {access?.status === "requested" && <>
      <p>You asked for access on {when(access.requestedAt)}. If {name} doesn’t decline, you can open their vault on <strong>{when(access.releaseAt)}</strong>.</p>
      <button type="button" className="fk-wallet-secondary" disabled={busy} onClick={() => run(async () => { await cancelEmergency(); await reload(); })}>Cancel my request</button>
    </>}
    {access?.status === "released" && <>
      <p>The waiting period has ended. You can view {name}’s cards and passwords. You cannot change them.</p>
      <button type="button" className="fk-wallet-primary" onClick={onOpen}>Open {name}’s vault</button>
    </>}
    {error && <p role="alert" className="fk-wallet-error">{error}</p>}
  </section>;
}

// -------------------------------------------------------- read-only viewer

function SecretRow({ label, value, revealed, onCopy, copied }) {
  return <div><dt>{label}</dt><dd>{revealed ? value || "—" : "••••••"}</dd>
    {value && <button type="button" aria-label={`Copy ${label}`} onClick={() => onCopy(label, value)}>
      <Copy size={15} aria-hidden="true" /> {copied === label ? "Copied" : "Copy"}</button>}</div>;
}

function EmergencyItem({ entry, ownerKey }) {
  const { value } = entry;
  const [revealed, setRevealed] = useState(false);
  const [photos, setPhotos] = useState({});
  const [copied, setCopied] = useState("");
  const timer = useRef();
  const { busy, error, run } = useBusy();
  useEffect(() => () => { clearTimeout(timer.current); }, []);
  useEffect(() => () => Object.values(photos).forEach(URL.revokeObjectURL), [photos]);

  function reveal() {
    if (revealed) { setRevealed(false); setPhotos({}); return; }
    run(async () => {
      const next = {};
      for (const side of entry.blobs || []) {
        const bytes = await decryptBytes(ownerKey, await downloadEmergencyBlob(entry.itemId, side), blobContext(entry.itemId, side));
        next[side] = URL.createObjectURL(new Blob([bytes], { type: "image/jpeg" }));
      }
      setPhotos(next);
      setRevealed(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => { setRevealed(false); setPhotos({}); }, REVEAL_MS);
    });
  }
  async function copy(label, text) {
    if (!navigator.clipboard) return;
    await navigator.clipboard.writeText(text);
    setCopied(label);
    setTimeout(() => { setCopied(""); navigator.clipboard.writeText("").catch(() => {}); }, CLIPBOARD_MS);
  }

  const card = value.kind !== "password";
  return <section className="fk-wallet-card">
    <div className="fk-pass-heading">
      <span className="fk-wallet-row-icon">{card ? <CreditCard size={22} aria-hidden="true" /> : <KeyRound size={22} aria-hidden="true" />}</span>
      <div><strong>{card ? value.bank : value.title}</strong>
        <small>{card ? [value.cardType, value.network, `•••• ${digits(value.number).slice(-4)}`].filter(Boolean).join(" · ") : [value.group, value.website].filter(Boolean).join(" · ")}</small></div>
    </div>
    <dl className="fk-wallet-rows">
      {card ? <>
        <SecretRow label="Card number" value={digits(value.number)} revealed={revealed} onCopy={copy} copied={copied} />
        <SecretRow label="Expiry" value={value.expiry} revealed={revealed} onCopy={copy} copied={copied} />
        <SecretRow label="CVV" value={value.cvv} revealed={revealed} onCopy={copy} copied={copied} />
        {value.pin && <SecretRow label="Card PIN" value={value.pin} revealed={revealed} onCopy={copy} copied={copied} />}
      </> : <>
        {value.username && <div><dt>Username</dt><dd>{value.username}</dd>
          <button type="button" aria-label="Copy username" onClick={() => copy("Username", value.username)}><Copy size={15} aria-hidden="true" /> {copied === "Username" ? "Copied" : "Copy"}</button></div>}
        <SecretRow label="Password" value={value.password} revealed={revealed} onCopy={copy} copied={copied} />
      </>}
    </dl>
    {revealed && value.notes && <p className="fk-wallet-notes">{value.notes}</p>}
    {revealed && Object.keys(photos).length > 0 && <div className="fk-wallet-images">
      {Object.entries(photos).map(([side, url]) => <img key={side} src={url} alt={`${side === "front" ? "Front" : "Back"} of ${value.bank} card`} />)}</div>}
    {error && <p role="alert" className="fk-wallet-error">{error}</p>}
    <button type="button" className="fk-wallet-secondary" onClick={reveal} disabled={busy}>
      {revealed ? <><EyeOff size={16} aria-hidden="true" /> Hide</> : <><Eye size={16} aria-hidden="true" /> {busy ? "Decrypting…" : "Show details"}</>}</button>
  </section>;
}

function EmergencyViewer({ identity, name }) {
  const [state, setState] = useState(null);
  const { error, run } = useBusy();
  useEffect(() => {
    run(async () => {
      const access = await openEmergencyAccess();
      const ownerKey = await openVaultKey(access.envelope, identity.privateKey, access.contactFingerprint);
      const entries = [];
      for (const item of access.items) {
        try {
          const value = await decryptItem(ownerKey, item.itemId, item.ciphertext);
          if (["card", "password", undefined].includes(value.kind)) entries.push({ ...item, value });
        } catch { /* skip unreadable items */ }
      }
      entries.sort((a, b) => String(a.value.bank || a.value.title).localeCompare(String(b.value.bank || b.value.title)));
      setState({ ownerKey, entries });
    });
  }, [identity, run]);

  if (error) return <p role="alert" className="fk-wallet-error">{error}</p>;
  if (!state) return <p role="status">Opening {name}’s vault…</p>;
  return <>
    <p className="fk-wallet-note"><ShieldCheck size={14} aria-hidden="true" /> Read-only emergency access. Details hide after 30 seconds; the clipboard clears after 30 seconds.</p>
    {state.entries.length === 0 ? <p className="fk-wallet-note">{name}’s vault is empty.</p>
      : state.entries.map(entry => <EmergencyItem key={entry.itemId} entry={entry} ownerKey={state.ownerKey} />)}
  </>;
}

// ---------------------------------------------------------------------- page

export default function EmergencyAccessPage() {
  const navigate = useNavigate();
  const { vault, unlocked, entries, setEntries, gate } = useVaultItems("emergency-identity");
  const [info, setInfo] = useState(null);
  const [name, setName] = useState("Your family member");
  const [viewing, setViewing] = useState(false);
  const { error, run } = useBusy();
  const preparing = useRef(false);

  const reload = useCallback(async () => setInfo(await getEmergency()), []);

  useEffect(() => {
    familyConnection().then(data => { if (data?.connection?.name) setName(data.connection.name); }).catch(() => {});
  }, []);
  useEffect(() => { if (unlocked && vault) run(reload); }, [unlocked, vault, reload, run]);

  const identity = entries?.find(entry => !entry.damaged)?.value;

  // Make sure this device's vault holds an emergency key and the server knows its public half.
  useEffect(() => {
    if (!info || !entries || preparing.current) return;
    if (identity && info.myIdentity?.publicKey === identity.publicKey) return;
    preparing.current = true;
    run(async () => {
      let current = identity;
      if (!current) {
        const key = sessionKey();
        if (!key) throw new Error("Your vault locked. Unlock it and try again.");
        current = { kind: "emergency-identity", ...(await createIdentity()) };
        const itemId = crypto.randomUUID();
        const saved = await saveVaultItem(itemId, { ciphertext: await encryptItem(key, itemId, current), blobs: [] });
        setEntries(list => [...(list || []), { itemId, value: current, blobs: [], revision: saved.revision }]);
      }
      const { fingerprint } = await putEmergencyIdentity(current.publicKey);
      if (fingerprint !== await fingerprintOf(current.publicKey)) throw new Error("Your secure key could not be saved. Try again.");
      await reload();
    }).finally(() => { preparing.current = false; });
  }, [info, entries, identity, reload, run, setEntries]);

  let body;
  if (gate) body = gate;
  else if (viewing && identity) body = <EmergencyViewer identity={identity} name={name} />;
  else if (!info) body = error ? <p role="alert" className="fk-wallet-error">{error}</p> : <p role="status">Loading emergency access…</p>;
  else body = <>
    <OwnerSection info={info} name={name} vault={vault} reload={reload} />
    <ContactSection info={info} name={name} reload={reload} onOpen={() => setViewing(true)} />
    {error && <p role="alert" className="fk-wallet-error">{error}</p>}
    <p className="fk-wallet-note"><ShieldCheck size={14} aria-hidden="true" /> FamilyKit cannot open your vault, even in an emergency. Your key is sealed so that only your trusted contact’s phone can open it, and only after the waiting period.</p>
  </>;

  return <div className="fk-my-profile-page fk-push fk-wallet">
    <Header title={viewing ? `${name}’s vault` : "Emergency access"}
      subtitle={viewing ? "Read-only" : "Choose who can open your vault if something happens to you"}
      onBack={() => viewing ? setViewing(false) : goBack(navigate)} onLock={unlocked ? () => lockSession() : undefined} />
    <main className="fk-my-profile-main">{body}</main>
  </div>;
}
