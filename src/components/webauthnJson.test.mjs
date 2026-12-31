import test from "node:test";
import assert from "node:assert/strict";
import {
  authenticationResponseToJson,
  base64UrlToBuffer,
  bufferToBase64Url,
  creationOptionsFromJson,
  registrationResponseToJson,
  requestOptionsFromJson,
} from "../auth/webauthnJson.js";

const bytes = (...values) => new Uint8Array(values).buffer;
const same = (buffer, expected) => assert.deepEqual([...new Uint8Array(buffer)], expected);

test("base64url round trip keeps every byte, without padding or + /", () => {
  const all = Array.from({ length: 256 }, (_, index) => index);
  const text = bufferToBase64Url(new Uint8Array(all).buffer);
  assert.doesNotMatch(text, /[+/=]/);
  same(base64UrlToBuffer(text), all);
  for (const length of [0, 1, 2, 3, 4, 5]) {
    const sample = all.slice(250 - length, 250);
    same(base64UrlToBuffer(bufferToBase64Url(new Uint8Array(sample).buffer)), sample);
  }
});

test("Cognito creation options become browser options for this device's fingerprint", () => {
  const options = creationOptionsFromJson({
    challenge: bufferToBase64Url(bytes(1, 2, 3)),
    rp: { id: "family-kit-prelim-page.amplify.app", name: "FamilyKit" },
    user: { id: bufferToBase64Url(bytes(9, 8)), name: "user", displayName: "User" },
    pubKeyCredParams: [{ type: "public-key", alg: -7 }],
    excludeCredentials: [{ type: "public-key", id: bufferToBase64Url(bytes(7)) }],
    authenticatorSelection: { residentKey: "required", userVerification: "preferred" },
  });
  same(options.challenge, [1, 2, 3]);
  same(options.user.id, [9, 8]);
  same(options.excludeCredentials[0].id, [7]);
  assert.equal(options.rp.id, "family-kit-prelim-page.amplify.app");
  assert.equal(options.authenticatorSelection.authenticatorAttachment, "platform");
  assert.equal(options.authenticatorSelection.userVerification, "required");
  assert.equal(options.authenticatorSelection.residentKey, "required");
});

test("Cognito request options always require the fingerprint/face check", () => {
  const options = requestOptionsFromJson({
    challenge: bufferToBase64Url(bytes(4, 5)),
    rpId: "family-kit-prelim-page.amplify.app",
    allowCredentials: [{ type: "public-key", id: bufferToBase64Url(bytes(6)) }],
    userVerification: "preferred",
  });
  same(options.challenge, [4, 5]);
  same(options.allowCredentials[0].id, [6]);
  assert.equal(options.userVerification, "required");
  assert.deepEqual(requestOptionsFromJson({ challenge: "AA" }).allowCredentials, []);
});

test("browser credentials become the JSON Cognito expects", () => {
  const base = { id: "abc", rawId: bytes(1), type: "public-key", authenticatorAttachment: "platform",
    getClientExtensionResults: () => ({ credProps: { rk: true } }) };
  const registration = registrationResponseToJson({ ...base,
    response: { clientDataJSON: bytes(2), attestationObject: bytes(3), getTransports: () => ["internal"] } });
  assert.deepEqual(registration, { id: "abc", rawId: "AQ", type: "public-key", authenticatorAttachment: "platform",
    clientExtensionResults: { credProps: { rk: true } },
    response: { clientDataJSON: "Ag", attestationObject: "Aw", transports: ["internal"] } });
  const login = authenticationResponseToJson({ ...base,
    response: { clientDataJSON: bytes(2), authenticatorData: bytes(4), signature: bytes(5), userHandle: bytes(6) } });
  assert.deepEqual(login.response, { clientDataJSON: "Ag", authenticatorData: "BA", signature: "BQ", userHandle: "Bg" });
  assert.equal(JSON.parse(JSON.stringify(authenticationResponseToJson({ ...base,
    response: { clientDataJSON: bytes(2), authenticatorData: bytes(4), signature: bytes(5), userHandle: null } }))).response.userHandle, undefined);
});
