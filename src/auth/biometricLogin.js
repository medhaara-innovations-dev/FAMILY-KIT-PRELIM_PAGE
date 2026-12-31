import {
  CompleteWebAuthnRegistrationCommand,
  DeleteWebAuthnCredentialCommand,
  InitiateAuthCommand,
  ListWebAuthnCredentialsCommand,
  RespondToAuthChallengeCommand,
  StartWebAuthnRegistrationCommand,
} from "@aws-sdk/client-cognito-identity-provider";
import { CLIENT_ID, cognitoClient, resolveLoginUsername } from "./authService.js";
import {
  authenticationResponseToJson,
  creationOptionsFromJson,
  registrationResponseToJson,
  requestOptionsFromJson,
} from "./webauthnJson.js";

// Fingerprint / face login with Cognito passkeys (WebAuthn, USER_AUTH flow).
// The fingerprint never leaves the device: the device keeps a private key that only unlocks
// with the owner's fingerprint or face, Cognito keeps the public key and verifies every sign-in.
// The PIN always remains the fallback.
//
// This device remembers only which account switched fingerprint on here (account subject,
// email and passkey id), so the login screens know whether to offer the button. No tokens,
// PIN or family records are stored.

const DEVICE_KEY = "familykit_biometric_login";
// Cognito keeps a sign-in session for 3 minutes; use a prepared challenge for at most 2.5.
const PREPARED_LIFETIME_MS = 150 * 1000;

export class BiometricNotSetUpError extends Error {}

export async function isBiometricAvailable() {
  try {
    return Boolean(window.isSecureContext && window.PublicKeyCredential &&
      await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable());
  } catch {
    return false;
  }
}

export function getBiometricDevice() {
  try {
    const device = JSON.parse(localStorage.getItem(DEVICE_KEY));
    return typeof device?.subject === "string" && typeof device?.email === "string" ? device : null;
  } catch {
    return null;
  }
}

export function forgetBiometricDevice() {
  try {
    localStorage.removeItem(DEVICE_KEY);
  } catch {
    // Nothing stored.
  }
}

// ------------------------------------------------------
// Switching fingerprint on (Profile → Biometric Password)
// ------------------------------------------------------

// Step 1, after the PIN was confirmed: get the passkey options from Cognito. The access token
// must come from a PIN sign-in, which carries the Cognito scope these calls need.
export async function startBiometricSetup(accessToken) {
  const response = await cognitoClient.send(new StartWebAuthnRegistrationCommand({ AccessToken: accessToken }));
  if (!response.CredentialCreationOptions) throw new Error("Fingerprint setup could not be started.");
  return response.CredentialCreationOptions;
}

// Step 2, called directly from a button tap (browsers only show the fingerprint prompt after a tap).
export async function finishBiometricSetup({ accessToken, options, email, subject }) {
  let credentialId = null;
  try {
    const credential = await navigator.credentials.create({ publicKey: creationOptionsFromJson(options) });
    if (!credential) throw new Error("Fingerprint setup was cancelled.");
    await cognitoClient.send(new CompleteWebAuthnRegistrationCommand({
      AccessToken: accessToken,
      Credential: registrationResponseToJson(credential),
    }));
    credentialId = credential.id;
  } catch (error) {
    // InvalidStateError: this device already holds this account's passkey (this device's record
    // was cleared, e.g. with the browser data). Fingerprint login already works; just remember it.
    if (error?.name !== "InvalidStateError") throw error;
  }
  try {
    localStorage.setItem(DEVICE_KEY, JSON.stringify({ subject, email, credentialId }));
  } catch {
    // Fingerprint still works; the login screens just won't offer the button on this device.
  }
}

// Switching fingerprint off: delete this device's passkey from Cognito, then forget it here.
export async function removeBiometricSetup(accessToken) {
  const device = getBiometricDevice();
  if (device?.credentialId) {
    const { Credentials = [] } = await cognitoClient.send(new ListWebAuthnCredentialsCommand({ AccessToken: accessToken }));
    if (Credentials.some((item) => item.CredentialId === device.credentialId)) {
      await cognitoClient.send(new DeleteWebAuthnCredentialCommand({ AccessToken: accessToken, CredentialId: device.credentialId }));
    }
  }
  forgetBiometricDevice();
}

// ------------------------------------------------------
// Logging in with fingerprint
// ------------------------------------------------------

// Fetches the Cognito challenge before the tap, so the tap can open the fingerprint prompt
// straight away (iPhone Safari only allows the prompt right after a tap).
export async function prepareBiometricLogin(email) {
  const username = await resolveLoginUsername(email);
  let response;
  try {
    response = await cognitoClient.send(new InitiateAuthCommand({
      ClientId: CLIENT_ID,
      AuthFlow: "USER_AUTH",
      AuthParameters: { USERNAME: username, PREFERRED_CHALLENGE: "WEB_AUTHN" },
    }));
  } catch (error) {
    if (["NotAuthorizedException", "UserNotFoundException"].includes(error?.name)) throw new BiometricNotSetUpError();
    throw error;
  }
  const options = response.ChallengeParameters?.CREDENTIAL_REQUEST_OPTIONS;
  if (response.ChallengeName !== "WEB_AUTHN" || !options || !response.Session) throw new BiometricNotSetUpError();
  return { username, session: response.Session, options: JSON.parse(options), preparedAt: Date.now() };
}

export function isPreparedLoginFresh(prepared) {
  return Boolean(prepared) && Date.now() - prepared.preparedAt < PREPARED_LIFETIME_MS;
}

export async function completeBiometricLogin(prepared) {
  const credential = await navigator.credentials.get({ publicKey: requestOptionsFromJson(prepared.options) });
  if (!credential) throw new Error("Fingerprint login was cancelled.");
  const response = await cognitoClient.send(new RespondToAuthChallengeCommand({
    ClientId: CLIENT_ID,
    ChallengeName: "WEB_AUTHN",
    Session: prepared.session,
    ChallengeResponses: {
      USERNAME: prepared.username,
      CREDENTIAL: JSON.stringify(authenticationResponseToJson(credential)),
    },
  }));
  const result = response.AuthenticationResult;
  if (!result?.AccessToken) throw new Error("Fingerprint login could not be completed.");
  return {
    success: true,
    accessToken: result.AccessToken,
    idToken: result.IdToken || null,
    refreshToken: result.RefreshToken || null,
    expiresIn: result.ExpiresIn || null,
    tokenType: result.TokenType || null,
  };
}

export function biometricErrorMessage(error) {
  if (error instanceof BiometricNotSetUpError) {
    return "Fingerprint login isn't set up for this account any more. Use your PIN.";
  }
  if (error?.name === "NotAllowedError" || error?.name === "AbortError") {
    return "Fingerprint wasn't confirmed. Try again or use your PIN.";
  }
  if (error?.name === "NotAuthorizedException") return "Fingerprint login didn't work. Use your PIN.";
  return "Fingerprint login isn't available right now. Use your PIN.";
}
