import {

  CognitoIdentityProviderClient,

  SignUpCommand,

  ConfirmSignUpCommand,

  ResendConfirmationCodeCommand,

  InitiateAuthCommand,

  RespondToAuthChallengeCommand,

} from "@aws-sdk/client-cognito-identity-provider";



// ======================================================

// CONFIGURATION

// ======================================================



const REGION = "ap-south-1";



const USER_POOL_ID = "ap-south-1_aIY55IC92";



export const CLIENT_ID = "5dnlm5n9i605hgsge6ntlco2a4";



// API Gateway

const PIN_API_URL =

  "https://ephbw57m20.execute-api.ap-south-1.amazonaws.com/pin";



const RESOLVE_LOGIN_API_URL =

  "https://ephbw57m20.execute-api.ap-south-1.amazonaws.com/resolve-login";



const REGISTRATION_STATUS_API_URL =

  "https://ephbw57m20.execute-api.ap-south-1.amazonaws.com/registration-status";



// Authenticated user profile endpoint

const PROFILE_API_URL =

  "https://ephbw57m20.execute-api.ap-south-1.amazonaws.com/profile";



// ======================================================

// GOOGLE SIGN-IN / COGNITO OAUTH + PKCE

// ======================================================



const COGNITO_DOMAIN =

  "https://familykit-mumbai-auth-20261219.auth.ap-south-1.amazoncognito.com";



const GOOGLE_OAUTH_SCOPES = "openid email profile";



const GOOGLE_PKCE_VERIFIER_KEY =

  "familykit_google_pkce_verifier";



const GOOGLE_OAUTH_STATE_KEY =

  "familykit_google_oauth_state";



// ======================================================

// GOOGLE REDIRECT URI

//

// Supports BOTH:

// /login

// /signup

// ======================================================



function getGoogleRedirectUri(

  redirectPath = "/login"

) {

  const safePath =

    redirectPath === "/signup"

      ? "/signup"

      : "/login";



  return `${window.location.origin}${safePath}`;

}



// ======================================================

// PKCE HELPERS

// ======================================================



