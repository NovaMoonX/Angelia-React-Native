# 1.0.9 patch (over-the-air, JavaScript only)

Branch `hotfix/1.0.9-patch`, cut from `e59629a` (the commit 1.0.9 shipped from). It lets people still on
app 1.0.9 see what 1.0.10 users send them. It is published as an EAS Update that only 1.0.9 builds take.

## What is in it

1. **Message photos and GIFs show.** 1.0.10 messages carry `images: [{ url, storagePath, mimeType, width, height }]`;
   1.0.9 only rendered `message.text`, so a photo-only message was an empty row (and a reply quoting it an empty quote).
   `ConversationMessage` now renders a read-only grid (1 to 5 photos; a single photo is capped at 260 pt tall) with a muted
   "Photo" placeholder and accessibility label. GIFs animate (`expo-image`). Tap opens the existing full-screen
   `MediaViewerModal`. Applies to the post conversation and the private-note thread (same component).
   A reply quoting a photo-only message shows "Photo" as the quote.
   New: `src/components/conversation/MessageImages.tsx`.
2. **Replies to a deleted message show.** The thread builder only walked down from root messages, so a reply whose parent
   was deleted vanished. `getVisibleParentId` in `src/app/(protected)/conversation.tsx` attaches such a reply to the nearest
   ancestor that still exists (`parentId`, then `grandparentId`, then `rootId`, the last two written by 1.0.10), else shows
   it as a top-level message. It has no quote of the deleted message.
3. **Private-note push cold tap no longer lands on a blank screen.** The thread screen read the note from Redux only, which is
   empty on a cold start from a push. Ported from 1.0.10: `usePrivateNoteById` (+ `subscribeToPrivateNote` in
   `firestore.ts`) loads the note directly, and `PrivateNoteScreenState` shows a spinner, or an "isn't available" message with
   a way back, instead of an empty view.
4. **Reactions show, read-only.** The `reactions` map 1.0.10 writes (`{ emoji: [userId, ...] }`) renders as emoji + count pills
   under the message, most-used first. 1.0.9 users cannot add or remove reactions.

`src/models/types.ts` gains the optional `rootId`, `grandparentId`, `images` fields and the `MessageImage` type (types only).

Not in it: sending photos, unsending, reacting, editing 1.0.10-only features. 1.0.9 stays read-only for those.

## Why it is safe as an OTA update

- No native change: no new or changed packages, nothing in `app.config.js`, `app.json` or `eas.json`. Everything used
  (`expo-image`, `MediaViewerModal`, `react-native-gesture-handler`) is already in the 1.0.9 binary.
- `app.config.js` still says `version: '1.0.9'` and `runtimeVersion.policy` is `appVersion`, so the update's runtime version is
  `1.0.9`. 1.0.10 builds have runtime `1.0.10` and never download it. Do not change the version on this branch.

## Publish (only with the owner's go-ahead)

Run from this branch, so the bundle is built from this code and the runtime comes out as `1.0.9`:

```bash
git checkout hotfix/1.0.9-patch
cd apps/mobile
eas update --channel production --environment production --message "1.0.9 patch: message photos, replies to deleted messages"
```

- `--environment production` is required on SDK 55 and also supplies `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`, which is inlined into
  the JS bundle (`src/providers/AuthProvider.tsx`). Without it Google sign-in would be unconfigured in the update. Check first with
  `eas env:list production` that the variable is set.
- Check the output: it must say runtime version `1.0.9` for both platforms. If it says anything else, stop.
- Do not run it from `main` or from a 1.0.10 branch: the update would carry the wrong runtime and code.
- Note the update group ID it prints (needed for rollback).

## Verify on a 1.0.9 build

1. Install a 1.0.9 build (TestFlight or Play internal 1.0.9, or a local build from this branch).
2. Open the app, force-quit and reopen it (an update downloads in the background and applies on the next cold start; it can
   take a second restart). Confirm the update is published with `eas update:list --branch production`.
3. As a 1.0.10 user, send into a Circle post's conversation: a photo-only message, a photo with text, a GIF, a 3-photo
   message, a reply to the photo message, and a reaction. As the 1.0.9 user, check each shows, GIFs animate, tap opens full screen.
4. Have the 1.0.10 user reply to a message and then delete the parent. The reply must still show on the 1.0.9 phone.
5. Private notes: send a note reply to the 1.0.9 phone, kill the app, tap the push. It must show a spinner then the thread,
   never a blank screen.
6. Confirm a 1.0.10 build does not pick up the update (it keeps its own runtime).

## Roll back

Commands (confirm names with `eas update --help`; checked on eas-cli 18.6):

- **Back to an earlier 1.0.9 update** (only if one was published before this patch): find its group with
  `eas update:list --branch production`, then `eas update:republish --group <that group id> --message "Roll back 1.0.9 patch"`.
- If this patch is the first update 1.0.9 ever received, there is no earlier update: use the next line.
- **Back to the code embedded in the 1.0.9 binary:** `eas update:roll-back-to-embedded --channel production --runtime-version 1.0.9 --message "Roll back 1.0.9 patch"`.
- Or fix forward: commit on this branch and run the publish command again.

Phones apply a rollback the same way as an update: on the next cold start after they download it.
