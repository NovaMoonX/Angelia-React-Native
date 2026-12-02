# Release Process

This document outlines the end-to-end steps for building, submitting, and verifying a new production release of the Angelia app for both Android and iOS.

**Most of it is automated.** You do the pre-release prep in the PR (section 1); GitHub Actions does the rest:

| When | Workflow | What happens |
| --- | --- | --- |
| A PR touching `apps/mobile` is opened or marked ready (not drafts), or gets the `eas-build` label | `.github/workflows/mobile-pr-builds.yml` | iOS + Android EAS production builds start and submit to **TestFlight** and **Google Play internal testing** when they finish; the PR gets a comment with the build links |
| A merge to `main` touching `apps/mobile` | `.github/workflows/mobile-release.yml` | Checks `app.config.js` and `APP_VERSION` match → deploys Firestore rules / indexes / Storage rules / Functions changed since the last backend deploy (the moving `mobile-backend-deployed` tag; everything on the first run) → builds both platforms → submits to TestFlight and Play internal (waits for both) → **for a new version only**: waits until TestFlight has processed the build, publishes `appConfig/mobile` (`iosVersion` / `androidVersion`), and tags `mobile-v<version>` |

New here? Run `npm run release:setup` once (section 0). Something broke after a release? See [rollback.md](./rollback.md).

The version gate and tag only go out when `app.config.js` has a version with no `mobile-v<version>` tag yet, so merging fixes without a version bump ships builds but never re-prompts users.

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

`release:check` reports what's missing, each with the command that fixes it. It also covers the release preflight: `app.config.js` and `APP_VERSION` agree, `eas.json` and the app config resolve for the production profile, and what the next release will deploy and tag. GitHub never shows secrets back, so the **dry run** is what tests them. It runs the release workflow with every secret: the version check, `eas whoami` and `eas config`, the EAS credentials, the App Store Connect key against the app, the deploy account's IAM permissions and a read of `appConfig/mobile`. It also prints which backend targets it would deploy. It deploys, builds, submits, publishes and tags nothing. The setup offers to start it at the end.

Android submissions go to the **internal** track (`eas.json` → `submit.production.android.track`). Promote to closed/open testing or production from the Play Console as before.

When a release goes wrong, see [rollback.md](./rollback.md).

---

## 1. Pre-Release Prep

Do these steps **before** triggering any build. This is mandatory — see the copilot instructions for full rules on each.

### 1a. Update Beta Update Notes

Add bullets to [`BETA_UPDATE_NOTES.txt`](../BETA_UPDATE_NOTES.txt) for what your PR changed for people, as you go. Write like you're texting a friend — warmly and clearly. The version bump (1c) boils them down for the app; see [Telling people what changed](#telling-people-what-changed).

### 1a-ii. Archive feature docs in `/docs`

For each major feature in the release, ensure a dated feature doc exists under `/docs/YYYY/MM/DD/` (e.g. `ACTIVITY_EXPIRY_INBOX.md`). These are the long-lived maintainer references — separate from branch-scoped `BRANCH_NARRATIVE.md` and `TESTING.md`. See `.github/copilot-instructions.md` → *Feature implementation docs*.

### 1b. Create or update the version release notes file

Create or update `versions/<version>.txt` using the same semantic version as `app.config.js` and `APP_VERSION`. Keep it plain text and list the release updates, improvements, and bug fixes as simple bullets, e.g.:

- Bug fixes & reliability improvements for Daily Circle feed sync
- Updated the release alert logic
- Minor onboarding copy polish

This folder is the source of truth for version release notes.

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
| `WHATS_NEW` in [`src/constants/whatsNew.ts`](../src/constants/whatsNew.ts) | The PR that bumps the version | One release per version: `{ version, date, showModal, entries }`, at most **5 entries**, boiled down from the notes. **Bug fixes never get their own entry**: at most one "Fixes and polish" line |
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

Merge the PR. `mobile-release.yml` builds, submits, waits for TestFlight, publishes the version gate and tags the release (see the table at the top). Watch it under GitHub → Actions → **Mobile release**; the run summary links both EAS builds.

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

## Quick Checklist

```
In the PR (you):
[ ] BETA_UPDATE_NOTES.txt updated (each PR adds its bullets)
[ ] versions/<version>.txt created or updated
[ ] WHATS_NEW has a release for the new version (the release workflow fails without one)
[ ] app.config.js version incremented
[ ] APP_VERSION in src/models/constants.ts synced to app.config.js version (the release workflow fails if they differ)
[ ] (If shipping new notification controls) NOTIFICATION_SETTINGS_NOTICE_VERSION bumped

After merging (automatic — check the Mobile release run):
[ ] Rules / indexes / Functions deployed (if changed)
[ ] iOS + Android built and submitted (TestFlight, Play internal)
[ ] TestFlight processing finished
[ ] appConfig/mobile version gate published + mobile-v<version> tag pushed (new version only)
```