function base64UrlEncode(bytes) {

  let binary = "";



  bytes.forEach((byte) => {

    binary += String.fromCharCode(byte);

  });



  return btoa(binary)

    .replace(/\+/g, "-")

    .replace(/\//g, "_")

    .replace(/=+$/g, "");

}



function createRandomUrlSafeString(

  byteLength = 64

) {

  const bytes = new Uint8Array(byteLength);



  crypto.getRandomValues(bytes);



  return base64UrlEncode(bytes);

}



async function createCodeChallenge(

  codeVerifier

) {

  const encoded =

    new TextEncoder().encode(codeVerifier);



  const digest =

    await crypto.subtle.digest(

      "SHA-256",

      encoded

    );



  return base64UrlEncode(

    new Uint8Array(digest)

  );

}



// ======================================================

// GOOGLE LOGIN / SIGNUP

// START OAUTH

//

// Login:

// startGoogleLogin("/login")

//

// Signup:

// startGoogleLogin("/signup")

// ======================================================



export async function startGoogleLogin(

  redirectPath = "/login"

) {

  const codeVerifier =

    createRandomUrlSafeString(64);



  const codeChallenge =

    await createCodeChallenge(

      codeVerifier

    );



  const state =

    createRandomUrlSafeString(32);



  // Store PKCE values temporarily.

  sessionStorage.setItem(

    GOOGLE_PKCE_VERIFIER_KEY,

    codeVerifier

  );



  sessionStorage.setItem(

    GOOGLE_OAUTH_STATE_KEY,

    state

  );



  const params =

    new URLSearchParams({

      response_type: "code",

      client_id: CLIENT_ID,

      redirect_uri:

        getGoogleRedirectUri(

          redirectPath

        ),

      identity_provider: "Google",

      scope: GOOGLE_OAUTH_SCOPES,

      state,

      code_challenge: codeChallenge,

      code_challenge_method: "S256",

    });



  window.location.assign(

    `${COGNITO_DOMAIN}/oauth2/authorize?${params.toString()}`

  );

}



// ======================================================

// GOOGLE LOGIN / SIGNUP

// COMPLETE OAUTH CALLBACK

//

// Login:

// completeGoogleLogin("/login")

//

// Signup:

// completeGoogleLogin("/signup")

// ======================================================



export async function completeGoogleLogin(

  redirectPath = "/login"

) {

  const params =

    new URLSearchParams(

      window.location.search

    );



  // Check OAuth error.

  const oauthError =

    params.get("error");



  if (oauthError) {

    throw new Error(

      params.get("error_description") ||

        `Google sign-in failed: ${oauthError}`

    );

  }



  // Get authorization code.

  const code =

    params.get("code");



  const returnedState =

    params.get("state");



  if (!code) {

    throw new Error(

      "Google sign-in did not return an authorization code."

    );

  }



  // Load saved PKCE values.

  const expectedState =

    sessionStorage.getItem(

      GOOGLE_OAUTH_STATE_KEY

    );



  const codeVerifier =

    sessionStorage.getItem(

      GOOGLE_PKCE_VERIFIER_KEY

    );



  // Validate state.

  if (

    !returnedState ||

    !expectedState ||

    returnedState !== expectedState

  ) {

    throw new Error(

      "Google sign-in security validation failed."

    );

  }



  if (!codeVerifier) {

    throw new Error(

      "Google sign-in session expired. Please try again."

    );

  }



  // Exchange authorization code for Cognito tokens.

  const body =

    new URLSearchParams({

      grant_type: "authorization_code",

      client_id: CLIENT_ID,

      code,

      redirect_uri:

        getGoogleRedirectUri(

          redirectPath

        ),

      code_verifier: codeVerifier,

    });



  const response =

    await fetch(

      `${COGNITO_DOMAIN}/oauth2/token`,

      {

        method: "POST",

        headers: {

          "Content-Type":

            "application/x-www-form-urlencoded",

        },

        body: body.toString(),

      }

    );



  let result = null;



  try {

    result =

      await response.json();

  } catch {

    result = null;

  }



  if (!response.ok) {

    throw new Error(

      result?.error_description ||

        result?.error ||

        `Unable to complete Google sign-in. Server returned ${response.status}.`

    );

  }



  if (!result?.access_token) {

    throw new Error(

      "Cognito did not return an access token."

    );

  }



  // Remove temporary PKCE data.

  sessionStorage.removeItem(

    GOOGLE_PKCE_VERIFIER_KEY

  );



  sessionStorage.removeItem(

    GOOGLE_OAUTH_STATE_KEY

  );



  // Get Google / Cognito user information.

  let userInfo = null;



  try {

    const userInfoResponse =

      await fetch(

        `${COGNITO_DOMAIN}/oauth2/userInfo`,

        {

          headers: {

            Authorization:

              `Bearer ${result.access_token}`,

          },

        }

      );



    if (userInfoResponse.ok) {

      userInfo =

        await userInfoResponse.json();

    }

  } catch {

    userInfo = null;

  }



  // Return Cognito tokens + profile.

  return {

    accessToken:

      result.access_token,

    idToken:

      result.id_token || null,

    refreshToken:

      result.refresh_token || null,

    expiresIn:

      result.expires_in || null,

    tokenType:

      result.token_type || null,

    email:

      userInfo?.email || "",

    name:

      userInfo?.name ||

      userInfo?.given_name ||

      "",

  };

}



// ======================================================

// COGNITO CLIENT

// ======================================================



export const cognitoClient =

  new CognitoIdentityProviderClient({

    region: REGION,

  });



// ======================================================

// STEP 1

// SIGN UP WITH EMAIL

// ======================================================



export async function signUpWithEmail(

  email

) {

  const normalizedEmail =

    email.trim().toLowerCase();



  if (!normalizedEmail) {

    throw new Error(

      "Email address is required."

    );

  }



  const signupPassword = (() => {
    const bytes = new Uint8Array(24);
    crypto.getRandomValues(bytes);
    return `F${Array.from(bytes, (byte) => (byte % 10)).join("")}a!`;
  })();
  sessionStorage.setItem(`familykit_signup_password:${normalizedEmail}`, signupPassword);

  const command =

    new SignUpCommand({

      ClientId: CLIENT_ID,

      Username: normalizedEmail,
      // Cognito requires a password for signup; FamilyKit uses the separate
      // four-digit custom PIN for login, so generate an unexposed password.
      Password: signupPassword,

      UserAttributes: [

        {

          Name: "email",

          Value: normalizedEmail,

        },

      ],

    });



  let response;
  try {
    response = await cognitoClient.send(command);
  } catch (error) {
    sessionStorage.removeItem(`familykit_signup_password:${normalizedEmail}`);
    throw error;
  }



  return {

    userSub:

      response.UserSub || null,

    userConfirmed:

      response.UserConfirmed || false,

    session:

      response.Session || null,

  };

}



// ======================================================

// STEP 2

// CONFIRM 6-DIGIT EMAIL OTP

// ======================================================



export async function confirmEmail(

  email,

  verificationCode,

  signUpSession

) {

  const normalizedEmail =

    email.trim().toLowerCase();



  const normalizedCode =

    verificationCode.trim();



  if (!normalizedEmail) {

    throw new Error(

      "Email address is required."

    );

  }



  if (

    !/^\d{6}$/.test(

      normalizedCode

    )

  ) {

    throw new Error(

      "Verification code must contain exactly 6 digits."

    );

  }



  const command =

    new ConfirmSignUpCommand({

      ClientId: CLIENT_ID,

      Username: normalizedEmail,

      ConfirmationCode:

        normalizedCode,

      ...(signUpSession

        ? {

            Session: signUpSession,

          }

        : {}),

    });

  let response;
  try {
    response = await cognitoClient.send(command);
  } catch (error) {
    const alreadyConfirmed = error?.name === "UserAlreadyConfirmedException" ||
      (error?.name === "NotAuthorizedException" &&
        /current status is confirmed/i.test(error?.message || ""));
    if (!alreadyConfirmed) throw error;
    return { session: null, alreadyConfirmed: true };
  }



  return {

    session:

      response.Session || null,

  };

}



// ======================================================

// STEP 3

// AUTOMATIC AUTHENTICATION AFTER OTP

// ======================================================



export async function completeSignupAuthentication(

  email,

  confirmationSession

) {

  const normalizedEmail =

    email.trim().toLowerCase();



  if (!normalizedEmail) {

    throw new Error(

      "Email address is required."

    );

  }



  const passwordKey = `familykit_signup_password:${normalizedEmail}`;
  const signupPassword = sessionStorage.getItem(passwordKey) ||
    sessionStorage.getItem("familykit_signup_password");
  if (signupPassword) {

    const passwordResponse = await cognitoClient.send(new InitiateAuthCommand({
      ClientId: CLIENT_ID,
      AuthFlow: "USER_PASSWORD_AUTH",
      AuthParameters: { USERNAME: normalizedEmail, PASSWORD: signupPassword },
    }));
    const result = passwordResponse.AuthenticationResult || {};
    if (!result.AccessToken) throw new Error("Cognito did not complete authentication.");
    sessionStorage.removeItem(passwordKey);
    sessionStorage.removeItem("familykit_signup_password");
    return {
      accessToken: result.AccessToken || null,
      idToken: result.IdToken || null,
      refreshToken: result.RefreshToken || null,
      expiresIn: result.ExpiresIn || null,
      tokenType: result.TokenType || null,
    };

  }

  if (!confirmationSession) throw new Error("Signup session expired. Please start signup again.");



  const command =

    new InitiateAuthCommand({

      ClientId: CLIENT_ID,

      AuthFlow: "USER_AUTH",

      AuthParameters: {

        USERNAME: normalizedEmail,

      },

      Session: confirmationSession,

    });



  const response =

    await cognitoClient.send(

      command

    );



  if (

    !response.AuthenticationResult

  ) {

    throw new Error(

      "Cognito did not complete authentication."

    );

  }



  const authenticationResult =

    response.AuthenticationResult;



  const accessToken =

    authenticationResult.AccessToken ||

    null;



  const idToken =

    authenticationResult.IdToken ||

    null;



  const refreshToken =

    authenticationResult.RefreshToken ||

    null;



  if (!accessToken) {

    throw new Error(

      "Cognito did not return an access token."

    );

  }



  return {

    accessToken,

    idToken,

    refreshToken,

    expiresIn:

      authenticationResult.ExpiresIn ||

      null,

    tokenType:

      authenticationResult.TokenType ||

      null,

  };

}



// ======================================================

// RESEND 6-DIGIT EMAIL OTP

// ======================================================



export async function resendVerificationCode(

  email

) {

  const normalizedEmail =

    email.trim().toLowerCase();



  if (!normalizedEmail) {

    throw new Error(

      "Email address is required."

    );

  }



  const command =

    new ResendConfirmationCodeCommand({

      ClientId: CLIENT_ID,

      Username: normalizedEmail,

    });



  return await cognitoClient.send(

    command

  );

}



// ======================================================

// STORE FAMILYKIT 4-DIGIT PIN

//

// UPDATED: Save both yourName and familyName.

//

// The backend obtains userId from the authenticated JWT.

// ======================================================



export async function storeFamilyKitPin(

  accessToken,

  pin,

  yourName,

  familyName,

  invitation,

  mobile

) {

  if (!accessToken) {

    throw new Error(

      "Authentication session is missing."

    );

  }



  if (

    !/^\d{4}$/.test(pin)

  ) {

    throw new Error(

      "PIN must contain exactly 4 digits."

    );

  }



  // Validate the registered personal name.

  const cleanYourName =

    typeof yourName === "string"

      ? yourName.trim()

      : "";



  if (!cleanYourName) {

    throw new Error(

      "Please enter your name."

    );

  }



  // NEW: Validate the registered family name.

  const cleanFamilyName =

    typeof familyName === "string"

      ? familyName.trim()

      : "";



  if (

    !cleanFamilyName ||

    cleanFamilyName.length > 100

  ) {

    throw new Error(

      "Family Name must be between 1 and 100 characters."

    );

  }



  const response =

    await fetch(

      PIN_API_URL,

      {

        method: "POST",

        headers: {

          "Content-Type":

            "application/json",

          Authorization:

            `Bearer ${accessToken}`,

        },



        // UPDATED: Send PIN, personal name and family name.

        body:

          JSON.stringify({

            pin,

            yourName: cleanYourName,

            familyName: cleanFamilyName,
            ...(mobile && { mobile }),

            ...(invitation && { invitation }),

          }),

      }

    );



  let result = null;



  try {

    result =

      await response.json();

  } catch {

    result = null;

  }



  if (!response.ok) {

    throw new Error(

      result?.message ||

        `Unable to save PIN. Server returned ${response.status}.`

    );

  }



  if (!result?.success) {

    throw new Error(

      result?.message ||

        "Unable to save PIN."

    );

  }



  return result;

}



// ======================================================

// CHECK FAMILYKIT REGISTRATION STATUS

//

// Used after Google authentication on the Signup page.

//

// The access token identifies the authenticated Cognito

// user. API Gateway validates the JWT and Lambda checks

// whether that Cognito "sub" already has a FamilyKit PIN

// record in DynamoDB.

//

// true  -> registration already completed

// false -> first-time Google signup

// ======================================================



export async function getRegistrationStatus(

  accessToken

) {

  if (!accessToken) {

    throw new Error(

      "Authentication session is missing."

    );

  }



  const response =

    await fetch(

      REGISTRATION_STATUS_API_URL,

      {

        method: "GET",

        headers: {

          Authorization:

            `Bearer ${accessToken}`,

        },

      }

    );



  let result = null;



  try {

    result =

      await response.json();

  } catch {

    result = null;

  }



  if (!response.ok) {

    throw new Error(

      result?.message ||

        `Unable to check registration status. Server returned ${response.status}.`

    );

  }



  if (

    !result?.success ||

    typeof result.registrationComplete !==

      "boolean"

  ) {

    throw new Error(

      "Invalid registration status response."

    );

  }



  return {

    registrationComplete:

      result.registrationComplete,

  };

}



// ======================================================

// LOGIN USERNAME RESOLVER

//

// Converts the email entered on the login page into

// the actual Cognito username.

//

// Native email account:

// email -> Cognito username

//

// Google federated account:

// email -> google_xxxxxxxxx

// ======================================================



export async function resolveLoginUsername(

  email

) {

  const normalizedEmail =

    email.trim().toLowerCase();



  if (!normalizedEmail) {

    throw new Error(

      "Email address is required."

    );

  }



  const response =

    await fetch(

      RESOLVE_LOGIN_API_URL,

      {

        method: "POST",

        headers: {

          "Content-Type":

            "application/json",

        },

        body:

          JSON.stringify({

            email:

              normalizedEmail,

          }),

      }

    );



  let result = null;



  try {

    result =

      await response.json();

  } catch {

    result = null;

  }



  if (

    !response.ok ||

    !result?.success ||

    !result?.username

  ) {

    throw new Error(

      "Incorrect email address or FamilyKit PIN."

    );

  }



  return result.username;

}



// ======================================================

// LOGIN STEP 1

// START FAMILYKIT CUSTOM PIN AUTHENTICATION

//

// IMPORTANT:

// This receives the ACTUAL Cognito username,

// not necessarily the email address.

// ======================================================



export async function startPinLogin(

  username

) {

  const cognitoUsername =

    username.trim();



  if (!cognitoUsername) {

    throw new Error(

      "Cognito username is required."

    );

  }



  const command =

    new InitiateAuthCommand({

      ClientId: CLIENT_ID,

      AuthFlow: "CUSTOM_AUTH",

      AuthParameters: {

        USERNAME:

          cognitoUsername,



        // Start directly with our

        // FamilyKit custom challenge.

        CHALLENGE_NAME:

          "CUSTOM_CHALLENGE",

      },

    });



  const response =

    await cognitoClient.send(

      command

    );



  if (

    response.ChallengeName !==

    "CUSTOM_CHALLENGE"

  ) {

    throw new Error(

      "FamilyKit PIN authentication could not be started."

    );

  }



  if (!response.Session) {

    throw new Error(

      "Cognito did not return an authentication session."

    );

  }



  return {

    challengeName:

      response.ChallengeName,

    session:

      response.Session,

    challengeParameters:

      response.ChallengeParameters ||

      {},

  };

}



// ======================================================

// LOGIN STEP 2

// SEND 4-DIGIT PIN TO COGNITO CUSTOM CHALLENGE

//

// IMPORTANT:

// Uses the same resolved Cognito username that was

// used to start the CUSTOM_AUTH session.

// ======================================================



export async function respondToPinChallenge(

  username,

  pin,

  session

) {

  const cognitoUsername =

    username.trim();



  if (!cognitoUsername) {

    throw new Error(

      "Cognito username is required."

    );

  }



  if (

    !/^\d{4}$/.test(pin)

  ) {

    throw new Error(

      "PIN must contain exactly 4 digits."

    );

  }



  if (!session) {

    throw new Error(

      "Authentication session is missing."

    );

  }



  const command =

    new RespondToAuthChallengeCommand({

      ClientId: CLIENT_ID,

      ChallengeName:

        "CUSTOM_CHALLENGE",

      Session:

        session,

      ChallengeResponses: {

        USERNAME:

          cognitoUsername,

        ANSWER:

          pin,

      },

    });



  const response =

    await cognitoClient.send(

      command

    );



  // ====================================================

  // SUCCESS

  // ====================================================



  if (

    response.AuthenticationResult

  ) {

    const authenticationResult =

      response.AuthenticationResult;



    const accessToken =

      authenticationResult.AccessToken ||

      null;



    const idToken =

      authenticationResult.IdToken ||

      null;



    const refreshToken =

      authenticationResult.RefreshToken ||

      null;



    if (!accessToken) {

      throw new Error(

        "Cognito did not return an access token."

      );

    }



    return {

      success:

        true,

      accessToken,

      idToken,

      refreshToken,

      expiresIn:

        authenticationResult.ExpiresIn ||

        null,

      tokenType:

        authenticationResult.TokenType ||

        null,

      session:

        null,

    };

  }



  // ====================================================

  // WRONG PIN

  // COGNITO GIVES ANOTHER CUSTOM CHALLENGE

  // ====================================================



  if (

    response.ChallengeName ===

    "CUSTOM_CHALLENGE"

  ) {

    return {

      success:

        false,

      wrongPin:

        true,

      session:

        response.Session ||

        null,

      challengeName:

        response.ChallengeName,

    };

  }



  throw new Error(

    "Unable to complete FamilyKit PIN authentication."

  );

}



// ======================================================

// COMPLETE FAMILYKIT PIN LOGIN

//

// Login flow:

//

// Email entered by user

//       ↓

// POST /resolve-login

//       ↓

// Actual Cognito username

//       ↓

// CUSTOM_AUTH

//       ↓

// FamilyKit 4-digit PIN

//       ↓

// Cognito tokens

// ======================================================



export async function loginWithFamilyKitPin(

  email,

  pin

) {

  const normalizedEmail =

    email.trim().toLowerCase();



  if (!normalizedEmail) {

    throw new Error(

      "Please enter your email address."

    );

  }



  if (

    !/^\d{4}$/.test(pin)

  ) {

    throw new Error(

      "Please enter your 4-digit FamilyKit PIN."

    );

  }



  // Resolve email to the actual Cognito username.

  const cognitoUsername =

    await resolveLoginUsername(

      normalizedEmail

    );



  let loginResult;

  try {

    // Start Cognito CUSTOM_AUTH with actual username.

    const loginStart =

      await startPinLogin(

        cognitoUsername

      );

    // Answer custom challenge using same Cognito username.

    loginResult =

      await respondToPinChallenge(

        cognitoUsername,

        pin,

        loginStart.session

      );

  } catch (error) {

    // Unknown accounts, wrong PINs and locked accounts must look identical.

    if (["NotAuthorizedException", "UserNotFoundException", "UserNotConfirmedException"].includes(error?.name)) {

      throw new Error(

        "Incorrect email address or FamilyKit PIN."

      );

    }

    throw error;

  }



  if (!loginResult.success) {

    throw new Error(

      "Incorrect email address or FamilyKit PIN."

    );

  }



  return loginResult;

}



// ======================================================

// GET FAMILYKIT PROFILE FROM AWS

//

// UPDATED: Returns both yourName and familyName.

//

// Uses the Cognito access token.

// The backend identifies the user from the validated JWT.

// ======================================================



export async function getFamilyKitProfile(accessToken) {
  if (!accessToken) {
    throw new Error("Authentication session is missing.");
  }
  const storedAccessToken = sessionStorage.getItem("familykit_access_token");
  let response;
  if (storedAccessToken === accessToken) {
    const { authenticatedFetch } = await import("./sessionManager.js");
    response = await authenticatedFetch(PROFILE_API_URL, { method: "GET" });
  } else {
    response = await fetch(PROFILE_API_URL, {
      method: "GET",
      headers: { Authorization: `Bearer ${accessToken}` },
    });
  }
  return readFamilyKitProfile(response);
}

export async function updateSignedInPin(details) {
  const { authenticatedFetch } = await import("./sessionManager.js");
  const response = await authenticatedFetch(PROFILE_API_URL, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(details),
  });
  const result = await response.json().catch(() => null);
  const confirmed = details.action === "verifyCurrentPin" ? result?.currentPinVerified : result?.pinUpdated;
  if (!response.ok || confirmed !== true) {
    throw new Error(result?.message || "PIN changes are unavailable. Please try again later.");
  }
}

