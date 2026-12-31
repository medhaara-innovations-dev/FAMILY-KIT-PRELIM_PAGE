# Deployment guide

See the [Web Push release procedure and device tests](../backend/FamilyKit-Push/README.md) before enabling notification delivery.

Last verified: 2026-11-22.

## Verified frontend deployment

The [GitHub repo](https://github.com/medhaara-innovations-dev/FAMILY-KIT-PRELIM_PAGE) has `DEV_BRANCH`, `main` and `PROD_BRANCH`. Amplify app `d1l6et3gtffr4z` in Sydney tracks `DEV_BRANCH` with automatic builds enabled. The checkout and remote development head matched at `da84351`, which had a successful Amplify job.

Amplify runs `npm ci`, then `npm run build`, and publishes `dist/`. The SPA rewrite serves `/index.html` for client routes. Automatic branch creation is off. Diff-based frontend deployment is disabled at app and branch level. The branch has no build-spec override. The production frontend origin is `https://family-kit-prelim-page.amplify.app` (Amplify Gen 3 environment `production`, built from `mumbai_branch`); preview builds use `https://preview-as4b--family-kit-prelim-page.amplify.app`. Fingerprint login passkeys are bound to the production origin.

For an approved frontend release, review the diff, run the [frontend checks](12-TESTING-CHECKLIST.md), confirm the intended branch and push authorization, then inspect the Amplify job for the intended commit. Run approved smoke checks against the deployed site. Coordinate rollback through an explicitly approved known-good revision. The intended production promotion and rollback flow needs verification.

## Environment and testing

| Dimension | Current state |
|---|---|
| GitHub deployment branch | `DEV_BRANCH` |
| Amplify branch stage | `PRODUCTION` |
| Application lifecycle | Active development |
| Hosted environment | The current Amplify site serves the connected branch at the origin above. |
| Dedicated testing environment | Needs verification. The GitHub branch and Amplify stage labels establish no separation of Cognito, APIs or data. |

Define an owner-approved testing strategy in Step 6 covering environment isolation, synthetic accounts and data, access, and cleanup. See the [testing checklist](12-TESTING-CHECKLIST.md).

## Documentation-only synchronization

A normal Markdown-only push to `DEV_BRANCH` can trigger a build and frontend deployment. AWS Amplify supports skipping a commit's automatic build by appending `[skip-cd]` to its message. This applies to the connected Git workflow. App-specific behavior has not been exercised, and the marker governs automatic builds for that commit. [AWS Amplify build settings](https://docs.aws.amazon.com/amplify/latest/userguide/edit-build-settings.html)

After explicit Step 4C approval, verify the branch and remote head. Stage exactly the four root Markdown files and the 15 numbered guides, then validate the staged diff. Create the commit `docs: add FamilyKit architecture and maintenance guides [skip-cd]`. Recheck the remote head and confirm push authorization before a normal push to `origin/DEV_BRANCH`. Verify the GitHub commit and check Amplify for an unexpected job. Keep `backend/README.md` as a linked reference outside the commit.

## Documented Lambda procedure

On 2026-12-11, Gmail delivery diagnostics were deployed to `familykit-pin-service` in `ap-southeast-2`. AWS reported Active and Successful at revision `42e29123-97ca-4b1b-811f-7980d1680533`, with a matching package hash. The diagnostic logs the failed Google request stage and HTTP status.

### Scanner provider in Development

On 2026-12-11, long-policy PDF batch scanning was deployed to `FamilyKit-DocumentScanner` in `ap-southeast-2`. AWS reported Active and Successful at revision `611283ae-dc2a-4ef0-afd5-79bbb203ee7a`, with a matching package hash. Review messages for unverified page ranges and conflicts require a frontend release.

On 2026-12-11, specialization evidence matching and focused branch rereads were deployed to `FamilyKit-DocumentScanner` in `ap-southeast-2`. AWS reported Active and Successful at revision `40b9b3ae-d3b4-4192-9375-8d213495576d`, with a matching package hash.

On 2026-12-11, the passport Sex or Gender extraction update was deployed to `FamilyKit-DocumentScanner` in `ap-southeast-2`. AWS reported Active and Successful at revision `0f7c1e5f-f143-4526-a134-0e24d13cf373`, with a matching package hash.

On 2026-12-11, the shared academic route, marks memo aliases, printed specialization instructions, and manual result validation were deployed to `FamilyKit-DocumentScanner` in `ap-southeast-2`. AWS reported Active and Successful at revision `3adea03a-194e-43f4-b2f0-aceaf2954c07`, with a matching package hash. Manual percentage field visibility requires a separate frontend release.

On 2026-12-11, the education certificate title update was deployed to `FamilyKit-DocumentScanner` in `ap-southeast-2`. AWS reported Active and Successful at revision `5a2ac5a7-3011-44e2-a9a5-bf749ea1eb6e`, with a matching package hash. Direct display of a unique profile match requires a separate frontend release.

On 2026-12-10, a code-only update deployed PDF wrapper cleanup to `FamilyKit-DocumentScanner` in `ap-southeast-2`. AWS reported Active and Successful at configuration revision `db864bc8-c787-43af-a3fe-faa702894200`, with a matching package hash. Browser-side cleanup before preview requires a separate frontend release.

On 2026-12-10, the Service Receipt extraction module was deployed to `FamilyKit-DocumentScanner` in `ap-southeast-2`. The code-only update replaced `category_extraction.py` in the existing package. Lambda reported Active and Successful at revision `1ffd9eed-f55e-44d7-a4b5-9e1bfb6d5d24`, with a matching package hash.

The supplier-phone follow-up was deployed to the same Lambda on 2026-12-10. AWS reported Active and Successful at revision `ed1ab70d-0797-496f-bfd9-3834a8ad7902`, with a matching package hash.

On 2026-12-10, a code-only update added product linking for service receipts and expanded invoice extraction, preserving the deployed printed-caption handling. AWS reported Active and Successful at revision `81a8ae17-90d0-409f-bf12-004ebee57143`, with a matching package hash. The product picker and Service history frontend require a separate release.

A subsequent code-only update clarified purchase date and printed invoice total extraction. AWS reported Active and Successful at revision `29867584-149c-4806-8677-6af512e2ee71`, with a matching package hash. The change to show only Total Amount in Review Document requires a frontend release.

The shorter invoice title update was deployed to the same Lambda on 2026-12-10. AWS reported Active and Successful at revision `faaf22d3-0a7a-4e2b-8349-6d68f7a5d62d`, with a matching package hash.

The shared education extraction update was deployed to the same Lambda on 2026-12-10. AWS reported Active and Successful at revision `6b8405d9-801d-4ee8-824d-d5fee4e349d3`, with a matching package hash. The inline “out of” maximum in Review Document requires a frontend release.

The Intermediate stream validation fix was deployed to the same Lambda on 2026-12-10. AWS reported Active and Successful at revision `cafa55c6-6d0a-436b-aa04-da431a52afa8`, with a matching package hash.

The AI product-summary extraction update was deployed to the same Lambda on 2026-12-10. AWS reported Active and Successful at revision `09476629-72ee-4f8b-9f37-685f664b37ea`, with a matching package hash. Displaying the summary in one-line product cards requires a frontend release.

The optional RC purchase-date extractor was deployed to the same Lambda on 2026-12-10. AWS reported Active and Successful at revision `b4cd95a9-60bd-49f8-b7a4-dc38e862bd5f`, with a matching package hash.

The RC owner-registration date update was deployed to the same Lambda on 2026-12-10. AWS reported Active and Successful at revision `41ef53c3-99e8-4291-a0a4-1d487a52ba8e`, with a matching package hash.

The RC printed-caption extraction update was deployed to the same Lambda on 2026-12-10. AWS reported Active and Successful at revision `0e0c4b22-8283-4f38-8160-d99ecf7bc85f`, with a matching package hash.

The RC printed-month date parser fix was deployed to the same Lambda on 2026-12-10. AWS reported Active and Successful at revision `1182b375-01cd-4245-932a-2583ba8cd105`, with a matching package hash.

The education printed-results update was deployed to the same Lambda on 2026-12-10. AWS reported Active and Successful at revision `f01c8f67-0899-4914-ba20-3881b669c42b`, with a matching package hash. The review field order and manual Percentage / CGPA input require the corresponding frontend release.

The scanner defaults to Bedrock when `SCANNER_EXTRACTION_PROVIDER` is unset. For a Gemini test, package the scanner with its `src/requirements.txt` dependencies and deploy only to the verified Development scanner. In the Development Lambda configuration, set `GEMINI_MODEL_ID` to a Vertex Gemini model available in the configured `GEMINI_LOCATION`. The service-account JSON supplies the project ID unless `GEMINI_PROJECT_ID` is set. For the temporary environment-variable authentication path, enter the full service-account JSON into `GOOGLE_SERVICE_ACCOUNT_JSON` directly in AWS, within Lambda's combined environment size limit. Keep it out of source control, logs and deployment arguments.

Build the dependencies for the Lambda runtime and architecture because Google authentication brings native wheels. Set `SCANNER_EXTRACTION_PROVIDER=gemini` when ready to test with synthetic documents. This selects Gemini for initial extraction, supporting calls and on-demand policy extraction. Restore `SCANNER_EXTRACTION_PROVIDER=bedrock` to use Nova again. Gemini failures surface through the existing scanner errors without retrying the document on another provider.

For new Gemini scans, initial field discovery and document grouping use Gemini-specific prompts. The scan stores the safe candidate snapshot alongside the review fields. Aadhaar and PAN retain their existing identity review layouts and masking. Generic discovery records use the document review flow and do not populate the specialist record shapes used by features such as Education Journey or household asset linking. On-demand policy extraction remains a separate workflow.

The [backend README](../backend/README.md) describes a separate ZIP workflow. Before any approved code-only release, verify account, Region, function, current revision and rollback package. Review the matching directory and [API contract](08-API-CONTRACTS.md), then package only its `lambda_function.py` at the ZIP root. Release to the specified function only with explicit deployment approval. Verify code revision, runtime and an approved synthetic smoke case. Step 5C closed [source reconciliation](07-AWS-INFRASTRUCTURE.md#lambda-source-reconciliation) for the PIN and Family Members handlers. Step 5E is unnecessary for this closure, subject to final owner closure approval. Future remediation releases require their own review, verification and deployment approval.

### Current rollback limits

Both HTTP APIs and the PIN Cognito triggers target unqualified `$LATEST`. No numbered versions or aliases were verified for either inspected function. Alias-based rollback is therefore unavailable for these targets. The privately preserved Step 5A deployment ZIPs passed checksum verification and can serve as code rollback inputs after renewed verification and authorization.

Restoring code alone does not restore IAM policies, Lambda environment configuration, Cognito, API Gateway, DynamoDB data, S3 objects or other intervening resource changes. Step 7 should consider standardized versioning, packaging, configuration management, deployment verification and tested rollback procedures.

No tracked GitHub Actions workflow was found in the assessed branch. CodePipeline, CodeBuild and CodeConnections list permissions were denied. Any independent automatic Lambda deploy, Node.js build image version, custom domains, aliases, and production config need verification.

See [contributing](../CONTRIBUTING.md), [AWS inventory](07-AWS-INFRASTRUCTURE.md), and [troubleshooting](15-TROUBLESHOOTING.md).

On 2026-12-14, the Scan Usage & Cost feature was removed. The Sydney `FamilyKit-DocumentScanner` Lambda was restored to the package immediately before that feature. AWS verified it as Active and Successful at revision `2fa833ce-bf03-486c-a0cb-54d9ce779989`. The admin API routes were absent.

On 2026-12-15, the nominee allocation and insured coverage extraction update was deployed to the Sydney FamilyKit-DocumentScanner Lambda. AWS verified the matching package hash and reported Active and Successful at revision d8526d41-d6fa-4eeb-9dc4-989539839901. Nominee Profile display requires a separate frontend release.

On 2026-12-15, Gemini insurance advisor recovery was deployed to the Sydney FamilyKit-DocumentScanner Lambda. AWS verified the package hash and reported Active and Successful at revision 706b573b-eccb-498f-97de-b6275dc6a91f.

On 2026-12-15, the nominee-share API projection was deployed to the Sydney FamilyKit-DocumentScanner Lambda. AWS verified the matching package hash and reported Active and Successful at revision ba9242ef-bd35-4f10-9d2d-6fed7cadace0.

On 2026-12-15, explicit insurance premium due-date and coverage-type extraction was deployed to the Sydney FamilyKit-DocumentScanner Lambda. AWS verified the matching package hash and reported Active and Successful at revision 832bbad2-8182-4870-bec3-ec8376a0ead5. The insurance card layout requires a frontend release.

On 2026-12-28, the shared identity number reveal (`revealNumber`) was deployed to `familykit-mumbai-connections` in Mumbai. Only `dependent_sharing.py` changed; the rest of the live package was reused unchanged. AWS reported Active and Successful at revision `46e89335-e2ac-4586-bf21-e1801f40ae6a` with package hash `SXCLjGkG2salduVTOl1ChJcFK1ciX6tjLJ0DC27/Vd4=` matching the uploaded package. No IAM or environment changes were needed.

On 2026-12-30, dependent sharing began checking Identity & Personal permission (instead of Legal) for Birth Certificates and Ration Cards saved under Family; this was deployed to `familykit-mumbai-connections` in Mumbai. The live package was confirmed as the 2026-12-28 deployment (revision `46e89335-e2ac-4586-bf21-e1801f40ae6a`, hash `SXCLjGkG2salduVTOl1ChJcFK1ciX6tjLJ0DC27/Vd4=`), with `dependent_sharing.py` matching the repository. Only that file changed; the other 149 package entries were reused unchanged. AWS reported Active and Successful at revision `b2e4479d-5a51-473a-bd50-4c309d8ed478` with package hash `zZpkGUOpdud59qQ5hCT7F6nImcQP3e/UbG0KfzemSUk=` matching the uploaded package. No IAM, route or environment changes were needed. An unauthenticated `POST /dependent-profiles/open` returned 401, and the function logged no errors after the update.

On 2026-12-31, the website contact form was deployed to `familykit-mumbai-connections` in Mumbai. The live package matched the repository first. `lambda_function.py` changed and `contact_messages.py` was added; the other 149 package entries were reused unchanged. AWS reported Active and Successful at revision `59572d77-9202-422a-8416-1190e8ec6a2a` with package hash `O8lXUbCfIqlXVvuphhmsBPxKnpI3MYNEsoJeDBvaMPg=` matching the uploaded package. Settings `CONTACT_FROM_EMAIL` and `CONTACT_ROUTES` were added with every existing setting unchanged. Inline role policy `MumbaiContactFormEmail` was added, SES email identities were created for both inboxes, and public route `POST /contact` was added to API `kjfkkqpnk7` on the existing Lambda integration. An invalid message returned 400, `GET /founding` returned 200, the CORS preflight from localhost succeeded, and the function logged no errors.

Later on 2026-12-31, Report a problem was deployed to `familykit-mumbai-connections`. The live `lambda_function.py` and `contact_messages.py` matched the previous release first; those two files changed and the other 149 package entries were reused unchanged. AWS reported Active and Successful at revision `1bb68f61-589f-44f6-bc60-8e79d674469c` with package hash `lJB1y75e6SYoTiPVsbWg9EjPldnkIPOgL3edT0xe6wc=` matching the uploaded package; settings, runtime and role were unchanged. Inline policy `MumbaiContactFormEmail` now also allows `ses:SendRawEmail` (same identities and From condition) for screenshot attachments. Route `POST /support/report` was added with the existing Cognito JWT authorizer on the existing integration. An unauthenticated request returned 401, `GET /founding` returned 200 and an empty contact request returned 400.

Later on 2026-12-31, in-app Feedback was deployed to `familykit-mumbai-connections`. The live `lambda_function.py` and `contact_messages.py` matched the previous release first; those two files changed and the other 149 package entries were reused unchanged. AWS reported Active and Successful at revision `2bddf842-4417-4a8a-867d-801ce08740a6` with package hash `N0os08cQwHzV9Grg+70h/DEKSC4/E3VAIUvEINSLk/E=` matching the uploaded package; settings, runtime and role were unchanged. Route `POST /support/feedback` was added with the existing Cognito JWT authorizer on the existing integration; no IAM changes were needed. Unauthenticated feedback and report requests returned 401, `GET /founding` returned 200 and an empty contact request returned 400.

Later on 2026-12-31, the feedback website-permission fields (`publicConsent`, `displayName`, `testimonialStatus`) were deployed to `familykit-mumbai-connections` before the matching frontend release, because the backend rejects unknown fields. The live files matched the previous release; only `contact_messages.py` changed and the other 150 package entries were reused unchanged. AWS reported Active and Successful at revision `fbd6324a-ae5f-4469-972d-640e9d70b1d6` with package hash `2l+3Rt2JEoP7hghs5nyrK88+iPQZvwbDNoW8tyJNk4c=` matching the uploaded package; settings, runtime and role were unchanged. Unauthenticated feedback and report requests returned 401, `GET /founding` returned 200, an empty contact request returned 400, and no errors were logged.

On 2026-12-30, medical bundles (one patient's hospital papers saved as one Medical Records document with a page index, `medical_bundles.py`) were deployed to `familykit-mumbai-scanner` in Mumbai. The live package was first confirmed as the previous deployment (revision `7b2697b7-bdfc-4bd0-8067-77985bbdfbca`, hash `N/oi7wHOhDB2owuIj5wTCR7WfWSOzJ2YE7mmartiURs=`), with all 30 source files matching the repository. Only `lambda_function.py` changed and `medical_bundles.py` was added; the other package entries were reused unchanged. AWS reported Active and Successful at revision `1e5cda91-563a-4e6d-ac5e-ffb5ae6aa211` with package hash `hcY5/bkBdSqGg29I1JFwSU0QqvdKwJ0VbrqzRERpFcY=` matching the uploaded package. No IAM, route or environment changes were needed. Unauthenticated API requests returned 401. A direct invoke with an unsigned event returned 401 without a function error, confirming the new code loads. The Medical Records display of bundles requires the matching frontend release.

On 2026-12-28, blood donations without a certificate were deployed to `familykit-mumbai-scanner` in Mumbai. The live package was first confirmed to match the repository; only `lambda_function.py` changed and `blood_donations.py` was added. AWS reported Active and Successful at revision `b8b3d977-efa8-41e8-b801-ccad15e6013e` with package hash `g+r0r18RRAWZkj3L6MqzssJOQqc70qBtxP+tSV6x19E=` matching the uploaded package (previous hash `95U08ZWqlAjqKatVHRbbTe0kcQKDLURUgsokW4hErLU=`). The scanner role already allowed the table actions used; no IAM, route or environment changes were needed. Smoke tests with a synthetic account returned 401 without sign-in, an empty donation list, and 400 for a delete without a revision.

On 2026-12-28, the Blood Donation Certificate extraction type was deployed to `familykit-mumbai-scanner` in Mumbai. The live package was confirmed identical to the previous deployment; only `category_extraction.py` changed. AWS reported Active and Successful at revision `3aa8579a-43ea-4f95-a5b9-54760d3ad17d` with package hash `V3RiYod+lYd4rO0flp9wmCKQL+AgqpHUF+2ztA5vg0U=` matching the uploaded package (previous hash `g+r0r18RRAWZkj3L6MqzssJOQqc70qBtxP+tSV6x19E=`). No IAM, route or environment changes were needed; the synthetic-account smoke tests returned the expected 401, empty list and 400.

On 2026-12-28, the Blood Donation Certificate type gained the blood centre city, full address and phone (`bloodBankCity`, `bloodBankAddress`, `bloodBankPhone`; the centre phone is its only contact detail) in `familykit-mumbai-scanner`. The live package was confirmed identical to the previous deployment; only `category_extraction.py` changed. AWS reported Active and Successful at revision `7b2697b7-bdfc-4bd0-8067-77985bbdfbca` with package hash `N/oi7wHOhDB2owuIj5wTCR7WfWSOzJ2YE7mmartiURs=`. A synthetic-account smoke test returned 401 without sign-in, 200 with an empty donation list, and 400 for a delete without a revision.

On 2026-12-17, the Manage Access backend update was deployed to `FamilyKit-Connections` in Sydney. AWS reported Active and Successful at revision `319c54c1-5473-4bf1-ae7a-16d8e94a4818` with a matching package hash. Only `dependent_sharing.py` changed in the deployment ZIP. The updated Manage Access UI requires a separate frontend release.

The shared document categorization backend was deployed to the same function at revision `97cc3a10-4034-435e-893b-c547c3304806`. The execution role's existing scanner-table query gained access to the `category` and `subcategory` attributes. AWS reported Active and Successful and the package checksum matched. The categorized recipient view requires the corresponding frontend release.

The shared Aadhaar duplicate check was deployed to the same function at revision `9899bbbe-69e8-478d-8de9-01fc2e9f8008`. The execution role gained scanner-table GetItem access limited to the attributes used for this comparison. The Lambda package checksum matched and AWS reported Active and Successful. The duplicate warning in the hosted app requires the corresponding frontend release.
