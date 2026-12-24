
import { currentPinPass, PIN_PASS_HEADER, requestPinPass, usesPinPass } from "./pinPass.js";
import { forgetInstalledAccount } from "./installedAccount.js";
import { refreshCognitoSession } from "./authService.js";

// ======================================================
// FAMILYKIT SESSION MANAGER
// ======================================================

const ACCESS_TOKEN_KEY = "familykit_access_token";
const ID_TOKEN_KEY = "familykit_id_token";
const REFRESH_TOKEN_KEY = "familykit_refresh_token";

// Refresh 2 minutes before token expiration.
const REFRESH_BUFFER_MS = 2 * 60 * 1000;

// Prevent multiple simultaneous refresh requests.
let refreshPromise = null;
let refreshingToken = null;

// ======================================================
// DECODE JWT PAYLOAD
// This reads expiry information; it does not verify JWT.
// Cognito/API Gateway performs server-side validation.
// ======================================================

function decodeJwtPayload(token) {
  try {
    const payload = token.split(".")[1];

    if (!payload) return null;

    const normalized = payload
      .replace(/-/g, "+")
      .replace(/_/g, "/");

    const padded = normalized.padEnd(
      Math.ceil(normalized.length / 4) * 4,
      "="
    );

    return JSON.parse(atob(padded));
  } catch {
    return null;
  }
}

// ======================================================
// CHECK TOKEN EXPIRATION
// ======================================================

export function isAccessTokenExpired(
  token,
  bufferMs = REFRESH_BUFFER_MS
) {
  if (!token) return true;

  const payload = decodeJwtPayload(token);

  if (!payload || typeof payload.exp !== "number") {
    return true;
  }

  return Date.now() + bufferMs >= payload.exp * 1000;
}

// ======================================================
// READ STORED TOKENS
// ======================================================

export function getStoredAccessToken() {
  return sessionStorage.getItem(ACCESS_TOKEN_KEY);
}

export function getStoredSessionSubject() {
  return getAccessTokenSubject(getStoredAccessToken());
}

export function getStoredSessionIdentity() {
  const claims = decodeJwtPayload(getStoredAccessToken());
  return claims?.sub ? `${claims.sub}:${claims.auth_time ?? ""}` : null;
}

export function getAccessTokenSubject(token) {
  return decodeJwtPayload(token)?.sub;
}

export function getVerifiedAccountContacts() {
  const claims = decodeJwtPayload(sessionStorage.getItem(ID_TOKEN_KEY));
  if (!claims?.sub || claims.sub !== getStoredSessionSubject()) return {};
  const verified = (value) => value === true || value === "true";
  return {
    email: verified(claims.email_verified) ? claims.email : undefined,
    mobile: verified(claims.phone_number_verified) ? claims.phone_number : undefined,
  };
}

export function getStoredRefreshToken() {
  return sessionStorage.getItem(REFRESH_TOKEN_KEY);
}

// ======================================================
// SAVE UPDATED TOKENS
// ======================================================

export function saveSessionTokens(tokens) {
  if (!tokens?.accessToken) {
    throw new Error("Missing access token.");
  }

  sessionStorage.setItem(
    ACCESS_TOKEN_KEY,
    tokens.accessToken
  );

  if (tokens.idToken) {
    sessionStorage.setItem(
      ID_TOKEN_KEY,
      tokens.idToken
    );
  }

  if (tokens.refreshToken) {
    sessionStorage.setItem(
      REFRESH_TOKEN_KEY,
      tokens.refreshToken
    );
  }
}

// ======================================================
// CLEAR SESSION
// Call this only for explicit logout or a confirmed
// unrecoverable authentication failure.
// ======================================================

export function clearFamilyKitSession() {
  forgetInstalledAccount();
  sessionStorage.removeItem(ACCESS_TOKEN_KEY);
  sessionStorage.removeItem(ID_TOKEN_KEY);
  sessionStorage.removeItem(REFRESH_TOKEN_KEY);
  // Lock the Secure Vault (its key lives only in memory).
  if (typeof window !== "undefined") window.dispatchEvent(new Event("familykit:signout"));
}

// ======================================================
// REFRESH SESSION
// ======================================================

