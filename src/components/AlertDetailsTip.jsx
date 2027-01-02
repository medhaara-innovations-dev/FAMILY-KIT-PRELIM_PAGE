import { useEffect, useState } from "react";
import { getPushState, pushSupported, savePushTopics } from "../api/pushApi.js";
import { getStoredSessionSubject } from "../auth/sessionManager.js";
import { notificationGroups } from "../../backend/FamilyKit-Push/reminders.js";

const tipKey = () => "familykit.push.detailsTip." + getStoredSessionSubject();

// Shown once on a phone that receives reminder alerts without details.
export default function AlertDetailsTip() {
  const [state, setState] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!getStoredSessionSubject() || !pushSupported() || Notification.permission !== "granted" || localStorage.getItem(tipKey())) return;
    let active = true;
    getPushState().then((result) => {
      if (active && result.enabled && result.details === false &&
        notificationGroups.reminders.some((topic) => result.topics.includes(topic))) setState(result);
    }).catch(() => { /* Only a tip; the setting stays in Manage Notifications. */ });
    return () => { active = false; };
  }, []);

  function close() {
    localStorage.setItem(tipKey(), "1");
    setState(null);
  }

  async function turnOn() {
    setBusy(true);
    setMessage("");
    try {
      const { details } = await savePushTopics(state.subscription, state.topics, true);
      if (!details) throw new Error();
      close();
    } catch {
      setMessage("This could not be turned on. Please try again.");
    } finally { setBusy(false); }
  }

  if (!state) return null;
  return (
    <section className="fk-alert-tip" aria-label="Reminder alerts">
      <h2>Want to see what each reminder is about?</h2>
      <p>Alerts can show the title, date and time. Anyone who can see your lock screen can read them. You can change this in Manage Notifications.</p>
      {message && <p role="alert">{message}</p>}
      <div>
        <button type="button" disabled={busy} onClick={close}>Not now</button>
        <button type="button" disabled={busy} className="is-primary" onClick={turnOn}>{busy ? "Turning on…" : "Show details"}</button>
      </div>
    </section>
  );
}
