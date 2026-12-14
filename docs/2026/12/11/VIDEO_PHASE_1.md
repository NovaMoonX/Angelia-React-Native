# Video phase 1: limits, 1080p and friendly failures

**Branch:** `feature/video-phase-1` · **Ships:** over the air (label `ota`), plus a Storage rules deploy on merge · **Native changes:** none (no new native module, no `app.config.js` plugin change)
Links: [`TESTING.md`](../../../../apps/mobile/TESTING.md) Feature 18 · [`BETA_UPDATE_NOTES.txt`](../../../../apps/mobile/BETA_UPDATE_NOTES.txt) ("Shipped over the air")

## Why

Video was never compressed. Photos and videos shared one 10 MB limit, so most gallery videos were skipped, and the ones that got through were uncompressed HEVC/HDR originals. The in-app camera recorded at the device default with a 30 s cap and no size check, `storage.rules` had no size or type limit for post media, playback re-downloaded every time, and a failed upload showed raw text such as `[storage/unauthorized]`.

Owner decisions (2026-12-11): target **1080p**, **60 seconds** maximum, keep today's post expiry, and for Android in the interim **the same rules for people** (60 s and 150 MB on both platforms; Android gallery and shared originals may be larger than iOS's until on-device compression ships in 1.0.11). One size cap on both: the iOS export preset has no fixed bitrate, so it can't promise a smaller one.

## Overview

| Surface | Before | Now |
|---|---|---|
| Limits | One `MAX_FILE_SIZE_MB = 10` for everything; `MAX_VIDEO_SECONDS = 30` | Photos keep 10 MB; videos 60 s and **150 MB on both platforms**; all in `src/models/constants.ts` |
| Gallery (iOS) | HEVC/HDR original, `Passthrough` | `videoExportPreset: H264_1920x1080` (the picker converts every selected video, multi-select included) |
| Gallery (Android) | Original | Original (no picker option exists); length and size checked |
| Camera | Device default format, 30 s, no size check | 1080p30 format (`useCameraFormat`), 6 Mbps (`videoBitRate`), H.264 in mp4, HDR off, 60 s, length and size checked after recording |
| Playback | `expo-video` caching off | `useCaching: true` for remote videos in the viewer |
| Storage rules | Any file, any size, for the post's author | Post media must be `image/*`, `video/*` or `audio/*`, under 200 MB |
| Errors | Raw text | Plain, warm messages (table below) |
| Composer | "uploading videos from gallery is flaky" notice | Removed |

## Limits (one place to change them)

`apps/mobile/src/models/constants.ts`:

| Constant | Value | Notes |
|---|---|---|
| `MAX_FILE_SIZE_MB` | 10 | Photos and GIFs only |
| `MAX_VIDEO_SECONDS` | 60 | Both platforms |
| `MAX_VIDEO_MB` | 150 | Both platforms. A 1080p H.264 minute is about 45 MB; the cap leaves room for Android's uncompressed originals and for the iOS preset, which has no fixed bitrate |
| `VIDEO_DURATION_GRACE_SECONDS` | 2 | The camera's once-a-second timer plus the recorder's stop delay can run a little past 60 |
| `VIDEO_TARGET_BITRATE_MBPS` | 6 | Camera 1080p30, about 45 MB a minute |

The checks themselves are pure functions (`src/lib/media/videoLimits.ts`, `uploadErrors.ts`, with tests in `src/lib/media/__tests__/`): `checkVideo(facts)` returns the problem and its message, `describeUploadFailure(error, options)` returns the message for an upload error and whether trying again can help.

## Why Android differs until 1.0.11

iOS's picker can convert a video to H.264 1080p while picking. Android's picker has no such option and nothing in JavaScript can re-encode a video, so Android gallery and shared videos arrive as the originals (a 4K clip is about 150 to 400 MB a minute). Compressing them needs a native encoder, which is a native build (1.0.11). Until then both platforms share the **same rules** (a minute at most, 150 MB) and Android people just land nearer the size cap. The in-app camera is compressed on both platforms (the 6 Mbps setting).

## Client file map

