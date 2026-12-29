import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Copy, ExternalLink, Eye, EyeOff, KeyRound, Pencil, Plus, RefreshCw, Search, ShieldCheck, Trash2 } from "lucide-react";
import { deleteVaultItem, saveVaultItem } from "../api/vaultApi.js";
import { encryptItem, unlockWithPassphrase } from "./vaultCrypto.js";
import { lockSession, markAuthenticated, onSessionChange, recentlyAuthenticated, sessionKey } from "./vaultSession.js";
import { Field, Header, useBusy, useVaultItems } from "./vaultShared.jsx";
import { generatePassword, matchesSearch, PASSWORD_GROUPS, passwordStrength, safeWebsiteUrl } from "./passwordTools.js";
import "../MyProfile.css";
import "./CardWalletPage.css";
import { goBack } from "../components/documentReturn.js";

const REVEAL_MS = 30 * 1000;
const CLIPBOARD_MS = 30 * 1000;
const emptyLogin = { title: "", group: "Other", website: "", username: "", password: "", notes: "" };

function useClipboard() {
  const [copied, setCopied] = useState("");
  const timer = useRef();
  useEffect(() => () => clearTimeout(timer.current), []);
  async function copy(label, value) {
    if (!value || !navigator.clipboard) return;
    await navigator.clipboard.writeText(value);
    setCopied(label);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => { setCopied(""); navigator.clipboard.writeText("").catch(() => {}); }, CLIPBOARD_MS);
  }
  return { copied, copy };
}

// ------------------------------------------------------------------ editor

function LoginEditor({ entry, onSaved, onCancel }) {
  const [login, setLogin] = useState(entry?.value || emptyLogin);
  const [visible, setVisible] = useState(false);
  const [symbols, setSymbols] = useState(true);
  const { busy, error, run } = useBusy();
  const set = name => event => setLogin(current => ({ ...current, [name]: event.target.value }));
  const strength = passwordStrength(login.password);

  return <form className="fk-wallet-card fk-wallet-editor" onSubmit={event => {
    event.preventDefault();
    run(async () => {
      const key = sessionKey();
      if (!key) throw new Error("Your vault locked. Unlock it and try again.");
      const itemId = entry?.itemId || crypto.randomUUID();
      const value = { kind: "password", ...login, title: login.title.trim(), website: login.website.trim() };
      const ciphertext = await encryptItem(key, itemId, value);
      const saved = await saveVaultItem(itemId, { ciphertext, blobs: [], expectedRevision: entry?.revision });
      onSaved({ itemId, value, blobs: [], revision: saved.revision });
    });
  }}>
    <h2>{entry ? "Edit password" : "Add a password"}</h2>
    <div className="fk-wallet-grid">
      <Field label="Name"><input value={login.title} onChange={set("title")} placeholder="e.g. HDFC NetBanking" required maxLength={80} /></Field>
      <Field label="Type"><select value={login.group} onChange={set("group")}>
        {PASSWORD_GROUPS.map(group => <option key={group}>{group}</option>)}</select></Field>
    </div>
    <Field label="Website or app (optional)"><input value={login.website} onChange={set("website")} placeholder="e.g. netbanking.hdfcbank.com"
      autoComplete="off" spellCheck={false} maxLength={200} /></Field>
    <Field label="Username, email or phone"><input value={login.username} onChange={set("username")} autoComplete="off" spellCheck={false} maxLength={200} /></Field>
    <Field label="Password" hint={strength && `Strength: ${strength}`}>
      <div className="fk-pass-input">
        <input type={visible ? "text" : "password"} value={login.password} onChange={set("password")} autoComplete="new-password"
          spellCheck={false} required maxLength={256} />
        <button type="button" aria-label={visible ? "Hide password" : "Show password"} onClick={() => setVisible(!visible)}>
          {visible ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}</button>
      </div>
    </Field>
    <div className="fk-pass-generate">
      <button type="button" className="fk-wallet-secondary" onClick={() => { setLogin(current => ({ ...current, password: generatePassword({ length: 16, symbols }) })); setVisible(true); }}>
        <RefreshCw size={15} aria-hidden="true" /> Generate strong password</button>
      <label className="fk-wallet-check"><input type="checkbox" checked={symbols} onChange={event => setSymbols(event.target.checked)} /> Include symbols</label>
    </div>
    <Field label="Notes (optional)" hint="Security questions, recovery codes or anything else you need."><textarea rows={3} value={login.notes} onChange={set("notes")} maxLength={1000} /></Field>
    <p className="fk-wallet-note"><ShieldCheck size={14} aria-hidden="true" /> Encrypted on this device before it is saved. FamilyKit cannot read it.</p>
    {error && <p role="alert" className="fk-wallet-error">{error}</p>}
    <div className="fk-wallet-actions">
      <button type="button" className="fk-wallet-secondary" onClick={onCancel} disabled={busy}>Cancel</button>
      <button className="fk-wallet-primary" disabled={busy}>{busy ? "Encrypting…" : "Save password"}</button>
    </div>
  </form>;
}

