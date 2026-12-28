# Frontend architecture

Last verified: 2026-11-22.

## Layout and responsibilities

Documents subcategory menus can grant access to that subcategory's current files for one managed family profile. Individual document actions use the same permission dialog with a single file. Both paths use the connected-family permissions service and keep existing grants to other files. The subcategory removal action confirms the member and file count, then reports any files that could not be removed.

Profile & Settings opens the family list at `/access-permissions`. Member and Documents views share one draft until the user saves, discards or leaves the member. The switches reflect the account owner's current eligible files. A partially selected category shows a dash. Download and Share apply to selected files, with View included. Save uses the connected recipient and grant revision from the existing permissions API. Empty categories, standalone nominee records, self access and profiles without a connected recipient are read-only. Profile field sharing is available through the permission information control. No grant applies automatically to later uploads.

Education Documents cards put Replace, Share, and Download beside the preview. Opening the preview shows the original and an Extracted Details action for accessible saved scans. The card menu offers Edit Details only when the scanner advertises editable fields, and saves corrections against the current document revision.

Documents → Insurance offers a policy-type filter alongside family filters. The filter uses saved scan classifications when available, including the extracted coverage type, and lists unidentified records under Unspecified Type.
The insurance document list uses compact cards and groups originals with the same saved insurer and policy number. View Records opens the group's saved originals.

Documents → Property is property-wise, like Documents → Vehicle & Travel → Vehicle. A Property Summary card shows the number of properties, how many family members own property and a tile per property type (Houses, Apartments, Plots & Land, Commercial, Other). Below it, the Property List has one card per property with its name, type and area, owners and a list of its papers. `propertyRows()` in `propertyRecords.mjs` joins papers that share a property ID, khata number, assessment number or address, whoever uploaded them, and lists each property under the owners named on it (the buyer on a deed, the owner on a tax receipt). A paper that names no property joins its owner's only property; otherwise it has its own card. The family filter shows the properties the selected member owns or co-owns. Opening a property shows a details card (type, property ID masked until the eye button is pressed, owners, area, address, registration date), its documents and Download / Share above the bottom navigation. A document opens the full-screen viewer. The details screen is the shared `AssetDetail` component, which the vehicle details screen also uses.

Original tiles resolve preview types using file metadata and the downloaded original. If a tile cannot display its preview, users can still open the document.

Vehicle & Travel under Documents has Vehicle and Travel & Trips folders. Recognized document types route to the appropriate folder using saved metadata, while other records already in Vehicle & Travel remain accessible. The tiles have no badge: the Vehicle tile shows the number of vehicles, counted the way the Vehicle screen lists them (all family vehicle documents, under the owner named on them, for the selected family filter), and the Travel & Trips tile shows the number of travel documents. The Vehicles tile on Categories shows the same vehicle count. Driving licences are identity documents: Vehicle & Travel leaves them out, and Identity & Personal lists every licence wherever it was filed.

Within those folders, vehicle records group by saved registration number and family profile. Travel records group by an extracted trip or itinerary identifier and family profile when available. Documents without a reliable grouping identifier have their own cards. Each card opens its saved originals, and tapping an original opens the full-page viewer with navigation based on the file's page count.

Documents → Legal uses the Insurance and Money layout. All Family opens a Legal Documents Summary: a tile per legal type (Wills & Estate, Power of Attorney, Agreements, Notices & Orders, Family Legal, Other) and a card per member with their count by type. A tile opens every document of that type across the family, with a type switcher. A member (from a card or the family strip) opens the same summary card with their counts, then a card per type they have (count and the latest date and place); a type card or tile opens their thumbnails of that type (newest first, with the place and date) with Download / Share above the bottom navigation, and a thumbnail opens the full-screen viewer. Changing person in the family strip keeps the open type; Back goes from the thumbnails to the member's summary. `legalRows()` in `legalRecords.mjs` lists each document under every family member who is a party to it (an affidavit's deponent, an agreement's parties), falling back to the profile it was saved under; a document still waiting for review reads Review pending and reopens the review. The screens reuse `BankSummary` and `InsurancePolicyList`; the member summary and thumbnails are `TypeWiseMember.jsx` with the shared `RecordListActions.jsx`. Printed dates are read with `printedDate()` (`typeWiseRecords.mjs`).

