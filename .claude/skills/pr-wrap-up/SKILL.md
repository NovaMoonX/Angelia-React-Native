---
name: pr-wrap-up
description: The standard way every Angelia PR ends, run without being asked. Verify on the iOS simulator and Android emulator against the seeded Firebase emulators, put before/after screenshots in the PR body, run a regression check (security rules first), and write the body in the standard shape. Use whenever a PR is opened or its app code changes. Adapted from the Moondreams Dev Apps pr-wrap-up for React Native.
---

# PR wrap-up (Angelia mobile)

Every PR that changes app behaviour or UI ends the same way. A PR that changes no behaviour (docs, CI, skills) says so in one line in its body and skips the screenshots.

**An environment problem is never a reason to skip.** If a build, the emulators or a device won't start, fix it or fall back (deep link instead of a tap, inbox instead of a push), and say in the PR body exactly what could not be shown and why.

## 0. Set up once per session

From `apps/mobile` (details in `SEEDING.md`):

1. `npm run emulators`, then `npm run seed:reset`.
2. `npm run start:emulators` (Metro pointed at the emulators).
3. A dev client on an **iOS 18.x simulator** (iOS 26.x simulator runtimes render every emoji as "?") and an Android emulator with a Play Store image. Only JS changes between PR branches, so one dev-client build per platform serves every before/after. Android Gradle needs JDK 17 (see SEEDING.md).
4. Sign in as Alex (`maestro test -e EMAIL=alex@angelia.test .maestro/sign-in.yaml`) and turn off the dev client's floating Tools button (dev menu → Tools button) so it can't cover the bell.

## 1. Verify and screenshot

- **Both platforms, phone first.** Every changed screen gets an iOS shot; Android gets the same shot for anything that draws differently or that the PR touches natively, and at least the core flow otherwise.
- **Before and after.** Before = the PR's **base** (`git checkout --detach origin/<base>`; Metro hot-swaps the JS), after = the PR head. Use the same seeded data and the same steps for both; `qa-run.sh` re-seeds and cold-launches every time.
- **New behaviour:** one shot per new screen or state, plus the door that reaches it, as a person meets it.
- **Bugs:** reproduce the reported bug on the base first, through the path the user reported (a push tap, not just a deep link), and show it. A fix that can't be shown failing first isn't proven.
- **Timing bugs:** when a bug needs real-world timing the local emulators don't have (data arriving slowly), use a temporary stub marked `SCREENSHOT-STUB` in the working tree only — never committed — apply the same stub to before and after, and say so in the Screenshots section.
- **Nothing may cover the content:** run `.maestro/dismiss-overlays.yaml`, look at every image before publishing, and retake any with a sheet, prompt, toast or the Tools button on top.
- **Tools:** `.claude/skills/pr-wrap-up/tools/qa-run.sh <ios|android> <name> [--link url] [--push payload.apns [--background]] [--flow flow.yaml]`. Pushes on iOS go through `xcrun simctl push` with the payloads in `.maestro/push/` and are opened from Notification Center like a person would.
- **Names:** `<screen>-<ios|android>-<before|after>.png`, 40 characters at most.
- **Gotchas:**
  - If the branch switch adds or removes a route file, restart Metro with `--clear`. Otherwise it keeps the old route list and fails with `UnableToResolveError` or shows the wrong screen.
  - Maestro `point:` values must be whole numbers (`"34%,22%"` or `"136,189"`); `"30%,18.6%"` fails the step without running it. iOS points are screen points (402 wide on the iPhone 16 Pro simulator); Android points are pixels (`adb shell wm size`).
  - On iOS a message row is one accessibility element, so Maestro can't tap a chip or button inside it by text or label. Tap by point and check the result in a screenshot.
  - Emulator writes from the app can occasionally take ~90 s to land. Before reading Firestore to confirm a save, wait for it (poll the document) rather than reading once.
- **Publish:** `bash .claude/skills/pr-wrap-up/tools/publish-screenshots.sh <pr> <folder>` commits the PNGs to the `pr-screenshots` branch under `pr-<n>/` (never the PR branch) and prints `<img>` tags pinned to that commit. Paste them as printed, inside an HTML table, then confirm every URL loads.

## 2. Regression check

Build it from the diff against the base, **security rules first**:

- For any `firestore.rules` / `storage.rules` / index / Cloud Function change, say for each rule whether access is widened, narrowed or unchanged, then prove it against the emulator as signed-in fixture users (ID tokens from the Auth emulator, REST calls to Firestore on 8090): one allowed and one denied request per role-sensitive rule, including signed-out. Run the same script against the **base** rules (swap the file; the emulator reloads it) — only the intended rows may differ.
- Reads of documents in the shape the app actually writes (e.g. fields the client never sets): rules that read a missing field fail closed.
- `tsc --noEmit` against the base: no new errors (compare error sets, not counts alone).
- Write it as a table: `Area | What could regress | How it was checked | Result`.

## 3. The PR body

1. One line: what it's stacked on and what's stacked on it; quote the owner's request once.
2. `## Overview` — what a person can now do, one bullet each, with one-line technical sub-bullets.
3. `## What you need to do` — only steps a person must take (a rules deploy, a store/console setting) and what to check after; never steps a workflow does.
4. `## How it works` — data and paths, rules (widened/narrowed/unchanged), what's deliberately not built.
5. `## Screenshots` — one line on devices and data, then a Before | After table (`<b>` labels; "New" in Before for new screens; numbered rows for a flow).
6. Evidence, collapsed: `<details><summary><b>Regression check</b>: verdict</summary>` … and **Not checked** (what couldn't be verified, and why).

End with the Claude Code footer.
