# DynamoDB schema

The Web Push stack defines a separate encrypted table with string keys pk and sk. DEVICES partitions subscriptions by endpoint digest. Each row contains the authenticated userId, subscription, topics, opt-in time, version and activity fingerprints. CONFIG stores one VAPID key pair. DELIVERY rows deduplicate sends for two days via expiresAt. These rows and keys must stay out of logs. See [push operations](../backend/FamilyKit-Push/README.md).

Last verified: 2026-11-22. Key schemas came from Sydney table metadata. Item shapes come from handler code. No records were read.

All keys below are strings. No global or local secondary indexes were listed.

| Table | Partition key | Sort key | Representative item fields or purpose |
|---|---|---|---|
| FamilyKitFamilyMembers | userId | memberId | Name, relationship, mobile, optional profile details. The repository handler stores the custom label for Other as `relationshipDetail`. The Photo Lambda persists `profilePictureKey` and uses `PROFILE#SELF` for the owner photo. Smart Insights choices are optional attributes on the person's record (the owner's on `PROFILE#SELF`): `insightSameName`, `insightSameFather`, `insightSameMother` (string lists), `insightHealthCovered` (boolean) and `insightInviteLater` (date string). |
| FamilyKitPinCredentials | userId | — | Registration names and PIN verification material. |
| FamilyKitPinResetOTP | resetId | — | Recovery verification state, counters and `expiresAt`, which is the enabled TTL attribute. |
| FamilyKit-Diary | userId | entryId | `entryDate`, title, content, mood, timestamps. |
| FamilyKit-Notes | userId | noteId | Title, content, boolean reminder, `createdAt`, `updatedAt` and `createdDate`. |
| FamilyKit-Events | userId | eventId | Private event, schedule (`kind: schedule`) and note reminder (`kind: note`) fields, optional `noteId`, optional `reminderTime` and `reminderDays` (days before), `recurrence`, `weekdays` (digits, Sunday = 0), `repeatUntil`, `memberId`/`memberName`, and occurrence overrides and `completedOccurrences` keyed by original date. |
| FamilyKit-ImportantContacts | userId | contactId | Name, category, role, mobileNumber, optional email and timestamps. The handler also uses transactional state to enforce the Emergency cap. |
| familykit-mumbai-budget | userId | recordId | Budget expenses, monthly budgets and access settings. See the [Budget service](../backend/FamilyKit-Budget/README.md). |
| AWSintegration-success | id | — | Needs verification. |
| Test | id | — | Needs verification. |
| Type3 | id | — | No tracked application use found. Intended purpose needs verification. |

## Ownership and lifecycle

The repository member-uniqueness check uses the internal `parentRelationshipsRevision` attribute on the owner's existing `PROFILE#SELF` key. A conditional transaction serializes member creation and changes to identifying fields, including parent assignments. This leaves existing member IDs and photos intact and requires no key or index changes. The member-uniqueness check is deployed.

The deployed social-links update adds optional `instagramUrl`, `facebookUrl`, and `linkedinUrl` attributes to existing owner and member records when saved. Profiles with missing or empty values have disabled social icons. No key or index changes were required.

The tracked Family Members handler generates a UUID for each additional `memberId`. It also accepts `photoKey`, whose compatibility with `profilePictureKey` needs verification. The [Step 5 comparison](07-AWS-INFRASTRUCTURE.md#lambda-source-reconciliation) verified matching keys, ownership conditions and update expressions for both PIN and Family Members handler pairs. Source reconciliation requires no migration.

Business records are scoped to the Cognito subject as `userId`. Preserve that boundary for list and item operations and avoid accepting caller-supplied ownership. The profile picture object is stored in S3, with only the reference stored alongside the profile. Recovery expiry is also enforced by code. Data retention, deletion and backup policies need verification.

The repository owner-profile update adds optional profile details to the existing `FamilyKitPinCredentials` item. The owner-profile route is deployed. Existing items remain readable without those attributes, and the update does not change the key or credential fields. See the [owner profile API contract](08-API-CONTRACTS.md#pin-and-identity--gwy0jd7fs1).

Sources: [tracked handlers](../backend), [AWS inventory](07-AWS-INFRASTRUCTURE.md), and [API contracts](08-API-CONTRACTS.md).


## Scanner field configuration observation

The scanner record may have optional extractionMetadata and reviewMetadata attributes when document configuration observation is enabled. They record configuration version, document type, timestamp, field validation states, available provenance, and which configured fields were corrected. They contain no extracted values. Existing partition and sort keys, original objects, and API response shapes are unchanged. No migration is required.

Scanner review stores a private fileSha256 and revision. Owner-and-member guard items and closed draft receipts use the existing scanner partition and sort keys with internalKind. Guards serialize concurrent reviews. Receipts keep the replacement document ID and, until cleanup succeeds, obsolete S3 keys. Internal records are excluded from public document lists. Existing scanner documents remain readable.

Blood donations added without a certificate are internal records in the owner's scanner partition: sort key `_donation#<uuid>`, `internalKind` `bloodDonation`, `memberId` (Me or a family member the owner manages), `donationDate` (YYYY-MM-DD, not in the future), optional `place` (up to 120 characters), `donatedFor` (Voluntary, For a Family Member, For a Friend or For a Patient), optional `notes` (up to 500 characters), optional `certificateId` (a saved scan of the same member), `createdAt`, `updatedAt` and `revision`. They have no file, no `scanStatus` (so the scan stream ignores them) and no `objectKey`, so document lists, counts, alerts, nominees and sharing skip them. Deleting a donation keeps its certificate; deleting a certificate leaves the donation without one. Exact comparisons read at most three older unfingerprinted originals per review, and separate legacy uploader records are outside this lookup.

The scanner uses an owner-wide filing guard. Replacing a document writes an internal version item atomically with the update. The version item stores the prior extraction, owner association and S3 pointer inside a private snapshot. These records have no top-level member or object pointer and are excluded from listing and sharing. This change does not define a history retention schedule or add a history screen.