Documents → Medical Records uses the same layout: a Medical Records Summary with a tile per type (Prescriptions, Lab Reports, Scans & Imaging, Discharge Summaries, Vaccinations, Other) and a card per member, a type list across the family, and the member summary with type cards and thumbnails. A member's Blood Donations card counts donations added without a certificate and opens the Blood Donations screen. `medicalRows()` in `medicalRecords.mjs` lists each record under the family member named as the patient, falling back to the profile it was saved under; a row shows the hospital, laboratory or doctor and the record's date. Documents → Other Documents uses the same layout, with the types ID & Membership Cards, Certificates, Letters & Notices, Receipts & Acknowledgements, Forms & Applications and Other (plain uploads without a type). `otherRows()` in `otherRecords.mjs` lists each document under the family member named on it, falling back to the profile it was saved under. The three sections are configured in `TYPE_WISE_SECTIONS` (`TypeWiseDocuments.jsx`) and share `typeWiseRows()` in `typeWiseRecords.mjs`. Preview, download and share use the original document's access permissions. The main Medical Records category keeps its own member screens.

Documents → Medical Records → Blood Donations (`BloodDonations.jsx`) has its own screen and keeps the family strip. Its tile is always shown. A family member's Blood Donations card in Medical Records opens the same screen for that member, and Back returns to their Medical Records summary. All Family shows a Family Summary (members with donations, donations, certificates) and a card per donor; a family member shows their blood group from the profile, donation and certificate counts, the last donation date, and their donation history newest first (certificate thumbnail, date, blood bank or camp, and the kind of donation when printed). Rows open the shared full-screen viewer; Download / Share use the shared `RecordListActions.jsx`, which the Identity & Personal type screens also use. Each certificate is one donation: a certificate is recognised by its type, title or file name, and its donor is the name on it (or the profile it was saved under). The screen uses the Medical Records accent (`#C62882`, tint `#FAEFF6`) for the person card, row bars, thumbnails and Add Donation. Add Donation (for Me or a family member the account manages, never on a profile shared from another account) offers Upload Certificate, the usual upload (`OPEN_DOCUMENT_UPLOAD` detail `bloodCertificate`) whose review suggests Medical Records → Blood Donation Certificate and the member, or Enter Manually: date, family member, blood bank or camp, donated for, notes, and an optional certificate photo from the gallery, which after saving opens Upload Images (detail `files`) and is linked once its review is saved. A donation without a certificate shows a blood drop in place of the thumbnail and opens Donation Details (Edit and Delete in ⋮, and Add Certificate). Add Certificate opens the normal upload with the donation (`OPEN_DOCUMENT_UPLOAD` detail `bloodDonation`, one file); the review suggests Medical Records → Blood Donation Certificate, and once it is saved for the same person it is linked to the donation, which then shows as one row with the certificate. `bloodHistoryRows` in `medicalRecords.mjs` merges the two; donations of profiles no longer in the family are left out. Donations added by hand are private to the owner and are not shared. The scanner files certificates as Medical Records → Blood Donation Certificate with donor name, blood bank or camp, donation date and donation type; certificates scanned earlier as medical reports still show (patient name, provider, report date). Printed dates are read with `donationDate` (day first, numeric or with month names); a date that cannot be read shows "Date not read". The next eligible donation date is not shown because profiles do not record gender.

Nominees shows an illustrated empty state after a successful load with no records for the selected family filter. The header plus and Add Document button both open the shared document upload dialog.

Nominees family filter chips reuse the Documents profile photo component and avatar styling.

Nominee Profile shows one total and a breakdown of its available record categories. The current nominee API supplies Insurance records.

Populated Nominees views resolve unique full-name matches automatically, ignoring common leading honorifics, case, punctuation, spacing, and name order. Groups matched to the same family profile use its name, photo and relationship and count each linked document once. Unmatched or ambiguous nominees show the recorded name. Selecting a card opens Nominee Profile with its linked insurance policies. View Record opens the saved original using the shared document preview.

