---
name: pr-wrap-up
description: The standard way every Angelia PR ends, run without being asked. Verify on the iOS simulator and Android emulator against the seeded Firebase emulators, put before/after screenshots in the PR body, run a regression check (security rules first), run the review the diff calls for (technical, design and product reviewer agents), fix what it finds, and write the body in the standard shape. Use whenever a PR is opened or its app code changes. Adapted from the Moondreams Dev Apps pr-wrap-up for React Native.
---

# PR wrap-up (Angelia mobile)

Every PR that changes app behaviour or UI ends the same way. A PR that changes no behaviour (docs, CI, skills) says so in one line in its body and skips the screenshots and the review agents.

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
- **Design checks before review:** measure your own changed screens against `apps/mobile/docs/design-ux.md` **Alignment** before anyone else does: equal insets on both sides of a pill or row (measured on the ink, not the box), side-by-side text on one baseline, numbers right-aligned in tabular figures, glyphs optically centred in circles, connectors reaching what they join, equal sibling gaps. `python3 .claude/skills/pr-wrap-up/tools/ink.py <png> <x> <y> <w> <h>` gives the numbers. Then light and dark, and Android beside iOS (its emoji font differs).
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
- `tsc --noEmit` against the base: no new errors (compare error sets, not counts alone; the `validator` agent does this).
- Write it as a table: `Area | What could regress | How it was checked | Result`.

## 3. Review, sized to the diff

These agents are the whole review, so they run on every PR whose diff meets a trigger, and the triggers come from the diff, never from cost or "it's small". `orchestrate` "Sizing the review" says which run (technical for app, rules or Functions code; design for anything visible; product for what a person can do or is told) and how deep; record the size and who ran in the Review block.

1. `validator` first (cheap), then the reviewers with `run_in_background: true`. Take the screenshots (step 1) and leave the emulators, Metro and both devices running and signed in before the design and product reviewers start; they drive one device at a time and never re-seed with `--reset`.
2. Each brief: the PR, base and head, where the screenshots are, which devices and fixture account it may use, and the owner's request in their words. **The goal and the concern, never a list of what to verify.** The checklists live only in the agent files.
3. Don't change the working tree while they run (Metro would serve your edit to them). Send each `questionFor` back to that role's reviewer, then triage and fix by `orchestrate` "Triage", and refresh the screenshots and regression rows the fixes touched.
4. **Write down what the review taught, without being asked.** A finding that reflects a lasting rule goes into `apps/mobile/docs/design-ux.md` (design) or the right section of `.github/copilot-instructions.md` (product, copy, code) in the same PR, folded into the nearest bullet. When the owner says a review should have caught something, fix that agent's file the same turn (`orchestrate` "Keeping the agents useful").

## 4. The PR body

