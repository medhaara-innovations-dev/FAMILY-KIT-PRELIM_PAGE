# Authentication and security

Last verified: 2026-11-22.

## Cognito and sessions

- Active pool: `ap-southeast-2_XKEDA5qep`, referenced by frontend config and all six Gateway JWT authorizers. `ap-southeast-2_GCOtDIJFU` is also configured and additionally requires the name attribute. Its intended use needs verification.
- Both pools use email sign-in and auto-verification, the Cognito default email sender, password and EMAIL_OTP first factors, and MFA off. The PIN Lambda implements Define, Create and Verify Auth Challenge triggers.
- SPA clients permit custom, refresh-token, user-auth and SRP flows. User-existence error prevention is enabled. Access and ID token lifetimes are 60 minutes and refresh tokens last five days. Rotation was not returned in the observed config.
- [sessionManager.js](../src/auth/sessionManager.js) uses sessionStorage, checks expiry with a two-minute buffer, coalesces refresh and retries one 401. Browser decoding schedules refresh. Gateway verifies JWTs. Signup has a local profile cache. Family member and dashboard records should stay out of localStorage.

## PIN and email

Signed-in Reset PIN verifies the current PIN server-side and checks it again when saving a new PIN. The server limits attempts per account and conditionally updates the stored PIN to guard against concurrent changes. The demo code screen displays the saved mobile number when available and states that no SMS was sent. The code only advances the screen and does not grant authorization. A two-second success screen leads to separate new-PIN and confirmation screens. Forgot PIN retains its separate recovery flow.

When a fresh installed PWA launch requires the PIN for a remembered account, the app plays a muted intro before showing the PIN. Skipping the intro, reduced-motion preferences, and playback errors go straight to the PIN. The PIN gate remains active during playback.

The installed unlock screen submits after four digits and keeps PIN digits masked. It briefly shows the success state after verification before opening the app. Forgot PIN opens the existing recovery flow.

Signed-in screens lock after 10 minutes of inactivity, including time spent in the background. The lock obscures the screen and preserves the mounted page and draft in memory. It fills the screen in the look of the app's PIN unlock screen (same background gradient, brand row and PIN boxes): the FamilyKit logo and name, the centred "FamilyKit is locked" title and message, the PIN boxes and Unlock. Unlock uses the existing Cognito PIN challenge for the signed-in account and discards the proof tokens. The browser requires a fresh sign-in after five rejected PINs or a confirmed expired session. The lock is a browser privacy control and does not change API authorization or server-side session expiry.

Tracked code stores salted PBKDF2 verification material and allows five failed PIN attempts per Cognito challenge sequence. Across sessions, five consecutive wrong PINs (sign-in, unlock or the protected-document PIN check combined), each within 15 minutes of the previous one, pause PIN entry for 15 minutes. A correct PIN, a new PIN set through Forgot PIN, or 15 minutes without a wrong PIN resets the count (`ACCOUNT_MAX_FAILED_PINS`, `ACCOUNT_LOCK_SECONDS`, `FAILED_PIN_WINDOW_SECONDS`; the PIN record keeps `failedPinAttempts`, `lastFailedPinAt` and `pinLockedUntil`). Sign-in gives the same answer for a wrong PIN and a paused account; the signed-in PIN check (`POST /pin/step-up`) returns `PIN_LOCKED` with `lockedUntil`. Signup email uses Cognito. Tracked recovery sends email through Gmail using Secrets Manager at runtime. Recovery uses a five-minute OTP, up to five verification attempts and up to five sends per hour. Writes enforce expiry and verification state. The reset authorization is consumed when the PIN changes. Step 5 closed the reported source timing difference. Both handlers use the same 300-second OTP lifetime, 60-second resend cooldown and five verification attempts per OTP. Neither defines a separate failed-attempt reset timer. Reset authorization uses the remainder of the original OTP lifetime. The 60-second browser countdown starts after a generic acknowledgement, so delivery and exact server timing require verification. The live Lambda budget is 10 seconds and the two sequential mail-client timeouts are 15 seconds each. Delivery, cleanup and counter retention remain open Step 6 verification items. No timing values were changed.

## Fingerprint login (passkeys)

Added 2026-12-31. Users can log in and unlock the installed app with the device's own fingerprint or face unlock. It uses Cognito passkeys (WebAuthn) on the Mumbai pool `ap-south-1_aIY55IC92` (Essentials tier). The PIN always remains available.