Nominee policy cards show the saved percentage and sum insured per policy when available. A saved numeric share such as 100 is displayed as 100%. Cards use captions captured from the document when present. Insurance extraction identifies the policy coverage amount and each nominee's allocation by meaning and layout across both normal scans and long-policy batches.

Nominee matching includes connected and shared family profiles shown in My Family. A connected profile replaces its linked managed entry during matching so the two entries do not make the same person appear ambiguous.

The Nominees tile in Categories counts the same cards the Nominees page shows, using the shared `src/components/nomineeCards.mjs` matching. Different spellings of one family member's name on policies count once.

The connected account's `PROFILE#SELF` entry in the shared profile response represents its document grant. My Family, the dashboard, nominee matching and access settings use `listSharedDependents` to exclude that entry from additional people. The connected card opens received documents under Shared, including for a linked local profile with its own My Records. The Documents category still reads the full grant list. The manual link prompt offers only local profiles with matching name spelling and requires confirmation.

An initial can match the first letter of a full name word when the names still share a full word, all words can be paired, and only one family profile qualifies. Merged cards retain the scanned nominee names for each policy so each share is read from the correct entry.

Nominees without a matched family relationship can show the relationship saved on their policies. The summary shows a policy relationship when the available values agree. Each linked record shows its own printed relationship when present.

Insurance View Records opens the selected original and lists other available insurance records separately. A long press or the selection button opens the download and share sheet for records the viewer can select. Previews fill the card using a cropped first page, and opening the preview reveals the full file.

The Insurance main category uses compact expandable policy cards for saved structured scans. Pay Premium opens a known official insurer portal within 30 calendar days of the displayed due date through the due date, using India time. Single-premium policies do not activate payment. The payment link does not submit a payment or share policy fields.

Insurance cards show the coverage type in the header and the plan name in expanded details. The due-date row (`insurancePremiumSchedule.mjs`) is calculated from the saved policy dates and today's India date, so it moves forward without a re-scan. It prefers a printed next premium due date, then a printed renewal date. Policies with a printed frequency (monthly, quarterly, half-yearly, annual) count forward from the start date, bounded by the expiry date and by the printed premium paying term or last premium due date. Non-life cover (motor, health, travel, home, personal accident) without a printed renewal date renews on its expiry date and shows "Renewal Due"; life policies never treat maturity as a renewal. Single-premium, expired and fully paid policies show no due date. Owners can mark a premium or renewal as paid; the covered due date is saved as the `familykit-premium-paid-due` custom field on the document (the same mechanism as bills), and the card and Home schedule move to the next due date. Expired or renewed policies prompt the owner to upload the renewed policy.

For password-protected PDFs, preview opens after the local password check. Upload preparation runs separately and retries with smaller page images when needed. Extraction stays disabled until an unlocked copy fits the upload limit.

Document review preselects a unique full-name profile match when there is no conflicting birth date or explicit profile selection. Users can choose another profile. Education review titles pair the candidate's name with the certificate caption and use one designation for SSC records.

The optional manual percentage or grade-point input appears when aggregate marks are available and the document has no extracted percentage, CGPA, or SGPA.

Education certificate displays share one abbreviation formatter across document lists, previews, and review. Original filenames and stored titles remain available to the underlying document flows.

| Location | Role |
|---|---|
| [index.html](../index.html), [src/main.jsx](../src/main.jsx) | SPA mount, React Strict Mode, BrowserRouter and route declarations |
| [src/App.jsx](../src/App.jsx), [src/App.css](../src/App.css) | Public landing, interactions and responsive compositions |
| [src/auth](../src/auth) | Signup, login, forgot PIN, Cognito client calls and session refresh |
| [src/api](../src/api) | Family Members, Profile Pictures, Diary, Notes, Important Contacts wrappers |
| [src/components](../src/components) | ProfileAvatar, PageTransition and shared glass-header styling |
| [src/assets/images](../src/assets/images) | Illustrations, logos, category art and mockups |
| [src](../src) feature pages and styles | Screen state, navigation, forms and CSS |

