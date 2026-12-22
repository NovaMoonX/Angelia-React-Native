# Release Process

This document outlines the end-to-end steps for building, submitting, and verifying a new production release of the Angelia app for both Android and iOS.

**Most of it is automated.** You do the pre-release prep in the PR (section 1); GitHub Actions does the rest:

| When | Workflow | What happens |
| --- | --- | --- |
| The owner adds the `eas-build` label to a PR touching `apps/mobile` (ready or draft). Nothing else starts PR builds | `.github/workflows/mobile-pr-builds.yml` | iOS + Android store builds (`pr` profile: production settings, its own `pr-builds` channel) run on GitHub's machines and submit to **TestFlight** and **Google Play internal testing** when they finish; the PR gets a comment saying where each was built and whether it was submitted, and whether an `ota` label on the PR could ship |
| A merge to `main` touching `apps/mobile` | `.github/workflows/mobile-release.yml` | Checks `app.config.js` and `APP_VERSION` match → deploys Firestore rules / indexes / Storage rules / Functions changed since the last backend deploy (the moving `mobile-backend-deployed` tag; everything on the first run) → then one of three things (below): a **release** (version bumped), an **over-the-air update** (`ota` label), or **pooled** (neither) |

New here? Run `npm run release:setup` once (section 0). Something broke after a release? See [rollback.md](./rollback.md).

### The model in one paragraph

