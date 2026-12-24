import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronLeft, Copy, CreditCard, Eye, EyeOff, KeyRound, Lock, Pencil, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { getStoredSessionSubject } from "../auth/sessionManager.js";
import {
  createVaultHeader, deleteVaultItem, downloadVaultBlob, getVaultHeader, listVaultItems,
  replaceVaultHeader, resetVault, saveVaultItem, uploadVaultBlob,
} from "../api/vaultApi.js";
import {
  blobContext, changePassphrase, createVault, decryptBytes, decryptItem, encryptBytes, encryptItem,
  unlockWithPassphrase, unlockWithRecoveryKey,
} from "./vaultCrypto.js";
import {
  lockSession, markAuthenticated, onSessionChange, prepareCardImage, recentlyAuthenticated, sessionKey, unlockSession,
} from "./vaultSession.js";
import "../MyProfile.css";
import "./CardWalletPage.css";

const REVEAL_MS = 30 * 1000;
const CLIPBOARD_MS = 45 * 1000;
const SIDES = [["front", "Front of card"], ["back", "Back of card"]];
const digits = value => String(value || "").replace(/\D/g, "");
const last4 = card => digits(card.number).slice(-4);
const grouped = number => digits(number).replace(/(\d{4})(?=\d)/g, "$1 ");
const masked = card => `•••• ${last4(card) || "····"}`;
const emptyCard = { bank: "", cardType: "Credit", network: "", holder: "", number: "", expiry: "", cvv: "", pin: "", notes: "" };

function Header({ title, subtitle, onBack, onLock }) {
  return <header className="fk-push-header fk-wallet-header">
    <button type="button" aria-label="Back" onClick={onBack}><ChevronLeft size={22} /></button>
    <div><h1>{title}</h1>{subtitle && <p>{subtitle}</p>}</div>
    {onLock && <button type="button" className="fk-wallet-lock" aria-label="Lock vault" onClick={onLock}><Lock size={18} /></button>}
  </header>;
}

function Field({ label, children, hint }) {
  return <label className="fk-wallet-field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>;
}

function useBusy() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = useCallback(async task => {
    setBusy(true); setError("");
    try { return await task(); } catch (failure) { setError(failure.message || "Something went wrong."); return undefined; } finally { setBusy(false); }
  }, []);
  return { busy, error, setError, run };
}

// ------------------------------------------------------------------ setup

function SetupVault({ onCreated }) {
  const [phrase, setPhrase] = useState("");
  const [confirm, setConfirm] = useState("");
  const [recovery, setRecovery] = useState(null);
  const [saved, setSaved] = useState(false);
  const { busy, error, setError, run } = useBusy();

  if (recovery) {
    return <section className="fk-wallet-card">
      <h2><KeyRound size={18} aria-hidden="true" /> Save your recovery key</h2>
      <p>This is the only way back into your vault if you forget your passphrase. FamilyKit cannot recover it for you. Write it down or save it in a safe place. It is shown only once.</p>
      <code className="fk-wallet-recovery">{recovery.recoveryKey}</code>
      <button type="button" className="fk-wallet-secondary" onClick={() => navigator.clipboard?.writeText(recovery.recoveryKey)}>
        <Copy size={16} aria-hidden="true" /> Copy recovery key</button>
      <label className="fk-wallet-check"><input type="checkbox" checked={saved} onChange={event => setSaved(event.target.checked)} />
        I have saved my recovery key somewhere safe.</label>
      <button type="button" className="fk-wallet-primary" disabled={!saved} onClick={() => onCreated(recovery)}>Open Card Wallet</button>
    </section>;
  }

  return <form className="fk-wallet-card" onSubmit={event => {
    event.preventDefault();
    if (phrase !== confirm) return setError("The passphrases do not match.");
    run(async () => {
      const vault = await createVault(phrase);
      const saved = await createVaultHeader(vault.header);
      setRecovery({ ...vault, revision: saved.revision });
    });
  }}>
    <h2><ShieldCheck size={18} aria-hidden="true" /> Create your secure vault</h2>
    <p>Cards are encrypted on this device with a vault passphrase that only you know. FamilyKit, its servers and your family cannot read them. Use a passphrase different from your login PIN.</p>
    <Field label="Vault passphrase" hint="At least 8 characters. A short sentence is easy to remember and hard to guess.">
      <input type="password" autoComplete="new-password" value={phrase} onChange={event => setPhrase(event.target.value)} required minLength={8} />
    </Field>
    <Field label="Confirm passphrase">
      <input type="password" autoComplete="new-password" value={confirm} onChange={event => setConfirm(event.target.value)} required minLength={8} />
    </Field>
    {error && <p role="alert" className="fk-wallet-error">{error}</p>}
    <button className="fk-wallet-primary" disabled={busy}>{busy ? "Creating…" : "Create vault"}</button>
  </form>;
}