## Routes

The public landing at `/` is implemented in `App.jsx` and `App.css`. The original draft remains available in development at `/?preview=landing-nav` for comparison. Navigation links jump to sections on the current page. The Early Access form validates locally and does not submit or store contact details. Footer items without confirmed destinations are placeholders.

| Route group | Primary components |
|---|---|
| `/`, `/signup`, `/login`, `/forgot-pin` | App and respective auth pages |
| `/my-family`, `/my-profile` | MyFamilyPage dashboard and MyProfile |
| `/family`, `/family/add`, `/family/:memberId` | FamilyMembersPage, AddFamilyMemberPage, FamilyMemberProfile |
| `/categories`, `/events`, `/important-contacts` | CategoriesPage, EventsCalendarPage, ImportantContactsPage |
| `/diary`, `/diary/new`, `/diary/:entryId`, `/diary/:entryId/edit` | DiaryPage and DiaryEditorPage |
| `/notes`, `/notes/new`, `/notes/details`, `/notes/:noteId`, `/notes/:noteId/edit` | NotesPage, NotesEditorPage, NotesDetailsPage, NotesViewPage |
| `/search`, `/search/voice`, `/smart-suggestions`, `/notifications` | SearchPage, VoiceSearchPage, SmartSuggestionsPage, NotificationsPage |
| `/notification-settings` | NotificationSettings, device-specific opt-in and topic switches. The push worker opens the authenticated bell or an allowlisted app destination. |

## Responsive layouts and PWA

The public landing offers to install FamilyKit when a secure browser signals that installation is available. Safari on iPhone and iPad shows Add to Home Screen instructions. The offer is hidden in standalone mode and stays dismissed for the current tab session.

Shared app motion in `src/responsive.css` adds short screen, card, and dialog entrances, desktop hover lifts, and mobile press and navigation feedback. The rules follow the device’s reduced-motion setting. The public landing manages its own animations.

The Categories member filter uses the shared ProfileAvatar component to show the same profile photos as My Family. The All Family option has no avatar. Shared dependent profiles appear in Categories and Documents with their relationship labels. Documents includes the read-only files permitted by the dependent sharing grant.

Family Member Profile and the read-only self profile use the same compact card, actions and Connected Documents controls at every viewport width. Wider viewports increase card width, spacing and action sizes. A family member’s email and address are available under Profile actions on all devices.

Total Documents counts the distinct records available through the opened profile's Connected Documents. Owned records shared onward count once, and a shared profile counts only the originals granted to the viewer.

The dashboard uses a single column on narrow displays and two columns on wider displays. From 1200 px, signed-in pages with primary navigation use a full-height left panel. The dashboard uses a main column for reminders, events and family profiles, with Quick Actions and Smart Suggestions in an adjacent column. Categories uses horizontal cards at that breakpoint. Signed-in screens with primary navigation use the shared FamilyBottomNav component. The desktop sidebar places Add above the links and highlights the active section. Narrower widths use the same five-item bottom navigation. Categories, the family directory and supported lists use wider grids from 768 px. Responsive overrides are in `src/responsive.css`.

On phones and tablets the Documents scrolling area ends at the top of the bottom navigation. `FamilyBottomNav` publishes its measured height as the `--fk-bottom-nav-height` CSS variable (0 when the navigation is hidden), because wrapped labels and safe areas change it. The shared Download / Share bar (`.fk-edu-footer`, used by the Education, Insurance, Money, Bank Accounts, Saving Schemes and Vehicle member screens) is pinned to the bottom of that area, directly above the navigation. On a short list the page fills the area so the bar still sits at the bottom; on a long list the rows scroll under the bar and the last row ends above it.

The local Vite configuration generates a release-specific service worker from `src/service-worker.js` for production builds. The manifest at `public/manifest.webmanifest` sets standalone display, app icons, and startup colors. The worker precaches built JavaScript, CSS, and an offline screen. Navigation fetches from the network and displays that screen if the request fails. API responses, credentials, documents, and member records are outside its cache. Registration requires HTTPS or loopback. Use the production preview to check worker behavior locally.

