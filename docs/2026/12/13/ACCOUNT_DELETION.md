# Account deletion

People can ask to delete their account inside the app (Apple guideline 5.1.1(v), Google Play's account deletion rules). The ask is a **request**: it is stored, shown back to the person as a status, and we carry it out ourselves with an admin script. The account keeps working until we do.

Branch `feature/account-deletion-request`. Related: [docs/store/PRIVACY_AND_DATA_DISCLOSURES.md](../../../store/PRIVACY_AND_DATA_DISCLOSURES.md), the web pages `apps/web/src/screens/DataDeletion.tsx` and `PrivacyPolicy.tsx`, `apps/mobile/TESTING.md` (Feature 19).

| | |
|---|---|
| Promise to people | "within 14 days" (`ACCOUNT_DELETION_WINDOW_DAYS` in `src/models/constants.ts`; the one number to change, plus the two web pages). **Decided by the owner, 2026-12-14.** |
| Where the request lives | `accountDeletionRequests/{uid}` |
| Who deletes | the owner, with `apps/mobile/scripts/accountDeletion.ts` |
| How the owner hears | an email, from a log-based alert on the Function `onAccountDeletionRequested` (see "Telling the owner a request came in"); owner decision, 2026-12-14 |
| How it ships | JavaScript only (no new native dependency): an over-the-air update, plus a Firestore rules deploy and the alert Function (the release workflow does both on merge), then the owner runs `npm run release:setup-deletion-alert` once |

## What the person sees

1. **Account** tab, bottom: a red "Delete account" row (hidden in demo mode) next to "Privacy policy" and "What's new".
2. The **Delete account** screen (`src/app/(protected)/delete-account.tsx`) lists what goes (profile, posts and their media, messages, private notes and reactions, connections, Circle memberships, and any Circle they host), says "within 14 days", "until then Angelia works as usual", "you can cancel from Account".
3. "Request account deletion" opens a destructive confirm (`useActionModal().confirm`) that says "We'll email you to confirm before anything is deleted", then writes the request. Offline, the write is queued on the phone and the card says "Saved on this phone. We'll send your request when you're back online." until it syncs (the listener reads `metadata.hasPendingWrites`).
4. **Account** then shows a card instead of the row: "Deletion requested on <date>. We'll delete your account and everything in it within 14 days. Until then, Angelia works as usual." with **Cancel request**. When we have started (`processing`) it reads "Deleting your account" and cannot be cancelled.

## Data model

`accountDeletionRequests/{uid}` (type `AccountDeletionRequest` in `src/models/types.ts`). It holds no personal detail beyond the uid, so it can stay after the account is gone as our record.

| Field | Meaning |
|---|---|
| `status` | `requested` (asked), `processing` (we started; cannot be cancelled), `deleted` (done), `cancelled` (changed their mind; can ask again) |
| `requestedAt` | epoch ms of the latest request |
| `platform` | `ios` or `android` |
| `appVersion` | the app version it was sent from |
| `cancelledAt` | epoch ms, or `null` |
| `processedAt` | epoch ms we started / finished, or `null`; written only by the script |

The Cloud Functions types are unaffected, so the type-sync rule doesn't apply: the one Function that reads this collection (`onAccountDeletionRequested`, the owner's alert) reads `status`, `platform`, `appVersion` and `requestedAt` through a local type and shares nothing with `src/models/types.ts`.

### Rules (`firestore.rules`)

Narrower than nothing, wider than before only for the person's own document: before, the collection was denied by the default rule.