// ----------------------------------------------------------------- unlock

function UnlockVault({ vault, onUnlocked, onReset }) {
  const [mode, setMode] = useState("passphrase");
  const [phrase, setPhrase] = useState("");
  const [recoveryKey, setRecoveryKey] = useState("");
  const [newPhrase, setNewPhrase] = useState("");
  const [confirmReset, setConfirmReset] = useState("");
  const { busy, error, setError, run } = useBusy();

  if (mode === "reset") {
    return <form className="fk-wallet-card" onSubmit={event => {
      event.preventDefault();
      run(async () => { await resetVault(); onReset(); });
    }}>
      <h2><Trash2 size={18} aria-hidden="true" /> Reset vault</h2>
      <p>Without your passphrase or recovery key, the only option is to delete the vault and everything in it. This cannot be undone.</p>
      <Field label='Type DELETE to confirm'><input value={confirmReset} onChange={event => setConfirmReset(event.target.value)} /></Field>
      {error && <p role="alert" className="fk-wallet-error">{error}</p>}
      <button className="fk-wallet-danger" disabled={busy || confirmReset !== "DELETE"}>{busy ? "Deleting…" : "Delete vault and all cards"}</button>
      <button type="button" className="fk-wallet-link" onClick={() => setMode("passphrase")}>Back</button>
    </form>;
  }

  if (mode === "recovery") {
    return <form className="fk-wallet-card" onSubmit={event => {
      event.preventDefault();
      run(async () => {
        const next = await changePassphrase(vault.header, { recoveryKey }, newPhrase);
        const saved = await replaceVaultHeader(next.header, vault.revision);
        onUnlocked(next.key, { header: next.header, revision: saved.revision });
      });
    }}>
      <h2><KeyRound size={18} aria-hidden="true" /> Use your recovery key</h2>
      <Field label="Recovery key"><input autoComplete="off" spellCheck={false} value={recoveryKey}
        onChange={event => setRecoveryKey(event.target.value)} placeholder="XXXX-XXXX-…" required /></Field>
      <Field label="New vault passphrase" hint="At least 8 characters.">
        <input type="password" autoComplete="new-password" value={newPhrase} onChange={event => setNewPhrase(event.target.value)} required minLength={8} />
      </Field>
      {error && <p role="alert" className="fk-wallet-error">{error}</p>}
      <button className="fk-wallet-primary" disabled={busy}>{busy ? "Checking…" : "Set new passphrase"}</button>
      <button type="button" className="fk-wallet-link" onClick={() => { setError(""); setMode("passphrase"); }}>Back</button>
    </form>;
  }

  return <form className="fk-wallet-card" onSubmit={event => {
    event.preventDefault();
    run(async () => onUnlocked(await unlockWithPassphrase(vault.header, phrase)));
  }}>
    <h2><Lock size={18} aria-hidden="true" /> Unlock your vault</h2>
    <p>Enter your vault passphrase. It is checked on this device and never sent to FamilyKit.</p>
    <Field label="Vault passphrase"><input type="password" autoComplete="current-password" autoFocus value={phrase}
      onChange={event => setPhrase(event.target.value)} required /></Field>
    {error && <p role="alert" className="fk-wallet-error">{error}</p>}
    <button className="fk-wallet-primary" disabled={busy}>{busy ? "Unlocking…" : "Unlock"}</button>
    <button type="button" className="fk-wallet-link" onClick={() => { setError(""); setMode("recovery"); }}>Forgot passphrase? Use recovery key</button>
    <button type="button" className="fk-wallet-link fk-wallet-link-danger" onClick={() => setMode("reset")}>Lost both? Reset vault</button>
  </form>;
}

