# Release Process

This document outlines the end-to-end steps for building, submitting, and verifying a new production release of the Angelia app for both Android and iOS.

**Most of it is automated.** You do the pre-release prep in the PR (section 1); GitHub Actions does the rest:

| When | Workflow | What happens |
| --- | --- | --- |
| A PR touching `apps/mobile` is opened, reopened or marked ready (not drafts), or the owner adds the `eas-build` label (drafts too) | `.github/workflows/mobile-pr-builds.yml` | iOS + Android EAS builds (`pr` profile: production settings, its own `pr-builds` channel) start and submit to **TestFlight** and **Google Play internal testing** when they finish; the PR gets a comment with the build links |
| A merge to `main` touching `apps/mobile` | `.github/workflows/mobile-release.yml` | Checks `app.config.js` and `APP_VERSION` match → deploys Firestore rules / indexes / Storage rules / Functions changed since the last backend deploy (the moving `mobile-backend-deployed` tag; everything on the first run) → **chooses a build or an over-the-air update** (section 4) → **build:** both platforms, submitted to TestFlight and Play internal (waits for both); **update:** a JavaScript-only update to the `production` channel, no build → **for a new version only**: waits until TestFlight has processed the build, publishes `appConfig/mobile` (`iosVersion` / `androidVersion`), and tags `mobile-v<version>` |

New here? Run `npm run release:setup` once (section 0). Something broke after a release? See [rollback.md](./rollback.md).

### When does what happen

| What happens | Result |
| --- | --- |
| A PR is opened, reopened or marked ready for review | iOS and Android builds start and go to TestFlight and Play internal testing |
| Someone pushes more commits to the PR | Nothing. Builds don't re-run on every push |
| The owner adds the `eas-build` label (works on drafts too) | The builds run again for the latest push. The label removes itself once they start, so adding it again runs them again |
| The PR is merged to `main` | Rules, indexes and Functions that changed are deployed first. Then the next two rows |
| ...and the version in `app.config.js` is new, or native code changed | Both platforms are built and submitted to TestFlight and Play internal testing |
| ...and the version is the same and the native code is the same | **No build.** The JavaScript is published as an over-the-air update to the `production` channel |
| ...and the version is new | After the build: wait for TestFlight, publish the version gate (the in-app "update available" prompt), and tag `mobile-v<version>`. Write the What's new entry in the PR ([section 1](#1-pre-release-prep)) |

The version gate and tag only go out when `app.config.js` has a version with no `mobile-v<version>` tag yet, so merging fixes without a version bump never re-prompts users: they ship as an update, or as a build when native code changed.

---

## 0. One-time setup

Run one command from the repo root and follow what it says:

```bash
npm run release:setup
```

It checks each piece first and skips what's already done, so you can stop and re-run it at any time. It never prints a secret: keys are piped from their files straight into `gh secret set`. It needs `gh`, `gcloud`, `firebase` and `eas` (it uses `npx eas-cli` if `eas` isn't installed). It tells you how to install any that are missing, and how to sign in to any that are signed out or on the wrong account.

| Step | Done by | Used for |
| --- | --- | --- |
| `apps/mobile` linked to `@novamoon/angelia` (`extra.eas.projectId`) | checked | Every EAS command |
| EAS **production** env vars `GOOGLE_SERVICES_JSON`, `GOOGLE_SERVICE_INFO_PLIST`, `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` | CLI (`eas env:create` from the files in `apps/mobile`) | Production builds |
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

`release:check` reports what's missing, each with the command that fixes it. It also covers the release preflight: `app.config.js` and `APP_VERSION` agree, `eas.json` and the app config resolve for the production profile, and what the next release will deploy and tag. Its last section covers over-the-air updates: the runtime policy is `fingerprint`, the `development`, `preview` and `production` channels exist, point at the branch of the same name and (for production) aren't paused, and this checkout's native fingerprint next to the latest production builds'. GitHub never shows secrets back, so the **dry run** is what tests them. It runs the release workflow with every secret: the version check, `eas whoami` and `eas config`, the EAS credentials, the App Store Connect key against the app, the deploy account's IAM permissions and a read of `appConfig/mobile`. It also prints which backend targets it would deploy, and whether it would build or publish an over-the-air update (with the fingerprint comparison). It deploys, builds, submits, publishes and tags nothing. The setup offers to start it at the end.