| File | What it does |
|---|---|
| `src/models/constants.ts` | The limits above |
| `src/lib/media/videoLimits.ts` | `checkVideo`, formatting, the three video messages |
| `src/lib/media/uploadErrors.ts` | `classifyUploadError`, `describeUploadFailure` |
| `src/utils/pickedVideo.ts` | `VIDEO_PICKER_OPTIONS` (iOS preset) and `vetPickedVideo` (length, size, can it be opened, thumbnail; a non-`video/*` mime type from the picker is stored as `video/mp4`) |
| `src/utils/generateVideoThumbnail.ts` | `readLocalVideo`: one player for the thumbnail and the length, with a timeout |
| `src/app/(protected)/gallery.tsx`, `src/components/PostCreateMediaUploader.tsx` | Picker options and the checks; the gallery shows a card with **Pick another** / **Remove** for each refused video; cards belong to the latest pick (a new pick clears them), and the empty state tells the limits ("Videos can be up to 1 minute and 150 MB.") |
| `src/app/(protected)/camera.tsx` | Format, bitrate, codec, 60 s cap, size check (a refused clip is deleted from the cache; a reported duration of 0 is "unknown", not unreadable), camera-off and microphone-off help |
| `src/components/media/MediaGalleryViewer.tsx` | `useCaching` |
| `src/app/(protected)/post/uploading.tsx` | Plain-words error, **Try again** (re-runs in place), **Discard** (confirms, clears the draft) |
| `src/store/actions/postActions.ts`, `src/hooks/dataListeners/useDataListenerNotifications.ts` | Background queue: a clear network failure keeps the job without using a retry and shows "Waiting for a connection"; the queue resumes on app foreground, every 30 s while the app is open and a job waits, at launch and from the background task; a final failure toasts the plain message |
| `apps/mobile/storage.rules` | `isPostMediaUpload()` |

## When it fails