export async function updateFamilyKitProfile(details) {
  const { authenticatedFetch } = await import("./sessionManager.js");
  const response = await authenticatedFetch(PROFILE_API_URL, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(details),
  });
  if (response.status === 404) {
    const result = await response.clone().json().catch(() => null);
    if (result?.success !== false) throw new Error("Saving profile details requires the updated profile service.");
  }
  return readFamilyKitProfile(response);
}

async function readFamilyKitProfile(response) {
  let result = null;
  try { result = await response.json(); } catch { result = null; }
  if (!response.ok) {
    throw new Error(result?.message || `Unable to retrieve profile. Server returned ${response.status}.`);
  }
  if (!result?.success) {
    throw new Error(result?.message || "Unable to retrieve FamilyKit profile.");
  }
  const fields = [
    "yourName", "familyName", "mobile", "email", "bloodGroup", "dateOfBirth", "height", "weight", "address",
    "instagramUrl", "facebookUrl", "linkedinUrl",
  ];
  return Object.fromEntries(fields.map((field) => [
    field, typeof result[field] === "string" ? result[field].trim() : "",
  ]));
}

// ======================================================

// CONFIG

// ======================================================



export const cognitoConfig = {

  region:

    REGION,

  userPoolId:

    USER_POOL_ID,

  clientId:

    CLIENT_ID,

};



