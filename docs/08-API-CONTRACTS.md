# API contracts

The local Connections update adds `connectionId` to the active connection response. Either participant can submit that ID to authenticated `POST /family-connection/disconnect`. A single transaction retires the connection and updates both memberships. A fresh invitation uses a different family key, so prior document grants stay inactive. Previously issued download URLs can work until their expiry, and downloaded copies remain with the recipient.

## Web Push (pending release)

The Events API adds JWT-protected `POST /notifications/push`. The authenticated subject owns the subscription. Send JSON with action `status` and optional endpoint to receive enabled, publicKey and any saved topics. Use `save` with the browser subscription and topics array. Use `disable` or `test` with the current endpoint. Another account cannot read or update these settings. Actions `snoozes`, `snooze` (with the reminder `id` and `choice`: 10m, 1h, evening or tomorrow) and `unsnooze` (with `id`) need no endpoint and return the account's `snoozes` as `{ id, until }`. `POST /notifications/snooze` takes the single-use `code` of an alert without sign-in and snoozes that reminder for 10 minutes; it answers 410 when the code was used, expired or the phone signed out. Only the public VAPID key is returned. The Events API now accepts Bills, Documents and Notes as categories.

Last verified: 2026-11-22. Gateway routes and integrations were verified live. Payloads were reviewed in source. The deployed and tracked PIN and Family Members handlers have the same static contracts. Live requests remain untested. See the [reconciliation decision](07-AWS-INFRASTRUCTURE.md#lambda-source-reconciliation).

## Transport

The host pattern is `https://<api-id>.execute-api.ap-southeast-2.amazonaws.com`, with no stage prefix for `$default`. Protected routes use `Authorization: Bearer <access-token>`. JSON bodies use `Content-Type: application/json`. The direct photo upload instead sends S3 form data.

Gateway CORS allows the Amplify development origin, the authorization and content-type headers, each API's relevant methods, and OPTIONS. Credentialed CORS is disabled. PIN and Family Members return max age 0, the other four use 300 seconds.

## PIN and identity — gwy0jd7fs1

[PIN handler](../backend/familykit-pin-service/lambda_function.py) and [auth service](../src/auth/authService.js). Responses include `success` and commonly `message`.

| Method and path | Auth | Request | Success |
|---|---|---|---|
| POST /pin | JWT | `pin` string, `yourName`, `familyName`, optional `mobile` in +91 followed by 10 digits | 200, confirmation |
| GET /registration-status | JWT | No body | 200, `registrationComplete` boolean |
| GET /profile | JWT | No body | 200, `yourName`, `familyName` |
| PUT /profile | JWT | `yourName` and `familyName` are required. Optional profile fields are `mobile`, `email`, `bloodGroup`, `dateOfBirth`, `height`, `weight` and `address`. Email and mobile are profile contact details. The optional registration mobile is stored as a profile contact and does not change Cognito verification. | 200, owner profile fields. The updated GET handler returns the same fields. |
| POST /resolve-login | Public | `email` | 200, `username` |
| POST /pin-reset/request | Public | `email` | 200, generic acknowledgement |
| POST /pin-reset/verify | Public | `email`, `otp` string | 200, `resetToken` |
| POST /pin-reset/reset | Public | `email`, `newPin`, `confirmPin`, `resetToken` | 200, reset confirmation |

Owner profile changes use the deployed PIN Lambda and JWT-authorized `PUT /profile` route. The handler selects the existing owner record from the JWT subject, updates allowed profile attributes only, and preserves PIN credentials.

The signed-in Reset PIN flow uses the same authenticated route with an explicit action. `verifyCurrentPin` accepts `currentPin` and returns `currentPinVerified`. `changePin` accepts `currentPin`, `newPin`, and `confirmPin` and returns `pinUpdated` after updating the account's PIN. Both actions verify against the JWT subject's stored PIN.

## Family Members — qi5ggu1olj

The deployed PIN and Family Members Lambdas accept optional `instagramUrl`, `facebookUrl`, and `linkedinUrl` fields in profile writes and return saved links in profile responses. The client normalizes supported HTTPS profile links before sending them. An empty string clears a link, and an omitted field preserves its current value. Existing JWT routes and keys are reused. Live profile saves for these fields remain untested.

[Handler](../backend/FamilyKit-FamilyMembers/lambda_function.py) and [API wrapper](../src/api/familyMembersApi.js). All routes require JWT. The repository create handler requires `name`, `relationship` and a valid nonfuture `dateOfBirth` in `YYYY-MM-DD` format. Mobile is optional only for a Son or Daughter with a valid DOB who is under 18. A supplied mobile number must be valid. The same rule applies when updating relationship, DOB or mobile, using the existing value of an omitted field. Optional fields include `email`, `bloodGroup`, `height`, `weight`, `address` and `photoKey`. Creating a second Mother or Father, or changing a member to an occupied parent relationship, returns 409. Legacy member edits can still omit DOB. These constraints are deployed. Use the photo routes for upload. The tracked Family Members handler accepts `photoKey`, while the Profile Pictures handler uses `profilePictureKey` for confirmation and persistence. Compatibility between these fields needs verification.

| Method and path | Request | Success |
|---|---|---|
| GET /family/members | No body | 200, `members` array and `selfInsights` (the owner's Smart Insights choices) |
| POST /family/members | Member fields | 201, `member` object |
| GET /family/members/{memberId} | Path ID | 200, `member` object |
| PUT /family/members/{memberId} | Path ID and update fields | 200, `member` object |
| PUT /family/members/{memberId} with `insightChoice` | `{ "insightChoice": { "field", "value" } }` only; path `self` for the owner | 200, `insightChoices` for that person |
| DELETE /family/members/{memberId} | Path ID, no body | 200, `deleted: true`. Returns 404 for missing members, members outside the caller's partition, and `PROFILE#SELF`. |

When creating or editing a member with `relationship: "Other"`, include `relationshipDetail` with 1–80 characters after trimming. When changing to a standard relationship, omit the detail and the handler clears the stored value. The backend accepts this field. The updated form is local.

The repository returns HTTP 409 for duplicate checks during creation or edits to identifying fields. `DUPLICATE_MEMBER` blocks the save and identifies the existing owner-scoped member profile. Matching mobile numbers are blocked unless the profile being saved is a Son or Daughter under 18. The shared number alone does not require confirmation for those children. Clear duplicate profiles are still blocked. `POSSIBLE_DUPLICATE` returns matching member IDs and names for review. After confirmation, retry with `acknowledgedDuplicateMemberIds` containing the returned IDs. This field is request-only. A changed match set requires confirmation again. These backend checks are deployed.

**Smart Insights choices.** `field` is `sameName`, `sameFather` or `sameMother` (a list of up to 20 name spellings, each 1–256 characters, confirmed as the same person), `healthCovered` (boolean) or `inviteLater` (`YYYY-MM-DD`, today to 400 days ahead). An empty list, `false` or `""` removes the choice. The body must contain only `insightChoice`. The path `self` writes the owner's `PROFILE#SELF` record, creating it if needed; any other ID must be an existing member (404 otherwise), and the raw `PROFILE#SELF` path still returns 404. `updatedAt` is not changed. The Connections service shares only listed profile fields, so these choices are not visible to a connected member.

Member removal uses the deployed Family Members Lambda, the JWT-authorized DELETE route, CORS allowing DELETE for the application origins, and the execution role's table-scoped `dynamodb:DeleteItem` permission. The handler conditionally deletes only the caller's member record. It does not delete S3 objects or linked records. End-to-end removal has not been tested against live member data.

## Profile Pictures — a8h5fl7bi0

[Handler](../backend/FamilyKit-ProfilePictures/lambda_function.py) and [API wrapper](../src/api/profilePicturesApi.js). All routes require JWT and return 200 on success. Use the opaque `memberId`; browser code uses `PROFILE#SELF` for self photos.

| Method and path | Request | Success fields |
|---|---|---|
| POST /profile-picture/upload | JSON `memberId`, `contentType` | `success`, `memberId`, `profilePictureKey`, `upload` with S3 URL and form fields, `maxFileSize`, `expiresIn` |
| POST /profile-picture/confirm | JSON `memberId`, `profilePictureKey` | `success`, `message`, `memberId`, `profilePictureKey` |
| GET /profile-picture/photo | Query `memberId` | `success`, `memberId`, `hasPhoto` and, when present, `photoUrl`, `expiresIn` |
| DELETE /profile-picture/photo | JSON `memberId` | `success`, `message`, `memberId` |

## Diary, Notes and Important Contacts

All routes in this table require JWT. Create returns 201. List, read, update and delete return 200 on success.

| API | Resource and methods | Write body | Success payload |
|---|---|---|---|
| Diary `xjjpa0ph1m` | GET/POST `/diary`, GET/PUT/DELETE `/diary/{entryId}` | `entryDate` (YYYY-MM-DD) and nonempty `content`, plus optional `title` and `mood` | List `entries` and `count`, object `entry`, delete confirmation |
| Notes `kvi1br0fnl` | GET/POST `/notes`, GET/PUT/DELETE `/notes/{noteId}` | `content`, optional string `title` and boolean `reminder`. Edit accepts update fields. | List `notes` and `count`, object `note`, delete confirmation |

### Events

Events reuses HTTP API `kvi1br0fnl` and its Cognito JWT authorizer. [The handler](../backend/FamilyKit-Events/lambda_function.py) uses the authenticated subject for every read and write.

| Method and path | Result |
|---|---|
| GET /events | List the owner's event series and standalone events |
| POST /events | Create an event |
| PUT or DELETE /events/{eventId} | Update or delete the complete event or series |
| PUT or DELETE /events/{eventId}/occurrences/{occurrenceDate} | Reschedule or remove a single monthly or yearly occurrence using its original ISO date |

Writes accept a title, ISO start and end dates, optional category and notes, and an event type, all-day flag, and recurrence. Timed events use `HH:mm` in IST. A nonempty `reminderTime` displays a reminder in FamilyKit on the start date. `reminderDays` (`1`, `2`, `3` or `7`) moves it that many days earlier. A `kind` of `schedule` is listed in Schedules instead of the calendar and must start and end on the same day. `recurrence` also accepts `daily` and `weekly`; weekly needs `weekdays`, digits with Sunday as `0`, such as `135`. `repeatUntil` is the optional last day, and `memberId` and `memberName` say who it is for. A `kind` of `note` is a private one-time reminder and needs `noteId` and `reminderTime`; events and schedules made from a note also carry `noteId`. Updates that omit these optional fields keep the saved values. The Reminders filter includes reminders and special events with a reminder time. The deployed handler accepts monthly recurrence and a completion-only body such as {"completed":true} on existing PUT routes. For a recurring event, send that body to the occurrence route. Monthly repeats use the last day in shorter months and return to the original day when available. February 29 yearly events appear in leap years. Changing a series start date or recurrence clears occurrence overrides and completion history.
| Contacts `09ngtow570` | GET/POST `/contacts`, GET/PUT/DELETE `/contacts/{contactId}`, GET `/contacts/categories` | `name`, `category`, `role`, `mobileNumber`, optional `email`. List accepts optional `category` query. | List `contacts` and `count`, object `contact`, delete `deleted: true`, catalog `categories` with `name` and `roles` |

The repository Contacts update adds optional `relation` and `photo` (a JPEG thumbnail supplied as base64). `customRole` is required for `Other / Custom Role`. Pass `schema=2` to the categories endpoint for the expanded catalog and to the list endpoint for photos and paginated results. Use the returned `cursor` to request the next page. The deployed handler retains the authenticated owner's partition and existing Emergency contact limit.

Sources: [Diary](../backend/FamilyKit-Diary/lambda_function.py), [Notes](../backend/FamilyKit-Notes/lambda_function.py), [Contacts](../backend/FamilyKit-ImportantContacts/lambda_function.py), and [frontend wrappers](../src/api).

## Errors

Handlers commonly return 400 for invalid input, 401 for missing or invalid authorization, 404 for missing resources, and 500 for unexpected failures. Profile Photos can return 403 for a key outside the profile. Contacts can return 409 for conflicting writes or the Emergency limit. Body fields vary by endpoint, commonly `message` or `error`. Match the handler and wrapper instead of assuming a universal envelope. See [troubleshooting](15-TROUBLESHOOTING.md) and [data schema](09-DATABASE-SCHEMA.md).

### Document uploads

The Sydney HTTP API `qdks44cu0f` uses the existing Cognito JWT issuer and app client. `document_uploader` requires an access token and derives record ownership from its subject.

| Route | Purpose |
|---|---|
| GET /documents | List the caller's saved document records |
| POST /documents/upload | Return a 10-minute S3 upload form for a PDF, JPEG, or PNG |
| POST /documents/{documentId}/complete | Validate the uploaded file and selected `memberId`, then save the document record |
| GET /documents/{documentId}/download | Return a 60-second signed download URL for the caller's record |
| DELETE /documents/{documentId} | Delete the caller's file and remove it from the document inventory |

The upload flow accepts files up to 10 MiB. The app makes larger photos and PDFs smaller on the device before upload; the limits themselves are unchanged. The private `fk-documents-storage` bucket expires staging files under `uploads/` after one day. Saved records use the existing `Fkdocuments` keys `userId` and `documentid`. The API returns the sort key as `documentId`. Profile assignment accepts `PROFILE#SELF` or a member record belonging to the caller. Gemini extraction is pending.

Deletion leaves only the owner and document keys and a deleted flag in DynamoDB to prevent replaying an old upload completion. The uploader role has `s3:DeleteObject` on the existing staging and saved document prefixes and `dynamodb:UpdateItem` on `Fkdocuments`.

## Founding family connections

The local deployment template and Lambda are in `backend/FamilyKit-Connections`. Use the existing Cognito issuer and app client with the new HTTP API. The template creates a dedicated DynamoDB table and execution role. The Lambda checks account activation using a projected read of the existing PIN-record table. No PIN verification material is returned.

The table uses a single string partition key. `CONTROL` stores `mode` and `families`. `FAMILY#<uuid>` stores the first and optional second account. `USER#<sub>` enforces a single founding membership per account. `INVITE#<sha256>` stores the invitation state, expiry, and relationship in both directions. A link can be accepted once. Tokens are carried in a URL fragment and sent to the API in a request body.

The frontend is enabled by `VITE_FAMILY_CONNECTIONS_API_URL`. A new table defaults to closed until the control record is initialized. Set mode to founding with a starting count of zero for an empty table. The founding service enforces the 100-family cap transactionally. Before opening the pilot, enforce the same policy at the existing registration-completion boundary. The current PIN registration endpoint can independently activate an account, and the new service does not block that legacy path. Existing accounts are not automatically enrolled or migrated. This implementation does not alter document access.

The Sydney deployment uses Lambda and DynamoDB table `FamilyKit-Connections` and HTTP API `ammfp7dxh5`. The `$default` stage uses the existing Cognito JWT authorizer configuration. The deployed control record is closed with zero families enrolled. Local Vite is configured through the ignored development environment file. Amplify has not been configured for this service.

The PIN registration code supports an optional server-side capacity guard. When `FAMILY_CONNECTIONS_TABLE` is set, PIN creation and the founding slot claim are a single DynamoDB transaction. Invitation-based signup reserves the token for that account without connecting the profiles until explicit acceptance. The capacity guard is disabled while the Lambda environment variable is unset. The API's legacy enrollment route now returns an existing membership or defers enrollment to PIN registration.

The live PIN registration guard is enabled against `FamilyKit-Connections`. The control record is in founding mode. Localhost reads the live status. The hosted landing page has not been updated as part of this rollout.

New invitations use a manually shared link. Previously emailed invitations retain their verified-recipient checks. Invitations created from an existing managed profile carry its memberId and can be generated without a recipient email. Acceptance by the signed-in recipient links the original memberId. Only previously email-bound profile invitations can display existing profile suggestions through POST /invitations/review after verifying the recipient email. POST /family-connection/link-profile lets either connected account explicitly link one of its own existing profile cards to the connection. Linking preserves document ownership. A legacy connection can also link automatically when exactly one managed card matches the connected account's verified email and relationship. Unmatched or ambiguous cards remain available for explicit linking. POST /family-connection/profile-sharing stores the signed-in account?s choice of shared profile fields for the current connection. By default, accepting an invitation makes both accounts? current profile fields available to each other. Explicit sharing preferences override the defaults. Both sides receive short-lived URLs for the other?s account photo through the authenticated connection endpoint. Documents and sign-in email remain separate.

During founding mode, the public status endpoint exposes displayRemainingFamilies (100 minus completed family connections with two current enabled Cognito accounts) and remainingMemberSpots (200 minus enabled verified Cognito accounts). Superseded family records are excluded. Verified Google accounts are included. The Lambda caches the aggregate for up to 60 seconds per execution environment and omits the landing count when unavailable. The DynamoDB family count remains the source of truth for registration availability.

### Website contact form (`POST /contact`)

Public route (no sign-in) on Mumbai Connections API `kjfkkqpnk7`, handled by [contact_messages.py](../backend/FamilyKit-Connections/contact_messages.py).

- **Request** — JSON with only these keys: `topic` (required: `general`, `support`, `billing`, `business`, `privacy` or `grievance`), `name` (required, up to 100 characters), `mobile` (required, 10 digits starting 6–9), `email` (optional, up to 254; required for `privacy`), `company` (optional, kept only for `business`), `message` (required, 10–1000 characters), `website` (hidden field; must be empty).
- **200** — `{received: true, reference}`. `reference` is the first 8 characters of the message ID, upper case, and serves as the ticket number. A filled `website` field also gets `{received: true}` but nothing is stored or emailed.
- **400** — `{message}` naming the invalid field, or `Invalid request.` for unknown keys.
- **429** — more than 5 messages from the same caller address in the current hour.
- **Storage** — the Connections table. `CONTACT#<uuid>` holds `recordType: contactMessage`, `status: new`, `source: website`, `reference`, `createdAt` (epoch seconds), `topic`, `name`, `mobile`, optional `email` and `company`, `message`, and `emailStatus` (`pending`, `sent`, `failed` or `disabled`). `CONTACT_RATE#<sha256 of caller address>` holds `window` (hour number) and `sent`; the address itself is never stored.
- **Email** — after saving, Amazon SES (`sesv2 SendEmail`) sends a plain-text email from `CONTACT_FROM_EMAIL` to the address for the topic in `CONTACT_ROUTES` (JSON object of topic → address, with `default`). Subject: `[General|Support|Billing|Business|Privacy|Grievance] <name> · REF <reference>`. The body lists the details, the time in IST and the response deadline for the topic. Reply-To is the visitor's email when given. An email failure is logged and stored as `emailStatus: failed`; the visitor still gets their reference.
- **Reading messages** — the team inboxes, or the DynamoDB console: Connections table, scan with filter `recordType = contactMessage`.

### In-app problem report (`POST /support/report`)

Signed-in route (Cognito access token) on Mumbai Connections API `kjfkkqpnk7`, handled by `submit_report` in [contact_messages.py](../backend/FamilyKit-Connections/contact_messages.py).

- **Request** — JSON with only these keys: `section` (required, up to 120), `category` and `documentSection` (optional, up to 80), `description` (required, 10–2000), `device` (required, up to 120), `platform` (optional, up to 300), `screenshot` (optional `{data}`: base64 JPEG, at most 2 MB decoded).
- **200** — `{received: true, reference}`. **400** — `{message}` naming the invalid field. **401** — not signed in. **429** — more than 5 reports from the same account in the current hour.
- **Storage** — Connections table `REPORT#<uuid>`: `recordType: problemReport`, `status: new`, `source: app`, `reference`, `createdAt`, `userId`, optional `accountEmail`, the report fields, `hasScreenshot` and `emailStatus`. The screenshot is not stored; it is only attached to the email. `REPORT_RATE#<sha256 of user ID>` counts reports per hour.
- **Email** — raw MIME email through SES from `CONTACT_FROM_EMAIL` to the `support` address in `CONTACT_ROUTES`. Subject `[Problem] <name> · REF <reference>`; Reply-To is the account's verified email; the screenshot is attached as `screenshot-<reference>.jpg`.

### In-app feedback (`POST /support/feedback`)

Signed-in route on Mumbai Connections API `kjfkkqpnk7`, handled by `submit_feedback` in [contact_messages.py](../backend/FamilyKit-Connections/contact_messages.py).

- **Request** — JSON with only `rating` (required integer 1–5), `thoughts` (optional, up to 500), `tags` (optional list from Easy to use, Helpful reminders, Needs improvement, Organised Documents), `publicConsent` (optional boolean, default false) and `displayName` (required when `publicConsent` is true, 2–40 characters; ignored otherwise).
- **200** — `{received: true, reference}`. **400** — `{message}`. **401** — not signed in. **429** — more than 5 per account per hour.
- **Storage** — `FEEDBACK#<uuid>`: `recordType: feedback`, `source: app`, `reference`, `createdAt`, `userId`, optional `accountEmail`, `rating`, `tags`, optional `thoughts`, `publicConsent`, and when consented `displayName` and `testimonialStatus: pending`, plus `emailStatus`. Nothing is shown publicly unless `publicConsent` is true and the team changes `testimonialStatus` to approved. `FEEDBACK_RATE#<sha256 of user ID>` counts per hour.
- **Email** — SES to the `support` address in `CONTACT_ROUTES`. Subject `[Feedback] ★★★★☆ <name> · REF <reference>`; Reply-To is the account's verified email.

## Isolated document scanner

Property sale deeds and tax receipts can capture the printed property name, type, property ID, area with unit, and Khata number. Sale deeds also capture an explicit sale consideration. A tax receipt's amount paid remains a separate field and is not used as the card price.

Confirmed long insurance policies (13–144 PDF pages) can use a batched extraction path. The first 12 pages must establish the policy and its number. The remaining batches are read independently with one retry, and only verified batches contribute facts. The original is retained. The validation response includes absolute source pages for corroborated fields, conflicting field references, and unverified page ranges when present. A partial batch scan needs review. Other documents continue through the standard extraction path.

Medical extraction uses the existing scanner contract for prescriptions, lab reports, discharge summaries, and other medical reports. These types allow printed patient measurements, blood group, allergies and reactions, and existing conditions. Prescription medicine and lab result lines stay in source order. Discharge summaries include printed admission and discharge dates, diagnoses, procedures, discharge instructions, and follow-up. These records do not update profile measurements.

One patient's hospital or clinic papers uploaded together as a PDF of 2–40 pages (`medical_bundles.py`) are kept as one Medical Records document instead of being blocked. This applies only when grouping validation returns `different_types` or `separate_documents` for a non-policy PDF. The pages are then read in batches of 12, each with one retry, and every page gets a kind: Discharge Summary, Prescription, Lab Report, Scan Report, Medical Report, Hospital Bill, Blank, or Not medical. Each page also gets the printed patient name, facility and main date. The upload becomes a bundle only when every batch is readable, no page is Not medical, at least one page is a medical record, at least one page names the patient, and every printed patient name is the same person. Order, titles and initials are ignored when names are compared. When names differ, the upload stays blocked with `different_people`; otherwise a failed check leaves the original verdict. A bundle's validation is `single_document` with `medicalBundle: true` and `medicalSections` (`[{kind, from, to, date?}]`, consecutive pages of one kind; blank pages join the section before). Details are read with the existing schema from the discharge-summary pages, or else from the kind with most pages (scan reports use the Medical Report schema), up to 12 pages. When that read fails, the patient and facility found on the pages are kept for review. The original is retained unchanged.

Blood donation certificates (also donor cards and donation acknowledgements) are a dedicated Medical Records type, Blood Donation Certificate, with `donorName` (the subject used to suggest the family member), `bloodBank` (the name of the blood bank, centre, hospital or camp, without its address), `bloodBankCity` (its town or city), `bloodBankAddress` (its full printed address), `bloodBankPhone` (the phone printed for the blood centre, never the donor's), `donationDate` (the day the blood was donated, never a printing or validity date), `donationType` (only when printed, such as Voluntary or Replacement) and `bloodGroup` (only when printed for the donor). The blood centre's phone is the only contact detail returned; identity numbers are never returned. A Medical Report is no longer used for these certificates.

Document categories use the folder names users see: Identity & Personal, Education & Work, Money, Insurance, Bills & Renewals, Invoice & Warranties, Property, Medical Records, Legal, Other Documents, plus Vehicles and Family. Records and sharing permissions saved before the folders were renamed still hold the earlier names (Education & Career, Bills & Warranties, Property & Home, Health & Records, Legal & Family, and Finance for Money). The scanner (`category_names.py`), the Connections service (`dependent_sharing.py`) and the app (`documentCategoryLabels.mjs`) read every stored or requested category through one lookup that returns the current name, so those records need no migration. Responses always use the current names, and requests from older app versions that send an earlier name are accepted and saved under the current name.

Bills & Renewals holds recurring bills and Invoice & Warranties holds purchases, warranties and service records. New scans of a Utility Bill, or any Invoice & Warranties type that names a bill and no purchase or warranty, are saved as Bills & Renewals (`category_names.filing_category`). Bills saved earlier under Invoice & Warranties or Bills & Warranties stay as stored and are shown and shared as Bills & Renewals by the same rule in the app and the Connections service. Sharing has a Bills & Renewals scope. A sharing permission saved before this scope existed has no Bills & Renewals entry, so its Invoice & Warranties (earlier Bills & Warranties) entry still covers bills; once the owner saves permissions with a Bills & Renewals entry, that entry applies. Invoices and warranties keep the Warranties scope.

Both scanner entry points use the same academic routing rules and structured extractor. Recognized academic types require successful academic extraction before review. A broad Education & Work category also triggers academic extraction, with general filing available for non-academic career records.

Academic branch evidence can match across punctuation and equivalent initials. Marks memos, provisional certificates, and original degrees with a recognized qualification get a focused branch reread when the first pass does not establish a specialization. The reread requires printed evidence and does not infer a branch from subjects.

The upload picker normalizes PDF downloads before preview and upload. Scanner finalization also checks staged PDFs before writing the stored original, and processing normalizes previously stored PDFs before parsing or extraction. Normalization preserves clean PDFs and can unwrap a single complete PDF from a multipart download or remove surrounding response metadata. Incomplete PDFs and multipart downloads containing multiple PDFs must be uploaded again as a complete, single PDF.

The local SAM template in `backend/FamilyKit-DocumentScanner` defines a dedicated private S3 bucket, DynamoDB table, scanner Lambda and Cognito-protected HTTP API. The frontend enables `/documents/scanner` from Documents when `VITE_SCANNER_API_URL` is set to the new API output. Documents saved before scanner integration stay in their original system.

| Route | Purpose |
|---|---|
| GET /scans | List the caller's scanner records and their current status |
| POST /scans/upload | Issue a short-lived S3 upload form for PDF, JPEG or PNG |
| POST /scans/{documentId}/complete | Verify the original and the selected profile, then queue the scan |
| GET /scans/{documentId} | Read the existing scan result without invoking Bedrock |
| POST /scans/{documentId}/review | Save reviewed fields and file the draft under a validated family profile |
| GET /scans/{documentId}/original | Issue a short-lived download URL for the caller's file |

The API uses the verified Cognito subject as the owner. The scanner table keys are `userId` and `documentId`. Only the ownership check reads the existing family members table. Originals and scan results remain private to the uploader, including when filed under a managed profile. Upload limits are 10 MiB for PDF and 3.75 MB for images.

The DynamoDB stream starts the worker on a queued insert. A conditional transition from QUEUED to SCANNING prevents duplicate stream deliveries from issuing another model call. Nova 2 Lite runs via `global.amazon.nova-2-lite-v1:0` and may process outside Sydney. The worker validates and saves bounded extraction fields, including health policy details, covered people, Advisor Contact and Nominees. The scanner has ten strict Identity & Personal schemas for Aadhaar, PAN, driving licence, voter card, birth certificate, caste certificate, income certificate, bank passbook, passport, and ration card. Missing fields remain blank. PAN extraction maps the cardholder name, printed date of birth, PAN number, and optional father's name by meaning and layout. The review displays them in that order, retains printed captions when available, and uses semantic field keys for masking, reveal and duplicate checks. The targeted retry covers missing required PAN values and preserves readable results from the first pass. Company PAN cards use the company name, incorporation date, and PAN number. Incorporation is separate from date of birth, and no person is suggested for the company name. Company PAN uses the same masked display and owner-authorized Peek. The owner-scoped detail response masks PAN and includes canRevealPan when the full value is available. POST /scans/{documentId}/review with action revealPan returns the full number to the record owner on demand. Previously masked records remain masked unless a full PAN is supplied through review or a fresh scan. New driving licence scans show the holder name, printed relationship and relative name, full licence number, address, transport validity date, birth date, NT/TR type when the corresponding vehicle description is printed and readable, and blood group when explicitly printed. Review shows the code followed by that description in parentheses, omitting categories that only show a code or heading. The scanner preserves readable printed captions and omits unclear values. An unlabeled driving licence holder name ends at the first printed name line. Gemini makes one targeted recovery pass for missing licence fields and preserves any values accepted from the first pass. Older saved records retain their separate validity dates and vehicle classes. Ration cards preserve a names-only household roster. Aadhaar identifies the cardholder name, printed date of birth or birth year, Aadhaar number, address, and the father's name when explicitly stated, using meaning and visual context. Review uses printed captions when available. A new scan with no readable holder name requires the reviewer to enter it before saving. It preserves the existing masked-display and reveal contract. The local worker enforces per-type field allowlists for registered document types and selects up to five essential fields for unlisted documents. It returns a private draft filing suggestion with category, subcategory, and the printed subject. The client matches that subject against the signed-in user and their managed profiles using normalized names across spacing and word-order changes and a printed birth date when available. A shared word can suggest a profile when stronger evidence is unavailable. Missing or ambiguous matches require a manual choice. The prompt asks for masked identifiers and omission of authentication secrets. Existing scan results are read as saved. New unmasked Aadhaar scans store the full identifier in a separate attribute on the existing owner-scoped DynamoDB record, using the table?s existing encryption at rest. The authenticated POST /scans/{documentId}/aadhaar/reveal route returns it on demand. Normal detail responses return only the last four digits and a reveal availability flag. The scanner page shows the saved suggestions for review. In the review flow, users can correct extracted fields before filing and optionally create a private reminder through the existing Events API. Staging objects expire after one day. A failed or interrupted scan leaves the original available.

The scanner was deployed directly in Sydney to API Gateway `2ig3ifyd46`. The Lambda and table are named `FamilyKit-DocumentScanner`. The private originals bucket is `familykit-document-scanner-748348796658`. The ignored local Vite development environment points to the API. On 2026-11-30 the scanner and dependent sharing Lambda updates were deployed in Sydney. The review route uses the existing JWT authorizer, and the dependent sharing role can read the draft flag on the scanner table. Both deployed package hashes were verified and the review endpoint returned HTTP 401 for an unauthenticated request. Authenticated Bedrock extraction and review still require end-to-end verification. The updated review frontend was outside this backend release.

The scanner upload dialog requires preview before extraction and recommends a profile during review. The non-scanner upload retains explicit profile selection up front. Camera and image capture can combine multiple pages. With `reviewPending: true` on completion, the record is visible only through the owner's direct scan lookup or `GET /scans?drafts=1`. The regular list and dependent document shares omit drafts. After extraction, `POST /scans/{documentId}/review` validates the selected owner profile, category and related profiles, applies edits to the existing extraction schema, and makes the record visible in Documents. Related profiles are organizational links and grant no access. Older clients can continue to complete scans without the review flag. Existing scans without an assigned category remain under Other Documents. View retrieves saved details. DELETE /scans/{documentId} removes the original, staging object and scan record for the authenticated owner.


### Managed dependent sharing

The Connections API provides JWT-protected `/dependent-profiles` routes. Grants are scoped to the current connection, owner and member ID. Managed profiles support view or edit access to profile details and selected, existing, or current and future document access. `PROFILE#SELF` supports selected account documents with a display name for the recipient. The permissions response advertises `supportsDocumentActions`. A scoped grant includes the current `expectedRevision` and a `documentPermissions` map keyed by selected document ID with optional `download` and `share` actions. The document endpoint checks the requested action before issuing a short-lived signed URL. The app restricts its Download and Share actions; an inline original can still be copied by the viewer. Upload, replacement and deletion remain owner operations. Delegated profile edits use the original record and atomically record a bounded activity history. Linking a managed profile to its own account disables delegated edits. The current family model exposes one connected recipient. Shared-profile list and detail responses include short-lived photo URLs after validating the grant. The list also returns the accessible profile mobile number when present, so Call and WhatsApp can open directly from My Family.

For shared scanned documents, `POST /dependent-profiles/open` includes the original saved `category` and `subcategory` when available. It does not return extracted identity fields for categorization. The Connections execution role needs those two projected attributes on the scanner table before the handler is released.

`POST /dependent-profiles/document` accepts `action: "revealNumber"` for a scanned identity document covered by the caller's active grant. It returns `{ number }` for display only. PAN, Voter ID, Ration Card, Caste Certificate and Bank Details numbers come from the owner's scanner reveal action; Aadhaar needs the caller's own recent PIN pass (403 `PIN_REQUIRED` otherwise) and reads the stored number. Documents not shared with the caller, still in review or not ready return 404 without reading the number.

`POST /dependent-profiles/document` accepts `action: "checkAadhaarDuplicate"` with an owner-scoped `draftId`. The Connections handler reads a ready scanner draft and checks only scanned originals covered by the recipient's active grant. It compares the stored full Aadhaar number or an identical file checksum for a confirmed Aadhaar original. The response returns only a matching granted reference and the sender's display name, or a null duplicate. The endpoint never returns Aadhaar numbers or checksums. Its scanner-table GetItem policy permits only the keys and fields used for this comparison.

### Connected family events and contacts

Event writes support the optional boolean familyEvent, which defaults to false. The Connections API provides authenticated read-only family-connection/events and family-connection/contacts reads for the other account in the current connection. Only explicitly marked family events are included, with private notes and reminders omitted. Diary and Notes remain owner-scoped.

Invitation creation can return previewId for the public HTML and JPEG Open Graph endpoints under /invite-card. The acceptance token stays in the URL fragment. By default the thumbnail is branded and generic. If the inviter opts in, active invitations show their display name and account photo. Expired, cancelled, declined and accepted links serve a generic preview. The Lambda package includes Pillow and preview assets.


## Scanner field configuration observation

New scanner uploads undergo a grouping check before field extraction. The existing scan detail response can include a `validation` summary. `VALIDATION_BLOCKED` requires a new upload when grouping is uncertain or the file contains separate documents. A blocked scan remains an owner-only draft and cannot be filed. The client uses the existing delete route to discard that draft. PDF page coverage is checked against the page count read by `pypdf`, which must be bundled with the scanner Lambda. Existing upload limits still apply.

Phase 1 adds an opt-in observation mode for versioned scanner field configuration. With DOCUMENT_CONFIG_OBSERVE=1, the worker records internal field validation metadata for configured types. The current extraction prompt, review fields, filing rules, endpoints, and response shapes continue to apply. No confidence score or source page is inferred when unavailable. Older records remain readable. Phase 1 does not enable admin editing or automatic filing.


Document reconciliation can send expectedDocumentProfileName on a name-only profile update. The existing owner-scoped profile handlers condition the write on that name and append nameHistory atomically. Add Family Member accepts an optional documentDraftId to derive an owner-scoped stable member ID for retry safety. The scanner still validates ownership when the resumed draft is explicitly filed.

### Document attention summaries

The family tree status uses this endpoint. The Documents screens no longer call it.

`GET /scans?due=1` returns the normal list with `extracted`, `customFields` and `customFieldsRevision` added to each saved (READY, not a draft) document, as in `GET /scans/{documentId}` and with the same masking. Home uses it to find due dates with one request. Details are left out of a document when the reply would become too large or the record cannot be read; the app then requests that document on its own.

The document API refuses requests above its shared limit with 429. `src/api/retryBusy.mjs` sends a refused `/scans` or `/documents` request again up to four times after growing pauses. At most four reads run together, so a list of cards cannot use up the limit by itself.

GET /scans?attention=1 returns attention summaries for the authenticated owner's scanner records, plus a pending flag for scans still processing. Each document appears once with review and expiry reasons when applicable. Pending or stalled review drafts are excluded from saved upload totals. Expiry uses explicit stored validity or expiry dates and a UTC date comparison. DOCUMENT_EXPIRY_ALERT_DAYS accepts 0 through 365 and defaults to 30. Shared-document and ordinary upload responses retain their existing contracts.

Saved Identity & Personal scanner records can include an identitySummary on GET /scans. It contains the extracted type, available holder name, and at most the final four identifier characters. Existing records and list consumers do not require migration.

The saved identity preview reads the existing owner-authorized scanner original URL. The S3 CORS rule must allow GET for the existing app origins to render previews. Sharing uses a local copy through the system share sheet where supported. The signed URL is not shared.

Document review compares the extracted subject with the user's authorized filing profiles and requires an explicit member selection, including for exact matches. Multiple credible candidates remain selectable and manual filing is always available. Selecting a profile preserves the two names and files through the existing owner-validated member ID. This release adds no alias storage or profile writes.

Scanner drafts can include a category-independent people list in filingSuggestion. Entries contain the extracted name, the document role when available, a printed birth date or year when available, and a primary or related classification. Older drafts still use the subject, covered members and nominees. Both review steps use the same matcher over authorized filing profiles. Primary filing and each related link require selection, and the review route continues to validate every member ID. The scanner retains originalExtractedPeople on the owner-scoped record separately from user review edits. The people list does not grant document access or create profiles.

For registered Identity & Personal documents, the holder field also feeds the shared matcher. The scanner prefers a printed date associated with that holder and keeps explicitly identified joint holders selectable. Ration card household members can be suggested as related profiles. No document-specific rules are added to the name matcher.

A profile name that is a whole-component subset of the extracted name, or vice versa, can appear as a possible match in document review. A matching full birth date strengthens the suggestion and a conflicting date suppresses it. The user still selects the profile before filing.

Document review can explicitly keep or rename an existing profile through the existing name-history contract, continue with other authorized candidates, or leave an uncertain upload in the draft list. The existing Add Family Member form can receive the extracted holder name and a full birth date. A confirmed profile creation attempts to file the same draft using the member ID returned by the API. If filing fails, the draft can be resumed under the created profile.

Scanner draft review checks the confirmed member for duplicate files and record references. The existing review route can return HTTP 409 with duplicate.kind and candidate document IDs, types, dates and revisions. The client can retry with duplicateAction cancel, replace or keepBoth. Replace requires the target ID and revision. KeepBoth requires the reviewed candidate revisions and is unavailable for exact duplicates. Successful cancellation or replacement can report cleanupPending. Retry the same review request to retry cleanup. This contract applies to scanner review drafts. Legacy uploads use their existing contract.

Scanner review accepts duplicateAction check before profile selection. It reads the authenticated owner's active scanner records. Duplicate responses include authorized candidate member IDs and distinguish identical bytes, verified identity references and possible matches. Final review compares original and edited extraction and revalidates the destination and target revision. A replacement keeps the saved record ID and member ID. The cancel action closes only an incoming draft.

The scanner has an opt-in SSC and driving licence extraction pilot. Set DOCUMENT_EXTRACTION_PILOT=1 on the existing scanner worker or set the SAM DocumentExtractionPilot parameter to 1 in an isolated test environment. The default is 0. Pilot review rows use existing details with printed captions and stable field keys. The worker stores original field values, supported normalized values, reported source pages, model, and extraction timestamp in private pilotEvidence. User corrections update the existing extracted record separately. The pilot falls back to the existing path when its core fields are unavailable. Aadhaar and PAN keep their existing handlers. This pilot introduces no additional extraction endpoint.

With the extraction pilot enabled, all document types can retain evidence for accepted fields. Evidence cannot supply new values or restore masked identifiers. For unlisted types the response can contain up to sixteen essential details. Aadhaar, PAN, and policy payload contracts remain available, and the SSC and driving licence pilot retains its targeted rules.

### Dynamic field preservation

With DOCUMENT_EXTRACTION_PILOT enabled, the scanner keeps bounded additional facts separately from editable extracted fields. Additional fields retain their printed label, original value, page when available, and review status. Sensitive categories of values are excluded from this additional projection. The document detail response can include additionalFields and extractionOutcome. Existing scan states, editable field shapes, and save requests continue to work as before.

The Stage 1B candidate snapshot is private and is created before registered field projection when the pilot is enabled. It records model, time, detected type, source pass, original labels and values, semantic keys and source pages when provided, and an unverified status. It excludes sensitive candidates and counts omitted rows subject to per-pass size limits. Review edits do not update the snapshot. The detail API exposes extractionOutcome as complete, partial, empty, unknown_type, or failed alongside the existing scanStatus; older scans may still use earlier values or omit the field.

Stage 2A adds a private extraction run record and enriches eligible candidate rows in the existing snapshot. Candidate IDs are relative to the run and pass. Explicit model page references are unverified evidence. The legacy page attribute can also carry a label-and-value match and does not establish page coverage. The original document reference remains on the scanner record and with the archived version during replacement. No raw provider responses or evidence excerpts are stored. The existing review, save, and public outcome contracts continue to apply. The run record covers the initial model call and overall outcome. Specialist retries continue to use the same provider adapter and have no separate persisted run record yet.

With the extraction pilot enabled, Stage 2B stores a private classification proposal and the applied registry version. A classification marked supported has a bounded, internally consistent model-reported page reference and quotation. It has not been independently verified. The public unknown_type outcome remains compatible. Private field completeness can be tracked separately. Unregistered documents use the existing editable details shape for prioritized review facts and the existing additionalFields shape for separately filtered supporting facts. Registered specialist projections retain their current layouts and masking paths. The proposed title stays separate from the confirmed filing category. The private classification and its evidence metadata are excluded from scanner responses and handled alongside other extraction metadata during replacement.

Stage 2C adds bounded private page ranges and supporting runs. Sending a whole document to Converse does not confirm that every page was read. Actual coverage stays unknown unless attested independently of model field evidence. Save associates the run with the saved revision. Classification recovery and accepted SSC specialist projection can reference the corresponding supporting run. Existing records continue to open without these attributes.

Saved, ready Health Insurance policies can advertise policyDetailsSupported when the extraction pilot is enabled. The owner-authenticated review endpoint accepts an additionalPolicyDetails action from the saved detail view. It can return additionalFields or an HTTP 202 pending response. A private lease prevents overlapping requests from repeating the same model call. Cache identity includes the original object, revision, model, scope and configuration version. Completed empty results are reusable, and replacement invalidates the active cache. Initial policy extraction and normal review requests keep their existing behavior.

Stage 2C verification records private field-source references at the PAN, Aadhaar, driving licence and policy contact fallback merge points. An accepted retry value carries the retry run ID, while an unchanged field keeps its original source. Conflicting policy contact reads can be recorded without replacing the accepted value. Restricted values are omitted from this extra provenance. Retry responses that do not provide reliable field-page evidence remain without a page reference. Saved user corrections are tracked separately from extracted values.

### Additional scanner review fields

New Indian Driving Licence scans use the existing `extracted.details` rows for holder name, relative name with the printed relationship caption as its field label, date of birth, and full licence number. Printed classes are separate strings in `extracted.vehicleClasses`. Validities use `extracted.licenceValidity` entries with an ISO date and optional printed class or transport scope. The holder's printed `extracted.address`, when available, appears after validity. Missing values and unapproved fields are omitted. Reopened records use the saved values.

New PAN scans return only the available canonical name, father’s name, birth date, and PAN number entries in `extracted.details`, in that order. They do not return additional review fields.

The scanner confirms Aadhaar from the uploaded document before running its restricted extraction. Aadhaar uses the existing `extracted.aadhaar` structure for holder name, printed birth date or year, masked number suffix, address, and optional father's name. The full number remains separate and available through the existing owner-authorized reveal route. Aadhaar review and detail responses omit additional fields. Saved details come from the stored record.

For Aadhaar birth dates, the scanner prefers the printed field and parses year-last numeric dates day first. Full dates remain ISO strings in the API, and year-only values remain four digits.

Gemini and Bedrock route RC Books through the same vehicle registration extractor and identifier checks. Both providers also support dedicated extraction for Travel Ticket, Sale Deed, Property Tax Receipt, Prescription, Lab Report, Blood Donation Certificate, Affidavit, and Agreement. These paths return the existing review details and filing suggestion shapes. Printed captions are retained when available, unconfirmed types go through the existing validation warning, and unsupported document types keep general discovery. Prescription instructions and lab results are transcribed without medical interpretation.

Authorized scan details can include additionalFields with stable IDs, originalValue, and an optional correctedValue. POST /scans/{documentId}/review accepts optional additionalCorrections keyed by the IDs returned for that record. Source values remain separate. candidateDiagnostics reports the number of safety rejections and truncated candidates where available. The private candidate snapshot is omitted from browser responses.

The profile document viewer can opt into owner-only scanner version history using `GET /scans/{documentId}?versions=1`. The response adds `versionUploadedAt` and a `versions` list containing `versionId`, `fileName`, `mime`, `uploadedAt`, and `archivedAt`. Request a prior original with `GET /scans/{documentId}/original?version={versionId}`. The scanner verifies the signed-in owner and the version's parent before returning a short-lived download URL. The dependent-profile sharing API continues to authorize only the current shared original.

Passport uses the existing scanner classification, review, and save endpoints. A passport-specific pass validates page and region evidence before projecting the holder name, birth date, current passport number, issue date, expiry date, address, father's full name, mother's full name, optional spouse name, nationality, and the printed Sex or Gender designation, in that order. Sex or Gender is omitted if absent or unreadable. Printed captions are preserved when available. A confidently associated continuation page may omit the passport number. Conflicting readable numbers block review. Passport dates are stored as ISO dates. Saved passport details are read from storage and filtered to the approved fields without another model call.

Indian Voter ID (EPIC) uses the existing scanner endpoints and the Voter ID subcategory in Identity & Personal. Structured extraction shows only elector name, printed birth date, EPIC number, the related person's name with the relationship shown on the card, and address, in that order. Printed captions are preserved when readable. An age alone does not produce a birth date. The validated full EPIC number stays in the private scan record. Review and saved-detail responses expose only its last four characters and a reveal availability flag. The owner can peek at the full EPIC number with POST /scans/{documentId}/review and action revealVoterId. Matching front and back sides may omit the EPIC number on one side. Conflicting readable numbers block the scan.

Indian vehicle registration certificates use the RC Book subcategory in Vehicles. The scanner projects only the approved RC fields and checks page and region identifiers before review. Vehicle identifiers and any printed hypothecation and financier data stay on the authenticated document record. No Vehicle Asset or Loans record is created. RC finance information does not establish current loan status or an EMI schedule.

RC scans can include an optional vehicle purchase date when the original clearly documents the date of purchase or sale. It preserves the printed caption when present and remains separate from the registration, manufacture and validity dates.

Registration date recognition includes wording that identifies when the vehicle was registered in the current owner's name. The scanner retains the printed registration caption when available.

The RC date parser accepts printed month names with separators, such as `30-Sep-2020`, and stores complete dates in ISO format.

RC extraction preserves the printed caption for any readable approved field. Canonical field keys still identify values for storage, review and vehicle cards. When the RC has no caption for a value, the frontend derives its display text from the field key.

The scanner suggests Family / Ration Card for Indian Ration Cards. The scan review files them under Identity & Personal (it no longer offers Family), and records already saved under Family appear in Identity & Personal → Ration Cards. Dependent sharing checks Identity & Personal permission for them, including records saved under Family. Gemini discovery routes recognized Ration Cards to the dedicated extractor, which validates that all pages belong to one card. The scanner accepts the printed ration card number, head of family name, a names-only roster, address, and an explicit issue date. The private scan record keeps the validated number and review shows its last four characters. The existing filing flow uses one owner and explicitly confirmed related member links. Older saved cards expose only the approved fields on reopen.

Ration Card detail responses include `canRevealRationCard`. When the full card number is available, the owner can reveal it on demand using the `revealRationCard` action on the existing review endpoint.

The scanner suggests Family / Birth Certificate for Birth Certificates. The scan review files them under Identity & Personal, and records already saved under Family appear in Identity & Personal → Birth Certificates. Dependent sharing checks Identity & Personal permission for them, including records saved under Family. The scanner identifies the child name, birth date, mother's full name, father's full name, birth registration number, place of birth, printed gender, issue date, and issuing authority by meaning across civil certificate formats. If Gemini's first pass leaves fields missing, the scanner makes one dedicated recovery pass and retains values accepted from the first pass. Review shows those fields in that order, uses printed captions when available, and shows the full registration number as read-only. An absent child name can remain blank. Child-name provenance distinguishes extracted and user-entered values. The owner can change the child name of a saved certificate through the existing review endpoint without changing its family-member association or rescanning the original.

Bank passbooks, statements and cancelled cheques can be filed as Bank Details under Finance & Tax / Bank Accounts. The Identity & Personal Bank Accounts view references the same saved record. The scanner reads the account holder names, bank name, account number, IFSC, account type, branch, MICR, branch address, and explicitly indicated single or joint ownership. Review uses printed captions when available and omits fields that are missing or unclear. Normal review responses include the last four account digits. The owner can reveal the validated number through the existing review endpoint with the revealBankAccount action. Number-based duplicates use the existing confirmation and replacement flow.

Caste Certificates use the existing Identity & Personal category and Caste Certificate subcategory. Gemini discovery sends recognized caste and community certificates to the dedicated extractor, which confirms the type and returns the available approved fields in review order. Review preserves the printed relationship caption and masks the certificate number. When the full number is available, the detail response includes canRevealCasteCertificate and the owner can reveal it on demand with action revealCasteCertificate on the existing review endpoint. The holder is suggested through the existing family matching workflow and filing requires a selected profile. Review and save omit extra fields and do not calculate certificate expiry. Reopening reads the saved record.

Income Certificate and EWS Certificate use separate approved field lists under Identity & Personal. The scanner requires confirmation of the identified type before selecting its fields. Uncertain recognition returns the existing blocked scan state with the unverified_certificate verdict. Review and saved detail responses mask the certificate number and omit additional fields. The saved issue date, income year, validity year and explicit validity remain separate. The scanner does not generate expiry reminders for either type.

Insurance policy bonds use structured review fields for the policyholder or proposer, insurer, plan, insured members, inception and current coverage dates, premium and printed payment frequency, nominees, and advisor. When printed, `policy` also returns `premiumPayingTerm` and `lastPremiumDueDate`, which end the premium schedule. Motor (car, two-wheeler or commercial vehicle) policies also return `vehicleRegistrationNumber`, `vehicleMake` and `vehicleModel` in `policy`; Documents → Vehicles uses the registration number to place the policy with its vehicle, and attaches a policy without one to the policyholder's only vehicle of that type. Printed captions are retained when available. The saved policy detail view uses the existing on-demand extraction and revision-bound cache for member-specific pre-existing disclosures, coverage terms, check-up benefits, and insurer contacts. Valid source page references accompany those details when available.

`GET /scans?donations=1` lists the signed-in account's blood donations added without a certificate, newest first: `{ donations: [{ donationId, memberId, donationDate, place?, donatedFor, notes?, certificateId?, createdAt, updatedAt, revision }] }`. `POST /scans/{donationId}/review`, where `donationId` is the URL-encoded `_donation#<uuid>`, takes `action`:
- `saveBloodDonation` with `memberId`, `donationDate`, `place`, `donatedFor`, `notes`. A new ID (chosen by the app) adds the donation and never overwrites; `expectedRevision` edits it and keeps the linked certificate while the member is unchanged. The member must be Me or a family member the account manages.
- `deleteBloodDonation` with `expectedRevision`.
- `linkBloodDonationCertificate` with `certificateId`, a saved (not in review, not internal) scan of the same member.

Invalid input returns 400, a missing donation or certificate 404, and a stale revision 409. No new route was added; the existing scanner routes carry these requests.

`GET /scans?nominees=1` groups nominees from the signed-in account's saved and ready Insurance records. Each group contains the nominee name and links to associated policies with their titles, insurers, and printed nominee relationships where available. Drafts and nominee birth dates are excluded from the response. The Categories screen opens the Nominees page from this data.

Policy associations also return the saved nominee share and printed share caption when available. The Nominee Profile can still read the owner-authorized policy details for older API responses.

If Gemini's structured insurance summary is missing the advisor name or mobile number, the scanner runs the existing contact recovery pass. It keeps known values and accepts readable printed advisor or intermediary details and captions.

Academic documents share one scanner field contract across Gemini and Bedrock. Review orders the student and father names, qualification and explicitly printed specialization, full exam identifier, numeric aggregate, printed percentage or GPA, overall rank for rank cards, division, passing year, institution and locality, awarding body, and explicitly printed birth and issue dates. Study and transfer records can also show classes attended and study period. The scanner omits unsupported values, preserves meaningful printed captions, and does not calculate percentages or infer streams from subjects. The reported aggregate maximum must be printed. A review without a printed result can submit optional manualEducationResult, stored with manual provenance. Legacy calculated percentages and inferred streams are excluded from the review projection.

An explicitly printed district is separate from the institution locality. Review uses descriptive captions when a document uses sentence fragments, signer roles, or repeats a field value as a caption. Calculated percentages require the extracted overall maximum to be supported by quoted document evidence. An Intermediate group supported by quoted printed text takes priority over inference. A marks memo with no resolved Intermediate group receives one focused recovery pass for the printed group or core subjects. For marks memos and SSC certificates without a readable aggregate score on the first pass, the same recovery step checks for the printed score before falling back to the available result.

Household purchase invoices, manufacturer warranties and extended warranties use the existing Invoice & Warranties scanner routes. Gemini discovery routes these recognized types through the same dedicated household extractor as the legacy scanner. Each original scan stores its own structured products and optional warranty terms. An owner review sends householdDevices, one explicit existing asset ID or new choice per product, and keepSeparateWarranty when confirming existing coverage should coexist. The scanner transacts account-scoped internal asset records with the document review and retains one original per scan. Owner detail responses include device suggestions for drafts and linked originals and warranty terms for saved documents. Original download uses the existing authorized scanner route. Warranty dates are printed values only.

Service receipts use a separate Invoice & Warranties extraction contract. Recognition requires repair or maintenance evidence even when the receipt is headed Cash Receipt. Review shows readable customer and supplier details, the printed supplier phone, receipt date and number, complaint number, device identifiers, work and parts, charges, tax, final total, and explicit coverage or no-charge information. Each saved receipt can link to an existing product under the selected family profile. A unique compatible serial can match automatically, including a previously saved standalone invoice or warranty. Users can also select an existing product in review. Service receipts without a match remain standalone. The device detail response includes their reviewed fields separately from purchase amounts and warranty terms.

Purchase invoices keep seller address and phone, invoice-wide tax and total, and explicitly printed line-level amounts separately. Footers and column headings are not valid invoice field values.

New single-product invoice titles combine the printed buyer name, if available, with a short product description and “Invoice.” The full product name stays in the extracted details. Multi-product invoice titles use the buyer name and document type. Review preserves the confirmed invoice title on save.

When review omits householdDevices, a unique, compatible serial-number match under the same profile links the document to an existing device or pairs a saved standalone invoice and warranty. The original records are kept and the links are written together with the save. Documents without a safe match can still be filed independently.

Warranty scans may store the printed product purchase price in `extracted.products[].purchasePrice`. The extractor keeps it separate from warranty fees and coverage limits.

The owner-scoped scanner list accepts GET /scans?household=1 for device cards and the encoded asset ID as the household query value for device details. Detail responses resolve purchase values from the related product index and preserve distinct warranty terms and original IDs. POST /scans/{documentId}/review with action unlinkHouseholdDocument, assetId, and revision removes only that link under optimistic concurrency. Original files and other device links remain available. Replacing an original with existing household links requires preserving those associations.

DELETE /scans/{documentId} accepts an encoded household asset ID to delete the owner’s device. The scanner deletes the device and removes its links in one conditional transaction. Original files, saved records and links to other devices remain available. Repeating the request after deletion is safe.

Scanner document details include an owner-only `customFields` array of `{id, title, value}` entries and a `customFieldsRevision` concurrency token. The existing review endpoint accepts optional `customFields` when filing a draft. For saved records, send the full list and the current `customFieldsRevision` to update only the custom fields. Up to 20 fields are supported, with 100 characters per title and 1,000 per value. Replacing the original preserves existing entries and appends any entries added in the replacement review. Custom fields are kept separate from AI extraction and remain private to the document owner.

On 2026-12-06, the scanner custom-fields handler was deployed to `FamilyKit-DocumentScanner` in `ap-southeast-2` as a code-only update to `$LATEST`. AWS reported revision `2049c17a-34dd-4265-8239-868aa9811906` as Active with a Successful update and a matching package hash. The frontend release and authenticated end-to-end verification are pending.

## Budget

JWT-protected routes on the personal API, served by [FamilyKit-Budget](../backend/FamilyKit-Budget/README.md). Amounts are whole paise (`amountPaise`).

| Route | Request | Answer |
|---|---|---|
| `GET /budget?month=2026-12&months=6` | Up to 12 months ending at `month` | `{ month, budget: { amountPaise, since } or null, expenses }` with only the expenses the user may see |
| `POST /budget/expenses` | `expenseType`, `memberId` (individual), `category`, `title`, `amountPaise`, `date`, optional `notes`, `attachment`, `id` (a UUID, so a repeated save adds one expense) | `{ expense }` |
| `PUT /budget/expenses/{expenseId}` | Same fields. Leaving out `attachment` keeps it, `null` removes it | `{ expense }` |
| `DELETE /budget/expenses/{expenseId}` | — | `{ deleted }` |
| `GET /budget/expenses/{expenseId}/attachment` | `shared=1` for an expense entered by the connected account | `{ url, type }`, valid for a minute |
| `POST /budget/attachments` | `type`: JPEG, PNG, WebP or PDF, up to 10 MB | `{ id, url, fields }` for the upload |
| `PUT /budget/limit` | `month`, `amountPaise` (0 removes it) | `{ budget }` |
| `GET /budget/access`, `PUT /budget/access` | `{ individual, family }` | `{ connected, access }` |

An expense has `expenseId`, `date`, `expenseType`, `member` (`id`, `name`), `category`, `title`, `amountPaise`, `notes`, `visibility`, `mine`, `attachment` and `createdAt`. Account IDs, `enteredBy` and `paidBy` are not returned. An expense the user may not see answers 404, like one that does not exist.