- **read**: the person, their own document only (no listing).
- **create**: the person, own uid, `status == 'requested'`, exactly the six fields, `platform` ios/android, `appVersion` under 32 characters, `requestedAt` within 24 hours of the server time (a wrong phone clock still works; a request can't be backdated by weeks to look overdue), `cancelledAt`/`processedAt` null.
- **update**: the person, in two cases only: `requested` -> `cancelled` (touching only `status` and `cancelledAt`), or `cancelled` -> `requested` (a fresh request that passes the same checks as a create).
- **delete**: nobody. `processing` and `deleted` are written only by the Admin SDK, which is why a person can't cancel once we start.
- Proved with real emulator ID tokens: `npm run test:rules:account-deletion` (`scripts/testAccountDeletionRules.ts`), 44 checks, including `requestedAt` 25 hours off or weeks back (refused) and 11 minutes off (allowed), over-long values and another person reading, creating or cancelling theirs, signed out, tampering with fields and statuses, and every attempt after `processing`/`deleted`.

### Older app versions

Versions before this one don't show the option and never write the document. Nothing they read or write changed.

## Client file map

| File | Role |
|---|---|
| `src/app/(protected)/delete-account.tsx` | explanation, destructive confirm, sends the request |
| `src/components/account/AccountDeletionStatusCard.tsx` | status text and "Cancel request" |
| `src/components/account/AccountTab.tsx` | the rows (Privacy policy, Delete account) and the card |
| `src/hooks/useAccountDeletionRequest.ts` | live listener on the person's request |
| `src/services/firebase/firestore.ts` | `requestAccountDeletion`, `cancelAccountDeletion`, `subscribeToAccountDeletionRequest` |
| `src/lib/privacyPolicy.ts` | opens `PRIVACY_POLICY_URL` in the in-app browser (copies the link if it can't) |
| `src/app/auth.tsx` | "Privacy policy" link under "Try Demo Mode" |

## Where a person's data lives

Found by reading `src/models/types.ts`, `firestore.rules`, `storage.rules`, `functions/src/index.ts` and `src/services/firebase/`. The script deletes every one of these (`uid` is the person):

| # | Where | What the script does |
|---|---|---|
| 1 | Firebase Auth user | disables first (and revokes sessions), deletes last |
| 2 | `usersPublic/{uid}`, `usersPrivate/{uid}`, `usersSecret/{uid}` | delete |
| 3 | `userNotificationSettings/{uid}` (push tokens = their devices, reminder settings) | delete |
| 4 | `userInbox/{uid}/items/*`, `tasks/{uid}/items/*`, `connections/{uid}/people/*` | delete the whole tree |
| 5 | `connections/{other}/people/{uid}` (the other side of each connection) | delete |
| 6 | `channels` they host (their Daily Circle `{uid}-daily` and custom Circles) | delete (see "Circles they host") |
| 7 | `channels/*.subscribers` in others' Circles (including others' Daily Circles) | `arrayRemove(uid)` |
| 8 | `posts` they wrote, and every post in a Circle they host | delete the post with its `messages`, `comments` and `privateNotes` (and their thread messages) |
| 9 | Storage files under `posts/{postId}/` of each deleted post (post media, message photos, private-note photos) | delete, each file by its exact name |
| 10 | `posts/*.reactions` and `posts/*.conversationEnrollees` on others' posts | remove their reactions and conversation spot |
| 11 | `posts/*/messages/*` they wrote on others' posts | delete, with their message photos |
| 12 | `posts/*/messages/*.reactions` (conversation and private-note threads) | remove them from each emoji; an emptied emoji is removed |
| 13 | `posts/*/privateNotes/*` they wrote on posts that stay (not by `hostId`: the rules don't tie it to the post's author, so anyone could name someone else there; notes on their own posts go with the post) | delete the note, its thread and its Storage files |
| 14 | `posts/*/comments/*` (older comments) | delete theirs |
| 15 | Storage `posts/*/messages/{uid}/*` and `posts/*/privateNotes/*/{uid}/*` (photos they uploaded into others' posts, found by the uploader folder in the path, which the Storage rules bind to the signed-in person; never from `images[].storagePath`, which the message rules only require to start with `posts/{postId}/`) | delete, each file by its exact name |
| 16 | Storage `avatars/{uid}/` | delete, each file by its exact name |
| 17 | `userInbox/{other}/items/*` that name them (`actorId`, `requesterId`, `fromId`, `inviterId`) or point at a deleted post or Circle | delete |
| 18 | `connectionRequests` (`fromId`/`toId`), `channelJoinRequests` (`requesterId`/`channelOwnerId`), `circleInviteRequests` (`inviterId`/`inviteeId`/`channelOwnerId`), `disconnectRequests`, plus every join/invite request for a Circle they host | delete |
| 19 | `publicChannelInvites` they own or for their Circles | delete |
| 20 | `notifications` (`actorId` or `target.userId`) not yet processed, `notificationCooldowns` (`actorId`/`targetUserId`) | delete |
| 21 | `feedback` they sent (holds their email) | delete |
| 22 | `accountDeletionRequests/{uid}` | kept, marked `deleted` with `processedAt` |

Not touched, because it holds nothing about them: other people's `userNotificationSettings.postByCircle` entries for a deleted Circle (an id only; the existing Circle cleanup doesn't remove them either).

### Circles they host

**Decision (owner, 2026-12-14): a Circle's Host leaving deletes the Circle**, Daily and custom, with everything members posted in it. It is what the existing cleanup (`deleteMarkedChannels`) already does when a Host deletes a Circle, there is no way to hand a Circle to another member (`ownerId` can't change, and there is no Host-transfer flow), and keeping a Circle with no Host leaves posts nobody can manage. The delete screen tells people this in plain words. If the owner would rather hand Circles over, that is a new feature (transfer flow, rules, notifications), not a change to this script.

