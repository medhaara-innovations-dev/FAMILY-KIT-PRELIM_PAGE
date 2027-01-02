# FamilyKit Web Push

## Release status on 2026-12-19

The push Lambda is active in Sydney. The preference-restoration frontend has been built locally and requires a separate PWA release. Verify delivery on an enrolled phone after publishing the frontend.

## Deployment

Obtain owner approval for the new stack, supporting resources and any release. Use an approved artifact bucket and deployment role in ap-southeast-2. Verify the Events API ID, JWT authorizer, CORS policy and auto-deploy stage against AWS before deployment. Use the existing Cognito authorizer. Never log subscriptions, keys, bearer tokens or document data.

From this directory run `npm ci --ignore-scripts`, `npm test` and `cfn-lint -t template.yaml -r ap-southeast-2`. Package this directory with AWS SAM or `aws cloudformation package`. Deploy the packaged template with CAPABILITY_IAM and parameters EventsApiId, JwtAuthorizerId and PushSubject. Use a monitored HTTPS site or mailto address as the VAPID contact. Review the change set first. It should add one Lambda, one encrypted DynamoDB table, one minute-based schedule, roles, logs and an authenticated POST integration. No changes to Cognito or the existing data tables are required.

Deploy the frontend separately after the route is active. Vite serves the push worker on loopback during development. Production combines it with the existing offline shell. Reopen the installed app after closing any older tabs so the updated worker can activate.

## Verification

Sign-out pauses delivery by removing the subscription. The browser remembers the opted-in topic list separately for each account on this device. Signing in again restores delivery when browser notification permission is still granted. Turning notifications off explicitly clears that preference. Verify logout/login with two accounts, a muted topic, and an explicit opt-out. Previously deleted registrations require opting in once if no preference was saved.

- An unauthenticated POST must fail. An authenticated status request without a subscription returns only the public key and disabled state.
- In Profile & Settings → Manage Notifications, opt in on a dedicated test device. Request a test. Set a reminder a few minutes ahead in IST, close the app, check the phone shade and open it. Confirm authentication and that the correct occurrence opens. Check the bell with phone alerts off.
- Tap Snooze 10 min on an alert with the app closed and check that it returns once. Tap More times while signed out and check that the choices open after sign-in. Check that a used or invalid code gets 410 or 400 from `POST /notifications/snooze`.
- Repeat with a muted topic, a second device, a completed task and a changed event time. Check shared events with separate accounts. A reminder set days before an event also alerts the connected account; same-day reminder times and notes must never appear there. Exercise sign-out, revoked permission and expired subscriptions.
- Check sharing, connection and scanner changes after enrollment. These are generic activity alerts. The bell lists calendar reminders. A scan does not automatically create a dated reminder. A Notes reminder requires saving the calendar event.

## Operations and limits

Each tick queries enrolled devices and reads current event schedules, terminal scan statuses and connection or grant metadata. The first activity snapshot is silent. The existing connected calendar exposes one linked family. Shared events use public start time or 09:00 IST on all-day events. Reminders have a five-minute catch-up window. A device saved with `details: true` also receives the title, date and time of a reminder; other devices receive only a topic and tag. Push delivery is best effort. Snapshot polling can combine changes between ticks. Monitor Lambda duration, errors and DynamoDB reads as usage grows. Reads scale with devices and records, including scanner records. Load-test before broad rollout and partition the workload if ticks approach 55 seconds.

Disable the schedule first to pause delivery. Retain the table and its VAPID key across deployments. Losing or rotating the key requires fresh device subscriptions. Revoke endpoints through the authenticated disable action, or let delivery remove endpoints returning 404 or 410. Explicit sign-out unsubscribes the local browser and attempts server cleanup.