**A version bump means something is releasing to the public.** Changes merge into `main` and pool there; they reach users when a PR bumps the version (a store build, the update prompt and the What's new modal go out together). It can be five PRs without a bump and a sixth that bumps. A PR that can't wait for the next release says so explicitly with the **`ota` label**, and ships as an over-the-air update on merge. **No label, no update**: nothing is inferred from "the version didn't change".

### When does what happen

| What happens | Result |
| --- | --- |
| A PR is opened, reopened or marked ready for review | Nothing. No builds (owner, Dec 21: only the PRs she picks land on her phone) |
| Someone pushes more commits to the PR | Nothing. Builds don't re-run on every push |
| The owner adds the `eas-build` label (ready or draft) | iOS and Android store builds of the latest push run on GitHub's machines and go to TestFlight and Play internal testing. The label removes itself at once, so adding it again builds a later push (it waits its turn behind builds still running) |
| The owner adds the `ota` label | Nothing yet. It is read when the PR merges |
| A PR is merged to `main` | Rules, indexes and Functions that changed are deployed first, **in every case below** (they are shared by every installed version, so they must stay backward-compatible). Then one of the next three rows |
| ...and the version in `app.config.js` is new (no `mobile-v<version>` tag yet) | **A release.** Both platforms are built on GitHub's machines (Expo's cloud only as a guarded backup, see [Where the store builds run](#where-the-store-builds-run)) and submitted to TestFlight and Play internal testing; waits for TestFlight; gives the iOS build to the external TestFlight group **Family & Friends** ("What to Test" from the version's What's new entries, then Beta App Review, usually within a day; the `TESTFLIGHT_EXTERNAL_GROUP` repository variable overrides the name); tags `mobile-v<version>`. The in-app "update available" prompt (version gate) goes out **per platform, as soon as that platform can install the build**: Android right after the Play internal-track submission (no review there), iOS once Family & Friends' Beta App Review approves it. `mobile-version-gate.yml` (started by the release run) polls for the iOS approval and restarts itself for up to about 30 hours, without relying on GitHub's scheduler; it tags `mobile-gate-ios-v<version>` / `mobile-gate-android-v<version>` as each goes out. Run it by hand with `force` to publish both without waiting. Everything pooled since the last release goes out in this build. Write the What's new entry in the PR ([section 1](#1-pre-release-prep)). An `ota` label is ignored here |
| ...the version is the same and **any** merge since the last update (or the release) has a PR with the `ota` label | **An over-the-air update**, if the native code is unchanged (the fingerprint matches a finished production build): published to the `production` channel as `<version> update <N>`, and the commit is tagged `mobile-v<version>-ota.<N>` (the tag is pushed first, then the update is published). If native code changed, the run **fails** with "this needs a version bump" and publishes nothing |
| ...the version is the same and none of those merges has an `ota` label | **Pooled for the next release.** No build, no update. The job summary says "Pooled for the next release (no build, no update)" |

The version gate and `mobile-v<version>` tag only go out for a version with no tag yet, so merging without a bump never re-prompts users. Details, including what can't go over the air, are in [section 4](#4-over-the-air-updates).

### Where the store builds run

**On GitHub's own machines; Expo's cloud is only a guarded backup** (owner, Dec 21: "Yes, set it up"). The Expo account is on the Free plan, whose monthly cloud builds (15 Android and 15 iOS) are shared by every project on the account (Angelia and Waybi, in NovaMoonX/moondreams-dev-apps), and December's ran out on Dec 21. This repo is public, so GitHub's Linux and macOS machines cost nothing.

- **How.** Releases and labelled PR builds run `eas build --local` through `.github/actions/mobile-store-build`: Android on `ubuntu-latest` (JDK 17, Gradle's downloads cached and retried when Maven Central rate-limits), iOS on `macos-latest` with its default Xcode (the `MOBILE_IOS_RUNNER` repository variable picks another macOS image, `MOBILE_IOS_XCODE` another installed Xcode, e.g. `26.1`). The two platforms build in separate jobs, so a failed one is re-run alone. Signing uses the credentials EAS already holds (the token fetches them), so no new secret is needed. The build is then submitted with `eas submit --path` to the same Play internal track and TestFlight as before: **nothing reaches a phone any other way.**
- **Build numbers.** They still come from EAS's remote counter (`appVersionSource: remote`, `autoIncrement`): eas takes the next number on the server before it builds, local or cloud, so the two share one sequence. A failed release build skips a number, which is harmless.
- **The Firebase config files.** `eas build --local` copies the repository without gitignored files, so the workflow hands its copies to `app.config.js` through `GOOGLE_SERVICES_JSON` and `GOOGLE_SERVICE_INFO_PLIST`, the same variables EAS's file variables use, and the config copies them to `./google-services.json` and `./GoogleService-Info.plist`.
- **Over-the-air updates still match.** A build made on GitHub's machines isn't listed on EAS, so the release tag's message records each build's fingerprint (`fingerprint-ios: <hash>`, `fingerprint-android: <hash>`, and `ios-build: <n>`), and `releaseOta.sh --check` reads either record. The release warns when a build embedded a different fingerprint from the one the check computes, since an update would then be refused for that platform.
- **The cloud backup and its guard.** When the build on GitHub's machine fails, the same job may start an Expo cloud build instead, only when `scripts/expoBuildBudget.ts` allows it. It counts this month's cloud builds for the whole account two ways, Expo's own figure (`eas account:usage novamoon`) and the builds of every project in `scripts/expoProjects.json` (Angelia and Waybi) since the billing period began, and the higher count wins. **Fewer than 4 left on that platform refuses** (the last few stay for the owner to start by hand); **from 10 used it warns**; **when neither count can be read it refuses** and says why. It never blocks a build on GitHub's machines. A refusal or a warning is posted on the PR (for a release, on the PR merged as that commit), and every run's summary lists both platforms' counts. Check it any time: `npm run --silent release:build-budget -- --report` (from `apps/mobile`, with `EXPO_TOKEN` set or `eas` signed in). The same guard, with the same numbers, runs in moondreams-dev-apps for Waybi; keep `expoProjects.json` alike in both repos. `npm run test:build-budget` checks the thresholds and that this app's EAS project is listed.
- **The `ota` label** stays the way to ship a code-only change with no build at all.
- **Checking a change to the build itself.** Run **Mobile release** or **Mobile PR builds** by hand (Actions → the workflow → Run workflow, pick the branch) with `build_only`: it builds both platforms (PR builds also take `platform`) on GitHub's machines with no cloud backup, and submits, deploys, publishes and tags nothing. It takes no build number from EAS's counter either (it builds with the current one), so it uses up nothing a store build needs. `dry_run` checks the token, secrets and config without building.

---

## 0. One-time setup

Run one command from the repo root and follow what it says:

```bash
npm run release:setup
```

It checks each piece first and skips what's already done, so you can stop and re-run it at any time. It never prints a secret: keys are piped from their files straight into `gh secret set`. It needs `gh`, `gcloud`, `firebase` and `eas` (it uses `npx eas-cli` if `eas` isn't installed). It tells you how to install any that are missing. **You don't sign in first:** when `gcloud`, `firebase`, `gh` or `eas` is signed out or its session has expired, the script runs the login itself (`gcloud auth login`, `firebase login --reauth`, `gh auth login`, `eas login`), checks it worked, and carries on, so one command is all you run. Without a terminal (CI, a pipe) it can't sign in, so it prints the command to run and stops. `npm run release:check` never signs in; it only reports a signed-out CLI.

| Step | Done by | Used for |
| --- | --- | --- |
| `apps/mobile` linked to `@novamoon/angelia` (`extra.eas.projectId`) | checked | Every EAS command |
| EAS **production** env vars `GOOGLE_SERVICES_JSON`, `GOOGLE_SERVICE_INFO_PLIST`, `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` | CLI (`eas env:create` from the files in `apps/mobile`) | Production builds |
| EAS **production** env var `EXPO_PUBLIC_KLIPY_API_KEY` (optional) | `npm run release:set-klipy-key` (asks for the key, hidden; `eas env:create`, sensitive). `release:setup` and `release:check` only mention it when it's missing | The GIF reactions read it (`src/lib/gif/klipyClient.ts`). Without it the app works and the GIF tab says "GIFs aren't set up yet". Get the key in the KLIPY Partner Panel (a Testing key allows 100 requests an hour; request Production access first) |
| Google Cloud APIs the backend deploy uses (Cloud Billing, Functions, Build, Run, Eventarc, Scheduler, …) | CLI (`gcloud services enable`, as a project owner) | `firebase deploy` from CI: the deploy account can't turn an API on, and the deploy stops when one is off |
| `GOOGLE_SERVICE_INFO_PLIST_B64`, `GOOGLE_SERVICES_JSON_B64` repository secrets | CLI (base64 of `GoogleService-Info.plist` and `google-services.json` in `apps/mobile`) | `eas build` on GitHub reads the app config before uploading, and the config points at these files, which aren't in git |
| `EXPO_TOKEN` repository secret | **browser** (expo.dev → Access tokens) → checked and saved by the script | Every EAS build and submit from GitHub |
| iOS distribution certificate + profile, Android keystore on EAS | checked; `eas credentials` if missing | Building |
| `ASC_API_KEY_ID`, `ASC_API_ISSUER_ID`, `ASC_API_KEY_P8` secrets + `ASC_APP_ID` variable | **browser** (App Store Connect → Users and Access → Integrations → Team Keys) → checked against the App Store Connect API and saved | Which app iOS builds submit to; waiting for TestFlight processing before the version gate (without the key, a blind 45-minute wait) |
| App Store Connect key on EAS | `eas credentials --platform ios` (the script says which menu items) | TestFlight submissions from EAS |
| Google Play service account on EAS | CLI creates `eas-play-submit@angelia-020726` and its key, and turns on the Play API → **browser** (Play Console → Users and permissions → invite it) → checked against the Play API → `eas credentials --platform android` | Play internal-track submissions |
| Roles for the account in `FIREBASE_SERVICE_ACCOUNT_ANGELIA_020726` | CLI (`gcloud projects add-iam-policy-binding`). The account is found from the web deploys' Hosting releases | Deploying rules / indexes / Functions and publishing `appConfig/mobile` |

**Test run before a real release:**

```bash
npm run release:check                       # read-only: every step above + the workflow's preflight; changes nothing
EXPO_TOKEN=<token> npm run release:check    # also checks the EAS credentials through the Expo API
gh workflow run mobile-release.yml -f dry_run=true   # in CI, with the real secrets (once the workflow is on main)
```

`release:check` reports what's missing, each with the command that fixes it. It also covers the release preflight: `app.config.js` and `APP_VERSION` agree, `eas.json` and the app config resolve for the production profile, and what the next release will deploy and tag. Its last section covers over-the-air updates: the runtime policy is `fingerprint`, the `development`, `preview` and `production` channels exist, point at the branch of the same name and (for production) aren't paused, and this checkout's native fingerprint next to the latest production builds'. GitHub never shows secrets back, so the **dry run** is what tests them. It runs the release workflow with every secret: the version check, `eas whoami` and `eas config`, the EAS credentials, the App Store Connect key against the app, the deploy account's IAM permissions and a read of `appConfig/mobile`. It also prints which backend targets it would deploy, and whether it would build or publish an over-the-air update (with the fingerprint comparison). It deploys, builds, submits, publishes and tags nothing. The setup offers to start it at the end. It also covers the over-the-air path: `gh workflow run mobile-release.yml -f publish_ota=true` publishes what is on `main` as an update by hand (same checks as a merge).

Android submissions go to the **internal** track (`eas.json` → `submit.production.android.track`). Promote to closed/open testing or production from the Play Console as before.

When a release goes wrong, see [rollback.md](./rollback.md).

---

## 1. Pre-Release Prep

Do these steps **before** triggering any build, whenever the PR ships a **new version**. This is mandatory — see the copilot instructions for full rules on each. A PR that ships as an over-the-air update (labeled `ota`, same version, no native change, section 4) skips this prep except for one note: its user-facing bullets go in `BETA_UPDATE_NOTES.txt` under **Shipped over the air**, not under *Current branch highlights* (see [4](#whats-new-and-over-the-air-changes)). A PR with neither a version bump nor the `ota` label just merges and pools.

### 1a. Update Beta Update Notes

Add bullets to [`BETA_UPDATE_NOTES.txt`](../BETA_UPDATE_NOTES.txt) for what your PR changed for people, as you go. Write like you're texting a friend — warmly and clearly. The version bump (1c) boils them down for the app; see [Telling people what changed](#telling-people-what-changed).

### 1a-ii. Archive feature docs in `/docs`

For each major feature in the release, ensure a dated feature doc exists under `/docs/YYYY/MM/DD/` (e.g. `ACTIVITY_EXPIRY_INBOX.md`). These are the long-lived maintainer references — separate from branch-scoped `BRANCH_NARRATIVE.md` and `TESTING.md`. See `.github/copilot-instructions.md` → *Feature implementation docs*.

### 1b. Write the version's What's new entry (the one release record)

`WHATS_NEW` in `src/constants/whatsNew.ts` is the only per-version release record: boil `BETA_UPDATE_NOTES.txt` down into up to 5 entries for the new version (see "Telling people what changed"), then clear the notes' "Current branch highlights" so the next version starts empty. The old `versions/*.txt` files are kept as history but no longer written.

### 1c. Add this version's "What's new" entry

Add a release for the new version at the top of `WHATS_NEW` in [`src/constants/whatsNew.ts`](../src/constants/whatsNew.ts) (`version`, `date`, `showModal`, up to 5 `entries`), boiled down from `BETA_UPDATE_NOTES.txt`. Details and rules: [Telling people what changed](#telling-people-what-changed). The release workflow stops a new version that has no entry.

### 1d. Bump the App Version

Open [`app.config.js`](../app.config.js) and increment the `version` field under `expo`:

```js
version: '1.0.1',  // e.g. bump from 1.0.0 → 1.0.1
```

> **Why this matters:** EAS and the app stores use the version to distinguish builds. Increment it with every new production release. Use semantic versioning — minor bumps (e.g. `1.0.0` → `1.0.1`) for standard updates, major bumps for large feature releases.

### 1e. Sync Runtime App Version Constant

Open [`src/models/constants.ts`](../src/models/constants.ts) and update:

```ts
export const APP_VERSION = '1.0.1';
```

Set it to the exact same semantic version used in `app.config.js`.

> **Why this matters:** update gating compares server-required versions against this runtime constant. Keeping it in sync prevents false "new update" prompts when users already installed the latest build but still have older cached dismissal metadata.

### 1f. Bump Notification Settings Notice Version (when needed)

If this release introduces **new notification controls** (or changes the release notice copy for those controls), bump:

- `NOTIFICATION_SETTINGS_NOTICE_VERSION` in [`src/models/constants.ts`](../src/models/constants.ts)

Use a new unique value (for example: `"2026-05-post-activity-controls-v2"`).

> **Why this matters:** The Notifications-screen release notice and the feed-bell release dot are versioned. Bumping the version is what makes the one-time notice/dot appear again for users for that specific release.
>
> If a release does **not** add new notification controls, leave this version unchanged so users don't get unnecessary repeat notices.

---

## Telling people what changed

Releases go out automatically on every merge, so what people are told is tied to the **app version**, not to a constant someone remembers to bump. Three places, each with one job:

| Where | Who writes it | What it holds |
| --- | --- | --- |
| [`BETA_UPDATE_NOTES.txt`](../BETA_UPDATE_NOTES.txt) | Every PR | Bullets for what changed for people, warm and short. A scratchpad: the raw material |
| `WHATS_NEW` in [`src/constants/whatsNew.ts`](../src/constants/whatsNew.ts) | The PR that bumps the version | One release per version: `{ version, date, showModal, entries }`, at most **5 entries**, boiled down from the notes. Only what reaches people with this version (changes already shipped over the air are left out). Written as a product release: entries are new things people can do; fixes (incl. things that now work properly) share one last `🔧 Fixes` entry; polish gets its own `✨` entry only when it stands on its own |
| A contextual tip in the app | The PR that changes *how* something is done | A small hint at the point of use (see below) |

**How the modal behaves**

- It shows **once per app version**, per **account** (`usersSecret.lastSeenWhatsNewVersion`, so a new phone doesn't repeat it). Dismissing saves the installed version.
- Someone who skipped versions sees the unseen ones **combined**, newest first: at most the newest **3** releases that are dated within **90 days**, deduped by title and cut to **5** entries (`getUnseenWhatsNew` in `src/lib/whatsNew/whatsNew.utils.ts`).
- **New accounts skip it**: they are created already at the current version, so their first launch never opens a "what's new".
- Account has a **What's new** row that lists every release in `WHATS_NEW`, including ones with `showModal: false`.
- The release workflow runs `npm run release:check-whats-new` for a new version (before deploying or building, and in the dry run) and stops if `WHATS_NEW` has no release for it; `release:check` runs it too. Set `showModal: false` rather than skipping the entry when a version shouldn't open the modal.
- **After public launch** the modal fires only for `x.Y.0` releases; patch releases (`x.Y.Z`) set `showModal: false` and still get a history entry.

**Changes to *how* something is done get a contextual tip at the point of use**, instead of (or as well as) a modal entry. A modal is read once and forgotten, but a tip is there when the person is about to do the thing. The model is the bar in the conversation screen, "Hold a message or tap ⋯ to reply, react, edit, or delete": it appears where messages are, is dismissed once, and goes away for good after a few weeks. Give a new tip the same shape: shown in context, one dismissal remembered, an end date.

**Possible follow-up (unverified):** filling TestFlight's "What to Test" from the version's `WHATS_NEW` entries, so testers see the same text. Not set up, and not checked against what the EAS submit step can send.

---

## 2. Merge — the release runs itself

Merge the PR. `mobile-release.yml` deploys the backend, then either builds, submits, waits for TestFlight, publishes the version gate and tags the release (a new version), publishes an over-the-air update (the `ota` label), or does nothing more (pooled). See the tables at the top and section 4. Watch it under GitHub → Actions → **Mobile release**; the run summary says which it chose and why, and links the EAS builds or the update.

### If you need to do it by hand

The workflow is the normal path. To release manually (e.g. it's failing on setup you haven't finished):

1. **Build:** `npm run prod:android` and `npm run prod:ios` (EAS production builds; Android can take up to an hour).
2. **Submit:** `eas submit --platform ios` (TestFlight) and `eas submit --platform android` (internal track, once the Play service account is on EAS — or upload the `.aab` in the Play Console).
3. **Wait until both are live:** the build shows as active in the Play Console, and the TestFlight email arrives (or the build appears in the TestFlight app). Don't trigger the update alert before this.
4. **Publish the version gate:** `GOOGLE_APPLICATION_CREDENTIALS=<service-account.json> APP_VERSION=<version> npm run release:publish-version` (or edit `appConfig/mobile` in the Firestore console), then tag: `git tag mobile-v<version> && git push origin mobile-v<version>`.
5. **Deploy backend changes** if the release changed them: `npm run deploy:rules`, `npm run deploy:indexes`, `npm run deploy:functions`.

---

## 3. The in-app update alert (`appConfig/mobile`)

`npm run release:publish-version` sets `iosVersion` and `androidVersion` to the **exact semantic version** in `app.config.js` — e.g. `"1.0.10"`. This is the version the app reads at runtime via `Constants.expoConfig.version`.

> ⚠️ **Do NOT include the build number** in these fields. App stores display builds as `1.0.0 (13)` — the `(13)` is the internal build number, not the semantic version. If you write `"1.0.0 (13)"` in Firestore, the version parser will strip non-digit characters from the last segment and compare `0` against `13`, causing the update modal to fire incorrectly for users who are already on the current version. The publish script refuses anything but `x.y.z`.

| Field | Value |
|---|---|
| `iosVersion` | The new version string (e.g. `"1.0.10"`) — matches `version` in `app.config.js` |
| `androidVersion` | Same version string |
| `androidStoreUrl` | Play Store URL (only update if it changed; the script leaves it alone) |

> See [`docs/ota-modals.md`](./ota-modals.md) for the full Firestore field reference and how the update modal priority system works.
>
> Shipped a broken version? `npm run release:rollback-version -- --from <broken> --to <last good>` lowers the gate again; [rollback.md](./rollback.md) covers the binaries, backend and web too.

---

## 4. Over-the-air updates

An over-the-air (OTA) update, an [EAS Update](https://docs.expo.dev/eas-update/introduction/), replaces the JavaScript and images inside an installed app without a store build. Devices on the `production` channel pick it up on their own; there is no review and no new TestFlight build.

### What can't go over the air

An update carries JavaScript and images only. It **cannot** carry:

- native code: a new or upgraded package that has native code, an Expo SDK upgrade, anything in `plugins/` or `patches/`
- a **new native dependency**, or a version change of one
- `app.config.js` changes that reach the native project: the `plugins` list, permissions, the icon or splash, the app version

Those need a store build, and a store build needs a version bump. The release can't be tricked into publishing them: `app.config.js` sets `runtimeVersion: { policy: 'fingerprint' }`, so the runtime version of every build and every update is a hash of the project's native surface (`@expo/fingerprint`: the app version, `app.config.js` plugins and settings, native dependencies and their versions, `plugins/`, `patches/`, icon and splash). An update is only served to builds with the **same** runtime version, so it can never reach a binary it isn't compatible with. `fingerprint.config.js` lists what is left out of the hash on purpose (`eas.json`, `package.json` scripts, `.gitignore`).

### Versioning rules

| The change | Ships as | Version | Prep |
| --- | --- | --- | --- |
| Anything, when it can wait for the next release | **Pooled** on `main` until a version bump | Unchanged | None |
| JavaScript or images only, and it should reach users before the next release (a bug fix, say) | **Update**, by labeling the PR `ota` | Unchanged | Its bullets under *Shipped over the air* in `BETA_UPDATE_NOTES.txt` |
| A release: a new version users should be prompted for | **Store build**, the version gate and the `mobile-v<version>` tag | Bump `app.config.js` `version` **and** `APP_VERSION` together | [Section 1](#1-pre-release-prep), including the What's new entry |
| Native code (anything in the list above) | **Store build**, so it needs a version bump | Bump it | As a release |

- **A version bump always means a store build** (and the gate and tag). The version is part of the native fingerprint, so a bumped version has no installed build to receive an update.
- **An update never changes the version.** `APP_VERSION` (what the update prompt compares) must only change together with `app.config.js` `version`. The release workflow fails if they disagree.
- **Updates are not announced.** The What's new modal (a `WHATS_NEW` release, shown once per version), the version gate and the release notes belong to a version bump; an over-the-air update ships quietly under the same version.
- **An update carries everything on `main`**, not just its own PR: pooled changes merged since the last build or update go with it. The run summary lists them (the owner confirmed this is fine, 2026-12-11). Notes for pooled changes it carries move to "Shipped over the air" in `BETA_UPDATE_NOTES.txt`, so the next version's What's new leaves them out.
- **The backend ships first**, on every merge, pooled or not. It reaches every installed version at once, so rules, indexes and Functions must work with the previous app version too. (If one can't, don't merge it on its own: put it in the release that needs it.)

### What's new and over-the-air changes

What's new for a version lists what changed for people since they last saw it. A change that already shipped over the air is not new in the next version. So an `ota` PR records its user-facing bullets in `apps/mobile/BETA_UPDATE_NOTES.txt` under the **Shipped over the air** heading, tagged with the version and the update number (for example `1.0.10 update 2`; the number is in the run summary and the tag, so add it after the merge if it isn't known yet), and **not** under *Current branch highlights*. The version-bump PR writes What's new from *Current branch highlights* only. The release run adds a warning (never a failure) to its summary when an `ota` PR didn't touch `BETA_UPDATE_NOTES.txt` or the file has no *Shipped over the air* heading.

### How a device gets an update

`expo-updates` runs with its defaults (nothing in `src/` calls it): it checks for an update every time the app launches (`checkAutomatically: ON_LOAD`) and waits 0 ms for the download (`fallbackToCacheTimeout: 0`). So the launch that finds the update runs the previous JavaScript, downloads the new one in the background, and runs it from the **next cold start**. Expect "everyone has it" to take a day or two of normal use, and an app that stays open (not killed) doesn't switch. This is also why two people on the same version can be on different updates: **Account shows which one** (below).

### The `ota` label and how a merge decides

Labels are added by hand by the repo owner; no workflow creates them. Create `ota` once (GitHub → Issues → Labels → New label). `eas-build` is a separate label: it builds a PR, `ota` ships it on merge.

On a merge to `main`, `mobile-release.yml` reads **every merge to `apps/mobile` since the last published update or release** (`git log --first-parent <last tag>..HEAD`, where the last tag is the highest `mobile-v<version>-ota.<N>`, or `mobile-v<version>` before the first update). For each commit it finds the merged PR (GitHub's commit-to-PR lookup, which handles squash, rebase and merge commits; the PR number in the commit subject is the fallback) and decides:

```
version has no mobile-v<version> tag            → release: build, submit, gate, tag   (an ota label is ignored)
else ANY of those merges' PRs has the ota label → fingerprint check, then:
    matches a finished production build on both → tag mobile-v<version>-ota.<N>, then eas update
    doesn't match, or can't be compared         → the run FAILS (::error:: needs a version bump); nothing is published
else (no label on any of them)                  → pooled: no build, no update
```

**Why every merge since the last update, not just the one that started the run:** a workflow's concurrency group holds one pending run, so when a release is running and two merges queue behind it, the older pending run is cancelled. If the decision looked only at the commit that started the run, an `ota` label on the cancelled merge would never ship. Looking at the whole range means the run that survives publishes for all of them, and the summary lists which labeled PRs triggered the update and every commit it carries. If GitHub can't be asked for a commit's PR and nothing else says `ota`, the run fails (re-run it) rather than pooling, so a label is never missed because of an API error.

**Manual runs:** `gh workflow run mobile-release.yml -f publish_ota=true` publishes as if a labeled PR had merged. On a version with no `mobile-v<version>` tag it **fails** with "the current version must be released before publishing an update" (it never turns into a store build).

"Matches" is `eas fingerprint:generate --platform <p> --environment production` for the merge commit against `eas build:list --platform <p> --build-profile production --status finished --fingerprint-hash <hash>` (that is `npm run release:ota -- --check`). The run summary prints the decision, the reason and both comparisons. A dry run (`gh workflow run mobile-release.yml -f dry_run=true`) prints the same decision, and a failing check as a warning, and publishes nothing.

### Which update is a user running?

The update number **N** counts the updates of one version: 1, 2, 3, and so on, starting again at 1 for each new version. It is one more than the highest `mobile-v<version>-ota.<N>` git tag (`npm run release:ota -- --next` prints it). The update is published as

```
eas update --channel production --environment production --message "<version>+<N>: <PR title> (#<PR>, <sha7>)"
```

with `EXPO_PUBLIC_OTA_LABEL=<N>` and `EXPO_PUBLIC_OTA_SHA=<sha7>` in the environment, so the JavaScript bundle knows its own number. The tag `mobile-v<version>-ota.<N>` is created and pushed **before** the publish, because the tags are the record of which numbers are taken: if the publish ran first and the tag push then failed, the next update would reuse N. If the publish fails, the workflow deletes the tag again (locally and on origin), so N is free for the next run; if that delete fails it says so and the number is skipped, which is harmless. A tag that already exists is a collision and the run fails without publishing. `releaseOta.sh` uses the same order. (Those two names must not exist as EAS environment variables.)

**In the app:** the bottom of **Account** shows `Version 1.0.10` on a store build and `Version 1.0.10 · Update 2` once update 2 is running. Long-press it to copy the details for a bug report (`1.0.10 update 2 · <update id> · <date> · <sha7>`). To trace a report: the footer → the tag `mobile-v1.0.10-ota.2` → the commit it points to (and the update group in the `eas update:list --branch production` row with the same message). A user who has downloaded updates 1 and 2 but not 3 shows `Update 2`, which is how you tell who is on what.

### Is it reaching people?

EAS counts, per update group, how many devices **launched** it, how many unique users that is, and how many **crashed** on it. A device downloads an update on one launch and runs it on the next, so the first numbers appear once people have opened the app twice.

```bash
eas update:insights <group id>                 # installs (devices that ran it), failed installs, unique users, crash rate, payload size; daily breakdown
eas update:insights <group id> --platform ios --days 2
.claude/skills/pr-wrap-up/tools/watch-update.sh <group id>   # checks every 30 min for 6 h; stops at the first crash or failed install
```

The group id is in the release run's summary (its "Update group" link) and in `eas update:list --branch production`. After every update, a session watches it with `watch-update.sh` in the background and reports the first installs, or rolls back on crashes once the owner agrees (rollback below). Store builds are watched separately (TestFlight, Play Console), and the update prompt by `mobile-version-gate.yml`.

**An update for an older store version** (like the 1.0.9 patch) is published by hand from that version's code, with that version's own `node_modules` (`npm ci` at its commit), so its bundle matches the native code those phones run. See `docs/HOTFIX_1.0.9.md` on the `release/1.0.9` branch.

### Publishing one by hand (hotfix, or the workflow is off)

```bash
gh workflow run mobile-release.yml -f publish_ota=true            # the merge's own steps, run by hand: checks, update, tag
npm run release:ota -- --message "Fix the feed crash"             # from your machine; asks before publishing
npm run release:ota -- --message "Fix the feed crash" --dry-run   # everything but the publish
npm run release:ota -- --message "Fix the feed crash" --rollout 10   # only 10% of devices first; raise it with: eas update:edit
npm run release:ota -- --check                                    # read-only: do the builds match this checkout's native code?
npm run release:ota -- --next                                     # read-only: the number the next update would get
```

The script checks that the working tree is clean and HEAD is the tip of `origin/main` (an update should be exactly what's merged), that `app.config.js` and `APP_VERSION` agree, that the current version is released (its `mobile-v<version>` tag exists), that you're signed in to EAS and the `production` channel isn't paused, and that a finished production build has this checkout's fingerprint on both platforms. If native code or the version changed it refuses and tells you a version bump is needed. Then it prints the plan (version, update number, channel, message, tag, the builds the update reaches and the exact command), asks, tags and pushes `mobile-v<version>-ota.<N>` first (stopping if the tag already exists or can't be pushed), then publishes with the number baked in, and deletes the tag again if the publish fails. `--check` exits 2 (couldn't compare) when `eas fingerprint:generate` or `eas build:list` fails; only a successful comparison with no matching build is exit 10 (native code changed).

A fingerprint computed on your machine can differ from CI's if your `node_modules` or `eas-cli` differ (a stale install, a different `eas-cli`). If the script says native code changed and you know it didn't, run `npm ci`, update `eas-cli` (`npm install -g eas-cli`), and compare against the build: `eas fingerprint:compare --build-id <id> --environment production`. The workflow's result is the one that counts.

### Rolling back an update

By number: find the update with `eas update:list --branch production` (its message starts `<version>+<N>`; 1.0.10+1 and earlier start `<version> update <N>`), then `eas update:republish --group <previous good group>` to serve update N-1 again, or `eas update:roll-back-to-embedded` to send devices back to the store build's JavaScript. Full steps: [rollback.md](./rollback.md#6-ota-updates-eas-update). A republished update keeps its original number, so Account then shows the older number, which is correct.

### Things to know

- **Builds made before this change keep their old runtime versions** (`1.0.9` and earlier were set by the old `appVersion` policy). They never receive an update: the only update on the `production` channel targets `1.0.7`, which no installed build has. The first build from this change starts the new line, and its new version prompts users to move to it.
- **Rule: a workflow's concurrency group still cancels older pending runs; never rely on every merge getting its own run.** Anything a run decides from "the commit that started me" can be lost when a newer run takes its place, so a run decides from everything since the last thing it published (as the `ota` decision does).
- **PR builds have their own channel, and start only on the `eas-build` label.** `mobile-pr-builds.yml` uses the `pr` profile (`eas.json`: the production profile with channel `pr-builds`), and nothing publishes updates there, so a PR build in TestFlight keeps running that PR's JavaScript even after `main` ships an update. Opening a PR, marking it ready or pushing builds nothing; agents never add `eas-build` themselves (the workflow can't tell their token from the owner's, and the build lands on her phone and takes a build number), they ask her. When a PR has the `ota` label as its builds start, the PR comment says whether it could ship over the air.
- **The `development` and `preview` channels** exist for development and preview builds (`eas.json`). Nothing in CI publishes to them.
- **Why earlier attempts did nothing:** with the old `appVersion` policy an update targets the version in `app.config.js` of the checkout it's published from. Publishing after a version bump but before the build existed targeted a version no installed build had, and the publish still looked successful.

---

## Quick Checklist

```
It can wait for the next release (the default):
[ ] Nothing extra. Merge it: it pools on main (no build, no update). The backend part, if any, deploys on merge

It should reach users now, JavaScript only (same version):
[ ] Add the `ota` label to the PR before merging
[ ] Its user-facing bullets go in BETA_UPDATE_NOTES.txt under "Shipped over the air" (not "Current branch highlights")
[ ] After the merge: the Mobile release run says "<version>+<N>" and links the update group; Account shows "Version <version>+<N>" once a device has it

A release (a store build, with the prompt and What's new entry). In the PR (you):
[ ] BETA_UPDATE_NOTES.txt updated (What's new comes from "Current branch highlights" only)
[ ] WHATS_NEW has a release for the new version, from "Current branch highlights" only (the PR build and the release fail without one)
[ ] BETA_UPDATE_NOTES.txt: both lists cleared after writing the WHATS_NEW entry
[ ] app.config.js version incremented
[ ] APP_VERSION in src/models/constants.ts synced to app.config.js version (the release workflow fails if they differ)
[ ] (If shipping new notification controls) NOTIFICATION_SETTINGS_NOTICE_VERSION bumped

After merging (automatic — check the Mobile release run, which says release, update or pooled and why):
[ ] Rules / indexes / Functions deployed (if changed)
[ ] Release: iOS + Android built and submitted (TestFlight, Play internal)
[ ] Release: TestFlight processing finished; appConfig/mobile version gate published + mobile-v<version> tag pushed
[ ] Update: tag mobile-v<version>-ota.<N> pushed, then published to the production channel (fails if native code changed: bump the version)
```