- **Cognito settings (changed 2026-12-31, owner approved):** `Policies.SignInPolicy.AllowedFirstAuthFactors` is `PASSWORD`, `WEB_AUTHN`. The WebAuthn configuration (set with `SetUserPoolMfaConfig`, MFA stays `OFF`) uses relying party `family-kit-prelim-page.amplify.app` and `UserVerification` `required`. App client `familykit-mumbai-auth-client-20261219` also allows `ALLOW_USER_AUTH`. Nothing else changed; both update calls re-sent every existing setting.
- **Switching on:** Profile & Settings → Biometric Password. The existing Confirm your PIN dialog checks the PIN through the Cognito PIN challenge. Its access token (which carries the `aws.cognito.signin.user.admin` scope; Google sign-in tokens do not) calls `StartWebAuthnRegistration`. Then **Set up fingerprint** opens the device prompt and `CompleteWebAuthnRegistration` stores the public key in Cognito. The toggle shows "Not available on this device" when the device has no fingerprint/face unlock. Switching off confirms the PIN, deletes this device's passkey (`DeleteWebAuthnCredential`) and forgets it locally.
- **Logging in:** the login page shows **Login with fingerprint**. The installed app's unlock screen opens fingerprint first: "Welcome back", a large **Use fingerprint** card, "OR" and a **Use PIN instead** button (Forgot PIN? and Use another account stay below). Use PIN instead shows the usual PIN boxes and keypad, with **Use fingerprint** next to Forgot PIN? to switch back. Accounts without fingerprint on this device see only the PIN screen. Both appear only for the account that switched fingerprint on on this device (and on the login page only while no other email is typed). The app resolves the email with `POST /resolve-login`, starts `InitiateAuth` `USER_AUTH` with `PREFERRED_CHALLENGE` `WEB_AUTHN` before the tap (iPhone Safari only shows the prompt straight after a tap), then answers the `WEB_AUTHN` challenge. Cognito verifies the signature and returns the normal tokens, stored exactly as after a PIN login. The installed screen also checks the token subject.
- **Device storage:** `localStorage` key `familykit_biometric_login` holds only the account subject, email and passkey ID, so the screens know whether to offer fingerprint. No tokens, PIN, fingerprint data or family records. The fingerprint never leaves the device; Cognito keeps only the public key. Sign-out keeps the setting so the next login can use fingerprint.
- **Domain:** passkeys are bound to `family-kit-prelim-page.amplify.app`. They do not work on the preview address or localhost. Moving to familykit.in requires a new relying party, and users switch fingerprint on again (PIN keeps working).
- **Protected originals (2026-12-31, owner approved):** the PIN dialog for bank, saving scheme and identity originals opens fingerprint first (Confirm it's you, Use fingerprint, OR, Use PIN instead) for the device's fingerprint account. Fingerprint signs in again with the passkey and calls `POST /pin/step-up` with `{"method": "fingerprint"}` and that fresh token; the PIN service issues the usual 5-minute pass only for a FamilyKit sign-in (Cognito user scope, so not a Google browser session) from the last 120 seconds. The fresh token is used for that one call and discarded. Use PIN instead shows the existing PIN boxes, with Use fingerprint beside Forgot PIN?. See [Secure Vault](16-SECURE-VAULT.md).
- **10-minute inactivity lock (2026-12-31):** for the device's fingerprint account the lock shows "FamilyKit is locked", **Use fingerprint**, OR, **Use PIN instead**. Fingerprint runs the same session checks as the PIN unlock and a fresh passkey sign-in for the same account (subject checked); the installed app keeps the new tokens, the browser discards them, as with the PIN. Five wrong PINs still end in Sign in again. No server change.
- **Device testing:** fingerprint login, the unlock screen and protected originals were confirmed on the owner's Android phone; the inactivity lock and iPhone are untested on a real device.
- **Code:** [biometricLogin.js](../src/auth/biometricLogin.js), [webauthnJson.js](../src/auth/webauthnJson.js), [useBiometricLogin.js](../src/auth/useBiometricLogin.js), [LoginPage.jsx](../src/auth/LoginPage.jsx), [InstalledPinGate.jsx](../src/auth/InstalledPinGate.jsx), [InactivityLock.jsx](../src/auth/InactivityLock.jsx), [PinPassDialog.jsx](../src/components/PinPassDialog.jsx), [MyProfile.jsx](../src/MyProfile.jsx).

## Security requirements and risks

- Preserve JWT-derived ownership and data isolation. Use short-lived signed photo access and private storage. Use synthetic accounts for testing.
- Keep secrets, PIN verification values, email codes, tokens and personal records out of docs, commands shared with others, screenshots and logs.
- The PIN role carries a broad managed policy. Verify permissions before proposing least-privilege changes.
- Verify cross-session abuse controls, public identity response consistency, recovery timing, browser storage exposure, and log retention policy. A four-digit PIN makes server-side abuse controls important.
- Confirm Google sign-in support, intended second pool use, and shared-device sign-out policy with the owner.

## Open security findings

| Step 5B finding | Severity | Sanitized scope |
|---|---|---|
| SEC-01 | HIGH | Login identity disclosure |
| SEC-02 | HIGH | PIN and recovery attempt-limiting gaps |
| SEC-03 | HIGH | Broad PIN execution-role permissions |
| SEC-04 | MEDIUM | Recovery email timeout and cleanup risks |
| SEC-05 | MEDIUM | PIN reset consistency and session revocation policy |
| SEC-06 | MEDIUM | Profile photo validation and cleanup integrity |
| SEC-07 | MEDIUM | Family member listing scalability |
| SEC-08 | LOW | Input validation inconsistencies |

These findings are open and shared by the compared implementations. SEC-06 concerns the shared photo dependency. The static assessment did not test exploitation or production customer impact and did not confirm cross-account family member or photo access. Effective permissions and some runtime controls remain unverified. Adopting GitHub as the baseline resolves the source discrepancy only. See the [proposed remediation backlog](14-ROADMAP.md#security-remediation-backlog).

Sources: [authService.js](../src/auth/authService.js), [PIN handler](../backend/familykit-pin-service/lambda_function.py), [AWS inventory](07-AWS-INFRASTRUCTURE.md), and [testing checklist](12-TESTING-CHECKLIST.md).

Installed FamilyKit remembers only the sign-in email and Cognito subject on the device for PIN-only launch. PIN verification uses the existing server authentication flow and checks the returned subject before saving session tokens in sessionStorage. The installed app also locks when returning from the background. Explicit sign-out clears the remembered account.