// ------------------------------------------------------------- card editor

function CardEditor({ entry, onSaved, onCancel }) {
  const [card, setCard] = useState(entry?.card || emptyCard);
  const [images, setImages] = useState({});
  const [removed, setRemoved] = useState([]);
  const { busy, error, setError, run } = useBusy();
  const set = name => event => setCard(current => ({ ...current, [name]: event.target.value }));

  async function pick(side, file) {
    if (!file) return;
    try { setImages(current => ({ ...current, [side]: file })); setRemoved(current => current.filter(item => item !== side)); }
    catch (failure) { setError(failure.message); }
  }

  return <form className="fk-wallet-card fk-wallet-editor" onSubmit={event => {
    event.preventDefault();
    const number = digits(card.number);
    if (number && !/^\d{12,19}$/.test(number)) return setError("Enter the full card number (12 to 19 digits).");
    if (card.expiry && !/^(0[1-9]|1[0-2])\/\d{2}$/.test(card.expiry)) return setError("Enter the expiry as MM/YY.");
    if (card.cvv && !/^\d{3,4}$/.test(card.cvv)) return setError("The CVV has 3 or 4 digits.");
    if (card.pin && !/^\d{4,6}$/.test(card.pin)) return setError("The card PIN has 4 to 6 digits.");
    run(async () => {
      const key = sessionKey();
      if (!key) throw new Error("Your vault locked. Unlock it and try again.");
      const itemId = entry?.itemId || crypto.randomUUID();
      const blobs = new Set((entry?.blobs || []).filter(side => !removed.includes(side)));
      for (const [side, file] of Object.entries(images)) {
        await uploadVaultBlob(itemId, side, await encryptBytes(key, await prepareCardImage(file), blobContext(itemId, side)));
        blobs.add(side);
      }
      const value = { kind: "card", ...card, number };
      const ciphertext = await encryptItem(key, itemId, value);
      const saved = await saveVaultItem(itemId, { ciphertext, blobs: [...blobs], expectedRevision: entry?.revision });
      onSaved({ itemId, card: value, blobs: [...blobs], revision: saved.revision });
    });
  }}>
    <h2>{entry ? "Edit card" : "Add a card"}</h2>
    <div className="fk-wallet-grid">
      <Field label="Bank or issuer"><input value={card.bank} onChange={set("bank")} placeholder="e.g. HDFC Bank" required /></Field>
      <Field label="Card type"><select value={card.cardType} onChange={set("cardType")}>
        <option>Credit</option><option>Debit</option><option>Prepaid</option><option>Forex</option></select></Field>
      <Field label="Network"><select value={card.network} onChange={set("network")}>
        <option value="">Choose</option><option>Visa</option><option>Mastercard</option><option>RuPay</option>
        <option>American Express</option><option>Diners Club</option><option>Other</option></select></Field>
      <Field label="Name on card"><input value={card.holder} onChange={set("holder")} autoComplete="off" /></Field>
      <Field label="Card number"><input inputMode="numeric" autoComplete="off" value={grouped(card.number)}
        onChange={event => setCard(current => ({ ...current, number: digits(event.target.value).slice(0, 19) }))} /></Field>
      <Field label="Expiry (MM/YY)"><input inputMode="numeric" autoComplete="off" placeholder="MM/YY" value={card.expiry}
        onChange={event => { const d = digits(event.target.value).slice(0, 4); setCard(current => ({ ...current, expiry: d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d })); }} /></Field>
      <Field label="CVV"><input type="password" inputMode="numeric" autoComplete="off" maxLength={4} value={card.cvv}
        onChange={event => setCard(current => ({ ...current, cvv: digits(event.target.value).slice(0, 4) }))} /></Field>
      <Field label="Card PIN (optional)"><input type="password" inputMode="numeric" autoComplete="off" maxLength={6} value={card.pin}
        onChange={event => setCard(current => ({ ...current, pin: digits(event.target.value).slice(0, 6) }))} /></Field>
    </div>
    <Field label="Notes (optional)"><textarea rows={2} value={card.notes} onChange={set("notes")} maxLength={500} /></Field>
    <div className="fk-wallet-photos">
      {SIDES.map(([side, label]) => {
        const has = images[side] || ((entry?.blobs || []).includes(side) && !removed.includes(side));
        return <div key={side} className="fk-wallet-photo-pick">
          <span>{label}</span>
          <label className="fk-wallet-secondary">{has ? "Replace photo" : "Add photo"}
            <input type="file" accept="image/*" capture="environment" hidden onChange={event => pick(side, event.target.files?.[0])} /></label>
          {has && <button type="button" className="fk-wallet-link fk-wallet-link-danger" onClick={() => {
            setImages(current => { const next = { ...current }; delete next[side]; return next; });
            setRemoved(current => [...new Set([...current, side])]);
          }}>Remove</button>}
          {images[side] && <small>{images[side].name}</small>}
        </div>;
      })}
    </div>
    <p className="fk-wallet-note"><ShieldCheck size={14} aria-hidden="true" /> Everything on this card, including photos, is encrypted on this device before it is saved.</p>
    {error && <p role="alert" className="fk-wallet-error">{error}</p>}
    <div className="fk-wallet-actions">
      <button type="button" className="fk-wallet-secondary" onClick={onCancel} disabled={busy}>Cancel</button>
      <button className="fk-wallet-primary" disabled={busy}>{busy ? "Encrypting…" : "Save card"}</button>
    </div>
  </form>;
}