// ------------------------------------------------------------------ detail

function LoginDetail({ entry, vault, onEdit, onDeleted }) {
  const login = entry.value;
  const [revealed, setRevealed] = useState(false);
  const [confirming, setConfirming] = useState(null);
  const [phrase, setPhrase] = useState("");
  const [deleting, setDeleting] = useState(false);
  const { copied, copy } = useClipboard();
  const { busy, error, run } = useBusy();
  const timer = useRef();
  const website = safeWebsiteUrl(login.website);

  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => onSessionChange(open => { if (!open) setRevealed(false); }), []);

  function reveal() {
    setRevealed(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setRevealed(false), REVEAL_MS);
  }

  // Showing or copying the password needs a recent passphrase check, like card details.
  function guarded(action) {
    if (recentlyAuthenticated()) action();
    else setConfirming(() => action);
  }

  return <section className="fk-wallet-card">
    <div className="fk-pass-heading">
      <span className="fk-wallet-row-icon"><KeyRound size={22} aria-hidden="true" /></span>
      <div><strong>{login.title}</strong><small>{login.group}</small></div>
    </div>

    {confirming && <form className="fk-wallet-confirm" onSubmit={event => {
      event.preventDefault();
      run(async () => { await unlockWithPassphrase(vault.header, phrase); markAuthenticated(); setPhrase(""); confirming(); setConfirming(null); });
    }}>
      <Field label="Confirm your vault passphrase to use this password">
        <input type="password" autoFocus autoComplete="current-password" value={phrase} onChange={event => setPhrase(event.target.value)} />
      </Field>
      <div className="fk-wallet-actions">
        <button type="button" className="fk-wallet-secondary" onClick={() => setConfirming(null)}>Cancel</button>
        <button className="fk-wallet-primary" disabled={busy}>{busy ? "Checking…" : "Continue"}</button>
      </div>
    </form>}

    <dl className="fk-wallet-rows">
      {login.website && <div>
        <dt>Website</dt><dd>{login.website}</dd>
        {website && <a href={website} target="_blank" rel="noopener noreferrer" aria-label="Open website"><ExternalLink size={15} aria-hidden="true" /> Open</a>}
      </div>}
      {login.username && <div>
        <dt>Username</dt><dd>{login.username}</dd>
        <button type="button" aria-label="Copy username" onClick={() => copy("Username", login.username)}>
          <Copy size={15} aria-hidden="true" /> {copied === "Username" ? "Copied" : "Copy"}</button>
      </div>}
      <div>
        <dt>Password</dt><dd className="fk-pass-secret">{revealed ? login.password : "••••••••••"}</dd>
        <button type="button" aria-label={revealed ? "Hide password" : "Show password"} onClick={() => revealed ? setRevealed(false) : guarded(reveal)}>
          {revealed ? <EyeOff size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />} {revealed ? "Hide" : "Show"}</button>
        <button type="button" aria-label="Copy password" onClick={() => guarded(() => copy("Password", login.password))}>
          <Copy size={15} aria-hidden="true" /> {copied === "Password" ? "Copied" : "Copy"}</button>
      </div>
    </dl>
    {revealed && <p className="fk-wallet-note" role="status">The password hides automatically in 30 seconds.</p>}
    {copied && <p className="fk-wallet-note" role="status">Copied. The clipboard clears in 30 seconds.</p>}
    {login.notes && <p className="fk-wallet-notes">{revealed ? login.notes : "Notes are hidden. Show the password to see them."}</p>}

    {error && <p role="alert" className="fk-wallet-error">{error}</p>}
    <div className="fk-wallet-actions">
      <button type="button" className="fk-wallet-secondary" onClick={() => guarded(onEdit)}><Pencil size={15} aria-hidden="true" /> Edit</button>
      {deleting ? <button type="button" className="fk-wallet-danger" disabled={busy}
        onClick={() => run(async () => { await deleteVaultItem(entry.itemId); onDeleted(entry.itemId); })}>Confirm delete</button>
        : <button type="button" className="fk-wallet-secondary fk-wallet-link-danger" onClick={() => setDeleting(true)}><Trash2 size={15} aria-hidden="true" /> Delete</button>}
    </div>
  </section>;
}

