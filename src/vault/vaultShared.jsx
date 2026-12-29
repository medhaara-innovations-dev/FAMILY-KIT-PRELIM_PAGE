/*
 * Shared Secure Vault screens: create, unlock, recover and reset.
 * Used by the Card Wallet and Passwords pages; both share one vault and one key.
 */
import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronLeft, Copy, KeyRound, Lock, ShieldCheck, Trash2 } from "lucide-react";
import { getStoredSessionSubject } from "../auth/sessionManager.js";
import { createVaultHeader, getVaultHeader, listVaultItems, replaceVaultHeader, resetVault } from "../api/vaultApi.js";
import { changePassphrase, createVault, decryptItem, unlockWithPassphrase } from "./vaultCrypto.js";
import { onSessionChange, sessionKey, unlockSession } from "./vaultSession.js";

export function Header({ title, subtitle, onBack, onLock, actions }) {
  return <header className="fk-push-header fk-wallet-header fk-glass-header fk-glass-sticky">
    <button type="button" aria-label="Back" onClick={onBack}><ChevronLeft size={24} strokeWidth={2.25} className="fk-back-icon" aria-hidden="true" /></button>
    <div><h1>{title}</h1>{subtitle && <p>{subtitle}</p>}</div>
    {actions}
    {onLock && <button type="button" className="fk-wallet-lock" aria-label="Lock vault" onClick={onLock}><Lock size={18} /></button>}
  </header>;
}

export function Field({ label, children, hint }) {
  return <label className="fk-wallet-field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>;
}

export function useBusy() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = useCallback(async task => {
    setBusy(true); setError("");
    try { return await task(); } catch (failure) { setError(failure.message || "Something went wrong."); return undefined; } finally { setBusy(false); }
  }, []);
  return { busy, error, setError, run };
}

// ------------------------------------------------------------------ setup

export function SetupVault({ onCreated }) {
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
      <button type="button" className="fk-wallet-primary" disabled={!saved} onClick={() => onCreated(recovery)}>Open vault</button>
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
    <p>Your cards and passwords are encrypted on this device with a vault passphrase that only you know. FamilyKit, its servers and your family cannot read them. Use a passphrase different from your login PIN.</p>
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

export function UnlockVault({ vault, onUnlocked, onReset }) {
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
      <button className="fk-wallet-danger" disabled={busy || confirmReset !== "DELETE"}>{busy ? "Deleting…" : "Delete vault and everything in it"}</button>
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

/**
 * Loads the vault header and, once unlocked, decrypts the items of one kind.
 * Items saved before Phase 2 have no kind and are cards.
 */
export function useVaultItems(kind) {
  const navigate = useNavigate();
  const [vault, setVault] = useState(undefined);
  const [unlocked, setUnlocked] = useState(Boolean(sessionKey()));
  const [entries, setEntries] = useState(null);
  const { error, setError, run } = useBusy();

  useEffect(() => {
    if (!getStoredSessionSubject()) { navigate("/login", { replace: true }); return; }
    getVaultHeader().then(setVault).catch(failure => setError(failure.message));
  }, [navigate, setError]);
  useEffect(() => onSessionChange(open => { setUnlocked(open); if (!open) setEntries(null); }), []);

  useEffect(() => {
    if (!unlocked || !vault || entries) return;
    run(async () => {
      const key = sessionKey();
      const opened = [];
      for (const item of await listVaultItems()) {
        try {
          const value = await decryptItem(key, item.itemId, item.ciphertext);
          if ((value.kind || "card") === kind) opened.push({ ...item, value });
        } catch { opened.push({ ...item, value: null, damaged: true }); }
      }
      setEntries(opened);
    });
  }, [unlocked, vault, entries, run, kind]);

  const gate = vault === undefined
    ? (error ? <p role="alert" className="fk-wallet-error">{error}</p> : <p role="status">Loading your vault…</p>)
    : vault === null ? <SetupVault onCreated={({ header, key, revision }) => {
      setVault({ header, revision }); unlockSession(key); setEntries([]);
    }} />
    : !unlocked ? <UnlockVault vault={vault} onReset={() => { setVault(null); setEntries(null); }}
      onUnlocked={(key, next) => { if (next) setVault(next); setEntries(null); unlockSession(key); }} />
    : null;

  return { vault, unlocked, entries, setEntries, gate, error, setError, run };
}
