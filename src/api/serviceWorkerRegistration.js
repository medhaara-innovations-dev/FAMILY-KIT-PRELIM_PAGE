let registrationPromise;

export function registerFamilyKitWorker() {
  if (!registrationPromise) {
    registrationPromise = navigator.serviceWorker.register("/service-worker.js", { updateViaCache: "none" })
      .catch(error => {
        registrationPromise = undefined;
        throw error;
      });
  }
  return registrationPromise;
}
