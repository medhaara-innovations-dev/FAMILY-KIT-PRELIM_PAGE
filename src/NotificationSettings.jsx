import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { BellRing, ChevronLeft, History, Sparkles, Send } from "lucide-react";
import { getStoredSessionSubject } from "./auth/sessionManager.js";
import { notificationGroups } from "../backend/FamilyKit-Push/reminders.js";
import { pushSupported, getPushState, enablePush, disablePush, pushRequest, savePushTopics } from "./api/pushApi.js";
import "./MyProfile.css";
import "./NotificationSettings.css";

const preferences = [
  ["reminders", "Reminders", "Get notified about your reminders and events.", BellRing],
  ["updates", "App Updates", "Be notified when a new version is available.", History],
  ["suggestions", "Smart Suggestions", "Get helpful suggestions based on your family data.", Sparkles],
];

function Switch({ label, description, Icon, checked, onChange, disabled }) {
  return <button type="button" className="fk-settings-row" role="switch" aria-checked={checked}
    disabled={disabled} onClick={onChange}>
    <span className="fk-settings-row-icon"><Icon size={25} /></span>
    <span className="fk-settings-row-copy"><strong>{label}</strong><small>{description}</small></span>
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

  function toggleTopic(key) {
    run(async () => {
      const group = notificationGroups[key];
      const next = group.some(topic => selected.includes(topic)) ? selected.filter(topic => !group.includes(topic)) : [...new Set([...selected, ...group])];
      if (!enabled) setState(await enablePush(state, next));
      else if (!next.length) {
        await disablePush(state.subscription);
        setState({ ...state, subscription: null, enabled: false, topics: [] });
      } else {
        const result = await savePushTopics(state.subscription, next);
        setState({ ...state, topics: result.topics });
      }
      setMessage("Preferences saved.");
    });
  }

  return <div className="fk-my-profile-page fk-profile-settings-page fk-push">
    <header className="fk-my-profile-header fk-glass-header">
      <button type="button" aria-label="Back to Profile & Settings" onClick={() => navigate("/my-profile")}><ChevronLeft size={22} /></button>
      <div><h1>Manage Notifications</h1><p>Select your preferred notifications</p></div>
    </header>
    <main className="fk-my-profile-main">
      <section className="fk-push-preferences">
        {preferences.map(([key, label, description, Icon]) => <Switch key={key} label={label} description={description} Icon={Icon}
          checked={enabled && notificationGroups[key].some(topic => selected.includes(topic))}
          disabled={!state || busy || blocked || !supported} onChange={() => toggleTopic(key)} />)}
      </section>
      <section className="fk-push-feedback">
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
    </main>
  </div>;
}
