import { useEffect, useRef, useState } from "react";
import { registerFamilyKitWorker } from "../api/serviceWorkerRegistration.js";
import "./AppUpdatePrompt.css";

const CHECK_INTERVAL = 60_000;
const REMIND_INTERVAL = 10 * 60_000;

async function readPublishedBuild(signal) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  signal?.addEventListener("abort", abort, { once: true });
  const timeout = window.setTimeout(abort, 10000);
  try {
    // Amplify's deployment cookie can pin background requests to an old release.
    const response = await fetch("/index.html", { cache: "no-store", credentials: "omit", signal: controller.signal });
    if (!response.ok) throw new Error("Unable to check the published FamilyKit version.");
    const shell = new DOMParser().parseFromString(await response.text(), "text/html");
    const version = shell.querySelector('meta[name="familykit-build"]')?.content;
    const publishedAt = Number(shell.querySelector('meta[name="familykit-build-time"]')?.content);
    if (!/^[a-f0-9-]{36}$/.test(version || "") || !Number.isFinite(publishedAt) || publishedAt <= 0) {
      throw new Error("The latest update is still being published. Try again shortly.");
    }
    return { version, publishedAt };
  } finally {
    window.clearTimeout(timeout);
    signal?.removeEventListener("abort", abort);
  }
}

export default function AppUpdatePrompt() {
  const [version, setVersion] = useState(null);
  const [dismissed, setDismissed] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [error, setError] = useState("");
  const registration = useRef(null);
  const remindTimer = useRef(null);

  useEffect(() => {
    if (!import.meta.env.PROD) return;
    let active = true;
    let checking = false;
    const controller = new AbortController();
    const workers = window.isSecureContext && navigator.serviceWorker;

    async function check() {
      if (!active || checking || document.visibilityState === "hidden" || !navigator.onLine) return;
      checking = true;
      try {
        const published = await readPublishedBuild(controller.signal);
        if (!active) return;
        const newer = published.version !== __FK_BUILD_VERSION__ && published.publishedAt > __FK_BUILD_TIME__;
        if (newer) {
          // A temporarily older CDN response must not dismiss a confirmed newer release.
          setVersion(published.version);
          registration.current?.update().catch(() => {});
        }
      } catch {
        // The existing app remains usable when the network or deployment is temporarily unavailable.
      } finally {
        checking = false;
      }
    }

    if (workers) {
      registerFamilyKitWorker().then(result => {
        if (!active) return;
        registration.current = result;
        result.update().catch(() => {});
      }).catch(() => {});
    }
    check();
    const interval = window.setInterval(check, CHECK_INTERVAL);
    window.addEventListener("online", check);
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      active = false;
      controller.abort();
      window.clearInterval(interval);
      window.clearTimeout(remindTimer.current);
      window.removeEventListener("online", check);
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, []);

  async function updateNow() {
    if (updating) return;
    if (!navigator.onLine) {
      setError("Connect to the internet to update FamilyKit.");
      return;
    }
    setError("");
    setUpdating(true);
    let targetVersion;
    try {
      const published = await readPublishedBuild();
      if (published.publishedAt <= __FK_BUILD_TIME__) {
        throw new Error("The update is still being published. Please try again shortly.");
      }
      targetVersion = published.version;
    } catch (failure) {
      setError(failure.message || "Unable to check the new version. Try again shortly.");
      setUpdating(false);
      return;
    }
    const worker = registration.current?.waiting;
    if (worker) {
      await new Promise(resolve => {
        const workers = navigator.serviceWorker;
        const finish = () => {
          window.clearTimeout(timeout);
          workers.removeEventListener("controllerchange", finish);
          resolve();
        };
        const timeout = window.setTimeout(finish, 8000);
        workers.addEventListener("controllerchange", finish);
        try { worker.postMessage({ type: "familykit-activate-update" }); }
        catch { finish(); }
      });
    }
    let url = new URL(window.location.href);
    url.searchParams.delete("_fk_update");
    try {
      sessionStorage.setItem("familykit_update_return_path", url.pathname + url.search + url.hash);
      url = new URL("/index.html", window.location.origin);
    } catch { /* Reload the current route if session storage is unavailable. */ }
    url.searchParams.set("_fk_update", targetVersion);
    window.location.replace(url.href);
  }

  if (!version || dismissed) return null;
  return <aside className="fk-app-update" aria-labelledby="fk-update-title" role="status">
    <img src="/icons/familykit-192.png" width="40" height="40" alt="" />
    <div>
      <h2 id="fk-update-title">FamilyKit update available</h2>
      <p>Save any work in progress, then update to the latest version.</p>
      {error && <p role="alert">{error}</p>}
      <div className="fk-app-update-actions">
        <button type="button" onClick={updateNow} disabled={updating}>{updating ? "Updating…" : "Update Now"}</button>
        <button type="button" disabled={updating} onClick={() => {
          setDismissed(true);
          remindTimer.current = window.setTimeout(() => setDismissed(false), REMIND_INTERVAL);
        }}>Later</button>
      </div>
    </div>
  </aside>;
}