export async function refreshFamilyKitSession() {
  const refreshToken = getStoredRefreshToken();
  if (refreshPromise && refreshingToken === refreshToken) {
    return refreshPromise;
  }

  if (!refreshToken) {
    const error = new Error("Your session has expired. Please log in again.");
    error.name = "SessionExpiredError";
    throw error;
  }

  const refreshOperation = async () => {
    const tokens = await refreshCognitoSession(refreshToken);

    // Do not restore a session that was logged out
    // while the refresh request was in progress.
    if (getStoredRefreshToken() !== refreshToken) {
      throw new Error("Authentication session changed.");
    }

    saveSessionTokens(tokens);

    return tokens.accessToken;
  };

  const operation = refreshOperation();
  refreshPromise = operation;
  refreshingToken = refreshToken;

  try {
    return await operation;
  } finally {
    if (refreshPromise === operation) {
      refreshPromise = null;
      refreshingToken = null;
    }
  }
}

// ======================================================
// GET VALID ACCESS TOKEN
// ======================================================

export async function getValidAccessToken() {
  // If another request is already refreshing,
  // wait for it rather than using an older token.
  if (refreshPromise && refreshingToken === getStoredRefreshToken()) {
    return refreshPromise;
  }

  const accessToken = getStoredAccessToken();

  if (
    accessToken &&
    !isAccessTokenExpired(accessToken)
  ) {
    return accessToken;
  }

  return refreshFamilyKitSession();
}

// Mobile browsers can suspend timers while another app is in the foreground.
// Recheck on resume as well as periodically while the page is visible.
export function startSessionRefresh(onExpired) {
  let active = true;
  let pending = false;

  async function check() {
    if (!active || pending || document.hidden || navigator.onLine === false) return;
    const accessToken = getStoredAccessToken();
    const refreshToken = getStoredRefreshToken();
    if ((!accessToken && !refreshToken) || !isAccessTokenExpired(accessToken)) return;
    pending = true;
    try {
      await getValidAccessToken();
    } catch (error) {
      // Only a confirmed expiry ends the session. Transient failures retry
      // on the next foreground check or when connectivity returns.
      if (active && error.name === "SessionExpiredError" &&
          getStoredRefreshToken() === refreshToken && getStoredAccessToken() === accessToken) {
        onExpired();
      }
    } finally {
      pending = false;
    }
  }

  const events = ["focus", "pageshow", "online"];
  for (const event of events) window.addEventListener(event, check);
  document.addEventListener("visibilitychange", check);
  const timer = window.setInterval(check, 30000);
  void check();
  return () => {
    active = false;
    window.clearInterval(timer);
    for (const event of events) window.removeEventListener(event, check);
    document.removeEventListener("visibilitychange", check);
  };
}

// ======================================================
// AUTHENTICATED FETCH
//
// - Refreshes before sending an expired token
// - Retries once on HTTP 401
// - Does not retry other HTTP errors
// ======================================================

export async function authenticatedFetch(
  url,
  options = {}
) {
  const sendRequest = async (token) => {
    const headers = new Headers(options.headers || {});

    // Always use the current token.
    headers.set("Authorization", `Bearer ${token}`);
    const pinPass = usesPinPass(url) && currentPinPass();
    if (pinPass) headers.set(PIN_PASS_HEADER, pinPass);

    return fetch(url, {
      ...options,
      headers,
    });
  };

  let token = await getValidAccessToken();
  let response = await sendRequest(token);

  if (response.status === 401) {
    // Another request may already have renewed the token.
    const latestToken = getStoredAccessToken();

    if (
      latestToken &&
      latestToken !== token &&
      !isAccessTokenExpired(latestToken, 0)
    ) {
      token = latestToken;
    } else {
      token = await refreshFamilyKitSession();
    }

    response = await sendRequest(token);
  }

  // Protected originals: ask for the FamilyKit PIN once, then retry.
  if (response.status === 403 && usesPinPass(url)) {
    const body = await response.clone().json().catch(() => ({}));
    if (body.code === "PIN_REQUIRED" && await requestPinPass()) {
      response = await sendRequest(await getValidAccessToken());
    }
  }

  return response;
}
