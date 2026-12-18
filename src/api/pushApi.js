import { authenticatedFetch } from "../auth/sessionManager.js";
import { eventsApiBase } from "./eventsApi.js";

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

export async function getPushState() {
  const registration = await navigator.serviceWorker.register("/service-worker.js");
  if (!registration.active) await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.getSubscription();
  const result = await pushRequest("status", { endpoint: subscription?.endpoint });
  return { ...result, subscription, registration };
}

export async function enablePush(state, topics) {
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error("Allow notifications to receive alerts on this device.");
  // A subscription left by a different account must never be re-bound.
  if (state.subscription) await state.subscription.unsubscribe();
  const registration = state.registration || await navigator.serviceWorker.ready;
  const bytes = atob(state.publicKey.replace(/-/g, "+").replace(/_/g, "/"));
  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true, applicationServerKey: Uint8Array.from(bytes, c => c.charCodeAt(0)),
  });
  try {
    const result = await pushRequest("save", { subscription, topics });
    return { ...state, ...result, subscription };
  } catch (error) {
    await subscription.unsubscribe().catch(() => {});
    throw error;
  }
}

export async function disablePush(subscription) {
  if (!subscription) return;
  await pushRequest("disable", { endpoint: subscription.endpoint });
  await subscription.unsubscribe();
}

export async function stopPushOnLogout() {
  if (!pushSupported()) return;
  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return;
  await Promise.allSettled([
    subscription.unsubscribe(),
    pushRequest("disable", { endpoint: subscription.endpoint }, AbortSignal.timeout(2500)),
  ]);
}
