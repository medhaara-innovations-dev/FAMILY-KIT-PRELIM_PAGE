# FamilyKit design decisions

Append approved decisions in ascending order. Preserve earlier entries. The latest applicable decision takes precedence over [DESIGN_RULES.md](DESIGN_RULES.md) and approved screen references. Decisions apply to the scope stated in each entry.

## D-001 · 2026-11-30 · Adopt the strict UI workflow

- **Decision** — Use the owner-provided UI workflow as recorded in [DESIGN_RULES.md](DESIGN_RULES.md). Preserve approved screens, reuse approved tokens and components, and check phone and laptop layouts together. Ask for explicit approval when the rules leave a choice open.
- **Why** — Keep implementation consistent with the approved FamilyKit design and make new design choices visible to the owner.
- **Replaces** — No earlier numbered decision. The [design audit](03-UI-DESIGN-SYSTEM.md) remains the source for the verified design inventory.

## Entry format

```text
D-### · YYYY-MM-DD · Title
Decision:
Why:
Replaces:
```

## D-002 · 2026-11-30 · Use the circular Documents category grid

- **Decision** — Display the nine Documents categories in the owner-provided three-column circular icon layout, using existing category colours. For Identity & Personal, show the number of registered types below the label and the distinct supported types uploaded for the selected family filter in the badge. Keep the existing document counts for the other categories until their type counts are defined.
- **Why** — Match the Documents reference while introducing type coverage one category at a time.
- **Replaces** — The list layout on the Documents category overview. Subcategory and document detail layouts retain their existing patterns.

## D-003 · 2026-11-30 · Confirm uncertain document filing matches

- **Decision** — Preselect a unique exact holder match when there is no birth date conflict. Suggest close matches for explicit confirmation. Use the existing review dialog and profile selector for missing or unmatched names, with explicit confirmation before discarding an unmatched draft.
- **Why** — Reduce manual filing while keeping uncertain documents out of the wrong profile.
- **Replaces** — Exact-name-only suggestions in document review.

## D-004 · 2026-11-30 · Restore exact-match document filing

- **Decision** — Restore the previous exact-name profile suggestion and standard profile selector. Remove close-match suggestions and the new missing-name and unmatched-name prompts from review.
- **Why** — The owner requested undoing the latest matching change.
- **Replaces** — D-003.

## D-005 · 2026-11-30 · Restore the pre-Aadhaar-field baseline locally

- **Decision** — Restore the affected Documents and scanner files to commit `a348156`, the version before Aadhaar extraction was narrowed to four fields.
- **Why** — The owner requested a rollback to that point.
- **Replaces** — The later Documents grid and matching decisions for the restored local implementation. The earlier decisions remain in the log.

## D-006 · 2026-11-30 · Show document type coverage across all categories

- **Decision** — Use the approved three-column circular icon grid on the Documents overview. Each category shows its supported type count and a badge for distinct registered types uploaded for the selected family filter.
- **Why** — Show category coverage without counting duplicate uploads twice.
- **Replaces** — The Documents overview list restored by D-005. The scanner and document-detail rollback still applies.

## D-007 · 2026-11-30 · Review possible document name variations

- **Decision** — Add a name difference notice to the existing document review for plausible matches. Show the scanned and profile names separately. Require confirmation before filing to a suggested profile. In this step the customer can retain the profile name and file the document, or choose another profile.
- **Why** — Help customers distinguish name variations from different people without changing profile data.
- **Replaces** — The exact-match-only suggestion rule in D-004 for document review. Automatic renames, profile creation, and merges remain outside this step.

## D-008 · 2026-11-30 · Reconcile document names with explicit confirmation

- **Decision** — Offer a confirmed rename or the existing add-family-member form from the document review. Retain the original document and audit the prior profile name. Resume the same upload for explicit filing.
- **Why** — Resolve name differences without bypassing profile validation or asking for a second upload.
- **Replaces** — The first-step limit in D-007. Existing-name filing remains available.

## D-009 · 2026-12-01 · Lock signed-in sessions after ten minutes of inactivity

- **Decision** — Use the existing idle deadline on refresh and foreground return. Skip the installed-app launch PIN gate when a resumable session is present. Use the login PIN box style on both unlock screens.
- **Why** — Let users return to a signed-in session without another PIN prompt before the idle deadline.
- **Replaces** — Immediate locking on installed-app foreground return or reload with a resumable session.

## D-010 · 2026-12-01 · Show uploaded document totals on Documents cards

- **Decision** — Use the approved bordered circular-icon cards. Count distinct uploaded records in the selected family scope. Reserve badges for actionable documents and remove the previous type-coverage badge.
- **Why** — Make uploaded counts clear and keep status badges meaningful.
- **Replaces** — The displayed type counts and badges from D-006.

## D-011 · 2026-12-01 · Show actionable documents in the Documents overview

- **Decision** — Count distinct actionable scanner records in each category badge and the selected-scope attention banner. Include completed drafts awaiting review and documents with expiry dates within the configurable 30-day window. Keep draft counts separate from saved upload totals.
- **Why** — Direct users to records that need attention and preserve the uploaded document count.
- **Replaces** — The reserved badge behavior in D-010. Uploaded record totals continue to apply.

## D-012 · 2026-12-01 · Group Identity and Personal records by document type

- **Decision** — Show one tile for each of the ten supported Identity and Personal document types. Empty types show the icon and heading. Populated types show the available holder, relationship and masked identifier. Opening a type shows its matching records for the selected family scope.
- **Why** — Make the document inventory visible before uploading and keep repeat uploads under the same heading.
- **Replaces** — The flat Identity and Personal record list.

## D-013 · 2026-12-01 · Preview saved identity document pages

