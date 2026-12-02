# Release Process

This document outlines the end-to-end steps for building, submitting, and verifying a new production release of the Angelia app for both Android and iOS.

**Most of it is automated.** You do the pre-release prep in the PR (section 1); GitHub Actions does the rest:

| When | Workflow | What happens |
| --- | --- | --- |
| A PR touching `apps/mobile` is opened or marked ready (not drafts), or gets the `eas-build` label | `.github/workflows/mobile-pr-builds.yml` | iOS + Android EAS production builds start and submit to **TestFlight** and **Google Play internal testing** when they finish; the PR gets a comment with the build links |
| A merge to `main` touching `apps/mobile` | `.github/workflows/mobile-release.yml` | Checks `app.config.js` and `APP_VERSION` match → deploys Firestore rules / indexes / Storage rules / Functions changed since the last backend deploy (the moving `mobile-backend-deployed` tag; everything on the first run) → builds both platforms → submits to TestFlight and Play internal (waits for both) → **for a new version only**: waits until TestFlight has processed the build, publishes `appConfig/mobile` (`iosVersion` / `androidVersion`), and tags `mobile-v<version>` |

The version gate and tag only go out when `app.config.js` has a version with no `mobile-v<version>` tag yet, so merging fixes without a version bump ships builds but never re-prompts users.

---

## 0. One-time setup

These are the pieces only the account owner can add. Until each is done, the step that needs it fails (or, for iOS submission on PRs, the build still runs without being submitted).

| What | Where | Used for |
| --- | --- | --- |
| `EXPO_TOKEN` repository secret | expo.dev → Account settings → Access tokens → create; GitHub → Settings → Secrets and variables → Actions → New repository secret | Every EAS build and submit from GitHub |
| App Store Connect API key on EAS | `eas credentials --platform ios` in `apps/mobile` → production → App Store Connect API Key → add the `.p8` key | `eas submit` to TestFlight without an Apple login |
| `ASC_APP_ID` repository **variable** | App Store Connect → the app → App Information → **Apple ID** (a number); GitHub → Settings → Secrets and variables → Actions → Variables | Which App Store Connect app iOS builds are submitted to (injected into `eas.json` at run time, so local `eas submit` is unaffected) |
| Google Play service account key on EAS | Play Console → Setup → API access → a service account with release permissions; then `eas credentials --platform android` → Google Service Account → upload the JSON | `eas submit` to the internal testing track |
| `ASC_API_KEY_ID`, `ASC_API_ISSUER_ID`, `ASC_API_KEY_P8` repository secrets (recommended) | The same App Store Connect API key: key ID, issuer ID, and the `.p8` file's contents | Waiting for TestFlight to finish processing before publishing the version gate. Without them the release waits a fixed 45 minutes instead |
| Firestore + deploy roles for `FIREBASE_SERVICE_ACCOUNT_ANGELIA_020726` | Google Cloud console → IAM → the service account behind that secret (already used for web hosting) → add **Cloud Datastore User**, **Firebase Rules Admin**, **Cloud Datastore Index Admin**, **Cloud Functions Admin**, **Service Account User** (or **Firebase Admin**) | Publishing `appConfig/mobile` and deploying rules / indexes / Functions |

Android submissions go to the **internal** track (`eas.json` → `submit.production.android.track`). Promote to closed/open testing or production from the Play Console as before.

---

## 1. Pre-Release Prep

Do these steps **before** triggering any build. This is mandatory — see the copilot instructions for full rules on each.

### 1a. Update Beta Update Notes

Edit [`BETA_UPDATE_NOTES.txt`](../BETA_UPDATE_NOTES.txt) with a concise, friendly summary of everything that changed in this release. Write like you're texting a friend — warmly and clearly.

### 1a-ii. Archive feature docs in `/docs`

For each major feature in the release, ensure a dated feature doc exists under `/docs/YYYY/MM/DD/` (e.g. `ACTIVITY_EXPIRY_INBOX.md`). These are the long-lived maintainer references — separate from branch-scoped `BRANCH_NARRATIVE.md` and `TESTING.md`. See `.github/copilot-instructions.md` → *Feature implementation docs*.

### 1b. Create or update the version release notes file

Create or update `versions/<version>.txt` using the same semantic version as `app.config.js` and `APP_VERSION`. Keep it plain text and list the release updates, improvements, and bug fixes as simple bullets, e.g.:

- Bug fixes & reliability improvements for Daily Circle feed sync
- Updated the release alert logic
- Minor onboarding copy polish

This folder is the source of truth for version release notes.

### 1c. Update the Beta Update Modal

Open [`src/models/constants.ts`](../src/models/constants.ts)
Open [`src/components/BetaUpdateModal.tsx`](../src/components/BetaUpdateModal.tsx) and:

1. **Bump `BETA_UPDATE_VERSION`** to a new string (e.g. `"1.1.0"` or a date like `"2026-06-01"`). This is the key that determines whether a user sees the modal — bumping it causes the modal to show again for everyone.
2. **Update `BETA_UPDATE_TITLE`** with a friendly headline (optional but encouraged).
3. **Replace `BETA_UPDATE_CHANGES`** with the current list of changes (max 5 entries). Draw from `BETA_UPDATE_NOTES.txt`. Roll minor fixes into a single `"Bug fixes & reliability"` entry.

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

---

## Quick Checklist

```
In the PR (you):
[ ] BETA_UPDATE_NOTES.txt updated
[ ] versions/<version>.txt created or updated
[ ] BetaUpdateModal.tsx version bumped + changes updated
[ ] app.config.js version incremented
[ ] APP_VERSION in src/models/constants.ts synced to app.config.js version (the release workflow fails if they differ)
[ ] (If shipping new notification controls) NOTIFICATION_SETTINGS_NOTICE_VERSION bumped

After merging (automatic — check the Mobile release run):
[ ] Rules / indexes / Functions deployed (if changed)
[ ] iOS + Android built and submitted (TestFlight, Play internal)
[ ] TestFlight processing finished
[ ] appConfig/mobile version gate published + mobile-v<version> tag pushed (new version only)
```