export const apiConfig = {

  pinApiUrl:

    PIN_API_URL,

  resolveLoginApiUrl:

    RESOLVE_LOGIN_API_URL,

  registrationStatusApiUrl:

    REGISTRATION_STATUS_API_URL,

  profileApiUrl:

    PROFILE_API_URL,

};



// ======================================================

// FORGOT PIN API INTEGRATION

//

// These functions are additions only.

// Existing signup, Google login, Cognito PIN login,

// profile retrieval and configuration remain unchanged.

// ======================================================



const PIN_RESET_API_BASE =

  "https://ephbw57m20.execute-api.ap-south-1.amazonaws.com";



// Shared helper for Forgot PIN requests.

async function callPinResetApi(endpoint, payload) {

  const response = await fetch(

    `${PIN_RESET_API_BASE}${endpoint}`,

    {

      method: "POST",

      headers: {

        "Content-Type": "application/json",

      },

      body: JSON.stringify(payload),

    }

  );



  let result = null;



  try {

    result = await response.json();

  } catch {

    result = null;

  }



  if (!response.ok || result?.success !== true) {

    throw new Error(

      result?.message ||

        `PIN recovery failed. Server returned ${response.status}.`

    );

  }



  return result;

}



// ======================================================

// FORGOT PIN - STEP 1