| State | What the person sees | What they can do | Caught before upload? |
|---|---|---|---|
| Video longer than a minute (gallery) | Card on the gallery screen: "This video is 2:14. Videos can be up to 1 minute. Trim it in Photos, then add it again." | **Pick another**, **Remove** | Yes, at pick time (the picker's duration; the player's if the picker has none) |
| Video too large (gallery) | Card: "This video is too big to share (162 MB, limit 150 MB). Try a shorter clip." (the same limit on both platforms) | **Pick another**, **Remove** | Yes, at pick time |
| Video can't be opened (no duration or thumbnail, or it never loads in 20 s) | Card: "Angelia can't open this video. Try another one." | **Pick another**, **Remove** | Yes |
| The system picker itself fails on a file (Android, damaged or cloud-only: "setDataSource failed") | The same "can't open this video" card (an alert in the composer's Add Media button) | **Pick another**, **Remove** | Yes |
| Photo over 10 MB | Toast: "N photo(s) skipped — over 10MB" | Pick a smaller one | Yes |
| Camera clip too long or too large | Toast with the same too-long / too-big message; the clip is not attached | Record again, shorter | Yes, right after recording |
| Camera off for Angelia | "Camera is off for Angelia." and "Turn it on in Settings to take photos and videos." | **Open Settings** (`Linking.openSettings`); the camera returns when they come back | n/a |
| Microphone off | The **Video** toggle stays; tapping it shows "Turn on the microphone in Settings to record video." | **Open Settings**; Photo still works | n/a |
| Offline during the post-creation step | "You're offline. Check your connection, then try again." | **Try again**, **Discard** | No (can't know) |
| Offline during the background upload | Nothing is lost: the job is kept (it does not use a retry). The feed banner and the upload activity list say "Waiting for a connection. Your post will upload when you're back." It is tried again when the app comes to the foreground and every 30 s while the app is open (no native network module, so the timer stands in for "on reconnect"), and at launch. The Storage SDK can also hang offline for minutes without throwing, so an upload that has made no progress for 20 s is shown with the same waiting wording (display only: nothing is cancelled and no retry is spent), and reads "Uploading" again as soon as progress moves | Wait | No |
| Upload failed for another reason (timeouts, unknown errors, Firestore `permission-denied`, `storage/unauthenticated`, a bare 403) | Post-creation screen: "Hmm, that didn't post" and "Couldn't upload your post." (edits: "Couldn't save your changes."). In the background queue these spend a retry, so a stuck job at the head can't block the posts behind it | **Try again**, **Discard** (confirmed) | No |
| Background upload failed for good | Toast: "Couldn't upload your post." (or the refusal message). The post is marked failed | None yet (see "Known gaps") | No |
| Storage rules refusal (only `storage/unauthorized`, and only when the post has media: too big or not a media type, so something slipped past the app) | "This file is too large or isn't a supported type, so it wasn't posted." | **Back to my post** (not "Try again": the same file will be refused again), **Discard** | No |

## Storage rules

Post media (`posts/{postId}/{file}`) now requires `request.resource.size < 200 MB` and `contentType` matching `(image|video|audio)/.*` on create and update; delete is unchanged. The cap is loose on purpose so 1.0.10's uploads (Android originals, camera clips) still pass. **Tighten to about 150 MB (and 60 MB for iOS-style files) once 1.0.11 is widespread.** Messages and private-note images keep their own 15 MB image rule.

The background upload (`uploadPostMedia`) starts a **resumable** upload first (`src/lib/media/resumableUpload.ts`, the same handshake the Firebase JS SDK uses) so the object is stored with its real content type; its old single `uploadType=media` POST was stored as `application/octet-stream`, which this rule refuses after the whole file is up. On the emulators it talks to the Storage emulator host. `npm run test:storage-upload` (emulators running) proves both: the real type is stored and the rule passes, and the old POST is refused. `putFile` stays as the fallback.

Cached videos stay on the device after a post is deleted: the playback cache is bounded (least recently used goes first), so nothing is cleaned up on delete.

Deploys on merge to `main` (the release workflow deploys changed Storage rules before the over-the-air publish).

## Older versions

| Version | What happens |
|---|---|
| 1.0.10 and earlier (everyone until the update arrives) | Old camera uploads (30 s, device-default size) and old gallery uploads (under the old 10 MB check) are far below 200 MB and have `video/*`, `image/*` or `audio/*` types, so the rules cap still lets them through. Posts already saved are untouched: no data shape changed |
| 1.0.10 and earlier, playing what this version posts | iOS gallery and camera videos are H.264 SDR 1080p in an mp4, which 1.0.10 plays (its player is the same `expo-video`). Android originals are whatever the phone made, as before |
| This version | Over the air, so it only reaches builds with the same native code (1.0.10). Older builds keep working on the old behaviour. Nothing in Firestore changed |

## Known gaps (to fix later)

- A background upload that finally fails has no card with **Try again** or **Discard**; the finished job is removed from the queue, so a retry would need the media kept. Phase 2 candidate.
- The share intent (PR #103, unmerged) is not touched. To adopt the same checks it needs: pass the shared video to `vetPickedVideo` (or `checkVideo` with its duration, size and thumbnail), apply the 60 s / per-platform size limits from `constants.ts` instead of `MAX_FILE_SIZE_MB`, and show the same messages.
- A draft restored from before this update may hold a video that now breaks the limits; it is not re-checked in the composer.

## Phase 2 plan (1.0.11)

Needs a native build (on-device compression on both platforms).

- **Compression on both platforms:** Android gallery and shared originals are transcoded on the device to 1080p H.264, so the Android size allowance drops to the iOS value and the rules cap tightens.
- **A video budget per post instead of a per-file limit.** The owner decided: the 60 s per-file limit becomes **3 minutes of video in total per post**: one long clip or several, within the 5-attachment limit. The composer shows a meter ("2:10 of 3:00 used") as clips are added or removed. Keep the limit values in `constants.ts` so this is a change of one constant (`MAX_VIDEO_SECONDS` becomes a per-post total, `MAX_VIDEO_SECONDS_PER_POST = 180`) plus `checkVideo` taking the seconds already used.
- **Fast start:** upload files with the index (the `moov` atom) at the front so playback starts while the file is still downloading.
- **Buffering state:** show a buffering indicator over the still preview until the first frame plays.
- **Size-capped playback cache** so replays are free without the cache growing without bound.
- Then tighten `storage.rules` to the new real maximum and update this table.

Phase 1 keeps 60 s per video and the interim Android allowance as briefed.

## Manual test

See `apps/mobile/TESTING.md`, Feature 18. Samples: a 90 s video, a 4K/HDR iPhone clip, an Android original.