- **Decision** — Open a page preview from saved identity scanner records. Use the existing owner-authorized original URL, show one page per image or PDF page, and label two-page Aadhaar previews Front and Back. Use the existing category card and action styles.
- **Why** — Make saved document sides visible without a separate upload or download.
- **Replaces** — The generic scanner action card as the entry point for saved identity records.

## D-014 · 2026-12-01 · Confirm document profile matches before filing

- **Decision** — Use one client-side matcher over authorized filing profiles. Show both names for suggested matches and require an explicit profile choice. Keep manual filing available and leave profile names unchanged. Alias persistence requires separate approval.
- **Why** — Reduce filing effort without assuming that similar names identify the same person.
- **Replaces** — Automatic preselection and the name reconciliation actions within document review.

## D-015 · 2026-12-01 · Review people named in any scanned document

- **Decision** — Use one name matcher for primary and related people in every scanner category. Show document roles in the existing review controls and require an explicit choice for each profile link.
- **Why** — Keep filing and related links under the user's control when a document names several people.
- **Replaces** — Automatic suggestions selected in Review Connections. The confirmation and privacy requirements of D-014 still apply.

## D-016 · 2026-12-01 · Resolve document identity in review

- **Decision** — Reuse the document review notice for same person, different person, and uncertain choices. Allow an explicitly confirmed audit-backed name update. Reuse Add Family Member to create and file the existing draft.
- **Why** — Let users resolve identity without losing the original upload or changing profiles implicitly.
- **Replaces** — D-014 for explicitly approved profile rename and profile creation within document review. Confirmation and access checks still apply.

## D-017 · 2026-12-01 · Confirm scanner duplicate replacement

- **Decision** — Use the existing review dialog for duplicate warnings. Cancel discards the incoming draft. Confirmed duplicates require replacement or cancellation. Allow keeping both only for possible duplicates.
- **Why** — Keep the saved document safe while giving users control over uncertain matches.
- **Replaces** — Unconditional filing of separately uploaded scanner drafts.

## D-018 · 2026-12-01 · Separate family and individual identity document views

- **Decision** — Show title-only identity type cards for All Family and available record summaries for an individual. All Family opens the type list. Individual views open a single record directly and use the list for zero or multiple records. Keep untyped records accessible in Other Documents.
- **Why** — Keep personal summaries off the family overview while preserving convenient access to individual records.
- **Replaces** — The All Family summary and always-open-list behavior in D-012.

## D-019 · 2026-12-01 · Check scanner duplicates before review

- **Decision** — Keep a confirmed destination during scanner upload. Check owner-scoped documents when Review Details opens and again at Save. Confirm same-profile replacement before review and discard cross-profile duplicates before choosing a different file.
- **Why** — Protect saved documents and keep the selected destination through a retry.
- **Replaces** — D-017 for warning timing and cross-profile duplicate handling.

## D-020 · 2026-12-01 · Restore upload-first scanner review

- **Decision** — Restore scan-first profile suggestions and confirmation. Check for duplicate documents in the confirmed profile at Save.
- **Why** — Let users upload before choosing a destination and retain the existing same-profile replacement workflow.
- **Replaces** — D-019.

## D-021 · 2026-12-01 · Review account-wide duplicate documents

- **Decision** — Keep upload-first scanning. Warn in the existing review dialog before displaying extracted details. Require explicit replacement confirmation and retain prior versions under the original owner.
- **Why** — Prevent duplicate active records and preserve ownership and earlier extracts.
- **Replaces** — D-020 for duplicate scope and warning timing. Upload-first profile matching remains in place.

## D-022 · 2026-12-01 · Show identity document counts and profile labels

- **Decision** — Show a count and profile relationship labels on populated Identity & Personal type tiles. In a type list, show All Family and only profile filters with saved records of that type.
- **Why** — Show which profiles have records and remove filters that cannot return a record for this type.
- **Replaces** — The title-only family overview in D-018. Existing filing, individual summaries, and navigation remain in place.

## D-023 · 2026-12-01 · Preview original documents by upload type

- **Decision** — Show one preview card for uploaded PDFs and single images. Label paired captured images Front and Back. Put Extracted details below the original file actions.
- **Why** — Make image sides clear while giving PDFs one preview and retaining the full original for download.
- **Replaces** — D-013 for the arrangement of original previews.

## D-024 · 2026-12-02 · Return Home after filing for a new family profile

- **Decision** — Return Home when the scanner successfully files a document for a newly created family member. If the save needs retry or confirmation, reopen the existing draft review over Home. Redirect the former standalone scanner route to Documents.
- **Why** — Keep the profile creation handoff in the document flow and make filing errors visible.
- **Replaces** — Navigation to the standalone Document Scanner page after profile creation.

## D-025 · 2026-12-02 · Distinguish supported document types from uploaded files

- **Decision** — On the Documents overview, show the number of configured scanner types below each category. Show the number of saved uploads in the icon badge for the active family filter, and hide the badge when the count is zero.
- **Why** — Distinguish the types FamilyKit supports from the files a family has saved.
- **Replaces** — D-011 for the category-card badge. The separate attention banner remains available.

## D-026 · 2026-12-02 · Replace the browser camera scanner

- **Decision** — Give Scan a dedicated browser camera and Review & Adjust interface with a live green edge overlay, quality-gated automatic capture, manual capture and reversible per-page editing. Keep originals for the review session and send confirmed pages through the existing extraction handoff.
- **Why** — Support the installed PWA and browser with one camera workflow while preserving the existing upload options.
- **Replaces** — Camera capture and page review through the shared CapturePages component for Scan only.

## D-027 · 2026-12-02 · Add the Education Documents gallery

- **Decision** — Open an education-only member gallery with a two-column grid, inline record expansion, multi-selection, and the existing saved document viewer. The collection menu opens View Profile. Collection access changes, bulk replacement, and removal are deferred.
- **Why** — Provide the education viewing flow within existing permission and storage boundaries.
- **Replaces** — The flat document listing for Education & Career.

