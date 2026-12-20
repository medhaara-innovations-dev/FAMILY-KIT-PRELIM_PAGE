import assert from "node:assert/strict";
import { CognitoIdentityProviderClient } from "@aws-sdk/client-cognito-identity-provider";
import { getStoredAccessToken, getValidAccessToken, saveSessionTokens, startSessionRefresh } from "../src/auth/sessionManager.js";

const storage = new Map();
globalThis.sessionStorage = {
  getItem: key => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, value),
  removeItem: key => storage.delete(key),
};
globalThis.window = Object.assign(new EventTarget(), { setInterval, clearInterval });
globalThis.document = Object.assign(new EventTarget(), { hidden: false });
Object.defineProperty(globalThis, "navigator", { configurable: true, value: { onLine: true } });
const token = seconds => `header.${Buffer.from(JSON.stringify({ sub: "synthetic", exp: Math.floor(Date.now() / 1000) + seconds })).toString("base64url")}.signature`;
const fresh = token(3600);
let calls = 0;
let fail = false;
CognitoIdentityProviderClient.prototype.send = async () => {
  calls++;
  if (fail) throw new Error("Temporary network failure");
  return { AuthenticationResult: { AccessToken: fresh } };
};
const settle = () => new Promise(resolve => setImmediate(resolve));
let expired = 0;
saveSessionTokens({ accessToken: token(3600), refreshToken: "synthetic-refresh" });
const stop = startSessionRefresh(() => expired++);
await settle();
assert.equal(calls, 0);
saveSessionTokens({ accessToken: token(-10) });
document.hidden = true;
document.dispatchEvent(new Event("visibilitychange"));
await settle();
assert.equal(calls, 0);
document.hidden = false;
document.dispatchEvent(new Event("visibilitychange"));
window.dispatchEvent(new Event("focus"));
assert.equal(await getValidAccessToken(), fresh);
assert.equal(calls, 1);
assert.equal(getStoredAccessToken(), fresh);
await settle();
saveSessionTokens({ accessToken: token(30) });
fail = true;
window.dispatchEvent(new Event("pageshow"));
await settle();
assert.equal(expired, 0);
fail = false;
window.dispatchEvent(new Event("online"));
await settle();
assert.equal(getStoredAccessToken(), fresh);
assert.equal(calls, 3);
saveSessionTokens({ accessToken: token(-10) });
sessionStorage.removeItem("familykit_refresh_token");
window.dispatchEvent(new Event("focus"));
await settle();
assert.equal(expired, 1);
stop();
window.dispatchEvent(new Event("focus"));
await settle();
assert.equal(expired, 1);
console.log("Session refresh: foreground, deduplication, transient failure, reconnect, expiry and cleanup passed.");