1. One line: what it's stacked on and what's stacked on it; quote the owner's request once.
2. `## Overview` — what a person can now do, one bullet each, with one-line technical sub-bullets.
3. `## What you need to do` — only steps that need the owner: credentials, a store or console setting, a decision, a one-time production script, or a check that only production or a real device can show. Each is given as a script to run where possible. Never include steps a workflow does, and never ask the owner to reproduce or re-check what you verified on the simulators; that belongs in Screenshots and Review. **Every step that remains after the merge** (a one-time production job such as a backfill, a console setting, a check on a phone once the release lands) **also goes into `apps/mobile/RELEASE_TASKS.md` in the same PR**: a PR body is read once, and the #84 backfill was missed at the 1.0.10 release because it lived only there. Better still, make a workflow do it. **Run every command you hand the owner, exactly as written, in the owner's shell (macOS zsh) before handing it over**: against the emulators, or its dry-run or read-only form. #84's backfill command was never run and failed on macOS (`xargs -I{}` refuses a long token).
   - **A real-device check is the last resort, and the smallest possible.** Ask for one only after every check an agent can run is done on both platforms, and after inspecting what a signed build shows on its own (entitlements and provisioning: `codesign -d --entitlements :- <app>`, `security cms -D -i embedded.mobileprovision`). The step says what was already verified and the one thing only their device can show. #103's "try it on your iPhone" sat on the owner for days while Android had never been built and half its flows were unchecked; the owner asked why it needed their phone at all.
   - **A decision between designs comes with the designs:** a side-by-side table in the body (rows are screens, columns are the options plus today's baseline, dark mode included), published with `publish-screenshots.sh`, linked from the status page row and shown in chat. Never words only (the draft indicator, #128).
4. `## Older versions` — **required whenever the PR adds or changes a feature, data, a rule or a push.** A table, one row per new or changed thing: what someone on the previous store version sees and can do when someone on this version uses it, and what we do about it (a fallback they can show, a rule kept compatible, or accepted with a reason, e.g. "they see 'Photo' until they update"). "Nothing changes for older versions" is a valid row only with the reason. Check it on the previous version's code (`git show mobile-v<previous>:<path>`), not from memory.
5. `## When it fails` — **required whenever the PR adds or changes something a person does.** A table, one row per way it can fail or hit a limit: too large, too long, unsupported, offline, upload interrupted, a refusal, a rate limit, permission denied, partial success. Each row says what the person sees and can do, and whether it was forced and checked on a device (or why not). Write it before building the screens, so the error states are designed rather than discovered. The product reviewer checks it (its check 10).
6. `## How it works` — data and paths, rules (widened/narrowed/unchanged), what's deliberately not built.
7. `## Tracking` — the events the PR adds or changes, each with its params and the product question it answers (a table: `Event | Params | Question`), or `Tracking: none, because …`. Every event is in the catalogue (`src/lib/analytics/events.ts`) and checked in DebugView when it changes behaviour a person uses; see `apps/mobile/docs/analytics.md`.
8. `## Screenshots` — **in the body, never only in comments** (the owner reads the body). One line on devices and data, then a Before | After table (`<b>` labels; "New" in Before for new screens; numbered rows for a flow). Anything that changes what a person sees, or that can be shown visually (a state, a flow, a message, a limit), gets a before and an after, including behaviour fixes like #100 (a reply to a deleted message: gone before, shown after). Only a change with nothing visible says so in one line, `Not visual: <why>`, and the owner reads that reason.
9. Evidence, collapsed: `<details><summary><b>Regression check</b>: verdict</summary>` …, **Review** (size and why, who ran, what was found and fixed, follow-ups, rules written down), and **Not checked** (what couldn't be verified, and why). Each Not checked item names what blocks it and what clears it ("blocked by: the Android build fails on Java setup"). A blocker on our side (a build, a tool, a fixture) is a bug to fix now, not a reason to park (`dont-park-device-checks`). **When a blocker clears, re-run every check it parked the same day:** `bash .claude/skills/pr-wrap-up/tools/parked-checks.sh` lists every open PR's Not checked items and pending device checks; run it at each owner check-in and after any setup fix. #103's Android check stayed parked for days after the Java fix.

End with the Claude Code footer.

## 5. Labels: how it ships, and when it's ready for the owner

- **`ota` at creation, every time it applies.** When the PR changes only JavaScript and assets (no native code, no `app.config.js` plugin or package with native code), it ships over the air: add the `ota` label when you open the PR, and say so in "What you need to do". Hold it off only when something must happen first (e.g. a key the feature needs) and say why in the body. #99 was opened saying it could ship over the air but without the label.
- **`ready-for-you` when it's ready for the owner, and only through the gate:**
  - It has been verified on the simulators and its review findings are fixed.
  - Run `bash .claude/skills/pr-wrap-up/tools/mark-ready.sh <pr>`. It is the only way the label goes on: it refuses a PR that changes app or website code without a `## Screenshots` section in the body (a Before | After table, at least two images, every URL loading, iOS and Android both shown unless a `One platform:` line says why) or without `## Older versions` and `## When it fails`. Never add the label by hand. On 2026-12-14 nine PRs were labelled with their screenshots only in comments, and #100 had none; the owner sent them back.
  - Then add it to the "Ready for you" list on the status page. Keep it a draft until merge if taking it out of draft would start store builds it doesn't need (an `ota` PR); say so in a comment.
  - Drafts are work in progress; the owner doesn't need to look at them.
- **Upkeep PRs merge without asking** (the owner's standing approval, 2026-12-14: "for things that are procedure, just upkeeping … we can just auto merge those in"). An upkeep PR records or carries out what the owner already approved, and merging it ships nothing:
  - Release notes once an update ships, testing guides, ticks and dates in `RELEASE_TASKS.md`, dated docs, the store listing notes and store answers in the repo (`APP_STORE_LISTING.txt`, `docs/store/`) when they record what is already true or decided (an address, a shipped feature, an answer the owner gave; the owner on #133, 2026-12-16: "133 shouldn't have waited on me"), and process docs (agents, skills, `design-ux.md`, `copilot-instructions.md`) that write down what the owner asked for or what orchestrate "Keeping the agents useful" says to do on your own.
  - Merge it with `bash .claude/skills/pr-wrap-up/tools/auto-merge.sh <pr> "<what the owner approved, or the upkeep done>"`. It is the only way: it refuses any file outside the upkeep list (code, scripts, workflows, rules, Functions, config, the website), a PR with conflicts or failing checks, and a merge that would publish an update or deploy the backend. Then it comments on the PR saying why it went in without asking.
  - Still needs the owner's go, even when the script would take it: anything that widens what agents may do without asking or loosens a gate (this bullet, `mark-ready.sh`, a review check removed), a new rule or decision the owner hasn't made, and anything the owner would want to see first (a change to what users read, a change in what Angelia collects or shares, money).
  - Tell the owner in the same turn, and list it under Recently done on the status page as "merged without asking (upkeep)".
- **Owner-decided PRs merge without asking too** (the owner, 2026-12-14, after giving the go on #123, the `1.0.10+1` version label: "the version PR is another type of PR which could've been auto merged"). The owner already chose what it does, so a second go only repeats their answer:
  - It does only what the owner decided in chat or on a PR: an option they picked, or an instruction they gave. Quote their words in the PR body. It is reviewed and verified like any PR, and `mark-ready.sh` has passed.
  - Merge it with `bash .claude/skills/pr-wrap-up/tools/auto-merge.sh --decided <pr> "<their words, and where>"` (`--dry-run` first if unsure). It may ship over the air. It refuses a store build (version bump or native change), rules, indexes or Functions (or any backend change waiting to deploy), `.claude/` and the website, app code without the `ota` label, and a PR without `ready-for-you`, with conflicts or with failing checks.
  - Still ask when building it raised a choice they didn't make: it does more or differently than they picked, a design or product finding you chose not to follow, or a change to what users read beyond what they chose.
  - Tell the owner in the same turn, then watch the update reach phones as for any merge (step 6). On the status page it reads "merged without asking (owner-decided)".
- **Labels:** use the REST API: `gh api -X POST repos/<owner>/<repo>/issues/<n>/labels -f "labels[]=ota"`. `gh pr edit --add-label` fails on this repo (GitHub's classic-Projects deprecation error) and changes nothing.
- **The owner's feedback** arrives as PR comments, or in chat. The lead checks comments on every `ready-for-you` PR at the start of each turn and while it waits (`gh api repos/<owner>/<repo>/issues/<n>/comments`), acts on them, and replies on the PR. "Go", "ship it" or similar means merge. Then follow orchestrate "Merging to main".

## 6. Watch it through

After opening the PR (or marking it ready, or pushing), run `tools/watch-runs.sh <PR number>` in the background and act on what it reports: a failed or warning run is fixed or explained before the PR is called ready. After it merges, follow orchestrate "Merging to main" until every stage has reached users.