## D-028 · 2026-12-02 · Match the Education and Career PDF reference

- **Decision** — Use the supplied PDF's stacked preview cards, lavender header and separate Education and Career groups. Preserve one-at-a-time image paging and existing document permissions.
- **Why** — Match the owner-approved visual reference while keeping the existing viewing and storage flow.
- **Replaces** — The two-column Education gallery in D-027.

## D-029 · 2026-12-02 · Standardize extracted document name and birth date display

- **Decision** — In extracted document review and saved details, show the holder name first when present and the birth date next when present. Display complete birth dates in DD/MM/YYYY and preserve year-only values.
- **Why** — Make identity details easy to verify across document types and compare equivalent birth-date formats.
- **Replaces** — Displaying those fields solely in extraction response order and format.

## D-030 ? 2026-12-03 ? Review additional extracted fields

- **Decision** ? Reuse the existing extracted field inputs in an Additional details group and show saved corrections in the existing saved details section.
- **Why** ? Let users review useful fields discovered outside the registered review configuration.
- **Replaces** ? Showing additional fields only in saved details.

## D-031 · 2026-12-03 · Show observed document fields in review

- **Decision** — Reuse the extracted field inputs for observed details and omit blank rows from generic details groups.
- **Why** — Printed labels and observed values should guide review across document layouts.
- **Replaces** — Rendering blank generic template rows as extracted details.

## D-032 · 2026-12-03 · Show Documents categories as folders

- **Decision** — Use the supplied layered folders on the Documents overview. Show saved document totals and badge only expired or expiring documents in the selected family scope.
- **Why** — Match the approved reference and distinguish saved totals from expiry alerts.
- **Replaces** — D-025 for the Documents overview cards and their badges. The separate attention banner remains available.

## D-033 · 2026-12-03 · Show Identity & Personal document cards in two columns

- **Decision** — Keep the two-column grid and use the reference's folded-corner cards. Show the saved count and one avatar per document owner using existing family data.
- **Why** — Make counts and ownership visible while keeping document names readable.
- **Replaces** — The identity overview tile styling and count badge. Existing document-opening behavior remains in place.

## D-034 · 2026-12-03 · Browse connected documents from a profile

- **Decision** — Use My Records and Shared counts, expandable categories, two-column cards and a full-screen original viewer. Show access from existing grants and show archived versions only to the document owner.
- **Why** — Let family members browse authorized records without leaving the profile or changing document ownership.
- **Replaces** — The flat connected document list on family and read-only self profiles.

## D-035 · 2026-12-03 · Show the Education Journey from Categories

- **Decision** — Open the existing education records through the Education tile. Show a member summary, an empty state with Add Documents, and a highest-first qualification timeline. Animate only qualifications explicitly marked as pursuing.
- **Why** — Make education records easier to browse without creating duplicate documents or changing access.
- **Replaces** — The unlinked Education tile. The Documents education gallery remains available.

## D-036 · 2026-12-04 · Match the compact Documents folders

- **Decision** — Use the supplied folder ordering and compact layered cards. Show the saved document total in the red corner badge when nonzero and below the folder name.
- **Why** — Make the number of uploaded documents visible for the active family filter.
- **Replaces** — D-032 for folder proportions, ordering, and badge meaning. The separate expiry attention banner remains available.

## D-037 · 2026-12-04 · Show document notifications on folders

- **Decision** — The red badge counts distinct documents that need attention in the selected family scope. Use the existing expiry, review and upload validation alerts. Hide the badge when there are no alerts.
- **Why** — Distinguish actionable documents from the saved document total below the folder name.
- **Replaces** — The folder badge count in D-036.

## D-038 · 2026-12-04 · Match the My Profile connected document reference

- **Decision** — Use underline tabs, category shortcuts, and two-column preview-style cards on My Profile only. Keep the existing data and document actions.
- **Why** — Match the approved reference without changing the family member profile layout.
- **Replaces** — The D-034 visual treatment on My Profile only.

## D-039 · 2026-12-04 · Preview originals on My Profile document cards

- **Decision** — Show a cropped original image or first PDF page. Obscure Aadhaar and PAN thumbnails and reveal extracted numbers only on request through the existing owner-authorized scanner APIs.
- **Why** — Make saved documents recognizable while keeping identity numbers masked by default.
- **Replaces** — The checkerboard placeholder on My Profile document cards.

## D-040 · 2026-12-04 · Use consistent document cards across family profiles

- **Decision** — Use the My Profile document layout and Documents category icons in every family profile. Load shared previews through the existing dependent-profile permission checks and keep owner-only actions restricted.
- **Why** — Give all family profiles the same document presentation while preserving sharing rules.
- **Replaces** — The My Profile-only visual scope in D-038 and D-039.

## D-041 · 2026-12-05 · Confirm household document associations in scanner review

- **Decision** — Reuse the existing upload picker and Universal Review Document. Queue separately selected originals and confirm a device for each product before filing.
- **Why** — Keep invoice and warranty originals separate while allowing several items on one invoice to link to different devices.
- **Replaces** — Single-original selection for the approved queued upload path.

## D-042 · 2026-12-05 · Show household device details in Invoice & Warranties

- **Decision** — Add an owner-scoped device list and detail view inside Invoice & Warranties. Reuse existing page headers, cards, document actions and upload entry point. Show purchase information per invoice line, separate warranty plans and linked originals. Offer link removal without removing originals.
- **Why** — Make the device the main record while preserving shared invoice originals and each warranty.
- **Replaces** — Document-only browsing for linked household records in Invoice & Warranties.

## Document folders use their display names as category names