### Known limits

- The script scans the posts, messages, private notes, comments and inbox items of the whole project (paged, read only) to find reactions and messages by the person, because Firestore can't query "any emoji list containing them". The retention jobs keep that set small (posts expire after 14 / 90 days); it is a few thousand reads at beta size. Add collection-group indexes if it ever grows.
- The reverse connection entry is found through the person's own connections list (connections are mutual, written together by `onConnectionRequestAccepted`). A one-sided leftover (a bug) would not be found.
- Text other people wrote that merely mentions them by name is not searched.

## The script

`apps/mobile/scripts/accountDeletion.ts`, npm scripts in `apps/mobile/package.json`:

| Command | Does |
|---|---|
| `npm run account-deletion -- list --production` | pending requests (`--all` adds finished ones): uid, email, date, age, platform, version, `OVERDUE` after 14 days |
| `npm run account-deletion -- process <uid> --production` | **dry run**: prints the request, the person's email, and every document, edit and Storage path it would touch |
| `npm run account-deletion -- process <uid> --production --apply` | does it |
| `npm run account-deletion:emulator -- ...` | the same against the local emulators (no `--production`) |

How it behaves:

- **Refuses to touch production unless `--production` is given**, and refuses `--production` with emulator hosts set. In emulator mode all three emulator hosts must be local.
- **Only deletes people who asked**: no request, or a `cancelled` one, is refused.
- **Lock first, then plan, then act.** `--apply` begins by taking the lock: the request goes `requested` -> `processing` in a transaction (a re-run on `processing` or `deleted` passes through; `cancelled` or no request is refused). The rules let a person cancel only while `requested`, so a cancel either landed first (the script refuses and deletes nothing) or is refused from then on. Only after the lock does it disable the sign-in (and revoke sessions), read everything, print the plan, and act: Storage files (each by exact name; if one fails it stops with the documents intact, so a re-run finds them), edits to others' documents, document deletes, the Auth user, and last `processing` -> `deleted` (a transaction that only accepts `processing`). The dry run takes no lock and changes nothing.
- **Failures aren't swallowed.** Only "not found" (already gone) is ignored; any other failed edit or delete is listed and stops the run before the request is marked `deleted`, so it stays `processing` and a re-run finishes it. It ends with an applied summary (counts per category).
- **Tokens outlive the lock by up to an hour.** Disabling the sign-in and revoking sessions doesn't invalidate an ID token already issued, which Firebase accepts for up to an hour, so the app could still write something during that time. The script says so at the end: **re-run `process <uid> --apply` an hour later** to sweep anything written since (see the owner steps below).
- **Idempotent**: every step re-finds what is left, so a re-run (after a crash, or on a finished request) deletes the rest and changes nothing else; a finished request's record is not rewritten.
- Credentials: production uses Application Default Credentials (`gcloud auth application-default login`), never a key file.

This is a recurring admin tool, not a one-time backfill, so it isn't a private Cloud Function (`apps/mobile/docs/one-time-scripts.md` covers one-time scripts). It follows that doc's habits: dry run first, idempotent, tested on the seeded emulators, handed over as commands in `RELEASE_TASKS.md`.

### How the owner runs it

When the alert email arrives (or weekly, if you missed one), from `apps/mobile`:

```bash
gcloud auth application-default login      # once
npm run account-deletion -- list --production
npm run account-deletion -- process <uid> --production           # read the dry run; it shows their email
# confirm with the person by email (see "Confirming with the person" below), then:
npm run account-deletion -- process <uid> --production --apply
# an hour later, sweep anything written with a token that was still valid:
npm run account-deletion -- process <uid> --production --apply
```

Do it inside the 14 days; `list` marks late ones `OVERDUE`.

### Confirming with the person

The app and the web page both promise "We'll email you to confirm before anything is deleted", so no one is deleted without this step. Send it from the support address (`angelia-support@moondreams.dev`) to the email the dry run prints, soon after the request arrives (day 0 to 2, so there is room inside the 14 days).

Template:

> Subject: Confirm your Angelia account deletion
>
> Hi <first name>,
>
> We got your request to delete your Angelia account. Before we do anything, please reply to this email with "Yes, delete my account" to confirm it was you.
>
> Once you confirm, we'll delete your account and everything in it, and it can't be undone. If you didn't ask for this, or you changed your mind, you can cancel the request in the app under Account, or just tell us here.
>
> The Angelia team

What to do:

- **They reply yes:** run the `--apply` steps above, then email "Your Angelia account has been deleted" so they know it's done.
- **They reply no, or cancel in the app:** don't delete. A cancelled request is refused by the script anyway.
- **No reply: owner decision, recommended default is to proceed after 7 days.** They asked inside the signed-in app, so the request itself is strong evidence it was them, and the 14 days we promised don't pause while we wait. Send one reminder at day 4, then run `--apply` on day 7 if there is still no reply and the request is still `requested`. Keep the email thread as the record. If the owner would rather never delete without a yes, say so and this section changes to "wait, remind at day 7, and tell them it will stay open until they reply", which breaks the 14-day promise.
- **The email bounces or is a Hide My Email relay that no longer forwards:** treat it as no reply and follow the same 7 days.

### Google Analytics and Crashlytics (applies once analytics ships, 1.0.11)

