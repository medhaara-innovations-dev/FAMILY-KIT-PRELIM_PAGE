import { authenticatedFetch, getStoredSessionSubject } from "../auth/sessionManager.js";
import { eventsApiBase } from "./eventsApi.js";
import { registerFamilyKitWorker } from "./serviceWorkerRegistration.js";

export const pushSupported = () => window.isSecureContext && "serviceWorker" in navigator &&
  "PushManager" in window && "Notification" in window;

export async function pushRequest(action, data, signal) {
  const response = await authenticatedFetch(eventsApiBase + "/notifications/push", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, ...data }), signal, cache: "no-store",
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || (action === "status" && !result.publicKey)) {
    throw new Error(response.status === 404 || !result.message
      ? "Push notifications are unavailable on this server." : result.message);
  }
  return result;
}

function preferenceKey(user) { return "familykit.push.topics." + user; }

// "Show details in alerts", so signing in again on this device restores the same choice.
function detailsKey(user) { return "familykit.push.details." + user; }

function remembered(user) {
  try {
    const topics = JSON.parse(localStorage.getItem(preferenceKey(user)));
    return Array.isArray(topics) ? topics : null;
  } catch { return null; }
}

function remember(user, topics, details) {
  if (!user || !Array.isArray(topics)) return;
  localStorage.setItem(preferenceKey(user), JSON.stringify(topics));
  if (details === true) localStorage.setItem(detailsKey(user), "1");
  else if (details === false) localStorage.removeItem(detailsKey(user));
}

async function readState() {
  const registration = await registerFamilyKitWorker();
  if (!registration.active) await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.getSubscription();
  const result = await pushRequest("status", { endpoint: subscription?.endpoint });
  return { ...result, subscription, registration };
}

let restoring;
export function restorePushOnLogin() {
  const user = getStoredSessionSubject();
  const topics = remembered(user);
  if (!user || !topics || !pushSupported() || Notification.permission !== "granted") return;
  if (restoring?.user === user) return restoring.promise;
  const attempt = { user };
  restoring = attempt;
  attempt.promise = (async () => {
    const state = await readState();
    if (state.subscription || getStoredSessionSubject() !== user) return;
    await subscribe(state, topics, user);
  })().finally(() => { if (restoring === attempt) restoring = null; });
  return attempt.promise;
}

export async function getPushState() {
  const user = getStoredSessionSubject();
  await restorePushOnLogin();
  const state = await readState();
  if (state.enabled) remember(user, state.topics, state.details);
  return state;
}

export async function enablePush(state, topics) {
  const user = getStoredSessionSubject();
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error("Allow notifications to receive alerts on this device.");
  // A subscription left by a different account must never be re-bound.
  if (state.subscription) await state.subscription.unsubscribe();
  return subscribe(state, topics, user);
}

async function subscribe(state, topics, user) {
  const registration = state.registration || await navigator.serviceWorker.ready;
  const bytes = atob(state.publicKey.replace(/-/g, "+").replace(/_/g, "/"));
  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true, applicationServerKey: Uint8Array.from(bytes, c => c.charCodeAt(0)),
  });
  try {
    if (!user || getStoredSessionSubject() !== user) throw new Error("Please sign in again.");
    const result = await pushRequest("save", { subscription, topics, details: localStorage.getItem(detailsKey(user)) === "1" });
    remember(user, result.topics, result.details);
    return { ...state, ...result, subscription };
  } catch (error) {
    await subscription.unsubscribe().catch(() => {});
    throw error;
  }
}

export async function savePushTopics(subscription, topics, details) {
  const user = getStoredSessionSubject();
  const result = await pushRequest("save", { subscription, topics, details });
  remember(user, result.topics, result.details);
  return result;
}

export async function disablePush(subscription) {
  if (!subscription) return;
  const user = getStoredSessionSubject();
  await pushRequest("disable", { endpoint: subscription.endpoint });
  localStorage.removeItem(preferenceKey(user));
  localStorage.removeItem(detailsKey(user));
  await subscription.unsubscribe();
}

export async function stopPushOnLogout() {
  if (!pushSupported()) return;
  const user = getStoredSessionSubject();
  await restoring?.promise.catch(() => {});
  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return;
  await Promise.allSettled([
    subscription.unsubscribe(),
    pushRequest("pause", { endpoint: subscription.endpoint }, AbortSignal.timeout(2500))
      .then(result => remember(user, result.topics)),
  ]);
}
