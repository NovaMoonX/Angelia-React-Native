# Local Firebase & seeded data

Run the app against the **Firebase Emulator Suite** with ready-made fixture accounts and activity, instead of the production project (`angelia-020726`). Nothing here can touch production data: the app only connects to the emulators when you ask it to, and the seed runner refuses to run unless every Firebase host it uses is a local emulator.

## One-time setup

- `npm install` at the repo root (installs `firebase-admin` and `tsx` for the seed).
- **Java 21+** for the Firestore emulator (`java -version`).
- A dev client on your simulator/emulator (`npm run ios` / `npm run android`, or `npx expo run:ios --device "<simulator name>"`). The emulator switch is JavaScript only, so any existing dev client works.
- Android builds need **JDK 17** for Gradle. If your default Java is newer, build with `JAVA_HOME=/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home npx expo run:android` (`brew install openjdk@17`; it doesn't change your default `java`).

## Every time

From `apps/mobile`, in three terminals:

1. `npm run emulators` — builds the Cloud Functions and starts Auth, Firestore, Functions and Storage. UI: <http://127.0.0.1:4010>.
2. `npm run seed:reset` — wipes the emulators and writes the fixtures (re-run after every emulator restart; they keep no data).
3. `npm run start:emulators` — Metro with `EXPO_PUBLIC_USE_FIREBASE_EMULATORS=true`. Open the dev client; the log shows `[firebase] Using local emulators at …`.

Sign in with any fixture account below.

## Fixture accounts

Password for all: `angelia-fixture` (defined once in `src/lib/dev/fixtureAccounts.ts`).

| Account | Email | What's seeded |
| --- | --- | --- |
| Alex Rivera | `alex@angelia.test` | Main tester. A Daily Circle post with reactions (including two GIF reactions), a linear conversation with replies shown as quotes: to text, three levels deep, to a photo with a caption, to a GIF-only message, to three photos, to two photos and a GIF, to three GIFs, to text plus two photos, to a deleted message, plus a reply that carries a photo and a burst that includes a reply, plus a GIF reaction; two private notes (Jamie's thread has a photo reply); a private note sent on Jamie's post; **7 unread inbox items** (one is a reply notification that opens the conversation at that reply) across both surfaces |
| Jamie Chen | `jamie@angelia.test` | Connection. Sent Alex a note with a two-way thread; has a post Alex reacted to |
| Sam Okafor | `sam@angelia.test` | Connection. A fresh "Worth Knowing" post in their Daily Circle (connection circles load last at startup) |

Jamie's emoji skin tone is medium-dark; Alex's and Sam's are the default, so the toned picker and pasted-tone choice can be checked from either side.

All three are fully onboarded, email-verified, mutually connected and on each other's Daily Circles. Reminders are off so a scheduled prompt never covers a screenshot. IDs are fixed (`fixture-alex`, `fixture-post-alex-snow`, `fixture-note-jamie-to-alex`, …) so deep links and push payloads can target them: see `scripts/seeds/activity.ts` → `FIXTURE_IDS`.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run emulators` | Build Functions and start the Emulator Suite |
| `npm run seed` | Upsert every fixture (keeps anything you created; resets seeded docs, e.g. marks the seeded inbox unread again) and re-upload the fixture images to the Storage emulator |
| `npm run seed -- --scope core` | Accounts, Daily Circles and connections only |
| `npm run seed -- --scope reactions-scale` | Not part of `all`. Ten extra people connected to Alex and a party post (`fixture-post-alex-party`) whose messages carry one emoji from 12 people, 12 different emoji (incl. 👍🏻 👍🏽 👍🏿), and mixed skin tones. For checking reaction chips at scale |
| `npm run seed:reset` | Wipe the emulators, then seed everything |
| `npm run start:emulators` | Metro pointed at the emulators |

## Message images

The activity seed uploads small files from `scripts/seeds/assets/` to the Storage emulator, under the post's folder like the app does, and references them from the messages:

| Fixture | Storage path | Message |
| --- | --- | --- |
| `snow-walk.jpg` (600x400) | `posts/fixture-post-alex-snow/messages/fixture-jamie/fixture-snow-walk.jpg` | `fixture-msg-jamie-photo` (photo with a caption) |
| `cocoa-loop.gif` (240x180, looping) | `posts/fixture-post-alex-snow/messages/fixture-alex/fixture-cocoa-loop.gif` | `fixture-msg-alex-gif` (GIF, empty text) |
| `snow-walk.jpg` (again) | `posts/fixture-post-alex-snow/messages/fixture-alex/fixture-snow-walk-reply.jpg` | `fixture-msg-alex-photo-reply` (a reply that carries a photo) |
| `snow-walk.jpg`, `thursday-plans.jpg`, `cocoa-loop.gif` (again) | `posts/fixture-post-alex-snow/messages/{fixture-jamie or fixture-sam}/fixture-three-photos-*.jpg`, `fixture-photos-gif-*`, `fixture-three-gifs-*.gif`, `fixture-text-photos-*.jpg` | The multi-attachment reply-quote cases: `fixture-msg-jamie-three-photos` (3 photos), `fixture-msg-sam-photos-gif` (2 photos and a GIF), `fixture-msg-jamie-three-gifs` (3 GIFs), `fixture-msg-sam-text-photos` (text plus 2 photos). Each has a reply that quotes it, named `…-reply` |
| `thursday-plans.jpg` (400x500) | `posts/fixture-post-alex-snow/privateNotes/fixture-note-jamie-to-alex/fixture-jamie/fixture-thursday-plans.jpg` | `fixture-reply-jamie-photo` (Jamie's reply in the note thread) |

The seeded download URLs point at `127.0.0.1:9209`. That works on the iOS simulator; on the Android emulator run `adb reverse tcp:9209 tcp:9209` once so the images load. The seed needs `FIREBASE_STORAGE_EMULATOR_HOST` as well as the Auth and Firestore hosts (the `seed` script sets it) and still refuses any non-local host. `seed:reset` wipes Firestore and Auth, not Storage; the fixture files keep fixed names and are overwritten on each seed.

## GIF reactions

The activity seed writes `mediaReactions` on `fixture-post-alex-snow` (two GIFs, from Jamie, Alex and Sam) and on the message `fixture-msg-jamie-1` (one, from Sam). The field is keyed by person (`mediaReactions[uid]['klipy:<id>']`) so the rules let each person write only their own key, and an entry stores only KLIPY's id and slug, never a media URL. The seeds use the app's built-in swatch GIFs (`fixture-` slugs), which the app shows on the emulators, in the demo and in dev builds only, so they need no key and no network. Without `EXPO_PUBLIC_KLIPY_API_KEY` the GIF tab in the picker lists the same swatches ("Sample GIFs for testing"); with a key set it uses KLIPY, and a GIF you react with from it is loaded back from KLIPY's Items API when shown.

## Ports

Angelia uses its own ports so its suite can run beside other local Firebase projects (8080/9099 are often taken):

| Service | Port |
| --- | --- |
| Auth | 9109 |
| Firestore | 8090 (websocket 9160) |
| Functions | 5011 |
| Storage | 9209 |
| Emulator UI | 4010 (hub 4410, logging 4510) |

These live in `firebase.json` → `emulators`, `src/services/firebase/emulators.ts` → `EMULATOR_PORTS`, and the `seed` script (Auth, Firestore and Storage hosts); change all three together.

The iOS simulator reaches the Mac at `127.0.0.1`, the Android emulator at `10.0.2.2`. For a real phone on your Wi-Fi, start Metro with `EXPO_PUBLIC_FIREBASE_EMULATOR_HOST=<your Mac's LAN IP>`.

## Good to know

- **Pushes.** The Functions emulator runs `sendAppNotification` for real (it writes inbox items), but FCM delivery goes through Google using your machine's application-default credentials and only reaches device tokens stored in the emulator (your test devices). If `gcloud auth application-default login` has expired you'll see `invalid_rapt` in the emulator log; the inbox item is still written. To test tapping a push on iOS, deliver it directly: `xcrun simctl push <udid> com.angelia.app .maestro/push/private-note-reply.apns`.
- **Firestore and Storage rules hot-reload** from `firestore.rules` and `storage.rules`; Functions code needs `npm --prefix functions run build` (or restart `npm run emulators`).
- **Storage emulator and the temp folder.** Uploads are staged in `$TMPDIR/firebase/storage/blobs`. Don't run a second emulator suite beside the first one, and don't delete that folder: when it disappears the next upload crashes the whole suite (restart it and re-seed).
- **Emulator caches.** The app keeps a Firestore cache on the device; `seed:reset` doesn't clear it. Reinstall the app for a truly empty cache (on iOS the Firebase session survives a reinstall because it lives in the Keychain).
- Verification flows and screenshot tooling that build on these fixtures: `.claude/skills/pr-wrap-up/SKILL.md`.