// -------------------------------------------------------------- card view

function CardDetail({ entry, vault, onEdit, onDeleted }) {
  const { card } = entry;
  const [revealed, setRevealed] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [phrase, setPhrase] = useState("");
  const [photos, setPhotos] = useState({});
  const [copied, setCopied] = useState("");
  const [deleting, setDeleting] = useState(false);
  const { busy, error, setError, run } = useBusy();
  const timer = useRef();

  useEffect(() => () => Object.values(photos).forEach(URL.revokeObjectURL), [photos]);
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => onSessionChange(open => { if (!open) setRevealed(false); }), []);

  async function reveal() {
    const key = sessionKey();
    if (!key) return;
    setRevealed(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => { setRevealed(false); setPhotos(current => { Object.values(current).forEach(URL.revokeObjectURL); return {}; }); }, REVEAL_MS);
    const next = {};
    for (const side of entry.blobs) {
      const bytes = await decryptBytes(key, await downloadVaultBlob(entry.itemId, side), blobContext(entry.itemId, side));
      next[side] = URL.createObjectURL(new Blob([bytes], { type: "image/jpeg" }));
    }
    setPhotos(next);
  }

  function requestReveal() {
    if (revealed) { setRevealed(false); return; }
    if (recentlyAuthenticated()) run(reveal);
    else setConfirming(true);
  }

  async function copy(label, value) {
    if (!value || !navigator.clipboard) return;
    await navigator.clipboard.writeText(value);
    setCopied(label);
    setTimeout(() => { setCopied(""); navigator.clipboard.writeText("").catch(() => {}); }, CLIPBOARD_MS);
  }

  const rows = [
    ["Card number", revealed ? grouped(card.number) : masked(card), card.number],
    ["Expiry", revealed ? card.expiry : "••/••", card.expiry],
    ["CVV", revealed ? card.cvv : "•••", card.cvv],
    ...(card.pin ? [["Card PIN", revealed ? card.pin : "••••", card.pin]] : []),
  ];

  return <section className="fk-wallet-card">
    <div className="fk-wallet-visual" data-network={card.network}>
      <span>{card.bank}</span><strong>{revealed ? grouped(card.number) : masked(card)}</strong>
      <small>{card.holder || " "}</small><em>{[card.cardType, card.network].filter(Boolean).join(" · ")}</em>
    </div>

    {confirming ? <form className="fk-wallet-confirm" onSubmit={event => {
      event.preventDefault();
      run(async () => { await unlockWithPassphrase(vault.header, phrase); markAuthenticated(); setConfirming(false); setPhrase(""); await reveal(); });
    }}>
      <Field label="Confirm your vault passphrase to show card details">
        <input type="password" autoFocus autoComplete="current-password" value={phrase} onChange={event => setPhrase(event.target.value)} />
      </Field>
      <div className="fk-wallet-actions">
        <button type="button" className="fk-wallet-secondary" onClick={() => setConfirming(false)}>Cancel</button>
        <button className="fk-wallet-primary" disabled={busy}>{busy ? "Checking…" : "Show details"}</button>
      </div>
    </form> : <button type="button" className="fk-wallet-primary" onClick={requestReveal} disabled={busy}>
      {revealed ? <><EyeOff size={16} aria-hidden="true" /> Hide details</> : <><Eye size={16} aria-hidden="true" /> Show details</>}
    </button>}
    {revealed && <p className="fk-wallet-note" role="status">Details hide automatically in 30 seconds. Avoid screenshots.</p>}

    <dl className="fk-wallet-rows">
      {rows.map(([label, shown, value]) => <div key={label}>
        <dt>{label}</dt><dd>{shown || "—"}</dd>
        {value && <button type="button" aria-label={`Copy ${label}`} onClick={() => copy(label, value)}>
          <Copy size={15} aria-hidden="true" /> {copied === label ? "Copied" : "Copy"}</button>}
      </div>)}
    </dl>
    {copied && <p className="fk-wallet-note" role="status">Copied. The clipboard clears in 45 seconds.</p>}
    {card.notes && <p className="fk-wallet-notes">{card.notes}</p>}

    {revealed && entry.blobs.length > 0 && <div className="fk-wallet-images">
      {entry.blobs.map(side => photos[side]
        ? <img key={side} src={photos[side]} alt={`${side === "front" ? "Front" : "Back"} of ${card.bank} card`} />
        : <p key={side} role="status">Decrypting photo…</p>)}
    </div>}
    {!revealed && entry.blobs.length > 0 && <p className="fk-wallet-note">{entry.blobs.length === 2 ? "Front and back photos" : "1 photo"} saved. Show details to view.</p>}

    {error && <p role="alert" className="fk-wallet-error">{error}</p>}
    <div className="fk-wallet-actions">
      <button type="button" className="fk-wallet-secondary" onClick={onEdit}><Pencil size={15} aria-hidden="true" /> Edit</button>
      {deleting ? <button type="button" className="fk-wallet-danger" disabled={busy}
        onClick={() => run(async () => { await deleteVaultItem(entry.itemId); onDeleted(entry.itemId); })}>Confirm delete</button>
        : <button type="button" className="fk-wallet-secondary fk-wallet-link-danger" onClick={() => setDeleting(true)}><Trash2 size={15} aria-hidden="true" /> Delete</button>}
    </div>
  </section>;
}

