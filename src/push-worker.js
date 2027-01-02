// Never follow a URL supplied in a payload. Text from the payload is shown only for a reminder, and is
// sent only to a phone whose owner turned on "Show details in alerts"; every other alert uses these words.
const notices = {
  test: ["Notifications are on for this device.", "settings"],
  connections: ["Your family connections have changed.", "family"],
  scans: ["A document scan has finished. Open FamilyKit to check the result.", "scanner"],
  sharing: ["Your document access has changed.", "documents"],
  updates: ["A new FamilyKit version is available.", "settings"],
  suggestions: ["A document needs your attention. Open FamilyKit to review it.", "documents"],
  emergency: ["Your trusted contact requested emergency access to your vault. Open FamilyKit to review or decline.", "emergency"],
};

// Where the Snooze button on an alert sends its single-use code. It works without opening the app.
const snoozeUrl = "https://u3ikvf75o4.execute-api.ap-south-1.amazonaws.com/notifications/snooze";

self.addEventListener("push", event => {
  let message = {};
  try { message = event.data.json() || {}; } catch { /* generic reminder */ }
  const tag = /^[a-f0-9]{64}$/.test(message.tag) ? message.tag : undefined;
  const known = Object.hasOwn(notices, message.topic);
  const detailed = !known && tag && typeof message.title === "string" && message.title && typeof message.text === "string";
  const [body, target] = known ? notices[message.topic]
    : [detailed ? message.text.slice(0, 120) : "You have a reminder. Open FamilyKit for details.", tag];
  const snooze = !known && tag && /^[\w.-]{173}$/.test(message.snooze) ? message.snooze : undefined;
  event.waitUntil(Promise.all([
    self.registration.showNotification(detailed ? message.title.slice(0, 120) : "FamilyKit", {
      body, icon: "/icons/familykit-192.png", tag, data: { target, snooze },
      // A reminder that returns after a snooze uses the same tag; it must sound again.
      ...(tag && { renotify: true }),
      ...(snooze && { actions: [{ action: "snooze", title: "Snooze 10 min" }, { action: "more", title: "More times" }] }),
    }),
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(windows => {
      for (const client of windows) client.postMessage({ type: "familykit-push" });
    }),
  ]));
});

async function snoozeAlert({ title, tag, data }) {
  try {
    const answer = await fetch(snoozeUrl, { method: "POST", credentials: "omit",
      headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: data.snooze }) });
    if (!answer.ok) throw new Error();
    for (const client of await self.clients.matchAll({ type: "window", includeUncontrolled: true }))
      client.postMessage({ type: "familykit-push" });
  } catch {
    // Never let a reminder disappear without having been snoozed.
    await self.registration.showNotification(title, { body: "This reminder was not snoozed. Tap to open FamilyKit.",
      icon: "/icons/familykit-192.png", tag, data: { target: data.target } });
  }
}

self.addEventListener("notificationclick", event => {
  event.notification.close();
  if (event.action === "snooze" && event.notification.data?.snooze) {
    event.waitUntil(snoozeAlert(event.notification));
    return;
  }
  const url = new URL("/notifications", self.location.origin);
  const target = event.notification.data?.target;
  if (target) url.searchParams.set("open", event.action === "more" ? "snooze-" + target : target);
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of windows) {
      if (new URL(client.url).origin !== url.origin || !client.navigate) continue;
      try {
        const page = await client.navigate(url.href);
        if (page) return page.focus();
      } catch { /* open a new window if this browser cannot navigate the client */ }
    }
    return self.clients.openWindow(url.href);
  })());
});