// REQUEST EMAIL OTP

// ======================================================



export async function requestPinReset(email) {

  const normalizedEmail =

    String(email ?? "").trim().toLowerCase();



  if (

    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(

      normalizedEmail

    )

  ) {

    throw new Error(

      "Please enter a valid email address."

    );

  }



  return await callPinResetApi(

    "/pin-reset/request",

    {

      email: normalizedEmail,

    }

  );

}



// ======================================================

// FORGOT PIN - STEP 2

// VERIFY 6-DIGIT EMAIL OTP

// ======================================================



export async function verifyPinResetOtp(email, otp) {

  const normalizedEmail =

    String(email ?? "").trim().toLowerCase();



  const normalizedOtp =

    String(otp ?? "").trim();



  if (!normalizedEmail) {

    throw new Error(

      "Email address is required."

    );

  }



  if (!/^\d{6}$/.test(normalizedOtp)) {

    throw new Error(

      "Verification code must contain exactly 6 digits."

    );

  }



  const result = await callPinResetApi(

    "/pin-reset/verify",

    {

      email: normalizedEmail,

      otp: normalizedOtp,

    }

  );



  if (!result.resetToken) {

    throw new Error(

      "Verification token missing. Please request a new OTP."

    );

  }



  return result;

}



// ======================================================