The [package manifest](../package.json) defines Vite dev, build and preview scripts. The [lockfile](../package-lock.json) records React 19.3.1, Vite 8.3.5 and React Router 7.18.5. Cognito configuration lives in [authService.js](../src/auth/authService.js) and application base URLs live in API modules. The reviewed setup hardcodes environment endpoints in client source. Dev/production separation needs verification.

Page-level session checks coordinate with [sessionManager.js](../src/auth/sessionManager.js). Domain wrappers send protected requests through the session path and use module-specific error handling. See [auth and security](10-AUTHENTICATION-SECURITY.md), [API contracts](08-API-CONTRACTS.md), and [design system](03-UI-DESIGN-SYSTEM.md).

Home groups incomplete Events records by the device's local calendar date. Need Attention shows items starting today or tomorrow. Coming Up previews the next three items starting after tomorrow and links to Events for the full list. Renewals, expiries and other important dates appear when saved as Events. Home shows the first-document banner and upload suggestion after the authenticated Documents API confirms there are zero saved documents. The central add action opens the same upload dialog. A successful profile assignment refreshes Home and Connected Documents.

Categories displays the saved document count for the selected family filter. The Documents tile opens `/documents`, which preserves that selection and shows category totals, searchable records and document details. Files display their assigned family profile. Uploads without category metadata appear under Other Documents. The document list refreshes after an upload completes.

Both My Family's Add menu and the managed member's profile actions open the same invitation form. The profile entry point prefills the relationship. Both check the same invitation slot and let the inviter copy or share the generated link.

Launching the installed PWA at the root opens its first-run splash and three onboarding slides. Skip and Get Started record completion on the device and open the account entry screen. Later standalone launches open Home when a session is available, or the account entry screen when signed out. The public landing and invitation entry remain available in their existing routes.

CategoriesPage uses the same family-filtered records for Identity & Personal type lists and record counts. It reuses SavedDocumentPreview for typed scan records and keeps untyped records available in Other Documents.

Documents → Identity & Personal opens a tile per type. A tile always opens that type's screen (`IdentityTypeDocuments.jsx`, in the Education member layout), titled "Identity & Personal" over the type's plural name with a count of documents for the selected family filter. Each row shows the document thumbnail, the family member's photo, name and relation, and the masked number (`XXXXXX450E`, Aadhaar `XXXX XXXX 1234`) on one line with a short label (`A/c No:`, `PAN:`, `Aadhaar:`, `DL No:`…, `SHORT_LABELS`) and the eye button on the right. Names and numbers ease from 13px to 12px as the row narrows (390px to 360px phones); only a name or number still too long moves to a second line, the number below its label. The eye button reads the full number back from the owner's saved review (PAN, Voter, Ration, Caste, Bank), and Aadhaar uses the PIN-checked reveal. Numbers the saved details already carry in full (Driving Licence, Passport, Birth, Income and EWS certificates) are revealed from those details, on the owner's and on shared documents. Documents shared from another account take the masked number from their shared details (the scanner already masks PAN, Voter, Ration, Caste, Bank and Aadhaar, for example `•••• 234F`); their eye asks the Connections service (`revealNumber`), which works only while the document is shared, and a shared Aadhaar asks for the viewer's own PIN. Passport and Driving Licence rows show Valid till / Expired on. Bank Accounts rows show only the account number, like the other types; the bank, IFSC and kind of proof are in the viewer and Document Details (Money → Bank Accounts keeps showing them). Documents still in review read Review pending and reopen the review. Download / Share sit above the bottom navigation, and a row opens the full-screen viewer, whose ⋮ adds Document Details (the saved details screen) to View Profile, Manage Access, Replace and Remove. `identityRows()` in `identityRows.mjs` builds the rows.

KYC asks for Aadhaar, PAN and bank proof together, so Identity & Personal → Bank Accounts also lists the bank proof filed under Money → Bank Accounts (passbook, cancelled cheque, statement; not FD or RD receipts). It is the same document, not a copy: Document Details opens it in Money → Bank Accounts.