Android submissions go to the **internal** track (`eas.json` → `submit.production.android.track`). Promote to closed/open testing or production from the Play Console as before.

When a release goes wrong, see [rollback.md](./rollback.md).

---

## 1. Pre-Release Prep

Do these steps **before** triggering any build, whenever the PR ships a **new version**. This is mandatory — see the copilot instructions for full rules on each. A change that ships as an over-the-air update (same version, no native change, section 4) skips this prep.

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

Merge the PR. `mobile-release.yml` deploys the backend, then either builds, submits, waits for TestFlight, publishes the version gate and tags the release (a new version or native change), or publishes an over-the-air update (see the tables at the top and section 4). Watch it under GitHub → Actions → **Mobile release**; the run summary says which it chose and why, and links the EAS builds or the update.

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

### Versioning rules

| The change | Ships as | Version | Prep |
| --- | --- | --- | --- |
| JavaScript or images only: anything under `src/`, copy, styling, a bug fix, a package that has no native code | **Update** | Unchanged | None. The PR title becomes the update message |
| A new version you want users to be prompted for | **Store build**, the version gate and the `mobile-v<version>` tag | Bump `app.config.js` `version` **and** `APP_VERSION` together | [Section 1](#1-pre-release-prep), including the What's new entry |
| Native code: a new or upgraded package with native code, an Expo SDK upgrade, `plugins/`, `patches/`, the `plugins` list or permissions in `app.config.js`, the app icon or splash | **Store build**, even with no version bump | Unchanged is fine, but bump it if users should be prompted | Build only. No gate or tag without a new version |

- **A version bump always means a store build.** The version is part of the native fingerprint, so a bumped version has no installed build to receive an update.
- **An update never changes the version.** Updates don't touch `app.config.js`, so `APP_VERSION` (what the update prompt compares) must only change together with `app.config.js` `version` in a bump. The release workflow fails if they disagree.
- **Updates are not announced.** The What's new modal (a `WHATS_NEW` release, shown once per version), the version gate and the release notes belong to a version bump; an over-the-air update ships quietly under the same version. A change people should be told about is a version bump (or a contextual tip in the UI).
- **The backend ships first.** The release workflow deploys rules, indexes and Functions before it publishes the update, so new JavaScript never meets old rules.

### How a device gets an update

`expo-updates` runs with its defaults (nothing in `src/` calls it): it checks for an update every time the app launches (`checkAutomatically: ON_LOAD`) and waits 0 ms for the download (`fallbackToCacheTimeout: 0`). So the launch that finds the update runs the previous JavaScript, downloads the new one in the background, and runs it from the **next cold start**. Expect "everyone has it" to take a day or two of normal use, and an app that stays open (not killed) doesn't switch.

### How a release chooses

`app.config.js` sets `runtimeVersion: { policy: 'fingerprint' }`. The runtime version of every build and every update is then a hash of the project's native surface (`@expo/fingerprint`: the app version, `app.config.js` plugins and settings, native dependencies and their versions, `plugins/`, `patches/`, icon and splash). An update is served only to builds with the **same** runtime version, so it can never reach a binary it isn't compatible with. `fingerprint.config.js` lists what is left out of the hash on purpose (`eas.json`, `package.json` scripts, `.gitignore`).

On a merge to `main`, `mobile-release.yml` decides like this:

```
version has no mobile-v<version> tag          → build  (new version)
else, on iOS or Android, no finished production build has this commit's fingerprint
                                              → build  (native code changed)
else the fingerprint matches on both platforms
                                              → over-the-air update, no build
the comparison itself failed                  → build  (the safe default; a warning is printed)
```

"Matches" is `eas fingerprint:generate --platform <p> --environment production` for the merge commit against `eas build:list --platform <p> --build-profile production --status finished --fingerprint-hash <hash>`. The run summary prints the decision, the reason and both comparisons. A dry run (`gh workflow run mobile-release.yml -f dry_run=true`) prints the same decision and publishes nothing.

An update is published with `eas update --channel production --environment production --message "<commit subject> (<sha7>)" --non-interactive`. It goes to 100% of devices on the channel at once.

### Publishing one by hand (hotfix, or the workflow is off)

```bash
npm run release:ota -- --message "Fix the feed crash"             # from the repo root or apps/mobile; asks before publishing
npm run release:ota -- --message "Fix the feed crash" --dry-run   # everything but the publish
npm run release:ota -- --message "Fix the feed crash" --rollout 10   # only 10% of devices first; raise it with: eas update:edit
npm run release:ota -- --check                                    # read-only: do the builds match this checkout's native code?
```

It checks that the working tree is clean and HEAD is the tip of `origin/main` (an update should be exactly what's merged), that `app.config.js` and `APP_VERSION` agree, that you're signed in to EAS and the `production` channel isn't paused, and that a finished production build has this checkout's fingerprint on both platforms. If native code or the version changed it refuses and tells you a build is needed. Then it prints the plan (version, channel, message, the builds the update reaches and the exact command) and asks. Merging to `main` does the same on its own when it can, so you rarely need this.

A fingerprint computed on your machine can differ from CI's if your `node_modules` or `eas-cli` differ (a stale install, a different `eas-cli`). If the script says native code changed and you know it didn't, run `npm ci`, update `eas-cli` (`npm install -g eas-cli`), and compare against the build: `eas fingerprint:compare --build-id <id> --environment production`. The workflow's result is the one that counts.

### Things to know

- **Builds made before this change keep their old runtime versions** (`1.0.9` and earlier were set by the old `appVersion` policy). They never receive an update: the only update on the `production` channel targets `1.0.7`, which no installed build has. The first build from this change starts the new line, and its new version prompts users to move to it.
- **PR builds have their own channel.** `mobile-pr-builds.yml` uses the `pr` profile (`eas.json`: the production profile with channel `pr-builds`), and nothing publishes updates there, so a PR build in TestFlight keeps running that PR's JavaScript even after `main` ships an update.
- **The `development` and `preview` channels** exist for development and preview builds (`eas.json`). Nothing in CI publishes to them.
- **Rolling back an update:** [rollback.md](./rollback.md#6-ota-updates-eas-update).
- **Why earlier attempts did nothing:** with the old `appVersion` policy an update targets the version in `app.config.js` of the checkout it's published from. Publishing after a version bump but before the build existed targeted a version no installed build had, and the publish still looked successful.

---

## Quick Checklist

```
JavaScript-only change (same version):
[ ] Nothing extra. Merge it: the release publishes an over-the-air update (check the Mobile release run)

New version (a store build, with the prompt and What's new entry). In the PR (you):
[ ] BETA_UPDATE_NOTES.txt updated (each PR adds its bullets)
[ ] BETA_UPDATE_NOTES.txt highlights cleared after writing the WHATS_NEW entry
[ ] WHATS_NEW has a release for the new version (the release workflow fails without one)
[ ] app.config.js version incremented
[ ] APP_VERSION in src/models/constants.ts synced to app.config.js version (the release workflow fails if they differ)
[ ] (If shipping new notification controls) NOTIFICATION_SETTINGS_NOTICE_VERSION bumped

After merging (automatic — check the Mobile release run, which says build or update and why):
[ ] Rules / indexes / Functions deployed (if changed)
[ ] Build path: iOS + Android built and submitted (TestFlight, Play internal)
[ ] Update path: update published to the production channel (no build)
[ ] TestFlight processing finished (new version only)
[ ] appConfig/mobile version gate published + mobile-v<version> tag pushed (new version only)
```
