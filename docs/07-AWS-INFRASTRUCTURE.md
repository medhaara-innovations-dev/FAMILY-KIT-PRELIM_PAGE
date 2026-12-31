# AWS infrastructure inventory

## Mumbai family member services

The `mumbai_branch` family member and profile picture clients use HTTP API `acipy0uo4e` in `ap-south-1`. All nine routes require the Mumbai Cognito JWT authorizer. The dedicated `familykit-mumbai-family-members` DynamoDB table uses `userId` and `memberId` string keys. The member and photo Lambdas have separate execution roles scoped to the new table and private, encrypted `familykit-mumbai-family-photos-675396683164` bucket. The deployment and synthetic smoke-test scripts are `scripts/deploy-mumbai-family.py` and `scripts/test-mumbai-family.py`.

On 2026-12-18 the Events category extension was deployed in Sydney. The Connections handler was restored to its original shared-event field list. [Web Push infrastructure](../backend/FamilyKit-Push/template.yaml) is pending approval and deployment.

Last verified: 2026-11-22. The inventory covers the AWS account in `ap-southeast-2`, accessed through profile `familykit`. Customer records, object contents, logs and secret values were outside the assessment.

## Lambda

All six functions use Python 3.14, x86_64 and `lambda_function.lambda_handler`. Their ZIPs each contain one source file, and no layers or Lambda event-source mappings were listed. API Gateway provides HTTP triggers. Cognito invokes the PIN function for three challenge phases.

| Function | Timeout | Memory | Execution role | Responsibility |
|---|---:|---:|---|---|
| familykit-pin-service | 10 s | 256 MB | PowerUserRole | PIN registration, account/profile lookup, challenge verification and recovery |
| FamilyKit-FamilyMembers | 3 s | 128 MB | FamilyKit-FamilyMembers-Role | Owner-scoped member reads and writes |
| FamilyKit-ProfilePictures | 30 s | 128 MB | FamilyKit-ProfilePictures-Role | Presigned photo lifecycle and metadata |
| FamilyKit-Diary | 30 s | 256 MB | FamilyKit-Diary-Lambda-Role | Diary CRUD |
| FamilyKit-Notes | 30 s | 256 MB | FamilyKit-Notes-Lambda-Role | Notes CRUD |
| FamilyKit-ImportantContacts | 30 s | 256 MB | FamilyKit-ImportantContacts-DynamoDB-Policy | Contact CRUD and category catalog |

## Other services

- API Gateway: six HTTP APIs with auto-deploying `$default` stages. No REST APIs were returned. The [API contracts](08-API-CONTRACTS.md) list route and CORS configuration.
- DynamoDB: nine tables. See [schema](09-DATABASE-SCHEMA.md).
- S3: `family-kit-profile-pictures` has all four public-access blocks, BucketOwnerEnforced ownership, AES256 default encryption and no bucket policy. CORS allows GET, HEAD, PUT and POST from the Amplify development origin, exposes ETag, and has a 3,000-second max age. See [photo handler](../backend/FamilyKit-ProfilePictures/lambda_function.py). Document storage needs verification.
- On 2026-12-17, `fk-documents-storage` gained GET-only CORS rules for `http://127.0.0.1:5173` and `https://dev-branch.d1l6et3gtffr4z.amplifyapp.com` with a 300-second max age. The existing upload rule was preserved. Browser preflight requests for GET returned HTTP 200 from both origins.
- Cognito: two pools observed. See [authentication](10-AUTHENTICATION-SECURITY.md) for active pool, clients and triggers.
- Amplify: app `d1l6et3gtffr4z` hosts the frontend. See [deployment](11-DEPLOYMENT-GUIDE.md).
- CloudWatch Logs: all six `/aws/lambda/<function-name>` groups exist with no configured retention period returned. Alarms and log contents need verification.
- IAM: the PIN execution role has `PowerUserAccess` attached. Other roles' effective permissions need verification. SES email identity and Bedrock inference profile listing were denied. Tracked PIN source uses Gmail via Secrets Manager. No verified Bedrock invocation is identified in tracked source.

## Lambda environment variables

