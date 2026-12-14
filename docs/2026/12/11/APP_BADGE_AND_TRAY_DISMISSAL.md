# App icon badge and clearing notifications from the tray

**Date:** 2026-12-11 · **Branch:** `fix/ios-badge-and-dismissal`

## Overview

| Item | Detail |
| --- | --- |
| Symptom 1 | On iPhone the app icon badge stayed on after everything was read, or every push swiped away |
| Cause | `sendFcmToTokens` (`functions/src/index.ts`) sent every push with `apns.payload.aps.badge: 1`, and nothing in the app ever set or cleared the badge (`shouldSetBadge: false` in the foreground handler, no `setBadgeCountAsync` anywhere). iOS keeps the last badge a push set until something changes it, so the first push left a 1 for good |
| Symptom 2 | A push only left the tray when tapped |
| Cause | Clearing existed only for a few in-app actions (`dismissNotificationsByData` from post detail, conversation, private notes, request responses), matched by the push's data. Nothing cleared pushes for items read elsewhere (another device, "Mark all seen", the bell), and on Android a push the FCM SDK shows in the background doesn't expose its data to `getPresentedNotificationsAsync`, so matching by data can't find it |
| Fix | The badge is the unread inbox count: set by the server in each push and re-synced by the app. Pushes leave the tray when their item is read anywhere, when the screen listing them is opened, and on sign-out. Android pushes carry a tag the app can match |

## Badge

- **Server:** `getBadgeForRecipient` counts `userInbox/{uid}/items` with `readAt == null` (a count aggregation on the automatic single-field index; at least 1) and sends it as `aps.badge`. Circle post fan-out now sends one multicast per recipient so each gets their own count. If the count fails, the push omits `badge` (iOS keeps the current one).
- **App:** `useDataListenerNotificationTray` sets the badge to `selectUnreadInboxBadgeCount` (`crossSelectors/userInboxSelectors.ts`: the unread items the bell and Post activity show) whenever it changes (after it has held still for 2 s) and on every return to the foreground. iOS only: Android launchers badge from the tray. Signing out clears it (`AuthProvider`).
- **Only from a loaded, complete read.** The badge waits for `selectInboxBadgeReady`: a successful inbox snapshot, the displayed items computed, posts loaded and circles loaded. Until then the count is an under-count (an item stays hidden until its post is in memory), and writing it would zero a correct badge on every cold start. The 2 s settle covers posts that arrive one circle at a time after that. The inbox listener's error callback does not emit an empty result (`subscribeToUserInbox` takes an optional `onError` and leaves the store as it was), so a failed listener can't zero the badge or clear pushes either.
- The server count can be higher than the app's: it includes unread items the app hides (a post in a circle you left, until the post expires and the item is deleted; "ghost" unread items). The phone shows the server's count until the app next runs, then the app's.
- The badge counts every unread inbox item, including new posts in circles whose post pushes are off: it matches the dots on the bell and Post activity, as Messages or Mail match their unread count rather than what's in Notification Center.

## When a push leaves the tray

| Trigger | Where |
| --- | --- |
| Open the post / conversation / private note / private note thread in the app | existing `dismissNotificationsByData` calls in those screens |
| Accept or decline a join request, Circle invite, connection request | existing calls in `inviteActions`, `connectionsActions` |
| The push's inbox items were all read after the push arrived (here, another device, "Mark all seen", opening a request) | `getReadPushIdentifiers` on every inbox snapshot and every return to the foreground |
| Open the bell | pushes with a matching unread item the bell shows (`state.userInbox.items`, surface `notifications`) |
| Open Post activity | pushes with a matching unread item Post activity shows (surface `post_activity`) |
| Sign out | all |

Reading needs positive evidence: a push with no matching item among the newest 100 inbox items (not loaded yet, older, or deleted) is left alone, so a cold start can't clear a fresh push. The item must also have been read at or after the push's date (`readAt >= notification.date`): an inbox item is reused and reset to unread by each new event on the same thing (e.g. `${postId}_post_reaction`), so the snapshot from before the app went to the background can show it read while a newer push for it is in the tray. A push with no date is left alone. A push is matched to its own item by id, so an earlier item on the same post that was read before the push arrived can't hold it in the tray. The server adds the id the item is stored under to every push as the `inboxItemId` data key (`getInboxItemId`, so `${postId}_post_reaction` for a reaction); iOS reads it from the presented notification's data, Android from the tag, which carries it too. Older app versions ignore the extra key, so they're unaffected. A push from before that server change has none: the client then uses the Android tag's `n` (the item's id, except for a reaction, whose id it derives from `postId`), and a push with neither falls back to requiring every item of the same type and ids to be read after it. Opening the bell or Post activity likewise clears only pushes whose item that screen is showing, so a push for an item that isn't visible (post not loaded, circle left) stays.

**Android tag:** `android.notification.tag` is `angelia:type=<type>&postId=…&noteId=…&joinRequestId=…&requestId=…&connectionRequestId=…&n=<notification id>` (keys present only). expo-notifications reports such a push as `expo-notifications://foreign_notifications?tag=…&id=0`; `parseAndroidTagData` reads it back. The notification id keeps tags unique, so no notification replaces another.

## Platform limits

- iOS doesn't tell the app when a notification is swiped away, so swiping can't mark anything read or lower the badge; the badge follows unread items, not the tray.
- While the app isn't running only a push can change the badge; reading on another device updates this phone's badge and tray the next time the app runs here (a silent push could do it sooner; not built).

## Older versions (1.0.10)

- **iPhone:** gets `aps.badge` = the server's unread count instead of 1, and never clears it, so the icon shows that count as of the last push until the next push (before: 1 until the next push). It includes ghost unread items the app doesn't show, so it can be higher than the bell. No crash risk: `aps.badge` is handled by iOS. Updating fixes it.
- **Android:** gets the tag; each push is still its own notification (unique tag) and tap routing reads the data from the tap intent, unchanged. 1.0.10 doesn't read the tag.
- **New app, old Functions:** pushes still say `badge: 1`, and the app re-syncs it whenever it runs.

## Client file map

- `src/lib/notification/presentedNotifications.ts` — pure matching (`extractPresentedPushData`, `parseAndroidTagData`, `pushMatchesInboxItem`, `toEpochMillis`, `getReadPushIdentifiers`, `getPushIdentifiersForSurface`); tests in `__tests__/presentedNotifications.test.ts` (`npx tsx --test`)
- `src/services/notifications.ts` — `getPresentedPushes`, `dismissReadPushes`, `dismissPushesForInboxSurface`, `setAppIconBadgeCount`, `clearAllPresentedNotifications`
- `src/hooks/dataListeners/useDataListenerNotificationTray.ts` — badge and tray sync, mounted in `DataListenerWrapper`
- `src/store/crossSelectors/userInboxSelectors.ts` — `selectUnreadInboxBadgeCount`, `selectInboxBadgeReady` (tests in `__tests__/`)
- `src/store/slices/userInboxSlice.ts` — `recentItems` (newest 100 items, read ones included; `null` until a successful snapshot); filled by `subscribeToUserInbox`'s new second argument
- `src/app/(protected)/notifications.tsx`, `post-activity.tsx` — clear the pushes of the items they show, on focus
- `src/providers/AuthProvider.tsx` — clears tray and badge when signed out

## Deploy

Cloud Functions only (ships with the merge). No rules or index changes.

## Manual test

`apps/mobile/TESTING.md` → Feature 16; `apps/mobile/NOTIFICATION_TESTING.md` → "Badge and clearing pushes from the tray".