The upload and image pickers read selected files into memory before preview. The review screen and upload use the same snapshot so Chrome does not need to reopen the device file when submitting the upload. Empty or malformed PDFs and images the browser cannot decode show an upload alert asking for a fresh original. A password-protected PDF can be opened in the browser with its password or replaced with an unlocked copy. The password is passed to the local PDF reader and cleared from the input on submission. Extraction uploads an unlocked, image-based copy under the normal document storage rules. The password is excluded from API requests, storage, and application logs.

The main Invoice & Warranties tile opens the household device list. Each linked device opens its product details and original files. The views read the same saved scans and use the selected family filter.

Documents → Invoice & Warranties is product-wise, like Vehicles and Property. A Products Summary card shows the number of products, how many are under warranty and a tile per warranty status (Under Warranty, Expiring Soon within 60 days, Expired, No Info). The Products List has one card per product with its brand and model, warranty status and papers. `productRows()` in `productRecords.mjs` joins a product's purchase invoice, warranties and service receipts the way the scanner matches household devices: the same serial number, or the same model number when one has no serial and the brands do not differ, or a device link the user saved. An invoice listing several products appears under each of them, and a paper that fits more than one product is not guessed onto either. Status uses the latest printed warranty expiry date. A product is listed under its buyer (or a service receipt's customer) for the family filter. Opening a product shows a details card (brand, model, serial number masked until the eye button is pressed, purchase date, seller, price, warranty status and plans, buyer), its documents, Download / Share and the full-screen viewer, using the shared `AssetDetail` component.

Bills & Renewals and Invoice & Warranties are separate document sections. Bills & Renewals holds recurring payments (electricity, water, gas, internet, mobile, recharges, DTH, subscriptions and society maintenance) and opens only from the main Bills & Renewals category; the Documents grid shows no Bills & Renewals folder. Invoice & Warranties holds one-time purchases (purchase and tax invoices, warranties, extended warranties, AMCs and service records) and belongs to the main Invoice & Warranties category. Both kinds were once filed in one folder, so `isRecurringBill()` in `savedDocumentRoute.mjs` moves a document saved in Invoice & Warranties whose type names a bill, and no purchase or warranty, into Bills & Renewals. Old Bills & Renewals links that named the Invoice & Warranties folder open Bills & Renewals. Home reminders open bills in Bills & Renewals and invoices in their own folder.

Product cards display a single-line heading and prefer the scanner's concise product summary. The original product description stays in the extracted details.

Linked service receipts appear in a product's originals and Service history. Review offers existing products under the selected profile for manual linking. A single-product invoice or warranty can also create a product record in review. Repair charges appear separately from purchase amounts.

Purchase Invoice review displays the extracted purchase date and only the explicitly printed invoice total as a monetary row. Printed captions are metadata and do not appear as extracted values.

The main category shows an illustrated Warranties empty state when the selected family filter has no records in Invoice & Warranties. The Add Documents button opens the existing upload flow.

The main Medical Records category shows an illustrated Health empty state when the selected family filter has no health documents. Add Health Record opens the document chooser with scanning and file upload options.

The main Property category shows an illustrated empty state when the selected family filter has no property documents. Add Property Record opens the document chooser. Saved property documents use cards with available property identifiers, area, sale price, registration and printed owners. View Records opens the document, and More Actions uses the existing file and access permissions.

With documents present, Health groups them by family member. Cards use saved profile measurements and show explicit allergies and existing conditions from reviewed, owned records. View Records opens a member originals screen with full-width image and first-page PDF previews, other member groups, and a download and share sheet for selected originals. More Actions uses the existing record and access checks.

Saved warranty plans, standalone invoices, and service or cash receipts use the same summary card layout. Linked invoices appear with their product. Saved warranty plans appear as summary cards in the main Warranties list. Purchase On and Price use values saved on the warranty first, with the linked invoice as a fallback. Linked invoices can also supply the retailer. View Receipt and View Warranty open the product's Uploaded Originals screen, with cropped previews, access to the full originals, and selection for download and native file sharing where supported. Standalone warranties show their own original. Service calls use the printed service phone number.