// FORGOT PIN - STEP 3

// SET NEW 4-DIGIT PIN

// ======================================================



export async function resetFamilyKitPin(

  email,

  newPin,

  confirmPin,

  resetToken

) {

  const normalizedEmail =

    String(email ?? "").trim().toLowerCase();



  const normalizedNewPin =

    String(newPin ?? "").trim();



  const normalizedConfirmPin =

    String(confirmPin ?? "").trim();



  if (!normalizedEmail) {

    throw new Error(

      "Email address is required."

    );

  }



  if (!/^\d{4}$/.test(normalizedNewPin)) {

    throw new Error(

      "New PIN must contain exactly 4 digits."

    );

  }



  if (normalizedNewPin !== normalizedConfirmPin) {

    throw new Error(

      "New PIN and Confirm PIN do not match."

    );

  }



  if (!resetToken) {

    throw new Error(

      "Reset session is missing. Please verify your OTP again."

    );

  }



  return await callPinResetApi(

    "/pin-reset/reset",

    {

      email: normalizedEmail,

      newPin: normalizedNewPin,

      confirmPin: normalizedConfirmPin,

      resetToken,

    }

  );

}



/* ======================================================

   FAMILYKIT — AUTOMATIC COGNITO TOKEN REFRESH



   Supports:

   - FamilyKit PIN authentication

   - Google OAuth authentication

   - Existing Cognito refresh tokens



   Does not change existing login/signup flows.

====================================================== */