Once the analytics PR ships, the app sets the Firebase uid as the Google Analytics and Crashlytics user id, so deleting an account also means deleting that data. The script does not do this (the Google Analytics User Deletion API needs credentials and a property id we don't have), so after `--apply`:

1. **Google Analytics 4: delete the person's user data by hand.** Explore -> create or open a **User explorer** -> in the "Effective user ID" column pick the person's uid -> click the **Delete user** icon at the top right of the report -> **Delete**. You need the Editor role on the property. The data stops showing in explorations within 24 hours and is permanently removed within 63 days. It can't be undone. ([GA4 User explorer, "Delete user data"](https://support.google.com/analytics/answer/9283607).)
   - Admin -> Data collection and modification -> **Data deletion requests** is the wrong tool for this: Google says it erases text collected in event parameters, and points to User explorer for data tied to user ids ([Data-deletion requests](https://support.google.com/analytics/answer/9940393)).
2. **Crashlytics: nothing to do.** Firebase keeps crash traces and their identifiers for 90 days before it starts removing them from live and backup systems ([Firebase privacy and security: Crashlytics](https://firebase.google.com/support/privacy)).

The script prints this checklist after every `--apply`. The 14 days we promise covers our own systems; these two take up to 63 and 90 days. The privacy policy should say so (the analytics PR owns that wording).

## Testing (emulators)

- `npm run test:rules:account-deletion`: the rules, 44 checks.
- `npm run test:deletion-alert`: the owner's alert Function on its own emulators (see "Telling the owner a request came in").
- `npm run seed:reset && npm run test:account-deletion`: end to end. Adds extra data the seed doesn't reach (Alex's reaction, message and photo on Jamie's post, a Circle Jamie hosts with Alex as a member, Jamie's post in Alex's Circle, a connection request, feedback, a notification, an inbox item, Storage files), has Alex create his request **as himself through the rules**, runs the script (list, dry run, `--apply`, `--apply` again), then checks: the dry run changed nothing; no document path, field or Storage file still names Alex (except his request, marked `deleted`); his Circles and the posts in them are gone; every document that doesn't involve him is byte-identical; Jamie's and Sam's accounts, Daily Circles, posts, messages and photos are intact with only Alex's reactions and membership removed; the second `--apply` finds 0 steps and changes nothing. Run it, then `npm run seed:reset` to bring Alex back.

## Telling the owner a request came in

**Decision (owner, 2026-12-14): an email alert when someone requests deletion.** No new service and no secrets: a Cloud Function writes one log line, and Cloud Monitoring emails the owner when it sees that line.

1. **The Function** `onAccountDeletionRequested` (`functions/src/index.ts`) fires when `accountDeletionRequests/{uid}` is created, or goes from `cancelled` (or anything not `requested`) back to `requested` (a re-request). It writes one structured warning, `logger.warn('account_deletion_requested', { uid, platform, appVersion, requestedAt })`. The uid only: no email, no name. Edits that leave the status at `requested`, cancelling, and the script's `processing` and `deleted` write nothing. It has no other side effect.
2. **The alert** is a log-based alerting policy named "Angelia: account deletion requested" in the project, matching `resource.type="cloud_run_revision" AND severity=WARNING AND jsonPayload.message="account_deletion_requested"`, emailing one notification channel. A log-based alert sends at most one notification per five minutes (the shortest Google allows), so a second request inside five minutes has no email of its own; it still shows in `list --production`. The email links to the policy's documentation, which says to run `npm run account-deletion -- list --production`.
3. **One-time setup, after the Function is deployed** (a release does that): from `apps/mobile`

   ```bash
   gcloud auth login                                # if `--check` says you're signed out
   npm run release:setup-deletion-alert -- --check  # shows what exists and what it would create; changes nothing
   npm run release:setup-deletion-alert             # asks for the email address, then creates what is missing
   ```

   `scripts/setupDeletionAlert.sh` never stores an address (it asks), reuses an existing email channel for the same address, and is safe to re-run: it creates only what is missing, and attaches the channel to an existing policy if it isn't already. To test, request deletion of a throwaway account in the app; the email arrives within a few minutes.

The script runs these `gcloud` commands (project `angelia-020726`):

| Step | Command |
|---|---|
| Find email channels | `gcloud beta monitoring channels list --filter='type="email"' --format='value(name,labels.email_address,displayName)'` |
| Create the channel (only if none has that address) | `gcloud beta monitoring channels create --display-name="Angelia owner email" --type=email --channel-labels=email_address=<address>` |
| Find the policy | `gcloud monitoring policies list --filter='display_name="Angelia: account deletion requested"' --format='value(name)'` |
| Create the policy (only if missing) | `gcloud monitoring policies create --policy-from-file=<policy.json>`, a `conditionMatchedLog` condition with the filter above, `alertStrategy.notificationRateLimit.period` `300s`, `autoClose` `604800s`, and the channel |
| Attach the channel (only if the policy lacks it) | `gcloud monitoring policies update <policy> --add-notification-channels=<channel>` |

Why these commands: `gcloud monitoring policies create --policy-from-file` is the generally-available command, and Google's own log-based-alert guide uses it ([Create a log-based alerting policy by using the API](https://cloud.google.com/logging/docs/alerting/log-based-alerts)); `notificationRateLimit` is required for a log-match condition. Notification channels are still `gcloud beta monitoring channels` (there is no generally-available `channels` group; see [Create and manage notification channels by API](https://cloud.google.com/monitoring/alerts/using-channels-api)). The email channel type takes a single label, `email_address`. The Monitoring API must be enabled on the project; if it is not, gcloud says so and offers `gcloud services enable monitoring.googleapis.com --project=angelia-020726`. Log-based alerts: [overview](https://cloud.google.com/logging/docs/alerting/log-based-alerts), [monitoring your logs](https://cloud.google.com/logging/docs/alerting/monitoring-logs).

Tested without credentials: signed out (an empty gcloud config) the script stops with "Not signed in to gcloud. Run gcloud auth login". The policy and channel calls were exercised against a stand-in `gcloud` (nothing was created in the real project), and the Function on its own emulators (`npm run test:deletion-alert`). The first real run is the owner's.

If the email ever stops coming, `list --production` weekly is still the fallback.

## Manual test steps

`apps/mobile/TESTING.md`, Feature 19.
