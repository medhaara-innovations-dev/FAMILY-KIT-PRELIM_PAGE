# Testing checklist

Last verified: 2026-11-22. Formal end-to-end testing is Step 6. A dedicated test environment has not been verified. Confirm the testing strategy and environment isolation with the owner before running the checklist. No test script or tracked automated suite was found in the assessed checkout.

## Before testing

- Use owner-approved test accounts and synthetic data. Write tests only to an approved environment and avoid real family, contact or photo data.
- Review [feature status](05-FEATURE-SPECIFICATIONS.md), [API contracts](08-API-CONTRACTS.md), and [sign-in rules](10-AUTHENTICATION-SECURITY.md).
- For frontend changes, run `npm run build` with the locked dependencies. Use `npm ci` to set up an approved test workspace if necessary. Vite scripts are in [package.json](../package.json).

## Scenarios

| Area | Checks |
|---|---|
| Landing and responsive layouts | Check desktop, tablet and phone at both sides of relevant breakpoints. Verify keyboard navigation, focus, reduced motion, sticky headers, bottom navigation, deep links and readable validation. |
| Signup and email | Login link opens `/login` from the signup welcome screen. Check valid and invalid email, incorrect and expired OTP, resend, required profile names, PIN confirmation mismatch and successful profile creation. |
| Login, recovery and session | On mobile, tap a PIN box to open the device numeric keyboard. Check digit entry, correction, and access to Continue. Check wrong PIN, allowed retry, expiry and refresh, concurrent requests, logout, page reload, reused reset authorization, and consistent recovery messages. |
| Data isolation | Use two synthetic accounts. Verify list and item actions remain scoped, including photo confirmation and deletion. Check API rejection for missing credentials. |
| Inactivity lock | With a synthetic account, wait 10 minutes on a protected screen with an unsaved entry. Check activity resets the timer, background time counts, Escape cannot dismiss the lock, and reloading a locked tab still prompts for the PIN. Confirm an incorrect PIN keeps the screen locked and a correct PIN restores the same draft without reloading. Verify expired sessions return to login and public login and recovery pages are unaffected. |
| Family and photos | Required/optional fields, member list and edit, self vs member picture, JPG/PNG/WebP, wrong MIME type, oversized file, failed confirmation and removal. |
| Diary, notes and contacts | CRUD, refresh persistence, empty/error states, field bounds, session retry, valid category/role combinations, and concurrent Emergency cap enforcement. |
| Partial features | Check category search and navigation without implying record filtering. Verify visible UI states for calendar and AI placeholders. |
| Release | Confirm intended commit or Lambda revision, expected public origin, Gateway/S3 CORS, and approved smoke tests. |

## Step 6 test boundaries

| Setting | Planned checks |
|---|---|
| Local with mocked AWS dependencies | API validation and error handling, accepted PIN format, conditional creation, mocked email verification and registration transitions, OTP expiry and resend boundaries, per-OTP attempts, account-limit and recovery-counter persistence across state changes, single-use reset, mail failure cleanup and expected response shapes. Cover member create/read/update, the self sentinel, list handling, owner-key selection, and photo format, replacement and cleanup regressions. |
| Owner-approved isolated AWS environment | Use synthetic accounts, member records and photos. Verify email verification, registration, PIN creation and login, Google sign-in where configured, Gmail recovery delivery, old/new PIN consistency, existing-session policy, effective limits, profile synchronization and dashboard flows. Verify member create/read/update, two-account data isolation, photo upload and display, replacement, listing scale, API compatibility and frontend regressions. |

Before Step 6, confirm isolation, account and fixture scope, cleanup responsibilities and cost bounds with the owner. Use synthetic data throughout and keep production customer resources outside the test scope.

Record date, revision, environment, case, result, and gaps without sensitive payloads. Needs verification: designated test environment, account provisioning, coverage targets and cleanup procedures.

For responsive and PWA checks, build and serve with `npm run preview`. Check narrow phone and foldable widths, portrait and landscape tablet layouts, and wide desktop navigation. Check forms with the keyboard open and verify zoom, focus, safe-area spacing, and fixed navigation. On each supported install surface, open online first, install and launch in standalone mode, then test reopening offline and reconnecting. Check browser Cache Storage for build assets and the offline screen only. Real-device installation and private-data flows need browser verification.

See [user journeys](04-USER-JOURNEYS.md), [design system](03-UI-DESIGN-SYSTEM.md), and [deployment](11-DEPLOYMENT-GUIDE.md).

For scanner duplicate review, test renamed identical uploads, matching references across formats, different members and billing periods, cancelling the incoming upload, retaining both possible matches, replacement under the existing ID, stale revisions, repeat submissions and S3 cleanup failures. Confirm signed-in users cannot view or replace another account's records. Verify duplicate warnings at phone and desktop widths.

Check all ten Identity & Personal types under All Family and individual filters. Verify title-only family cards, available individual summaries, zero and multiple records, counts, preview navigation and untyped document access.

Test account-wide scanner duplicate warnings, original and edited identity comparisons, cross-profile replacement rejection, draft-only cancel, uncertain identity acknowledgment and version preservation. Use synthetic documents for authenticated verification once approved.