- **Date** — 2026-12-26
- **Decision** — Category names in code and in new records are the names users see (Education & Work, Invoice & Warranties, Property, Medical Records, Legal). Earlier names stored in saved documents and sharing permissions are translated by one lookup in the app, the scanner and the Connections service.
- **Why** — The app showed renamed labels but kept the earlier names as keys, so some screens (member profile documents, access permissions) still showed the earlier names. Translating on read avoids a data migration and keeps older app versions and saved links working.
- **Replaces** — Display-only label mapping in `documentCategoryLabels.mjs` and the separate label list in Access & Permissions.

## Bills & Renewals and Invoice & Warranties are separate folders

- **Date** — 2026-12-26
- **Decision** — Recurring bills (electricity, water, gas, internet, mobile, recharges, DTH, subscriptions, society maintenance) file under a Bills & Renewals Documents folder linked to the main Bills & Renewals category. Purchase invoices, warranties, AMCs and service records stay in Invoice & Warranties, linked to the main Invoice & Warranties category. Existing documents are classified on read by their document type, and sharing permissions saved before the split keep covering bills through their Invoice & Warranties entry.
- **Why** — One combined folder made the main Bills & Renewals list show purchase invoices as unpaid bills (with Mark as paid), and mixed product warranties with monthly bills. Classifying on read needs no rescans or data migration, and does not change what any existing connection can see.
- **Replaces** — The single Invoice & Warranties folder (earlier Bills & Warranties) for both bills and purchases.

## Documents no longer shows attention alerts

- **Date** — 2026-12-28
- **Decision** — Documents has no "documents need your attention" banner, no attention list screen and no red count badges on its folders, on the overview or in any section. Each section's redesigned screens (type lists, product cards, summary cards) are the only way into saved documents. A saved link with `attention=1` opens the normal Documents screen. The scanner's expiry and review checks, the GET /scans?attention=1 endpoint and the family tree status that uses it are unchanged.
- **Why** — The banner led to the earlier generic card list (View, Download original, Delete), which bypassed the redesigned section screens and repeated what those screens already show.
- **Replaces** — D-011 and D-037, and the attention banner kept by D-025, D-032 and D-036.

## Money uses a rupee coin icon

