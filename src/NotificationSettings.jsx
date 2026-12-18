import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Bell, ChevronLeft, Send } from "lucide-react";
import { getStoredSessionSubject } from "./auth/sessionManager.js";
import { topics } from "../backend/FamilyKit-Push/reminders.js";
import { pushSupported, getPushState, enablePush, disablePush, pushRequest } from "./api/pushApi.js";
import "./MyProfile.css";
import "./NotificationSettings.css";

function Switch({ label, checked, onChange, disabled, primary }) {
  return <button type="button" className="fk-settings-row" role="switch" aria-checked={checked}
    disabled={disabled} onClick={onChange}>
    {primary && <span className="fk-settings-row-icon"><Bell size={17} /></span>}
    <span className="fk-settings-row-copy"><strong>{label}</strong></span>
    <span className="fk-settings-toggle" aria-hidden="true" />
  </button>;
}

export default function NotificationSettings() {
  const navigate = useNavigate();
  const [state, setState] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const supported = pushSupported();
  const blocked = supported && Notification.permission === "denied";
  const enabled = Boolean(state?.enabled);
  const selected = state?.topics || [];

  useEffect(() => {
    if (!getStoredSessionSubject()) { navigate("/login", { replace: true }); return; }
    if (!supported) return;
    let active = true;
    setError("");
    getPushState().then(result => { if (active) setState(result); })
      .catch(err => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [navigate, supported, refresh]);

  async function run(task) {
    if (busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    try { await task(); }
    catch (err) { setError(err.message || "Please try again."); }
    finally { setBusy(false); }
  }

  function toggleDevice() {
    run(async () => {
      if (enabled) {
        await disablePush(state.subscription);
        setState({ publicKey: state.publicKey, enabled: false });
        setMessage("Phone notifications are off for this device.");
      } else {
        setState(await enablePush(state, Object.keys(topics)));
        setMessage("Notifications are on. Choose which alerts to receive below.");
      }
    });
  }

  function toggleTopic(key) {
    run(async () => {
      const next = selected.includes(key) ? selected.filter(t => t !== key) : [...selected, key];
      const result = await pushRequest("save", { subscription: state.subscription, topics: next });
      setState({ ...state, topics: result.topics });
      setMessage("Preferences saved.");
    });
  }

  return <div className="fk-my-profile-page fk-profile-settings-page fk-push">
    <header className="fk-my-profile-header fk-glass-header">
      <button type="button" aria-label="Back to Profile & Settings" onClick={() => navigate("/my-profile")}><ChevronLeft size={22} /></button>
      <h1>Manage Notifications</h1><span />
    </header>
    <main className="fk-my-profile-main">
      <section className="fk-settings-card">
        <Switch primary label="Push notifications" checked={enabled} onChange={toggleDevice}
          disabled={!state || busy || (!enabled && blocked)} />
        <p>Choose alerts for this device. Reminder details stay private in the app. Your FamilyKit bell stays on.</p>
        {!supported ? <p>Use the installed FamilyKit app or a supported browser over HTTPS. On iPhone, add FamilyKit to your Home Screen and open it there.</p>
          : blocked ? <p>Notifications are blocked. Allow them in your device or browser settings and reopen this screen.</p>
          : !state && !error ? <p role="status">Checking this device…</p> : null}
        {enabled && !blocked && <button type="button" className="fk-settings-edit" disabled={busy} onClick={() => run(async () => {
          await pushRequest("test", { endpoint: state.subscription.endpoint });
          setMessage("Test requested. Check your notifications.");
        })}><Send size={15} /> Send test notification</button>}
        {error && <p role="alert">{error} <button type="button" className="fk-push-retry" onClick={() => setRefresh(n => n + 1)}>Retry</button></p>}
        <span className="fk-push-status" role="status">{message}</span>
      </section>
      {enabled && [["Reminders", 0, 10], ["Account activity", 10]].map(([title, start, end]) =>
        <section key={title} className="fk-settings-card">
          <h2>{title}</h2>
          {Object.entries(topics).slice(start, end).map(([key, label]) =>
            <Switch key={key} label={label} checked={selected.includes(key)} disabled={busy} onChange={() => toggleTopic(key)} />)}
        </section>)}
    </main>
  </div>;
}
