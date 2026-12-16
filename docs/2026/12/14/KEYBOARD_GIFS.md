# Keyboard GIFs, stickers and pasted images in messages

Branch: `feature/keyboard-gifs`. Testing: [apps/mobile/TESTING.md → Feature 26](../../../../apps/mobile/TESTING.md#feature-26-keyboard-gifs-stickers-and-pasted-images). Builds on [Photos and GIFs in Messages](../02/MESSAGE_IMAGES.md). **Native change: ships in the next store build (1.0.11), not over the air.**

## The report

On Android, the GIF button in the keyboard was greyed out in the conversation and private-note composers. Tapping it said "This app does not support images here."

## Cause

Android keyboards such as Gboard insert GIFs, stickers and images through the Commit Content API (`InputConnectionCompat.commitContent`). The keyboard only offers the button when the focused field lists the content types it takes (`EditorInfoCompat.setContentMimeTypes`). React Native's `TextInput` lists none, so the keyboard disables the button.

## What it does

| Area | Behaviour |
|---|---|
| Android keyboard | The GIF, sticker and image buttons turn on in the conversation and private-note composers. Picking one attaches it to the message as a photo, in the strip above the input, to send with or without text |
| Paste | An image or GIF pasted into either composer attaches the same way (Android: the Paste menu and the keyboard's clipboard strip; iPhone: Paste, including a GIF copied from a keyboard or Safari) |
| Limits | Same as the photo picker: up to 5 per message (a toast when over), under 15 MB each (a toast names the ones skipped); GIF, PNG, WebP and JPEG (HEIC too from a clipboard) |
| Quality | GIFs stay animated (bytes copied untouched, uploaded without JPEG compression). PNG and WebP stickers are uploaded as they are so a transparent background stays transparent. JPEGs go through `compressImage` like picked photos |
| Editing a message | Photos can't be added while editing, so an inserted image is refused with a toast instead of vanishing |
| Not covered | Post captions and every other text field (see "Post composer" below) |

## Mechanism

Two options were weighed.

**`react-native-image-keyboard` (Gustash): rejected.** Last release 2.2.1 in November 2023, no commits since; written for the old architecture. Its Android side subclasses `ReactTextInputManager` and dispatches through `UIManagerModule`, and its iOS side swizzles `RCTBaseTextInputView`; React Native 0.83 runs only the New Architecture (Fabric, bridgeless), where neither is what renders a `TextInput`. It also reads the whole file into a base64 string and sends it over the bridge, which is poor for GIFs. We would be patching an abandoned library to make it work.

**A small local Expo module we own: chosen** (`apps/mobile/modules/keyboard-image-input`, autolinked from `modules/`; no new npm dependency). It doesn't replace the `TextInput`; it attaches to the one React Native already renders, by React tag:

- **Android** (Kotlin): `ViewCompat.setOnReceiveContentListener(editText, ["image/gif","image/png","image/webp","image/jpeg"], listener)`. React Native's `ReactEditText` is an `AppCompatEditText`, which advertises those types to the keyboard and routes both commitContent and paste to the listener on every API level. The listener copies each content URI into `cacheDir/keyboard-images/` on a background thread (the keyboard's read permission is short-lived) and emits an `onImages` event with a `file://` URI, mime type, size and the image's dimensions (header only, nothing decoded). Anything that isn't an image (pasted text) is handed back to the default handling.
- **iOS** (Swift): iOS keyboards don't use commit content; they copy to the pasteboard and paste. The module sets the field's `pasteConfiguration` to accept images and takes image items in a `UITextPasteDelegate`; items that carry text paste as text as before. Same `onImages` event.
- **JS**: `modules/keyboard-image-input/index.ts` (no-ops where the module is missing: Expo Go, web, old builds), `src/hooks/useKeyboardImageInput.ts` (attaches on first layout, listens, applies limits, toasts), `src/lib/message/keyboardImages.ts` (the pure mapping from native files to pending images, unit tested) and `addPending` / `getRoom` in `useMessageImagePicker`.

Why ours is the safer one to maintain on Expo SDK 55 / RN 0.83: it uses only public platform APIs (AndroidX content receiving, UIKit paste) and nothing from React Native's internals, so a React Native upgrade can't break it; it is a few hundred lines in a repo that already plans its own native modules; and it keeps the file out of JS memory.

## Data and privacy

Nothing changes in the data model or Storage rules: the result is an ordinary message image (`Message.images`, `image/*`, under 15 MB), uploaded to the same folders by the same code as a picked photo. The content comes from the person's own keyboard or clipboard; we contact no new third party (what the keyboard's own provider does is the keyboard's business, under its own privacy policy). So `docs/store/PRIVACY_AND_DATA_DISCLOSURES.md` needs no change: its rule asks for an update only for a new third party, an SDK that contacts a server, or a new kind of personal data.

Cached copies live in the app's cache folder (`keyboard-images/`). A copy is deleted once its message has sent, the whole folder is cleared on sign-out, and anything left over (an unsent draft, a failed send) is deleted after 3 days (on the next attach) or whenever the OS clears the cache.

The native side only accepts `content://` URIs and trusts the type the owning provider reports for each item, never the clip's own label, so a forged clip can't make the app read its own private files. It holds the keyboard's `InputContentInfo` (its temporary read grant) until the copy finishes, then releases it.

## Client file map

| File | Role |
|---|---|
| `modules/keyboard-image-input/` | The Expo module: `android/.../KeyboardImageInputModule.kt`, `ios/KeyboardImageInputModule.swift`, `ios/ImagePasteDelegate.swift`, `index.ts` |
| `src/hooks/useKeyboardImageInput.ts` | Attach, receive, limits, toasts |
| `src/lib/message/keyboardImages.ts` (+ `__tests__/keyboardImages.test.ts`) | Native result to `PendingMessageImage`, limits |
| `src/hooks/useMessageImagePicker.ts` | `addPending`, `getRoom` |
| `src/lib/message/messageImageUpload.ts` | Uses `compressImage`'s result (file and type); it keeps GIFs and transparent stickers as they are, so keyboard images need no special flag |
| `src/app/(protected)/conversation.tsx`, `private-note-thread/[postId]/[noteId].tsx` | Composer wiring (`useKeyboardImageInput`, `onLayout` on the `TextInput`) |

## Post composer (recommendation, not built)

A keyboard GIF in a post's text field should become post media: it is the same gesture, and the "GIF posts stay animated" path already exists. It is not trivial though: `post/new.tsx` keeps its attachments as `MediaFile` entries with drafts, captions, ordering and its own limits, and its text field is a plain `TextInput` with `maxLength`. Recommended as a follow-up that reuses this module (`attach` + `onImages`) and maps the result into `setMedia`, with its own limit toast. Until then the keyboard's GIF button in the post field stays greyed out, as before.

## Tracking

`docs/analytics.md` isn't on `main` yet. When #114 lands, add `media_attached` with `source: 'keyboard'` for what arrives through this path, next to the photo picker's attach event, from the handler in `useKeyboardImageInput` (one event per accepted image, with its mime type; never the file or its name). The native event already says whether it came from the keyboard (Android) or a paste, so a paste can use `source: 'paste'` if #114's schema allows it.

## Deploy

Store build only (native module). No Firestore, Storage or Functions changes. The fingerprint runtime version changes with the new module, so over-the-air updates built after this reach only 1.0.11 builds.

## Not verified yet

Written without running a device build (no simulators or emulators were available). It needs a device check on Gboard (GIF, sticker, image), the private-note thread, and iPhone paste: see Feature 26 in `TESTING.md`.
