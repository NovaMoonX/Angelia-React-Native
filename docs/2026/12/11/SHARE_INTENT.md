# Share to Angelia

Branch: `feature/share-intent`. Testing: [apps/mobile/TESTING.md → Feature 24](../../../../apps/mobile/TESTING.md#feature-24-share-photos-and-videos-to-angelia).

## Overview

| Area | What it does |
|---|---|
| Share sheet | Angelia is an option when sharing photos, GIFs and videos from Photos / Gallery / Files and other apps. Not text or links |
| Opening | Choosing it opens a new post with those files attached; the person picks a Circle, adds words and posts as usual |
| Limits | The composer's own: 5 files; photos and GIFs up to 10 MB each, videos up to 60 seconds and 150 MB (`checkVideo`, as the gallery). The first 5 are attached and the usual "Maximum 5 files" notice shows; a photo over 10 MB, or a video over its limits or that can't be opened, is skipped with a notice saying why |
| Posts already in progress | Never touched. See "Draft rules" |
| Signed out | The shared files are held until sign-in completes, then the new post opens |
| App state | Works from a cold start and from the background |
| Older versions | Older app versions simply don't appear in the share sheet; nothing in the data changes |

## Draft rules

The composer (`src/app/(protected)/post/new.tsx`) keeps one auto-saved draft per person (`POST_CREATE_DRAFT_KEY`). A shared post is a **separate composer session** and never reads, writes or clears that draft:

| Situation | What happens |
|---|---|
| A composer is open (they were mid-post) | The shared post opens as a **new composer pushed on top** (`router.push`, not replace). The earlier composer stays mounted underneath with its text, media and status exactly as they were. Leaving or posting the shared one returns to it |
| No composer open, but a saved draft exists | The shared post opens on its own. The saved draft stays in storage for the next "new post" |
| Cancel on the shared post | Asks "Discard this draft?" when there is content (same as today), then goes back to what was open before. Only the shared session is discarded |
| Back swipe / Android back on the shared post | Asks "Discard this post?" first, because a shared post is not auto-saved (the composer's own draft is, so it needs no prompt) |
| Post on the shared post | Uploads as usual and goes back to what was open before. The saved draft is **not** cleared |
| Reset on the shared post | Clears the shared post only |
| Back from the camera, gallery or audio recorder (reached from the shared post) | Returns to the **shared** post, same as the on-screen Close, so the files aren't lost. (Posting and Cancel are unchanged) |
| The earlier composer's 3-second Post countdown is running when the share opens | The countdown is cancelled when the shared post lands on top (the earlier composer loses focus), and a composer that isn't focused never posts: `executePost` checks `navigation.isFocused()` because the router acts on the focused route |

How it is kept apart: `post/new?shareId=<id>` switches the composer to share mode. In share mode `draftStorageKey` is `null`, which turns off hydration, auto-save and clearing in one place, and the files come from a session in Redux (`state.shareIntent.sessions[shareId]`) instead of the saved draft. `shareId` is carried through the camera, gallery and audio-recorder hops (they replace the composer and come back with the post's text, media and choices in the route params), and the upload screen gets `fromShare=1` so it leaves the saved draft alone and goes back instead of replacing everything with the feed.

## Flow

1. **iOS:** the share extension (target `AngeliaShare`) copies the files into the App Group container and opens `angelia://dataUrl=angeliaShareKey`. `src/app/+native-intent.tsx` sends that link to `src/app/share-intent.tsx`, a blank placeholder route that dismisses itself (back to what was open, or `/` on a cold start) so the link never lands on "not found".
   **Android:** the main activity has `SEND` and `SEND_MULTIPLE` intent filters for `image/*` and `video/*`; the library reads the intent when the app comes to the foreground.
2. `ShareIntentProvider` (outermost in `src/app/_layout.tsx`) receives the files. `ShareIntentHandler` (`src/components/ShareIntentHandler.tsx`) captures them: `prepareSharedSession` converts them (`sharedFilesToMediaFiles`), opens each video for its thumbnail and checks it against the video limits, and compresses each still photo with `compressImage` (it leaves GIFs alone so they stay animated; the file's name and type follow what it returns), and stores a session in `shareIntentSlice`. The library's own copy is cleared at once, so a backgrounded app (Google sign-in does that) can't lose them.
3. The handler **waits** until someone is signed in with a finished profile and the app is out of the start screen, sign-in screens and the upload screen (so nothing replaces the new post afterwards), then pushes `post/new?shareId=<id>`.
   The push is marked done (`shareOpened`) only after it succeeds, so a push that throws is retried instead of abandoning the share.
4. The shared session ends when the post is posted or discarded (`shareSessionEnded`).

`shareIntentSlice` is **not** cleared by `resetAllState`: the auth listener reports "signed out" once on every cold start before the saved sign-in is restored, and that reset would drop a share that arrived at the same moment. A share held while signed out lives in memory only; if the app is killed before sign-in it is lost.

**Whose share it is.** Each session records `ownerUid`, the account signed in when the files arrived (null when nobody was). When the signed-in account changes (sign-out, or another account signs in) `signedInUserChanged` drops every session owned by a different account, so a share can't open for the next person on the phone. A share captured while signed out has no owner and waits for whoever signs in (the cold-start case). A second share that arrives while the first is still waiting replaces it, with a short "Replaced the photos and videos you shared earlier" notice.

**Cleaning up files (iOS).** The extension copies each file into the App Group container (a path containing `/Containers/Shared/AppGroup/`), which only the extension and app use; nothing deleted them before. `src/lib/share/sharedFileCleanup.ts` deletes only URIs under that container, so the person's library originals and Android files (their own files and content URIs) are never touched. When:
- At capture, files that were skipped (over the size limit, not a photo or video, beyond the first 5) and photos replaced by their compressed copy are deleted at once.
- The files the post still uses (videos and GIFs, which are posted as they arrived) are held in `session.heldUris`. Discarding the shared post, a newer share replacing it, or another account's sign-in dropping it deletes them. Files the person removed from the post before posting are deleted when they post.
- Files that were posted stay until the upload queue is done with them (`runUploadQueue` in `postActions.ts`, which survives retries and an app restart), then it deletes them. A queued post whose post document is refused (`handleQueuedPostCreateFailure`) is dropped from the queue and its files deleted. If the upload fails before it reaches the queue, the upload screen deletes them: on Discard, on "Back", when a failure comes after the screen went to the background, and when the error screen closes any other way (Android back, a swipe, the screen unmounting). "Try again" keeps them.
- A share whose preparation finishes after a newer share arrived is dropped, and the files it held are deleted (`captureSequence.ts`: each capture gets a number when it arrives).
- **Launch sweep (iOS).** `sweepShareContainer` (`shareContainerSweep.ts`, started by `ShareIntentHandler`) lists the App Group folder the app last saw a share in (remembered in AsyncStorage when a share arrives; JS has no other way to find the container) and deletes plain files modified more than 24 hours ago that no pending share session and no queued post job refers to (`selectStaleShareFiles` in `shareContainerPaths.ts`). Folders (`Library` holds the group's preferences), hidden files and files of unknown age are never touched, deletion still goes through `deleteSharedFiles` (container path guard), and the whole thing swallows errors. It fails closed: the queue is read with `readQueuedUploadMediaUris`, which throws on a storage error, unparseable text or a non-list (only a missing queue means no jobs), and a failed read means nothing is deleted. It does nothing on Android and before the first share.
Left behind: a video thumbnail the extension wrote next to the video, which the app never receives a path for (the launch sweep removes it after a day; the extension also deletes it). The operating system removes the container when the app is uninstalled.

## Client file map

| File | Role |
|---|---|
| `app.config.js` | `expo-share-intent` plugin (activation rules, intent filters, extension name, bundle id, App Group) and the EAS `appExtensions` entry |
| `src/lib/share/sharedFiles.ts` | Pure: share sheet files → composer `MediaFile`s (mime type, GIF detection, names, size and file limits); tests in `src/lib/share/__tests__/` |
| `src/lib/share/prepareSharedSession.ts` | Adds video thumbnails and photo compression; deletes the extension's copies that end up unused |
| `src/lib/share/sharedFileCleanup.ts` | Deletes copies in the iOS share container (nothing else) |
| `src/store/slices/shareIntentSlice.ts` | Held share and shared post sessions, with their owner; tests in `src/store/slices/__tests__/` |
| `src/components/ShareIntentHandler.tsx` | Capture, hold, open |
| `src/app/+native-intent.tsx`, `src/app/share-intent.tsx` | iOS extension link handling |
| `src/app/(protected)/post/new.tsx` | Share mode (draft rules above) |
| `src/app/(protected)/post/uploading.tsx` | `fromShare`: keep the saved draft, go back |
| `camera.tsx`, `gallery.tsx`, `audio-record.tsx` | Carry `shareId` through; back returns to the shared composer (`src/hooks/useBackReturnsToSharedComposer.ts`) |

## Platform setup

`expo-share-intent@~6.1.1` (the line for Expo SDK 55). It adds native code, so it ships only in a store build (the next version), never as an over-the-air update. `fingerprint.config.js` needs no change: the plugin and package are part of the native fingerprint, so no earlier build receives an update that depends on it.

**iOS** (config plugin, `app.config.js`):
- Share extension target `AngeliaShare` (plugin option `iosShareExtensionName: 'Angelia Share'`; it must not be `Angelia`, which is the app target), bundle id `com.angelia.app.share-extension`.
- App Group `group.com.angelia.app.shared-media` on the app and the extension (not the plugin's `group.<bundle id>` default, which another Apple team already registered).
- Activation rules: images and movies, up to 100 at once (a rule's `MaxCount` hides the extension when more are selected; the composer takes the first 5 and says so).
- `disableExperimental: true` plus a hand-written `extra.eas.build.experimental.ios.appExtensions` entry. The plugin would otherwise add the entry itself, and an entry already at index 0 makes it add a second and refuse to build. Exactly one entry may exist.
- The name in the share sheet is the extension's display name: **"Angelia Share"**.

**Android:** `SEND` and `SEND_MULTIPLE` filters for `image/*` and `video/*` on the main activity (which is already `singleTask`).

## Deploy and the first build (owner steps)

Nothing to deploy to Firebase. Once, before or after this merges, run from `apps/mobile`:

```bash
npm run release:setup-share -- --check   # read-only: prerequisites
npm run release:setup-share              # the one-time setup and a TestFlight test build
```

It checks the prerequisites and signs in to EAS if needed, then runs **one interactive iOS build** (pr profile: production settings, its own update channel, uploaded to TestFlight). During it EAS asks to sign in to the Apple account and offers to:
- register `com.angelia.app.share-extension`,
- create the App Group `group.com.angelia.app.shared-media` and add it to both identifiers,
- create the extension's provisioning profile.

Say yes to each. After that, every CI build signs the extension unattended. Install the build from TestFlight and share a photo from Photos to Angelia; that's the only check a real iPhone can do, since the simulator ignores signing and App Groups. If the app's own profile is later rejected for a missing App Group: `eas credentials --platform ios` → production → regenerate the provisioning profile. Android needs nothing.

The same steps are in `apps/mobile/RELEASE_TASKS.md`.

## Older versions

Older app versions have no share extension or intent filter, so they simply don't appear in the share sheet. A shared post is an ordinary post: nothing new is written to Firestore or Storage, and no rule changes. Older and newer versions read each other's posts exactly as before.

## Known limits

- A share that arrives while someone is signed out is held in memory; it is lost if the app is killed before sign-in.
- Text and links are not accepted. They are not offered by the iOS share sheet; on Android only photos and videos match the filters.
- If the upload fails before it reaches the upload queue, the shared composer is already gone, so "Go back and try again" doesn't bring the shared files back (they are deleted on iOS; on Android the originals are untouched).
- iOS: a file left in the share container because the app was killed before the post was posted or discarded is removed by the launch sweep once it is over a day old (it needs a share to have been seen on this install, to know where the container is).
- iOS: shared videos are not converted to H.264 1080p like gallery picks, so a 4K clip that is under a minute can still be over 150 MB. It is refused with advice to pick it from the gallery in Angelia, where it is made smaller (the owner decides whether to transcode shared videos instead).
- Android: an item the source can't hand over (no file, or only a `content://` URI that nothing could resolve, with no type: expo-share-intent falls back to the URI as the path) is reported as "Couldn't open N of the items you shared." rather than as an unsupported type.
- Dev clients built before this branch ignore the share sheet (the native module isn't there); the app still runs.

## Manual tests

See `apps/mobile/TESTING.md` → Feature 24.

## Patched library (`apps/mobile/patches/expo-share-intent+6.1.1.patch`)

Applied by the existing `postinstall` (patch-package), so `expo prebuild` writes the patched share extension.

- **iOS, several files dropped.** The library's `ShareExtensionViewController.swift` ran `handleImages` and `handleVideos` in `Task.detached`, so the loop's `await` returned at once and the item with the last index saved the list and opened the app before slower items had finished copying (6 photos arrived as 3). Both now wait for their copy to finish before the loop moves on. A video whose thumbnail can't be made no longer ends the loop without opening the app.
- **iOS, thumbnail left behind.** Each video's thumbnail (made for the duration lookup; the app makes its own) is deleted from the App Group once the file is made.
- **Android, crash on an unreadable source.** `ExpoShareIntentModule.getFileInfo` used `!!` on the file query and mime type, and read the video's size and length without a guard. An unreadable source now comes back with empty fields (and is left out by `sharedFilesToMediaFiles`) instead of crashing the app.