// -------------------------------------------------------------------- page

export default function PasswordsPage() {
  const navigate = useNavigate();
  const { vault, unlocked, entries, setEntries, gate, error } = useVaultItems("password");
  const [view, setView] = useState({ name: "list" });
  const [group, setGroup] = useState("All");
  const [search, setSearch] = useState("");
  useEffect(() => onSessionChange(open => { if (!open) setView({ name: "list" }); }), []);

  const readable = (entries || []).filter(entry => !entry.damaged);
  const shown = readable
    .filter(entry => (group === "All" || entry.value.group === group) && matchesSearch(entry.value, search))
    .sort((a, b) => a.value.title.localeCompare(b.value.title));
  const groups = ["All", ...PASSWORD_GROUPS.filter(name => readable.some(entry => entry.value.group === name))];
  const current = view.itemId && readable.find(entry => entry.itemId === view.itemId);
  const back = () => view.name === "list" ? goBack(navigate) : setView(view.name === "edit" ? { name: "detail", itemId: view.itemId } : { name: "list" });

  let body;
  if (gate) body = gate;
  else if (view.name === "add" || (view.name === "edit" && current)) body = <LoginEditor entry={view.name === "edit" ? current : null}
    onCancel={back}
    onSaved={saved => {
      setEntries(list => [...(list || []).filter(entry => entry.itemId !== saved.itemId), saved]);
      setView({ name: "detail", itemId: saved.itemId });
    }} />;
  else if (view.name === "detail" && current) body = <LoginDetail entry={current} vault={vault}
    onEdit={() => setView({ name: "edit", itemId: current.itemId })}
    onDeleted={id => { setEntries(list => list.filter(entry => entry.itemId !== id)); setView({ name: "list" }); }} />;
  else body = <>
    {readable.length > 0 && <>
      <label className="fk-pass-search"><Search size={16} aria-hidden="true" />
        <input type="search" placeholder="Search passwords" aria-label="Search passwords" value={search} onChange={event => setSearch(event.target.value)} /></label>
      {groups.length > 2 && <div className="fk-pass-chips" role="group" aria-label="Filter by type">
        {groups.map(name => <button key={name} type="button" aria-pressed={group === name} onClick={() => setGroup(name)}>{name}</button>)}
      </div>}
    </>}
    <section className="fk-wallet-list" aria-label="Saved passwords">
      {entries === null ? <p role="status">Decrypting your passwords…</p> : readable.length === 0
        ? <div className="fk-wallet-card fk-wallet-empty"><KeyRound size={28} aria-hidden="true" />
          <p>No passwords yet. Save your banking, email, Wi-Fi and other logins here so you never lose them.</p></div>
        : shown.length === 0 ? <p className="fk-wallet-note" role="status">No passwords match.</p>
        : shown.map(entry => <button key={entry.itemId} type="button" className="fk-wallet-row" onClick={() => setView({ name: "detail", itemId: entry.itemId })}>
          <span className="fk-wallet-row-icon"><KeyRound size={22} aria-hidden="true" /></span>
          <span><strong>{entry.value.title}</strong><small>{[entry.value.group, entry.value.username || entry.value.website].filter(Boolean).join(" · ")}</small></span>
        </button>)}
    </section>
    {error && <p role="alert" className="fk-wallet-error">{error}</p>}
    <button type="button" className="fk-wallet-primary fk-wallet-add" onClick={() => setView({ name: "add" })}><Plus size={18} aria-hidden="true" /> Add password</button>
    <p className="fk-wallet-note"><ShieldCheck size={14} aria-hidden="true" /> End-to-end encrypted. Only you can open these passwords. They are never shared with family members or read by AI.</p>
    <button type="button" className="fk-wallet-link fk-wallet-emergency-link" onClick={() => navigate("/emergency-access")}>Emergency access: choose who can open your vault</button>
  </>;

  const title = view.name === "add" ? "Add Password" : view.name === "edit" ? "Edit Password" : current ? current.value.title : "Passwords";
  return <div className="fk-my-profile-page fk-push fk-wallet">
    <Header title={title} subtitle={view.name === "list" ? "Your logins, encrypted so only you can open them" : undefined}
      onBack={back} onLock={unlocked ? () => lockSession() : undefined} />
    <main className="fk-my-profile-main">{body}</main>
  </div>;
}
