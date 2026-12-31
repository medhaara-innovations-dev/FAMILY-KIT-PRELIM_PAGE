# Secure Vault and data protection tiers

Status: approved direction (owner, 2026-12-24). Phase 1 implemented on branch `card-vault`, not deployed.

FamilyKit protects records in three tiers. The test for the top tier is: *could a stranger who holds only this item take money or open an account?*

| Tier | What | Protection | Lost features |
|---|---|---|---|
| 1. Vault (end-to-end encrypted) | Card number, expiry, CVV, card PIN, card front and back images; passwords, UPI PIN, MPIN, net-banking and trading logins; crypto seed phrases; optional locker and alarm codes | Encrypted in the browser with a key only the owner can unlock. FamilyKit, AWS, AI providers and family members cannot read it. | AI scanning, search, insights, sharing, server-side recovery |
| 2. Protected | Bank passbooks, cancelled cheques, statements, FD/RD receipts, PPF/NPS/EPF/SSY, Aadhaar, PAN, passport | Server-side encryption with a customer-managed KMS key, masked identifiers in lists, PIN re-check before showing the original, sharing only by explicit grant | None |
| 3. Standard | Investments, gold and assets, loans, income tax, other finance | Current protection | None |

Money category mapping: Cards → Vault. Bank Accounts and Saving Schemes → Protected. Investments, Gold & Assets, Loans, Income Tax and Other Finance → Standard.

## Phases

1. **Vault core and Card Wallet** (this branch): vault setup, unlock, recovery key, encrypted card items with front and back images, masked list, timed reveal, copy with clipboard clearing, delete, lock on idle. New Lambda, table and bucket. Money → Cards opens the Card Wallet.
2. **Passwords & PINs** in the vault, biometric unlock (WebAuthn PRF where supported), scanner refusal of payment cards so card images never reach an AI provider.
3. **Protected tier**: KMS key for the documents and scanner buckets, PIN re-check for originals in Bank Accounts, Saving Schemes and identity documents, optional cheque signature blur.
4. **Emergency access**: an owner nominates a trusted contact who can request vault access. Access is released after a waiting period (default 7 days) unless the owner declines. Requires a key-wrapping design reviewed separately.

## Cryptography (Phase 1)

All cryptography uses the browser Web Crypto API. No custom primitives.

- **Vault key (VK)**: random 256-bit AES-GCM key generated in the browser. It never leaves the device unencrypted.
- **Passphrase key**: PBKDF2-SHA-256, 600,000 iterations, 16-byte random salt, derived from the vault passphrase (minimum 8 characters, distinct from the login PIN). It wraps VK with AES-GCM.
- **Recovery key**: 160 random bits shown once as 32 Crockford Base32 characters in groups of four. A key derived from it with HKDF-SHA-256 wraps a second copy of VK.
- **Items**: each item is serialised to JSON and encrypted with VK using AES-GCM and a fresh 96-bit IV. The item ID is bound as additional authenticated data so ciphertext cannot be swapped between items.
- **Images**: resized in the browser (longest edge 1600 px, JPEG), then encrypted the same way with the item ID and side (`front`, `back`) as additional data, and uploaded as opaque bytes.
- **Session**: the unwrapped VK lives only in memory as a non-extractable `CryptoKey`. The vault locks after 5 minutes without activity, on tab hide for more than 60 seconds, on sign-out and on reload.

The server stores only salts, iteration counts, IVs, wrapped keys and ciphertext. Item labels such as "HDFC Visa •••• 1234" are inside the ciphertext, so the list is visible only after unlocking.

### Accepted limits

- A forgotten passphrase without the recovery key cannot be recovered. The only option is resetting the vault, which deletes its contents.
- A web app cannot block screenshots or screen recording. Revealed values hide after 30 seconds and the screen warns the user.
- FamilyKit does not make payments. Users copy details into the merchant's checkout. Paying through FamilyKit would require RBI authorisation and card tokenisation.
- Legal review of card storage (RBI guidance, DPDP Act) is required before public release.

## Backend (Phase 1)

Lambda `familykit-mumbai-vault` on the existing personal HTTP API `u3ikvf75o4` with the Mumbai Cognito JWT authorizer.