See the [handler environment-variable names](../backend/README.md#lambda-environment-variables-and-resources) in the backend reference. Effective IAM permissions, SES configuration and any Bedrock account integration need verification.

## Lambda source reconciliation

Step 5A found text differences between the deployed and tracked handlers. Steps 5A and 5B verified that the differences were limited to whitespace and line endings. Step 5C approved Git commit `6e8eb4303e84bf057dbe6da250442d146cc7cf58` as the authoritative development baseline for these two functions only.

| Finding | Function and tracked handler | Accepted difference | Deployed ZIP `CodeSha256` |
|---|---|---|---|
| PIN-DIFF-001 | `familykit-pin-service`, [handler](../backend/familykit-pin-service/lambda_function.py) | Whitespace on an otherwise blank line, plus line-ending normalization. | `fZ/ZnbJTkKkEEiN7OT2em3FM+z8UjZqXQXk7udPQWzQ=` |
| FAMILY-DIFF-001 | `FamilyKit-FamilyMembers`, [handler](../backend/FamilyKit-FamilyMembers/lambda_function.py) | Trailing blank lines, plus line-ending normalization. | `B3W0XBF0REG4PMqO1q9FO8EPqjiXmZg7yA5P2vRyuAo=` |

Both findings are closed. No functional reconciliation, standalone formatting change or Lambda redeployment is required. The deployed implementations were unchanged. The preserved ZIP checksums matched AWS, and static Python syntax comparison verified executable parity. This comparison does not establish ZIP byte identity with the tracked files, full runtime dependency or configuration parity, or end-to-end behavior. See [deployment and rollback](11-DEPLOYMENT-GUIDE.md#documented-lambda-procedure).


Source: [backend README](../backend/README.md) and the live Lambda, Gateway, S3, Cognito, DynamoDB, Amplify, CloudWatch and IAM metadata checked during discovery.

## Mumbai family connections

The Mumbai-only `familykit-mumbai-connections` Lambda and DynamoDB table (`pk` string) use HTTP API `kjfkkqpnk7` in `ap-south-1`, account `675396683164`. The API uses the Mumbai Cognito pool, PIN profile table, family member table and private photo bucket. Public registration remains open, with family membership created lazily for registered accounts. Link invitations expire after seven days. Direct email delivery and connected document sources remain disabled. Deployment and synthetic integration testing are in `scripts/deploy-mumbai-connections.py` and `scripts/test-mumbai-connections.py`.

The website contact form uses the public `POST /contact` route on the same API. The Lambda settings `CONTACT_FROM_EMAIL` (sender) and `CONTACT_ROUTES` (topic → inbox) control where messages are emailed. Support, general and billing topics go to familykit2026@gmail.com; business, privacy and grievance go to hello@medhaara.com until official mailboxes exist. Both addresses are SES email identities in `ap-south-1`. The account is in the SES sandbox (200 emails a day, verified recipients only). Inline role policy `MumbaiContactFormEmail` allows `ses:SendEmail` on those two identities only when the From address is familykit2026@gmail.com. To change an inbox, verify the new address in SES, add it to that policy and update `CONTACT_ROUTES`. The in-app Report a problem page and Feedback form use the signed-in `POST /support/report` and `POST /support/feedback` routes on the same API and email the support inbox.

## Mumbai diary, notes, events and important contacts

HTTP API `u3ikvf75o4` in `ap-south-1` uses the Mumbai Cognito JWT authorizer and dedicated Lambda functions and DynamoDB tables `familykit-mumbai-diary`, `familykit-mumbai-notes`, `familykit-mumbai-events`, and `familykit-mumbai-contacts`. Each table uses `userId` as partition key and the corresponding entry, note, event or contact ID as sort key. The Mumbai connections Lambda now has read-only query permissions for the Events and Contacts tables. Private event notes and reminder times are excluded from shared results. Diary and Notes remain private. In-app reminders use the Events API. Browser push delivery remains pending a separate Mumbai push deployment. Deployment and integration tests are in `scripts/deploy-mumbai-personal.py` and `scripts/test-mumbai-personal.py`.