The main warranty card's More Actions menu offers Share, Download and Remove. Share and Download use the receipt when linked, or the warranty original otherwise. Manage access is shown as an inactive option. Remove asks for confirmation before deleting the original that backs the warranty card.

Device details offer Delete Warranty on manufacturer and extended warranty cards. After confirmation, the existing scanner delete endpoint removes that warranty original and its device links. Linked invoices and other documents remain available. Manage Linked Documents still offers Remove Link when the original should be kept.

The device card's More Actions menu also offers Delete Device. It returns to the device list and leaves the unlinked originals in Documents.

The main Bills & Renewals, Money, Medical Records, Insurance, Legal, Property, and Vehicles tiles open family-filtered lists of their saved documents. Scanned cards in those main categories show the saved extraction inline when expanded. Their Documents folders continue to list the originals.

The Money tile and saved scan links use `section=Money`. Existing Finance & Tax links and stored scanner categories resolve to Money.

Bills & Renewals offers All, Power, Internet, Recharge, and Subscriptions filters and an illustrated No Results state. Add Bill opens the shared document upload dialog. The history icon opens Payment History, with manually marked bills grouped by paid month. Receipt viewing remains unavailable without a provider-issued receipt. Mark as paid records a user-entered status on an owned scanned bill through the existing revision-checked custom-fields API. It does not initiate or verify a payment.

View Bill opens a bill detail screen with provider, saved amounts, account reference and due status. View original opens the stored document. Remind Later pre-fills the existing Events editor. Pay Now opens Payment Method with UPI preselected. Users can copy the bill reference and pay through their chosen app or biller's official checkout. Direct checkout requires an integrated bill-payment provider.

Local development offers labeled previews of the payment verification and confirmation screens. These previews do not change the bill or simulate an automatic payment result. Production does not expose preview controls.

Review Document keeps its header and original/save actions outside the vertically scrolling review body. Extracted values and printed captions wrap within their columns, and address fields use multiline input in edit mode.

Review displays complete numeric dates as day-month-year. Month-only dates display as month-year, and year-only fields retain their original precision.

Aadhaar review displays full birth dates as DD/MM/YYYY and year-only values as YYYY.

In Education Documents, member summary rows display compact certificate captions and omit a title prefix that matches the member named in the card header. The rows omit file-type badges and keep saved titles available in the document viewer. More Actions lets users choose a certificate to remove when multiple documents are shown and no single target is selected. Removal uses the existing confirmation and delete flow. Shared copies are excluded from the chooser.

The main Vehicles category shows an illustrated empty state when the selected family filter has no vehicle documents. Its Add Document button opens the existing upload flow.

Saved vehicle registrations in the main Vehicles category show a summary card using the extracted make, model, class, plate, chassis, registration date, engine number, fuel and owner when available. Registration validity drives the status badge. View Records opens Uploaded Originals for that vehicle. The gallery groups documents with the same saved registration number under the same family profile and keeps other vehicles separate. Motor policies filed under Insurance join the gallery too, once their saved details confirm a vehicle policy: by the printed vehicle number, else the profile's only vehicle of the same type (two-wheeler or car). Tapping a preview opens the existing original viewer.

The Vehicles overflow menu opens in place and supports native file sharing, original download and confirmed removal of the selected file. From the vehicle gallery header, these actions apply to the registration original. Manage access remains an inactive option.

The main Education journey groups originals for each family member by qualification. Equivalent labels such as M.Tech and Master of Technology share one milestone when their available exam identifiers agree. Qualification cards put the branch above the completion year and show the hall ticket and result side by side. The document footer links to the grouped originals, using shorter captions where the candidate name already appears on the card. Marks / Grade shows a saved percentage when available, then aggregate marks, then the saved grade or grade-point result.

Insurance policy review preselects related links for uniquely matching insured names in the current account. Review Connections can override these selections before save. The policy is filed once and appears in the linked profiles' Connected Documents. The saved screen offers to add the extracted advisor to Important Contacts and checks the current account for an existing normalized mobile number before creating a contact.
