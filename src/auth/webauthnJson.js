// Converts between the JSON passkey options/responses Cognito uses (binary values as
// base64url text) and the ArrayBuffers the browser's WebAuthn API (navigator.credentials) uses.
// Pure functions, no browser globals at import time, so they run in node tests.

export function base64UrlToBuffer(value) {
  const base64 = String(value).replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes.buffer;
}

export function bufferToBase64Url(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let index = 0; index < bytes.length; index += 1) binary += String.fromCharCode(bytes[index]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

const decodeCredentialList = (list) => (list || []).map((item) => ({ ...item, id: base64UrlToBuffer(item.id) }));

// Cognito StartWebAuthnRegistration options -> navigator.credentials.create({ publicKey }).
// FamilyKit asks for the phone's or laptop's own fingerprint/face unlock (platform authenticator).
export function creationOptionsFromJson(options) {
  return {
    ...options,
    challenge: base64UrlToBuffer(options.challenge),
    user: { ...options.user, id: base64UrlToBuffer(options.user.id) },
    excludeCredentials: decodeCredentialList(options.excludeCredentials),
    authenticatorSelection: {
      ...options.authenticatorSelection,
      authenticatorAttachment: "platform",
      userVerification: "required",
    },
  };
}

// Cognito WEB_AUTHN challenge (CREDENTIAL_REQUEST_OPTIONS) -> navigator.credentials.get({ publicKey }).
export function requestOptionsFromJson(options) {
  return {
    ...options,
    challenge: base64UrlToBuffer(options.challenge),
    allowCredentials: decodeCredentialList(options.allowCredentials),
    userVerification: "required",
  };
}

function credentialBase(credential) {
  return {
    id: credential.id,
    rawId: bufferToBase64Url(credential.rawId),
    type: credential.type,
    authenticatorAttachment: credential.authenticatorAttachment || undefined,
    clientExtensionResults: credential.getClientExtensionResults?.() || {},
  };
}

// navigator.credentials.create() result -> CompleteWebAuthnRegistration Credential.
export function registrationResponseToJson(credential) {
  const { response } = credential;
  return {
    ...credentialBase(credential),
    response: {
      clientDataJSON: bufferToBase64Url(response.clientDataJSON),
      attestationObject: bufferToBase64Url(response.attestationObject),
      transports: response.getTransports?.() || [],
    },
  };
}

// navigator.credentials.get() result -> RespondToAuthChallenge CREDENTIAL.
export function authenticationResponseToJson(credential) {
  const { response } = credential;
  return {
    ...credentialBase(credential),
    response: {
      clientDataJSON: bufferToBase64Url(response.clientDataJSON),
      authenticatorData: bufferToBase64Url(response.authenticatorData),
      signature: bufferToBase64Url(response.signature),
      userHandle: response.userHandle ? bufferToBase64Url(response.userHandle) : undefined,
    },
  };
}