- **Date** — 2026-12-28
- **Decision** — The Money category icon (main Categories grid and Documents grid) is a rupee coin: a circle with the rupee sign, in the existing Money blue and tint. It uses the same line weight as its neighbours (1.8 in Categories, the icon library's 2 in Documents).
- **Why** — The earlier wallet, coin stack and rupee drawing was too detailed for a 26 px tile: its rupee sign and coin stripes blurred together and it looked heavier than the other category icons. Owner-approved from four options.
- **Replaces** — The wallet and coin stack Money icon.

## Travel & Trips is a main category in sky blue

- **Date** — 2026-12-30
- **Decision** — Categories has a Travel & Trips tile (plane icon) that opens the Travel & Trips screen of Documents → Vehicle & Travel. Documents keeps one Vehicle & Travel folder, which stays one scanner category and one sharing category. Travel & Trips uses a new sky blue (icon `#0A8AD0` on `#EAF5FC`) on its Categories tile and on its tile inside Vehicle & Travel; Vehicles, the Vehicle tile and the Vehicle & Travel folder keep the Vehicles slate.
- **Why** — Travel documents could not be reached from Categories. Splitting the Documents folder would change scanner filing, existing records and sharing permissions, so only the entry point and the colour are separate. Owner-approved colour, chosen over coral.
- **Replaces** — Nothing.

## Search and header Add follow the screen's purpose

- **Date** — 2026-12-30
- **Decision** — Search shows on category, summary and family-wide list screens, and not on a family member's thumbnail screens, single record, property, product or vehicle screens, or original-document screens. The header Add (+) shows only where the bottom navigation (desktop: left panel) is hidden; elsewhere the navigation's global Add is used. Header Add buttons for non-document records (contacts, cards, passwords) stay, because the global Add only uploads documents.
- **Why** — Owner request to standardise Search and Plus visibility. Search helps find a member or record on lists; on one member's thumbnails it adds nothing, and two Add buttons on one screen were duplicates.
- **Replaces** — The per-screen Search and header Add choices.

## Fingerprint login with Cognito passkeys

- **Date** — 2026-12-31
- **Decision** — Offer fingerprint/face login through Cognito passkeys (WebAuthn, `USER_AUTH`) on the current production address `family-kit-prelim-page.amplify.app`, with the PIN always available. Switch it on from Profile → Biometric Password after confirming the PIN. Offer it on the login page (outline **Login with fingerprint** button under Continue) and on the installed PIN screen (fingerprint key in the empty keypad cell left of 0, so the screen still fits small phones). Existing FamilyKit colours only.
- **Why** — Owner request for fingerprint login. Cognito Essentials verifies passkeys natively, so no custom cryptography or new AWS service is needed, and the fingerprint never leaves the device. The owner chose not to wait for the familykit.in domain; testers switch fingerprint on again after the move.
- **Replaces** — The non-working Biometric Password toggle.

## Fingerprint-first unlock screen

- **Date** — 2026-12-31
- **Decision** — When fingerprint login is on for the remembered account on this device, the installed app's unlock screen shows "Welcome back", "Unlock FamilyKit using", a large white **Use fingerprint** card (PIN-box white, lavender border and shadow, purple icon), an "OR" divider and an outline **Use PIN instead** pill, then Forgot PIN? and Use another account. Use PIN instead shows the existing PIN boxes and keypad, with **Use fingerprint** beside Forgot PIN? on one row. The keypad no longer carries a fingerprint key. No automatic prompt and no name in the greeting. Accounts without fingerprint keep the existing PIN screen.
- **Why** — Owner request, inspired by banking-app logins: fingerprint was easy to miss as a keypad key. Both views fit a 360×640 phone.
- **Replaces** — The fingerprint key in the empty keypad cell left of 0.

## Fingerprint for protected originals

- **Date** — 2026-12-31
- **Decision** — The protected-original PIN dialog opens fingerprint first for the device's fingerprint account, in the unlock screen's style. The PIN service's `POST /pin/step-up` also accepts `{"method": "fingerprint"}` and issues the 5-minute pass only when the request's validated access token comes from a FamilyKit sign-in (Cognito user scope) completed in the last 120 seconds. The PIN path and its lockout are unchanged.
- **Why** — Owner request to use fingerprint where documents ask for the PIN. Checking freshness on the server keeps the pass impossible to obtain without a real fingerprint (or PIN) sign-in moments earlier; Google browser sessions cannot qualify.
- **Replaces** — PIN-only step-up for protected originals.

## Fingerprint on the inactivity lock

- **Date** — 2026-12-31
- **Decision** — The 10-minute inactivity lock opens fingerprint first for the device's fingerprint account ("FamilyKit is locked", Use fingerprint card, OR, Use PIN instead), in the unlock screen's style. Use PIN instead shows the existing PIN boxes and Unlock, with Use fingerprint below. Accounts without fingerprint keep the PIN lock.
- **Why** — Owner request, completing fingerprint on every place the app asks for the PIN.
- **Replaces** — PIN-only inactivity lock.


## Smart Insights: strict name checks, gaps and invitations

- **Date** — 2026-12-31
- **Decision** — Names on a person's records and profile count as the same only when the same words appear in any order (capitals, dots and titles ignored). Initials ("N Krishna Mohan"), missing or extra words and spelling differences are raised, naming the record that differs from the one most others agree with and saying how. Name, father's and mother's name cards offer *Same person* / *Same father* / *Same mother*; the confirmed spellings are saved on that person's Family Members record (`self` → `PROFILE#SELF` for the owner) through the existing PUT route, never in localStorage, and can be undone under *Your choices*. Family overview now shows only what is not saved yet — health cover (family-wide or per person, with *Already covered*), a vehicle's RC / insurance / PUC, renewals within 30 days and a driving licence — plus an invitation suggestion for adult profiles the owner manages, linking to Refer a Family, with *Not now* for 90 days. The access list and vehicle service summary were removed. Gaps are reported only when every record and scanned detail loaded; a failed details read is retried once.
- **Why** — Owner request: banks and passport offices compare names word for word, so initials and spellings matter, but the owner must be able to say once that two spellings are the same person. Overview cards that only repeated saved details were not useful; suggestions should feel helpful and optional rather than pressuring. Adults on managed profiles keeping their own account supports one account per family.
- **Replaces** — Lenient name matching that accepted initials, and the insurance, service-history and document-access overview cards.

## Round fingerprint button

- **Date** — 2026-12-31
- **Decision** — On the unlock screen, the inactivity lock and the "Confirm it's you" dialog, the fingerprint button is a round brand-purple circle (#2D0B84 → #4312A5) with a white fingerprint and a lime ring (#EFFF94) with a soft glow, with "Use fingerprint" below it. Everything else on those screens is unchanged. Brand colours only.
- **Why** — Owner request, based on a reference lock screen; the owner chose purple with a lime ring (option A) over a lime fill, which would have little edge on a white screen. Fits a 360×640 phone.
- **Replaces** — The white "Use fingerprint" card.

## Legal pages

- **Date** — 2026-12-31
- **Decision** — Privacy Policy, Terms of Service, Refund Policy, Cookie Settings and Grievance Redressal Policy are public pages at `/legal/<policy>` (lazy-loaded, no sign-in or PIN), written for Indian law (DPDP Act 2023, IT Act and Intermediary Rules, Consumer Protection E-Commerce Rules) and including bill payments. The landing privacy callout, footer policy links and Help & Support privacy and terms rows open them. Company registration number, registered address, Grievance Officer details, city and official emails are bracketed placeholders until the owner supplies them.
- **Why** — Owner request: the policy links on the landing page did nothing when tapped.
- **Replaces** — Non-clickable footer policy labels and the Help & Support privacy topic text.

## Website contact form

- **Date** — 2026-12-31
- **Decision** — Footer Contact Us on the landing page opens the existing contact dialog with a topic choice (general, account help, billing, business, privacy, complaint), a required message, a company field for business, topic notes, a hidden spam-trap field and a privacy note. It posts to a new public `POST /contact` route on the Mumbai Connections API. Each message is stored in the Connections table with a reference (ticket number) and status, limited to 5 per caller address per hour, and emailed through Amazon SES with a tagged subject: support, general and billing to familykit2026@gmail.com; business, privacy and grievance to hello@medhaara.com.
- **Why** — Owner request: visitors contact the team from the website footer, and complaints and privacy requests must not get lost among general mail, because the Grievance Policy promises a 24-hour acknowledgement and 15-day resolution. The Connections API already has public routes, throttling and write access to its table. Inboxes are a Lambda setting so official per-topic mailboxes can replace them before launch without code changes.
- **Replaces** — The demo dialog that showed "Form completed" without sending or saving anything.

## Report a problem sends to support

- **Date** — 2026-12-31
- **Decision** — Help & Support → Report a problem submits to a signed-in `POST /support/report` route on the Mumbai Connections API. The report is stored with a reference and emailed to the support inbox (familykit2026@gmail.com) with the screenshot attached and the account's name and verified email as Reply-To. Screenshots are redrawn on the device as JPEG (at most 1600px), which also turns SVG files into plain images. Each account can send 5 reports an hour.
- **Why** — Owner request: the report was prepared on screen but sent nowhere. Reusing the contact form's storage, limits and SES routing avoids new infrastructure, and a signed-in route means users don't retype their name or contact details.
- **Replaces** — "Your report has been prepared / Sending to support is currently unavailable."

## Feedback sends to support

- **Date** — 2026-12-31
- **Decision** — Help & Support → Feedback submits to a signed-in `POST /support/feedback` route on the Mumbai Connections API. Feedback is stored with a reference and emailed to the support inbox with the star rating in the subject and the account's verified email as Reply-To. Each account can send 5 an hour.
- **Why** — Owner request: the form showed a thank-you but sent nothing. Reuses the Report a problem storage, limits and SES routing.
- **Replaces** — "Thank you for your feedback / Feedback delivery is currently unavailable."

## Permission to show feedback publicly

- **Date** — 2026-12-31
- **Decision** — The in-app Feedback form has an optional, unticked box "FamilyKit can show my rating and comment on its website" and, when ticked, a required name to show (2–40 characters, e.g. "Priya S., Hyderabad"). The choice is stored with the feedback; consented feedback starts as `testimonialStatus: pending` and needs team approval before any public use. Email and account details are never shown. The Privacy Policy lists feedback and reviews.
- **Why** — Owner plan to show real reviews on the landing page later. Under the DPDP Act, feedback given for support cannot be reused publicly without separate, specific consent, and India's consumer rules treat misleading reviews as unfair. Collecting consent now means feedback from today can be used later. Google Play and Google Business Profile reviews must be written by users on those platforms and cannot be copied from the app.
- **Replaces** — Feedback with no public-use option.

## Profile & Settings PIN confirm: boxes and fingerprint

- **Date** — 2026-12-31
- **Decision** — The Profile & Settings confirm dialog (Edit Profile, fingerprint login on, fingerprint login off) uses the four PIN boxes from the lock screen and document PIN dialog, with Forgot PIN?. When fingerprint login is on for the signed-in account on this device, Edit Profile and switching fingerprint off open fingerprint first ("Confirm it’s you", round purple button, OR, Use PIN instead), with a Use fingerprint link back from the PIN boxes. Switching fingerprint on stays PIN only. Fingerprint confirms with a fresh passkey sign-in that must belong to the signed-in account, the same proof the PIN gives. The document dialog's PIN-box and fingerprint styles now also apply to this dialog, unchanged.
- **Why** — Owner request: match the other PIN places.
- **Replaces** — A single password box with no fingerprint option.

## Scan Review Document and Document Saved redesign

- **Date** — 2026-12-31
- **Decision** — Screen design only, for every scanned document type; actions, steps and saved data are unchanged. Review Document: round outlined back button, green "Identified" badge, "Please verify the details before saving.", Aadhaar fallback labels Full Name / DOB / Aadhaar No (printed labels still win), Title above Document type. "Record belongs to" shows "Name on document" and a lavender profile card (photo, name, relation chip) with a badge: green Matched (Choose another), lime Possible match (Choose another, Confirm Match; Confirm Match keeps the old action, including the name check when spellings differ), or red No match found (Add Member to Family, which opens the add form as before; choose existing members below). The family profile list is hidden while a matched or possible card shows. Document Saved: green tick, record card with Saved badge, Reminder Created card when a reminder was set, Important Contact card for an extracted advisor with Category and Role lists (default Insurance / Insurance Advisor), View Record and Scan other Document; the Done button is removed (the dialog ✕ closes) and Review next document stays for multi-document uploads. Colours are the existing brand purple, lavender and lime plus the app's existing success green #16a34a and error red #b42318.
- **Why** — Owner designs for the review, no-match and saved screens.
- **Replaces** — Plain suggestion notices, the always-visible family profile list, and the text-only saved screen with a fixed Insurance / Insurance Advisor contact.
- **Not yet restyled** — Connections and Save steps, Name difference detected, Document ownership and replacement, and product association keep the earlier look.

## Schedules category and reminders before the day

- **Date** — 2027-01-02
- **Decision** — Schedules is a category beside Events for routines and to-dos (Today, Upcoming and Completed). A schedule can repeat daily, on chosen weekdays or monthly, have a last day, be for a family member, be shared, and be marked done each day. Tasks are one-time schedules, not a separate feature. Reminders are a setting on events and schedules, not a category: events can remind on the day or 1, 2, 3 or 7 days before; schedules at the time, 10 minutes, 1 hour, or 1, 2 or 3 days before. Schedules do not appear on the Events calendar; Home shows only the ones for today. Only the creator of a shared schedule is reminded. The bell hides missed days of repeating schedules.
- **Why** — Owner request: users need their own schedules and could not be reminded before an event day.
- **Events changes** — Moving the start keeps the event's length; shared events say "Shared by family"; the Event type choice is removed (existing Reminder-type events keep working); 29 February yearly events fall on 28 February in other years; the Completed filter is now Past and also lists events that are over but were never marked done (repeating ones for the last year). Events also have "Who is it for?". Family members are alerted when a shared event starts and, when the creator chose a reminder days before, at that time too. A same-day reminder time stays private to the creator, and shared schedules still remind only the creator.
- **Storage** — Schedules are records in the existing events table with `kind: schedule`. No new AWS resources.
- **Alert details** — Manage Notifications has "Show details in alerts", off by default and saved for each phone. When on, a reminder alert shows its title, date and time, never notes; scan, sharing, connection and emergency alerts keep their fixed wording. Home shows a one-time tip about it on phones that receive reminders.
- **Snooze** — Added later; see Snooze for reminders.

## Home calendar day summary

- **Date** — 2027-01-02
- **Decision** — Tapping a date in the Home calendar shows that day's payments and renewals, events and one schedule below the calendar, instead of opening Events. The schedule shown is today's next one not yet done (or the latest missed one), and the first one on other days. Dots mark events (purple) and payments or renewals (orange, already used for reminders); schedules get no dot. Payments come from saved documents, as in Coming Up.
- **Why** — Owner request: see what matters on a date in one place.

## Notes: title, reminder, delete and Convert to

- **Date** — 2027-01-02
- **Decision** — A note is written, titled and saved on one screen; an untitled note is called by its first line. The AI summary page and wording are removed until the feature exists. A note can have one reminder, be deleted, and be converted to an event or a schedule in a pre-filled form. The note is kept and linked both ways. Deleting a note deletes its reminder but not events or schedules made from it. Notes are listed by last edit. Diary is not a convert target.
- **Storage** — A note's reminder is a record in the events table with `kind: note` and `noteId`; events and schedules made from a note carry `noteId`. The Notes `reminder` boolean is no longer used. No new AWS resources or permissions.
- **Replaces** — "Summarise with AI", the AI Extracted Details page, and "Reminder created" shown without a real reminder.

## Full-screen document scanner

- **Date** — 2027-01-02
- **Decision** — Scan Document opens a full-screen camera in the owner's design: close, logo and title, flash; a large camera picture with the Document / ID Card selector; and Gallery, Multi, Capture, Adjustments and Settings. After a capture, Scanned Pages shows the page, a strip of pages, and Adjustments and Extract (first named Done). Add Page offers Scan with Camera and Choose from Gallery; these replaced two separate buttons in the bottom bar. Retake, Delete, page order and discard are in the page's own menus. Auto Capture is in Scanner Settings instead of on the camera screen. Extract sends all pages as one document to the existing upload, extraction and review.
- **Gallery** — Photos from the phone become pages of the current scan, in the order chosen. A photo already in the scan is not added twice. Each addition and deletion can be undone.
- **Multi** — Lists the user's own saved documents (not drafts or documents shared by others). Chosen pages are copied into the current scan and the saved document is not changed. The list has no thumbnails, because opening a protected original asks for the PIN.
- **Settings** — Kept on the phone: auto capture, edge detection, default filter, quality, document type, file format and flash. Defaults keep the earlier behaviour: auto capture on, colour, and a single page saved as an image. More than one page is always one PDF.
- **Flash** — Automatic (on when it stays dark), on or off. Disabled when the camera has no light that the browser can control.
- **Auto capture** — Paper is found on light and medium surfaces as well as dark ones, by colour as well as brightness, and small hand movements or a briefly missed outline do not restart the wait. When no outline is seen for a few seconds, the camera asks the user to move back until all four edges show.
- **Auto Enhance** — On by default, with a switch for each page and in Scanner Settings. Paper: shadows and lamp colour are removed, paper turns white and writing darker; stamps, signatures, photos and coloured paper keep their colours. ID cards, photos and dark pictures only get better light and sharpness. It also applies to Upload Images, with its own switch. Files added with Upload files and pages copied from saved documents are not changed. It works on the phone; the chosen picture is kept until the document is finished.
- **Edges** — Rounded and slanted outlines now keep their real corners. Auto Detect switches to ID / Card for card-shaped outlines until the user picks a mode. After adding a page, automatic capture waits until that page has been taken away.
- **Why** — Owner design and request: a fuller camera picture and less cluttered screens after it.
- **Replaces** — The camera and Review & Adjust screens of D-026. Upload files and Upload Images are unchanged.

## Home: Need Attention and Coming Up do not overlap

- **Date** — 2027-01-02
- **Decision** — Need Attention shows items due today and tomorrow. Coming Up shows later items, up to 30 days ahead.
- **Why** — Owner report: items due tomorrow appeared in both.

## Home: swipe cards, View All and overdue items

- **Date** — 2027-01-02
- **Decision** — Need Attention and Coming Up show their number of items in the title and up to three cards to swipe, most urgent first. With more than three, a fourth card opens the full list. The cards do not move by themselves. One item is a plain card; with none, the number and View All are hidden. Arrows appear where there is a mouse.
- **View All** — Both open one screen (`/due-soon`) with a Need Attention and a Coming Up tab, grouped by Overdue, Today, Tomorrow or date.
- **Overdue** — Unpaid bills and missed insurance premiums stay in Need Attention for 30 days after the due date, or until marked as paid. The insurance card shows a missed premium first, so it can be marked as paid. Monthly premiums worked out from the policy are usually debited automatically, so they count as missed only once a premium of that policy has been marked as paid. Expired policies, renewals, identity documents and other dated documents are not shown as overdue, because they cannot be marked as paid.
- **Why** — Owner request: five or more items took too much of Home, and a bill disappeared from Home the day after it was due.
- **Replaces** — The full list on Home, and Coming Up's link to Events.

## Document details: one request for Home, and waiting when the service is busy

- **Date** — 2027-01-02
- **Decision** — Home gets the details it needs for due dates with the document list (`GET /scans?due=1`) instead of asking for each document. A request refused by the shared limit is sent again after a pause, and at most four document reads run together, on every screen.
- **Why** — Owner report: "Some document due dates could not be checked". The document API accepts 10 requests a second (bursts of 20) for all users together; opening Home with many documents went over it, and refused documents were skipped, so a due bill could be missing.
- **Order** — The app works with and without the updated scanner service; without it, Home asks for the documents one by one.

## Snooze for reminders

- **Date** — 2027-01-02
- **Decision** — A due reminder of an event, schedule or note can be snoozed for 10 minutes, 1 hour, until this evening (6 PM) or tomorrow (9 AM). It is personal: the event, its date and other people's reminders do not change. The alert has "Snooze 10 min", which works in one tap, and "More times", which opens the choices in FamilyKit. The bell list and the details of a due event or schedule have Snooze too. A snoozed reminder shows until when and Cancel, and is not counted; afterwards it is unread again and alerts on all the person's phones. Completing, deleting or changing the time of the event ends the snooze.
- **Not covered** — Bills, premiums and documents on Home: they have no alert time, and hiding an overdue bill could cause a missed payment.
- **One-tap button** — The browser cannot sign in from an alert, so the button sends a random code to `POST /notifications/snooze`, a route without sign-in. The code went only to that phone, works once, expires with the delivery record after two days, can only snooze that reminder for 10 minutes, and stops working when the phone signs out. Only its hash is stored. The route has its own low request limit.
- **Storage** — Records in the existing push table under `SNOOZES`, removed automatically two days after the snooze ends. No new tables.
- **Limits** — Alerts are sent once a minute, so a snooze can end up to a minute late. Web apps on iPhone generally show no buttons on alerts; those users snooze in the app.

## Budget: individual and family expenses

- **Date** — 2027-01-02
- **Decision** — Budget is a main category in the owner's reference design: Overview, Members and Analysis, adding an expense in steps (type, member, details), a monthly budget, and a list of a month's expenses (Reports) with a CSV download. The purple header and yellow selected tab use the existing colour tokens. The shared bottom navigation stays.
- **Privacy** — An expense you add under your own name is private. One added under the connected member's name is shared with that member. Family expenses are shared with the connected account unless switched off. Access & Permissions → Budget has the two switches, for past and future expenses. There is no administrator who sees more. A new connection starts from the defaults again.
- **Members without an account** — Only the person who adds such an expense sees it, unless individual access is on. It reaches the member if their profile is connected later.
- **Totals** — Calculated from the expenses the person may see, so the two accounts can have different totals. Every screen with totals says so. An expense is either individual or family, so nothing counts twice.
- **Monthly budget** — Stays until it is changed. Connected accounts that share family expenses use the same one; the latest change applies.
- **Not shown** — Entered by and Paid by are stored (both the signed-in user) but never sent to the app.
- **Storage** — A new table, bucket and Lambda. No existing record is changed.

## Home Quick Actions: Budget and Schedules

- **Date** — 2027-01-02
- **Decision** — Budget and Schedules replace Notes and Events in Home's Quick Actions, with the icons and colours of their Categories tiles. Notes and Events stay in Categories with their data, reminders and addresses.
- **Why** — Owner request.

## Profile card contact row and Share KYC

- **Date** — 2027-01-02
- **Decision** — The profile card no longer shows the mobile number. A Contact row has View, Copy, WhatsApp and Call. Share KYC sits beside the social links and opens for that member only: choose, review, then the device's own share sheet.
- **Selection** — Nothing is selected to begin with, and an item that is not saved cannot be chosen. Numbers, mobile and email are masked in the list. Bank statements and deposit receipts are not on the list.
- **Review** — Lists exactly what will be shared, with blurred pictures that open on a tap and masked account numbers. The files themselves are the saved originals, so they show full numbers, and the screen says so. FamilyKit does not mask them.
- **PIN** — Documents need the FamilyKit PIN or fingerprint as everywhere else. Bank account details need it too, because the full account number is shared.
- **Nominees** — Kept apart and loaded only after the user says nominee details were asked for. Only names on that member's own policies, as text, never selected automatically.
- **Connected accounts** — A document received from another account can be shared only when its owner allowed Share.
- **Privacy** — No link, portal or stored copy. Files stay in the page's memory and are dropped after sharing or on leaving. Saved documents and profiles are not changed. No backend change.
- **Limits** — Up to 10 documents at once. Some apps drop the written details when files are attached, so the user can copy them. A browser that cannot share files says so.
- **Why** — Owner request.

## One Summary Card for every Documents section

- **Date** — 2027-01-02
- **Decision** — Every Documents section except Identity & Personal uses one Summary Card from the owner's Figma reference. The purple ribbon is the same everywhere; the left edge, pill, diamond and icons take the section colour. Money groups keep their own tile colours.
- **Tiles** — At most four in a row. With more types, the fourth is Others, which opens the rest below it. Tiles open the same lists as before.
- **New** — The Money overview, the Vehicle & Travel folders and Travel & Trips had no summary and now have one.
- **Tokens** — `--fk-summary-ribbon-end`, `--fk-summary-trim`, `--fk-summary-line`.
- **Replaces** — The earlier Insurance-style summary cards and their styles. Counts are unchanged.
- **Why** — Owner request.

## Sort button on All Categories

- **Date** — 2027-01-02
- **Decision** — Categories are listed A to Z by the name shown. A sort button beside All Categories, with the same round icon as Money → Investments, offers A to Z or My order.
- **My order** — Opens Arrange categories the first time: drag a row by its handle or use the arrows, then Done. Closing without Done changes nothing. Reset to A to Z followed by Done clears it. Changing to A to Z in the menu keeps the order for later.
- **New categories** — Appear at the end of a person's own order.
- **Saved** — Per signed-in person, on that phone only. No backend change.
- **Unchanged** — Documents sections, Home and Access Permissions do not use the order.
- **Why** — Owner request.

## Order of the Identity & Personal tiles

- **Date** — 2027-01-02
- **Decision** — Aadhaar Card, PAN Card, Bank Accounts, Driving Licence, Passport and Voter Card come first, in that order. The rest follow A to Z: Birth Certificate, Caste Certificate, Income Certificate, Ration Card.
- **Why** — Owner request.

## Simpler scanner screens

- **Date** — 2027-01-02
- **Decision** — Scans are always in colour: the Filter choice is gone from Adjustments and Scanner Settings, and a Grayscale or Black & White default saved earlier is ignored. The scanner header shows only the screen title, without the FamilyKit logo and name. The "Document Scan" and "ID / Card Scan" labels are gone from the scanned page; Auto Enhanced stays.
- **Unchanged** — Crop, Rotate, Auto Enhance, Brightness, Contrast and Reset, the Document or ID / Card choice on the camera, and documents already saved.
- **Why** — Owner request.

## Shared documents load once for the whole family

- **Date** — 2027-01-02
- **Decision** — Categories and Documents load every shared profile's documents once. Choosing someone in the family strip only filters them.
- **Counts** — Category and Documents tiles count shared documents as soon as they are listed, before each one's details are read. Vehicles and Nominees still need the details.
- **Replaces** — Loading shared documents per selected person, which reloaded without end in Education & Work and removed connected members from the strip there and in Identity & Personal.
- **Why** — Owner reported that a connected spouse's Education card disappeared and that shared counts came late.
