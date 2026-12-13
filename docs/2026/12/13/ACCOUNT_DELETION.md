# Account deletion

People can ask to delete their account inside the app (Apple guideline 5.1.1(v), Google Play's account deletion rules). The ask is a **request**: it is stored, shown back to the person as a status, and we carry it out ourselves with an admin script. The account keeps working until we do.

Branch `feature/account-deletion-request`. Related: [docs/store/PRIVACY_AND_DATA_DISCLOSURES.md](../../../store/PRIVACY_AND_DATA_DISCLOSURES.md), the web pages `apps/web/src/screens/DataDeletion.tsx` and `PrivacyPolicy.tsx`, `apps/mobile/TESTING.md` (Feature 15).

| | |
|---|---|
| Promise to people | "within 14 days" (`ACCOUNT_DELETION_WINDOW_DAYS` in `src/models/constants.ts`; the one number to change, plus the two web pages) |
| Where the request lives | `accountDeletionRequests/{uid}` |
| Who deletes | the owner, with `apps/mobile/scripts/accountDeletion.ts` |
| How it ships | JavaScript only (no new native dependency): an over-the-air update, plus a Firestore rules deploy (the release workflow does that on merge) |

## What the person sees

1. **Account** tab, bottom: a red "Delete account" row (hidden in demo mode) next to "Privacy policy" and "What's new".
2. The **Delete account** screen (`src/app/(protected)/delete-account.tsx`) lists what goes (profile, posts and their media, messages, private notes and reactions, connections, Circle memberships, and any Circle they host), says "within 14 days", "until then Angelia works as usual", "you can cancel from Account".
3. "Request account deletion" opens a destructive confirm (`useActionModal().confirm`), then writes the request.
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

The Cloud Functions types are unaffected (no Function reads this collection), so the type-sync rule doesn't apply.

### Rules (`firestore.rules`)

Narrower than nothing, wider than before only for the person's own document: before, the collection was denied by the default rule.

- **read**: the person, their own document only (no listing).
- **create**: the person, own uid, `status == 'requested'`, exactly the six fields, `platform` ios/android, `cancelledAt`/`processedAt` null.
- **update**: the person, in two cases only: `requested` -> `cancelled` (touching only `status` and `cancelledAt`), or `cancelled` -> `requested` (a fresh, fully valid request).
- **delete**: nobody. `processing` and `deleted` are written only by the Admin SDK, which is why a person can't cancel once we start.
- Proved with real emulator ID tokens: `npm run test:rules:account-deletion` (`scripts/testAccountDeletionRules.ts`), 36 checks, including another person reading, creating or cancelling theirs, signed out, tampering with fields and statuses, and every attempt after `processing`/`deleted`.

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
| 9 | Storage `posts/{postId}/` of each deleted post (post media, message photos, private-note photos) | delete |
| 10 | `posts/*.reactions` and `posts/*.conversationEnrollees` on others' posts | remove their reactions and conversation spot |
| 11 | `posts/*/messages/*` they wrote on others' posts | delete, with their message photos |
| 12 | `posts/*/messages/*.reactions` (conversation and private-note threads) | remove them from each emoji; an emptied emoji is removed |
| 13 | `posts/*/privateNotes/*` they wrote (or were sent) on posts that stay | delete the note, its thread and Storage `posts/{postId}/privateNotes/{noteId}/` |
| 14 | `posts/*/comments/*` (older comments) | delete theirs |
| 15 | Storage `posts/*/messages/{uid}/*` and `posts/*/privateNotes/*/{uid}/*` (photos they uploaded into others' posts) | delete |
| 16 | Storage `avatars/{uid}/` | delete |
| 17 | `userInbox/{other}/items/*` that name them (`actorId`, `requesterId`, `fromId`, `inviterId`) or point at a deleted post or Circle | delete |
| 18 | `connectionRequests` (`fromId`/`toId`), `channelJoinRequests` (`requesterId`/`channelOwnerId`), `circleInviteRequests` (`inviterId`/`inviteeId`/`channelOwnerId`), `disconnectRequests`, plus every join/invite request for a Circle they host | delete |
| 19 | `publicChannelInvites` they own or for their Circles | delete |
| 20 | `notifications` (`actorId` or `target.userId`) not yet processed, `notificationCooldowns` (`actorId`/`targetUserId`) | delete |
| 21 | `feedback` they sent (holds their email) | delete |
| 22 | `accountDeletionRequests/{uid}` | kept, marked `deleted` with `processedAt` |

Not touched, because it holds nothing about them: other people's `userNotificationSettings.postByCircle` entries for a deleted Circle (an id only; the existing Circle cleanup doesn't remove them either).

### Circles they host

**Decision (proposed): a Circle's Host leaving deletes the Circle**, Daily and custom, with everything members posted in it. It is what the existing cleanup (`deleteMarkedChannels`) already does when a Host deletes a Circle, there is no way to hand a Circle to another member (`ownerId` can't change, and there is no Host-transfer flow), and keeping a Circle with no Host leaves posts nobody can manage. The delete screen tells people this in plain words. If the owner would rather hand Circles over, that is a new feature (transfer flow, rules, notifications), not a change to this script.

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
- **Plan first, then act**: it reads everything, prints the plan, and only with `--apply` does it change anything. Order: disable the sign-in and mark `processing` (so nothing new is written and they can't cancel), delete Storage files (if one fails it stops with the documents intact, so a re-run finds them), edit others' documents, delete documents, delete the Auth user, mark the request `deleted`.
- **Idempotent**: every step re-finds what is left, so a re-run (after a crash, or on a finished request) deletes the rest and changes nothing else; a finished request's record is not rewritten.
- Credentials: production uses Application Default Credentials (`gcloud auth application-default login`), never a key file.

This is a recurring admin tool, not a one-time backfill, so it isn't a private Cloud Function (`apps/mobile/docs/one-time-scripts.md` covers one-time scripts). It follows that doc's habits: dry run first, idempotent, tested on the seeded emulators, handed over as commands in `RELEASE_TASKS.md`.

### How the owner runs it

When a request arrives (nothing tells you yet; see below), from `apps/mobile`:

```bash
gcloud auth application-default login      # once
npm run account-deletion -- list --production
npm run account-deletion -- process <uid> --production           # read the dry run; it shows their email
# confirm with the person (they asked in the app; the email is theirs), then:
npm run account-deletion -- process <uid> --production --apply
```

Do it inside the 14 days; `list` marks late ones `OVERDUE`.

## Testing (emulators)

- `npm run test:rules:account-deletion`: the rules, 36 checks.
- `npm run seed:reset && npm run test:account-deletion`: end to end. Adds extra data the seed doesn't reach (Alex's reaction, message and photo on Jamie's post, a Circle Jamie hosts with Alex as a member, Jamie's post in Alex's Circle, a connection request, feedback, a notification, an inbox item, Storage files), has Alex create his request **as himself through the rules**, runs the script (list, dry run, `--apply`, `--apply` again), then checks: the dry run changed nothing; no document path, field or Storage file still names Alex (except his request, marked `deleted`); his Circles and the posts in them are gone; every document that doesn't involve him is byte-identical; Jamie's and Sam's accounts, Daily Circles, posts, messages and photos are intact with only Alex's reactions and membership removed; the second `--apply` finds 0 steps and changes nothing. Run it, then `npm run seed:reset` to bring Alex back.

## Telling the owner a request came in

Nothing exists today: no email or push Function, no admin notification (the `feedback` collection is read in the console, and `notifications` only pushes to app users). Smallest proposal, **not built**: a ~15 line Function `onDocumentCreated('accountDeletionRequests/{uid}')` that writes one `logger.error('Account deletion requested', { uid, platform, appVersion })` line, plus a log-based alert in Google Cloud Monitoring (a console step: filter on that message, notify the owner's email). No new service, no secrets, no code path in the app. Until then: `list --production` weekly.

## Manual test steps

`apps/mobile/TESTING.md`, Feature 15.
