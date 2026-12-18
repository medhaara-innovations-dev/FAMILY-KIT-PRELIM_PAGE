# FamilyKit Web Push

## Release status on 2026-12-18

The Events Lambda in Sydney accepts Bills, Documents and Notes. Connections retains the original private reminder contract. The Web Push stack and PWA changes are pending release. The FamilyKit profile was denied cloudformation:ValidateTemplate. Local template validation passed. No device has been enrolled by this release.

## Deployment

Obtain owner approval for the new stack, supporting resources and any release. Use an approved artifact bucket and deployment role in ap-southeast-2. Verify the Events API ID, JWT authorizer, CORS policy and auto-deploy stage against AWS before deployment. Use the existing Cognito authorizer. Never log subscriptions, keys, bearer tokens or document data.

From this directory run `npm ci --ignore-scripts`, `npm test` and `cfn-lint -t template.yaml -r ap-southeast-2`. Package this directory with AWS SAM or `aws cloudformation package`. Deploy the packaged template with CAPABILITY_IAM and parameters EventsApiId, JwtAuthorizerId and PushSubject. Use a monitored HTTPS site or mailto address as the VAPID contact. Review the change set first. It should add one Lambda, one encrypted DynamoDB table, one minute-based schedule, roles, logs and an authenticated POST integration. No changes to Cognito or the existing data tables are required.

Deploy the frontend separately after the route is active. Vite serves the push worker on loopback during development. Production combines it with the existing offline shell. Reopen the installed app after closing any older tabs so the updated worker can activate.

## Verification

- An unauthenticated POST must fail. An authenticated status request without a subscription returns only the public key and disabled state.
- In Profile & Settings → Manage Notifications, opt in on a dedicated test device. Request a test. Set a reminder a few minutes ahead in IST, close the app, check the phone shade and open it. Confirm authentication and that the correct occurrence opens. Check the bell with phone alerts off.
- Repeat with a muted topic, a second device, a completed task and a changed event time. Check shared events with separate accounts. No private reminder times or notes may appear on the other account. Exercise sign-out, revoked permission and expired subscriptions.
- Check sharing, connection and scanner changes after enrollment. These are generic activity alerts. The bell lists calendar reminders. A scan does not automatically create a dated reminder. A Notes reminder requires saving the calendar event.

## Operations and limits

Each tick queries enrolled devices and reads current event schedules, terminal scan statuses and connection or grant metadata. The first activity snapshot is silent. The existing connected calendar exposes one linked family. Shared events use public start time or 09:00 IST on all-day events. Reminders have a five-minute catch-up window. Push delivery is best effort. Snapshot polling can combine changes between ticks. Monitor Lambda duration, errors and DynamoDB reads as usage grows. Reads scale with devices and records, including scanner records. Load-test before broad rollout and partition the workload if ticks approach 55 seconds.

Disable the schedule first to pause delivery. Retain the table and its VAPID key across deployments. Losing or rotating the key requires fresh device subscriptions. Revoke endpoints through the authenticated disable action, or let delivery remove endpoints returning 404 or 410. Explicit sign-out unsubscribes the local browser and attempts server cleanup.
