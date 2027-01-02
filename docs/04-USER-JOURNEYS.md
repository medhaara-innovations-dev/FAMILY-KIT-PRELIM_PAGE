# User journeys

Last verified: 2026-11-22. These are source traces. See [testing](12-TESTING-CHECKLIST.md) for evidence still needed.

## Signup and PIN creation

From [SignupPage.jsx](../src/auth/SignupPage.jsx), enter email, verify the six-digit Cognito code, enter your name and family name, review, then enter and confirm a four-digit PIN. Signup obtains a Cognito session before saving the PIN. After registration succeeds, the success animation leads to Login through client-side navigation. The user signs in with their email and PIN before entering Home. The dashboard displays the registered personal name and refreshes it from the authenticated profile API.

```mermaid
sequenceDiagram
  actor U as User
  participant W as Signup page
  participant C as Cognito
  participant P as PIN HTTP API
  participant D as DynamoDB
  U->>W: Enter email and confirm code
  W->>C: Sign up and confirm email
  C-->>W: Confirmation and session flow
  U->>W: Review names and confirm PIN
  W->>P: POST /pin with Cognito access token
  P->>D: Store registration and PIN verification material
  P-->>W: Registration result
```

## Sign-in and recovery

[LoginPage.jsx](../src/auth/LoginPage.jsx) resolves the email identity, starts a Cognito custom challenge and submits the PIN. [ForgotPinPage.jsx](../src/auth/ForgotPinPage.jsx) requests a recovery code, verifies it and submits the new PIN with the reset authorization. See [auth](10-AUTHENTICATION-SECURITY.md) for session and recovery rules.

[Profile & Settings](../src/MyProfile.jsx) opens the shared Reset PIN screen. The back arrow and the “Remember your PIN?” link return to Profile & Settings when entered from there. When entered from login, both controls lead to login.

Forgot PIN opened from the PIN popup returns to the screen that asked for the PIN. View Profile in a document viewer opens the member's profile; its Back returns to the same document, still open. See [frontend architecture](06-FRONTEND-ARCHITECTURE.md#back-navigation) for the shared Back rules.

Confirming **Sign Out** in Profile & Settings clears the browser session and returns to the public landing page.

## Family and photos

The registered account owner is distinct from additional members. The initial family contains the owner alone. The dashboard places the owner first and loads additional members through the authenticated Family Members API. Additional members use unique `memberId` values. The self photo uses `PROFILE#SELF`. See [family rules](05-FEATURE-SPECIFICATIONS.md#family-ownership-and-filtering).

Member profiles return to the Home preview or My Family directory that opened them. The directory returns to Home. The self profile returns to its launcher, and Profile & Settings returns to Home. Discarding Add Family Member returns to its launcher, while a successful addition opens My Family with confirmation. Saving or canceling an edit returns to the same member profile. Deleting a member returns to My Family.

The local frontend previews up to four profiles, including the owner, in a horizontally scrollable row with Add Member at the end. Select **View All** to open the full family directory, or select **Add Member** to start a new profile. The form has three steps: Basic Details, More Important Details & Address, and Review Details. On the final review step, choose and crop an optional profile photo, then select Add Member. The app creates the member before uploading the photo. You can also save without a photo and add one later. Open My Profile for the signed-in user's profile.

```mermaid
sequenceDiagram
  participant W as Profile screen
  participant P as Photo API
  participant S as S3
  participant D as Family members table
  W->>P: Request upload for memberId and contentType
  P-->>W: Presigned form and object key
  W->>S: Upload cropped photo
  W->>P: Confirm memberId and object key
  P->>S: Verify object metadata
  P->>D: Save owned photo reference
  P-->>W: Result
```

## Records and navigation

Open Diary, Notes, or Important Contacts from the dashboard or linked category, then list, create, view, edit, or delete records where supported. Category search filters card titles. The selector starts with **All Family** and **Me** and adds relationship options from the authenticated member list. Selection updates the UI. Filtering stored records by `memberId` is future work. Events currently provides calendar navigation and a visual empty state.

The Diary, Notes, Events and Important Contacts back arrows return to Categories when opened from their category tiles. When opened from Home or from a direct link, they return to Home. Diary and Notes carry the entry point through their view and edit screens.

On Home, Need Attention and Coming Up show up to three cards to swipe and a **View All** link to the full list. Selecting a card opens that event, schedule or document. An overdue insurance premium opens the Insurance cards, where it can be marked as paid.

Sources: [dashboard](../src/MyFamilyPage.jsx), [member form](../src/AddFamilyMemberPage.jsx), [photo wrapper](../src/api/profilePicturesApi.js), and [feature specs](05-FEATURE-SPECIFICATIONS.md).

In Identity & Personal, All Family shows ten document-type headings. Opening a type lists accessible records. Selecting an individual shows available summaries and opens a single record directly.

After creating a family profile from document review, a successful save returns to Home. If filing needs further action, the existing review opens over Home with the new profile and any available review state, without uploading the original again.

From the plus button, choose **Upload Images** and select up to 20 JPEG or PNG pages of one document at once. Phone photos are made smaller on the device first, so a set of pages fits the 10 MB upload limit; a PDF over 10 MB gets a smaller copy before upload. Review the selected pages together before extracting details. **Replace** swaps just the current page.

One patient's hospital papers (a discharge summary, lab reports, prescriptions, scan reports, hospital bills) can be uploaded together as one PDF or set of images, up to 40 pages. When every page names the same patient, review shows what is on which pages and the papers are saved as one record. In Medical Records it appears as a "Hospital stay" under Discharge Summaries, and its lab reports and prescriptions also appear in those lists, opening at their pages. Papers for different patients are still asked to be uploaded separately.