async function refreshWithCognitoApi(refreshToken) {

  const command = new InitiateAuthCommand({

    ClientId: CLIENT_ID,

    AuthFlow: "REFRESH_TOKEN_AUTH",

    AuthParameters: {

      REFRESH_TOKEN: refreshToken,

    },

  });



  const response = await cognitoClient.send(command, { abortSignal: AbortSignal.timeout(20000) });

  const result = response.AuthenticationResult;



  if (!result?.AccessToken) {

    throw new Error("Cognito did not return a new access token.");

  }



  return {

    accessToken: result.AccessToken,

    idToken: result.IdToken || null,

    refreshToken: result.RefreshToken || null,

    expiresIn: result.ExpiresIn || null,

  };

}



async function refreshWithOAuthEndpoint(refreshToken) {

  const body = new URLSearchParams({

    grant_type: "refresh_token",

    client_id: CLIENT_ID,

    refresh_token: refreshToken,

  });



  const response = await fetch(

    `${COGNITO_DOMAIN}/oauth2/token`,

    {

      method: "POST",

      signal: AbortSignal.timeout(20000),

      headers: {

        "Content-Type": "application/x-www-form-urlencoded",

      },

      body: body.toString(),

    }

  );



  const result = await response.json().catch(() => ({}));



  if (!response.ok || !result.access_token) {

    const error = new Error(

      result.error_description ||

      result.error ||

      "Unable to refresh Cognito session."

    );

    if (result.error === "invalid_grant") error.name = "SessionExpiredError";
    throw error;

  }



  return {

    accessToken: result.access_token,

    idToken: result.id_token || null,

    refreshToken: result.refresh_token || null,

    expiresIn: result.expires_in || null,

  };

}



export async function refreshCognitoSession(refreshToken) {

  if (!refreshToken) {

    throw new Error(

      "Refresh token is missing. Please log in again."

    );

  }



  // The existing app client has refresh-token rotation

  // disabled and ALLOW_REFRESH_TOKEN_AUTH enabled.

  try {

    return await refreshWithCognitoApi(refreshToken);

  } catch (error) {

    // Only try the OAuth refresh endpoint when Cognito

    // explicitly rejects the API refresh flow.

    // Network errors should not cause duplicate requests.

    const fallbackErrors = [

      "NotAuthorizedException",

      "InvalidParameterException",

      "InvalidParameterValueException",

    ];



    if (!fallbackErrors.includes(error?.name)) {

      throw error;

    }



    return await refreshWithOAuthEndpoint(refreshToken);

  }

}