| Route | Purpose |
|---|---|
| `GET /vault` | Vault header (salt, iterations, wrapped keys, revision) or 404 |
| `PUT /vault` | Create the header, or replace it with a matching `expectedRevision` (passphrase change) |
| `DELETE /vault` | Reset: delete header, items and stored ciphertext objects |
| `GET /vault/items` | All encrypted items of the caller |
| `PUT /vault/items/{itemId}` | Create or replace one encrypted item (ciphertext up to 48 KiB) with optimistic revision |
| `DELETE /vault/items/{itemId}` | Delete one item and its ciphertext objects |
| `POST /vault/items/{itemId}/blobs` | Presigned upload (POST policy, up to 3 MiB, `application/octet-stream`) for `front` or `back` |
| `GET /vault/items/{itemId}/blobs/{side}` | Presigned download, 60 seconds |

Storage:

- DynamoDB `familykit-mumbai-vault`: partition `userId`, sort `recordId` (`VAULT` or `ITEM#<uuid>`), on-demand, point-in-time recovery, deletion protection.
- S3 `familykit-mumbai-vault-675396683164`: private, Block Public Access, SSE-S3, versioning off, objects under `<userId>/<itemId>/<side>`. No other function has access. CORS limited to the app origin.

Rules: ownership comes only from the JWT `sub`. Item IDs are UUIDs. Ciphertext fields must be base64 and within size limits. Request bodies and ciphertext are never logged. At most 200 items per user.

## Frontend (Phase 1)

- `src/vault/vaultCrypto.js`: key generation, wrapping, item and blob encryption.
- `src/api/vaultApi.js`: authenticated API client.
- `src/vault/vaultSession.js`: in-memory key, idle lock, photo resizing.
- `src/vault/CardWalletPage.jsx` at `/cards`: setup, unlock, list, add or edit, reveal, copy, delete, reset.
- Money → Cards opens `/cards`.

## Frontend (Phase 2: Passwords)

- **Passwords** is its own main category (tile on Categories, route `/passwords`), not a Money subcategory, because most logins are not financial and the category stays out of Access & Permissions.
- Password items live in the same vault and use the same key as cards. The decrypted item has `kind: "password"`; items without a `kind` (saved in Phase 1) are cards. The server cannot see the kind, so no backend change was needed.
- `src/vault/vaultShared.jsx`: setup, unlock, recovery and reset screens plus `useVaultItems(kind)`, shared by both pages.
- `src/vault/PasswordsPage.jsx`: list with search and type chips (Banking, Email, Social, Shopping, Wi-Fi, Government, Work, Other), add or edit with a generator, detail with timed reveal. Showing, copying or editing a password needs a recent passphrase check; the clipboard clears after 30 seconds. Website links open only for http and https.
- `src/vault/passwordTools.js`: unbiased generator, strength label, safe URL and search helpers (`node --test src/vault/passwordTools.test.mjs`).
- Cards and passwords share the 200-item vault limit.
- Still open from the original Phase 2 list: biometric unlock and scanner refusal of payment cards.

## Protected tier (Phase 3)

