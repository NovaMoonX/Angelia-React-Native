# Friendly errors and debug users

**Branch:** `feature/debug-users-friendly-errors` · **Date:** 2026-12-15 · **Ships:** over the air (JavaScript only); the rules deploy on merge; the website deploys on merge.

The owner, 2026-12-15: "fix our error messages so all of them are consumer friendly. Right now we're outputting as a Firebase error code" (a toast read `[firestore/permission-denied] The caller does not have permission to execute the specified operation.` after adding a GIF reaction; that refusal was a rules bug, fixed on its own in PR #131, and GIF reactions work again), and "start working on the concept of debug users … an admin path on the web page … for debug users, when things fail, they'll be able to see a full report, a copy-paste report that I can pass to you … even when users are on a separate screen."

| | What | Where |
|---|---|---|
| Friendly errors | Every error a person sees is worded by one mapping; no raw code or `[firestore/…]` reaches the screen | `apps/mobile/src/lib/errors/friendlyError.ts` |
| Debug report | What was being done, the raw error, the Firestore operation and path, ids, version, platform, user, screen, time; one **Copy report** | `apps/mobile/src/lib/errors/errorReport.ts`, `components/errors/DebugReportSheet.tsx` |
| Details | A **Details** link on error toasts, inline errors and the crash screen, for debug users only | `ToastProvider`, `components/errors/ErrorDetailsLink.tsx`, `RootCrashScreen` |
| Error reports | Account → **Error reports** (debug users only): every error since the app opened, newest first | `src/app/(protected)/error-reports.tsx` |
| Debug list | `debugProfiles/{emailLower}`, managed by the admin on the website | `apps/web/src/screens/Admin.tsx` (`/admin`) |

## Friendly errors

`friendlyError(error, action)` returns `{ title, message, text, kind, code }`:

- **title**: `Couldn't <action>` ("Couldn't add your reaction"), or "Something went wrong" with no action.
- **message**: one sentence chosen from the code that proves it (copilot rule "Error copy is chosen from the error code that proves it"):

| Kind | Codes | Message |
|---|---|---|
| offline | `*/unavailable`, Android's `firestore/unknown` with the message `UNAVAILABLE`, `auth/network-request-failed`, `storage/retry-limit-exceeded`, "Network request failed" | Check your connection and try again. |
| timeout | `*/deadline-exceeded` | It took too long to hear back. Check your connection and try again. |
| permission | `*/permission-denied`, `storage/unauthorized` | It looks like you don't have access to that right now. If it keeps happening, let us know with Share Beta Feedback in Account. |
| signedOut | `*/unauthenticated`, `storage/unauthenticated`, `auth/user-token-expired`, `auth/requires-recent-login`, "User not authenticated" | Your sign-in needs a refresh. Sign out and back in, then try again. |
| notFound | `*/not-found`, `storage/object-not-found`, "Message not found" (and the app's other exact "… not found" rejections) | It may have been deleted. |
| alreadyExists | `*/already-exists` | It's already there. |
| busy | `*/resource-exhausted`, `storage/quota-exceeded` | Angelia is a little busy right now. Give it a minute and try again. |
| tooManyTries | `auth/too-many-requests` | Too many tries in a row. Give it a minute and try again. |
| conflict | `*/aborted` | Something else changed at the same moment. Try again. |
| cancelled | `*/cancelled`, `storage/canceled` | It stopped before it finished. Try again. |
| inProgress | "Reaction already in progress" | The last one is still saving. Give it a second. |
| invalid | `*/invalid-argument`, `*/out-of-range` | Something about it didn't look right. Try again, and let us know if it keeps happening. |
| auth | sign-in codes (`auth/wrong-password`, `auth/invalid-email`, …) | Their own sentence (the sign-in screen's existing copy, kept) |
| unknown | anything else, including `*/failed-precondition` (also what a missing Firestore index reports, so it gets the neutral line) | Try again in a moment. |

The code is read from `error.code`, or from the `[service/code]` prefix React Native Firebase puts on messages (thunks pass only `err.message` along, so the prefix is often all that is left). Messages written for people pass through unchanged: they are marked where they are defined with `userFacing('…')` (the GIF reaction limit, invite rules such as "This person is already in your Circle.") or thrown as `UserFacingError` (message photo upload failures, invite-code problems). Upload failures keep their own copy (`describeUploadFailure`, "Waiting for a connection"); the report records it as what was shown.

## The debug report

`reportError({ action, error, context, componentStack?, shown? })` builds the report, keeps the last 25 in memory (`errorReportStore.ts`; gone when the app is closed) and returns the friendly copy plus a `reportId`. `useShowError()` does that and shows the toast, so a call site is one line:

```ts
showError({ action: 'unsend your message', error: err, context: { postId, messageId } });
```

What the copied report holds:

```
Angelia error report
What: unsend your message
When: 2026-12-15T10:00:00.000Z
Shown: Couldn't unsend your message. It looks like you don't have access to that right now. If it keeps happening, let us know with Share Beta Feedback in Account.

Error
  Code: firestore/permission-denied
  Message: [firestore/permission-denied] The caller does not have permission to execute the specified operation.
  Firestore: transaction get posts/<postId>/messages/<messageId>; update posts/<postId>/messages/<messageId>

Ids
  postId: …
  messageId: …

App
  Version: 1.0.10+3
  Build: 1.0.10+3 · 1a2b3c4d · 2026-12-03 · abc1234
  Platform: ios 18.2
  User: <uid>
  Screen: /conversation?postId=…

Stack
  …
```

- **Firestore operation and path:** `src/services/firebase/firestoreTrace.ts` wraps `getDoc`, `getDocs`, `setDoc`, `updateDoc`, `deleteDoc` and `runTransaction` for `firestore.ts`; each failure records its operation and path (a transaction lists every document it read or wrote) before the error goes on unchanged. The report matches the newest failure in the last minute with the same message, else the same Firestore code.
- **Stack** comes with an `Error` object. A thunk rejects with only `err.message`, so every thunk catch in `src/store/actions` goes through `rejectWithError(err, fallback, rejectWithValue)` (`lib/errors/rejectWithError.ts`), which still rejects with the message and remembers the caught error under it for a minute (`rememberRawError`, at most 30). When a report is made from that string, `buildErrorReport` finds the error again by message and fills in the type, code, stack, native fields and a `UserFacingError`'s `cause`, shown as `Cause:` (the message photo upload keeps its raw failure this way). 52 catches use it; anything else that rejects with a string still gets only the message.
- **Privacy of the Screen line:** the route is printed as the pathname plus an allowlist of short identifier params (`id`, `postId`, `noteId`, `messageId`, `channelId`, `editPostId`, `existingChannel`, `existingTier`, `tier`, `from`, `fromApp`, `fromOnboarding`, `tab`, `mode`, `scope`, `pickMode`, `autoLookup`, `notificationPrompt`), each value cut at 60 characters, and a param that only repeats a path segment dropped. Any other param prints as `key=…` with no value: `/post/uploading` carries the post `text`, `mediaJson` and `pendingStatusJson`, the composer and camera carry `existingText`, `existingMedia` and `capturedMedia`, sign-in carries `redirect`, join and invite screens carry invite codes. An invite code in the path is replaced too: `/invite/<channelId>/…`.
- **Account switch:** when the signed-in account changes (including signing out), the reports, the recent Firestore failures and the remembered raw errors are cleared (`clearErrorReports`, called from `debugAccess`). Reports of the last person never reach the next one.
- **Crash screen:** the root `ErrorBoundary` reports the crash with React's component stack.
- **Version** is the label the app shows (`getRunningVersion`, e.g. `1.0.10+3`) and its long form.

## Debug users

**Who sees Details** (`useCanSeeDebugDetails`, `src/lib/debugProfiles/`): development builds (`__DEV__`), the admin, and anyone whose email is listed. The answer for the signed-in account is remembered on the phone (`@angelia/debug_details_<uid>`), so Details still show offline; it is checked again on sign-in and when the app comes back after 5 minutes. It lives outside React (`debugAccess.ts`) so the crash screen, which renders outside the Auth and Toast providers, can ask too. Signing out clears that account's remembered answer. Separately the phone keeps the last answer of any account (`@angelia/debug_details_device`): set when an admin or listed account's check resolves yes, cleared when a signed-in account's check resolves no, left alone when the check can't be reached. With nobody signed in (the sign-in screen) that device answer decides, so a tester sees Details on a sign-in failure; with no answer, only development builds see Details.

**The admin** (same rule as Moondreams Dev Apps): the email `nova@moondreams.dev`, signed in and verified, or any account with the `admin` custom claim. Defined in three places that must change together: `ADMIN_EMAIL` in `apps/mobile/src/lib/debugProfiles/debugProfiles.ts`, `apps/web/src/lib/admin.ts`, and `isAdmin()` in `apps/mobile/firestore.rules`. The admin sees Details without being listed.

### Data: `debugProfiles/{emailLower}`

| Field | Type | |
|---|---|---|
| `email` | string | Lowercased and trimmed; equals the document id |
| `addedAt` | int | Epoch ms |
| `addedBy` | string | The admin's uid |

### Rules (`firestore.rules`, new block; nothing else changed)

| Who | Read | Write |
|---|---|---|
| Admin (verified admin email, or `admin` claim) | list and get | create/update with exactly `email == id`, `addedAt` int, `addedBy == own uid`, id lowercase; delete |
| Signed-in person with a verified email | get **only** `debugProfiles/<their own email, lowercased>` | none |
| Unverified email, signed out, anyone else | none | none |

Proven against the emulator with user tokens: `npm run test:rules:debug-profiles` (24 cases; part of `npm run test:rules`, which CI runs; on the base rules every case is denied, only the intended rows differ). The script deletes what its create cases make before it starts, so it passes again on an emulator that keeps its data.

### Website: `/admin`

Sign-in gated (email and password, or Google). The admin sees **Debug users**: add an email (validated, lowercased), the list with when each was added, and **Remove** behind a destructive confirm. Anyone else signed in is told the page is only for the admin. Failures show in plain words with the raw error behind **Details** (the admin is always a debug user). Firebase loads only with this lazy route (`src/lib/firebase.ts`); `VITE_USE_FIREBASE_EMULATORS=true` points it at the app's local emulators (Auth 9109, Firestore 8090).

## Client file map

- `apps/mobile/src/lib/errors/friendlyError.ts` — the mapping, `userFacing`, `UserFacingError` (pure, node-tested)
- `apps/mobile/src/lib/errors/errorReport.ts` — report builder and formatter; `formatRoute` (the Screen line: pathname, invite codes redacted, plus allowlisted identifier params; see Privacy above) (pure, node-tested)
- `apps/mobile/src/lib/errors/errorReportStore.ts` — last 25 reports, recent Firestore failures, remembered raw errors
- `apps/mobile/src/lib/errors/rejectWithError.ts` — the thunk catch helper
- `apps/mobile/src/lib/version/runningVersion.ts` — `getRunningVersion` (moved out of `AppVersionFooter` so `reportError` imports no component)
- `apps/mobile/src/lib/errors/reportError.ts` — gathers version, platform, user, screen; `setCurrentRoute`
- `apps/mobile/src/services/firebase/firestoreTrace.ts` — traced Firestore calls
- `apps/mobile/src/hooks/useShowError.ts`, `useCanSeeDebugDetails.ts`
- `apps/mobile/src/lib/debugProfiles/` — admin rule, `debugAccess.ts` (the remembered answer)
- `apps/mobile/src/components/errors/DebugReportSheet.tsx`, `ErrorDetailsLink.tsx`
- `apps/mobile/src/app/(protected)/error-reports.tsx` — Account → Error reports
- `apps/mobile/scripts/testDebugProfilesRules.mjs` — the rules proof
- `apps/web/src/screens/Admin.tsx`, `src/lib/admin.ts`, `src/lib/firebase.ts`

## Offline is not "not found"

`join-channel` and `circle-invite-link` open the "Circle not found" modal only when the lookup answered and found nothing. A lookup that failed (offline, refused) shows the friendly line instead: inline on the code screen, and on the invite screen as the same line (no toast too) with **Try again**, and **Details** under it for debug users.

## Deploy

- Rules: deployed by the release workflow on merge (backend ships first). Older app versions never read `debugProfiles`, so nothing changes for them.
- Website: deployed on merge by `firebase-hosting-merge.yml`, which already passes the `VITE_FIREBASE_*` secrets at build time. If they aren't set, `/admin` says it isn't set up (the public pages are unaffected).
- App: JavaScript only (no new native module, plugin or `app.config.js` change), so it can ship over the air.
- After merge, the admin signs in at `/admin` and adds the debug users' emails.

## Manual test

`apps/mobile/TESTING.md` → Feature 23.

## Not built

- Reports are kept in memory only (25), not sent anywhere and not kept across a full close.
- Toasts and inline errors that were already purpose-written and have no underlying error (validation, "That post is no longer available", link open/copy failures) are unchanged and have no report.
- System alerts (`Alert.alert` for video checks) can't hold a link; their raw error is in Error reports.
