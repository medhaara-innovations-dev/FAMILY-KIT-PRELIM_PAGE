let registrationPromise;

async function registerCurrentWorker() {
  const script = import.meta.env.PROD ? `/service-worker.${__FK_BUILD_VERSION__}.js` : "/service-worker.js";
  const existing = await navigator.serviceWorker.getRegistration("/");
  const worker = existing?.installing || existing?.waiting || existing?.active;
  const workerPath = worker && new URL(worker.scriptURL).pathname;
  if (workerPath === script) return existing;
  if (import.meta.env.PROD && /^\/service-worker\.[a-f0-9-]+\.js$/.test(workerPath || "")) {
    // An old tab must not replace the new worker with its own release script.
    try {
      const response = await fetch("/", { cache: "no-store", credentials: "omit", signal: AbortSignal.timeout(10000) });
      const shell = new DOMParser().parseFromString(await response.text(), "text/html");
      if (!response.ok || shell.querySelector('meta[name="familykit-build"]')?.content !== __FK_BUILD_VERSION__) return existing;
    } catch { return existing; }
  }
  // Use the existing root registration so push subscriptions remain attached.
  return navigator.serviceWorker.register(script, { scope: "/", updateViaCache: "none" });
}

export function registerFamilyKitWorker() {
  if (!registrationPromise) {
    registrationPromise = registerCurrentWorker()
      .catch(error => {
        registrationPromise = undefined;
        throw error;
      });
  }
  return registrationPromise;
}