- **Which documents:** identity documents (category Identity & Personal, plus Bank Passbook) and Money documents that fall in Bank Accounts or Saving Schemes. The server uses the same first-match patterns as `moneyGroups` in `src/components/MoneyGrid.jsx`. Plain uploads have no category and stay Standard.
- **PIN pass:** `POST /pin/step-up` on the auth API checks the FamilyKit PIN with the account lockout (5 wrong PINs in a row, each within 15 minutes of the previous one, pause PIN entry for 15 minutes; 15 minutes without a wrong PIN or a correct PIN resets the count; a wrong PIN returns 403 `PIN_INCORRECT`, a paused account 429 `PIN_LOCKED` with `lockedUntil`) and returns a pass valid for 5 minutes. Since 2026-12-31 the body may instead be `{"method": "fingerprint"}`: the app signs in again with the device passkey and sends that fresh access token, and the route issues the pass only when the validated token is an access token with the `aws.cognito.signin.user.admin` scope (a FamilyKit sign-in, not a Google browser session) whose `auth_time` is at most 120 seconds old; otherwise 403 `FINGERPRINT_NOT_RECENT`. The fingerprint path does not touch the PIN count. The pass is `v1|sub|expiry` plus an HMAC from the KMS HMAC key `alias/familykit-mumbai-pin-pass`, so no Lambda stores a signing secret. It is held in memory only (`src/auth/pinPass.js`) and cleared on sign-out.
- **Enforced on the server:** the scanner refuses `GET /scans/{id}/original` and `POST /scans/{id}/aadhaar/reveal`, and connections refuses shared `view`/`download` of a Protected original, with `403 {"code": "PIN_REQUIRED"}` unless the request carries a valid pass in `X-FamilyKit-Step-Up`. For shared documents the viewer's own PIN is required.
- **Frontend:** `authenticatedFetch` sends the pass only to the document and connections APIs. On `PIN_REQUIRED` it opens `PinPassDialog` (same style as the upload dialog; the PIN goes into four digit boxes, the shared `UnlockPinBoxes` used by the lock screen, and a wrong PIN clears them and shows "Incorrect PIN."; when paused it shows "Too many wrong attempts…" with the time PIN entry opens again and keeps the boxes disabled, also when reopened; Forgot PIN? cancels the request and opens the Forgot PIN page) and retries once.
- **Encryption at rest:** the documents bucket uses the KMS key `alias/familykit-mumbai-documents` (rotation on, S3 Bucket Key on). Existing objects were re-encrypted in place; the bucket is not versioned, so no older copies remain. Key use is logged in CloudTrail.
- `backend/*/protected_access.py` is one module copied into the scanner, connections and auth Lambdas; `tests/test_protected_access.py` checks the copies match.
- Deploy with `scripts/deploy-mumbai-protected-tier.py` (`--dry-run` first). Each Lambda gets a rollback version before the update.
- **Not done:** cheque signature blur (needs image detection, planned separately).

## Emergency access (Phase 4)

- **Who:** one trusted contact, the FamilyKit account the owner is connected with (FamilyKit currently allows one connection). Grants are stored per contact (`EMERGENCY#GRANT#<contact>`) so more contacts can be added when multi-member connections arrive.
- **Keys:** the contact's device creates an RSA-OAEP 3072 key pair. The private key is kept only as an encrypted vault item (`kind: "emergency-identity"`) in the contact's own vault; the public key is published (`EMERGENCY#IDENTITY`). The owner re-enters their passphrase, and the browser seals the raw vault key to the contact's public key with the OAEP label `familykit-emergency:v1:<fingerprint>`. The server stores that envelope and can never open it.
- **Safety code:** both pages show 6 digits derived from the SHA-256 of the contact's public key. The owner confirms they match before sealing, so a substituted key would be noticed. If the contact's key changes (for example after a vault reset), the grant becomes `stale` and the owner must add them again.
- **Waiting period:** the owner chooses 1, 3, 7 or 14 days (default 7). A request sets `releaseAt`; repeat requests do not restart the clock. The owner gets a push alert (fixed text in the service worker, sent to all their devices regardless of topic choices) and can decline until `releaseAt`. After a decline the contact must wait 24 hours before asking again.
- **Release:** after `releaseAt`, `GET /vault/emergency/access` returns the envelope and the owner's encrypted items, and card photos are available through `/vault/emergency/items/{itemId}/blobs/{side}`. The contact's page is read-only. Access ends if the owner removes the contact or the family connection ends; anything the contact already viewed cannot be recalled.
- **Resets:** resetting a vault deletes that user's emergency records.
- **Known limit:** alerts are push only until Gmail OTP email works in Mumbai.
- Files: `src/vault/emergencyCrypto.js` (tests in `emergencyCrypto.test.mjs`), `src/vault/EmergencyAccessPage.jsx` (`/emergency-access`), vault Lambda routes under `/vault/emergency` (tests in `backend/FamilyKit-Vault/tests/test_emergency.py`), push Lambda `familykit.vault` entry point. Deploy with `scripts/deploy-mumbai-emergency-access.py`.

## Verification

- Crypto round-trip, tamper, wrong-passphrase and recovery tests (`node --test src/vault/vaultCrypto.test.mjs`).
- Lambda unit tests with fakes (`python -m unittest` in `backend/FamilyKit-Vault`).
- Manual check on phone and laptop before release. Deployment uses `scripts/deploy-mumbai-vault.py` after owner approval.