// ------------------------------------------------------------------- page

export default function CardWalletPage() {
  const navigate = useNavigate();
  const [vault, setVault] = useState(undefined);
  const [unlocked, setUnlocked] = useState(Boolean(sessionKey()));
  const [entries, setEntries] = useState(null);
  const [view, setView] = useState({ name: "list" });
  const { error, setError, run } = useBusy();

  useEffect(() => {
    if (!getStoredSessionSubject()) { navigate("/login", { replace: true }); return; }
    getVaultHeader().then(setVault).catch(failure => setError(failure.message));
  }, [navigate, setError]);
  useEffect(() => onSessionChange(open => { setUnlocked(open); if (!open) { setEntries(null); setView({ name: "list" }); } }), []);

  useEffect(() => {
    if (!unlocked || !vault || entries) return;
    run(async () => {
      const key = sessionKey();
      const items = await listVaultItems();
      const opened = [];
      for (const item of items) {
        try { opened.push({ ...item, card: await decryptItem(key, item.itemId, item.ciphertext) }); }
        catch { opened.push({ ...item, card: { ...emptyCard, bank: "Unreadable card" }, damaged: true }); }
      }
      setEntries(opened.sort((a, b) => a.card.bank.localeCompare(b.card.bank)));
    });
  }, [unlocked, vault, entries, run]);

  const back = () => view.name === "list" ? navigate(-1) : setView({ name: "list" });
  const lock = unlocked ? () => lockSession() : undefined;
  const current = view.itemId && entries?.find(entry => entry.itemId === view.itemId);

  let body;
  if (error && vault === undefined) body = <p role="alert" className="fk-wallet-error">{error}</p>;
  else if (vault === undefined) body = <p role="status">Loading your vault…</p>;
  else if (vault === null) body = <SetupVault onCreated={({ header, key, revision }) => {
    setVault({ header, revision }); unlockSession(key); setEntries([]);
  }} />;
  else if (!unlocked) body = <UnlockVault vault={vault} onReset={() => { setVault(null); setEntries(null); }}
    onUnlocked={(key, next) => { if (next) setVault(next); setEntries(null); unlockSession(key); }} />;
  else if (view.name === "add" || (view.name === "edit" && current)) body = <CardEditor entry={view.name === "edit" ? current : null}
    onCancel={() => setView(view.name === "edit" ? { name: "detail", itemId: view.itemId } : { name: "list" })}
    onSaved={saved => {
      setEntries(list => [...(list || []).filter(entry => entry.itemId !== saved.itemId), saved]);
      setView({ name: "detail", itemId: saved.itemId });
    }} />;
  else if (view.name === "detail" && current) body = <CardDetail entry={current} vault={vault}
    onEdit={() => setView({ name: "edit", itemId: current.itemId })}
    onDeleted={id => { setEntries(list => list.filter(entry => entry.itemId !== id)); setView({ name: "list" }); }} />;
  else body = <>
    <section className="fk-wallet-list" aria-label="Saved cards">
      {entries === null ? <p role="status">Decrypting your cards…</p> : entries.length === 0
        ? <div className="fk-wallet-card fk-wallet-empty"><CreditCard size={28} aria-hidden="true" />
          <p>No cards yet. Add your credit and debit cards so you can check out online without carrying them.</p></div>
        : entries.map(entry => <button key={entry.itemId} type="button" className="fk-wallet-row"
          onClick={() => setView({ name: "detail", itemId: entry.itemId })} disabled={entry.damaged}>
          <span className="fk-wallet-row-icon"><CreditCard size={22} aria-hidden="true" /></span>
          <span><strong>{entry.card.bank}</strong><small>{[entry.card.cardType, entry.card.network, masked(entry.card)].filter(Boolean).join(" · ")}</small></span>
          {entry.card.expiry && <em>{entry.card.expiry}</em>}
        </button>)}
    </section>
    {error && <p role="alert" className="fk-wallet-error">{error}</p>}
    <button type="button" className="fk-wallet-primary fk-wallet-add" onClick={() => setView({ name: "add" })}><Plus size={18} aria-hidden="true" /> Add card</button>
    <p className="fk-wallet-note"><ShieldCheck size={14} aria-hidden="true" /> End-to-end encrypted. Only you can open these cards. They are never shared with family members or read by AI.</p>
  </>;

  return <div className="fk-my-profile-page fk-push fk-wallet">
    <Header title={view.name === "add" ? "Add Card" : view.name === "edit" ? "Edit Card" : current ? current.card.bank : "Card Wallet"}
      subtitle={view.name === "list" ? "Your cards, encrypted so only you can open them" : undefined} onBack={back} onLock={lock} />
    <main className="fk-my-profile-main">{body}</main>
  </div>;
}
