# Release tasks

Everything a person still has to do for a merged change that no workflow or agent can do. **A PR that needs one adds it here in the same PR** (and under "What you need to do" in its body). The release workflow's summary and `npm run release:check` list every open item, so nothing in a merged PR's body is forgotten. Tick an item (`- [x]`, with the date) when it's done, and delete ticked items after the next release. One-time scripts: [docs/one-time-scripts.md](docs/one-time-scripts.md).

**Only what needs the owner goes here:**
- credentials and sign-ins
- store and console settings
- decisions
- running a one-time production script
- a check that **only production or a real device can show**: real push delivery, real-device signing and App Groups, store review, live data a script changed

Agents verify everything else on the simulators and emulators before the PR is ready, so "check it on your phone" items don't belong here. Write each item as a script to run where possible.

## Store privacy answers

Source of truth: [docs/store/PRIVACY_AND_DATA_DISCLOSURES.md](../../docs/store/PRIVACY_AND_DATA_DISCLOSURES.md) (a PR that changes a data flow updates it and adds an item here).

- [ ] **GIF reactions (KLIPY): re-submit the store privacy answers, when the GIF reactions release is live.** The privacy policy page already names KLIPY (deployed when the docs PR merged to `main`).
  1. ~~Confirm KLIPY's privacy policy URL~~ Done 2026-12-13: `klipy.com/support/privacy-policy` is live.
  2. Apple: App Store Connect → Apps → Angelia → App Privacy → Edit. Make sure these are ticked as collected, linked to the user, not used for tracking, purpose App Functionality: Name, Email Address, Photos or Videos, Audio Data, Other User Content, User ID, Device ID, and **Search History** (new: the words typed in the GIF search). Publish. It takes effect with the next version you submit for review.
  3. Google: Play Console → Angelia → Policy and programs → App content → Data safety → Manage. Make sure **App activity → In-app search history** and **Personal info → User IDs** are collected **and shared** (with KLIPY), optional/required as in the table in the file above. Save, and send for review with the next release.
  4. Tick this item with the date, and note the date under "Last reviewed" in `docs/store/PRIVACY_AND_DATA_DISCLOSURES.md`.
  5. ~~Answer the five open questions~~ Answered 2026-12-13 (Decisions in the disclosures file).

- [ ] **Usage and crash reports (Firebase Analytics, Crashlytics): re-submit the store privacy answers, when 1.0.11 is live.** The privacy policy page describes it from the merge to `main` (the website deploys on merge, a few days before the app ships it).
  1. Apple: App Store Connect → Apps → Angelia → App Privacy → Edit. Add **Usage Data → Product Interaction**, **Diagnostics → Crash Data** and **Diagnostics → Performance Data**: each linked to the user, **not** used for tracking, purposes Analytics and App Functionality. Add Analytics as a purpose to **User ID** and **Device ID**. Publish. "Does this app track you" stays No (no advertising ID). Takes effect with the next version you submit for review.
  2. Google: Play Console → Angelia → Policy and programs → App content → Data safety → Manage. Add **App activity → App interactions** and **App info and performance → Crash logs and Diagnostics**: collected, **not shared**, **optional** (the in-app switch), purpose Analytics (and App functionality for crash logs). Add Analytics as a purpose to **User IDs** and **Device or other IDs**. Also Play Console → App content → **Advertising ID** → **No** (the app declares no advertising ID use; the `AD_ID` and ad-services permissions are removed). Save, and send for review with the release.
  3. Tick this item with the date, and note the date under "Last reviewed" in `docs/store/PRIVACY_AND_DATA_DISCLOSURES.md`.
- [ ] **Account deletion in the app: update the Play answer, once the update is live.** Play Console → Angelia → Policy and programs → App content → Data safety → Manage → "Data deletion": say users can request deletion **in the app and on the web**, with the URL `https://angelia.moondreams.dev/data-deletion` (it now says so). No data type changes; Apple needs nothing beyond the update (the Delete account row is in the app). Tick this with the date.

## One-time production tasks

- [x] **Usage and crash reports: Google Analytics is on for the Firebase project.** Confirmed by the owner 2026-12-14. The `IS_ANALYTICS_ENABLED` key in `GoogleService-Info.plist` reads `false`, but current Firebase SDKs ignore it; analytics follows the project's Google Analytics link. No new app files are needed. If the app files ever do change, `npm run release:refresh-firebase-files` puts them in `apps/mobile`, EAS and the CI secrets in one go.
- [ ] **Usage and crash reports: first-build check (lead, no owner step).** On the first 1.0.11 build, confirm events arrive in DebugView (`npm run start:analytics`, see docs/analytics.md) and that a test crash reaches Crashlytics with its fixed label.

- [ ] **Usage and crash reports: after 1.0.11 is on phones.** Analytics → Admin → Data settings → Data retention: 14 months. Admin → Custom definitions → create event-scoped dimensions for the params worth slicing by: `media_type`, `source`, `reason`, `via`, `outcome`, `step`, `kind`, `target`, `circle_kind`, `origin`, `notification_type`, `method`. Crashlytics: open the dashboard once a first report has arrived and finish its setup prompt.

- [x] **#84: backfill the circle invite previews.** Done 2026-12-11: 49 circles, 31 previews written, 18 Daily circles skipped. Function deleted; code removed in #98.

- [ ] **GIF reactions: store the KLIPY key before the release that ships GIFs.** Without it the GIF tab says "GIFs aren't set up yet" (emoji still work) and GIF reactions from other people show only as placeholders, so the key must be in the EAS production environment **before the release build that ships GIFs**. **The Testing key is accepted for the first release** (owner decision 2026-12-11; production access has been requested separately, so this is not a blocker). A Testing key allows 100 API requests an hour shared by every user: the app stops calling KLIPY when that's reached and the GIF tab says "GIFs are taking a break" (see [the feature doc](../../docs/2026/12/11/GIF_REACTIONS.md)); to tell it's being hit, look for `[klipy-limit]` in the console logs. Read KLIPY's Terms of Service and privacy policy when creating the account (their links on klipy.com/developers returned 404 on 2026-12-11).
  1. KLIPY Partner Panel (linked from [docs.klipy.com/getting-started](https://docs.klipy.com/getting-started)) → API Keys → create the Angelia platform. A key in Testing mode is limited to 100 requests an hour: once KLIPY approves **Production** access, swap the key with `npm run release:set-klipy-key` (no app change needed). Also set the keyword/search blocks you want there (the app asks KLIPY for `content_filter=high`). **Keep ads OFF for this key** (API Keys → the key's advertising setting): KLIPY's rules forbid the app from filtering results, so the app shows no ads and would only render an empty cell and log a warning for one.
  2. From the repo root, paste the key when asked (it's hidden and never printed):
     ```bash
     npm run release:set-klipy-key
     ```
     It saves `EXPO_PUBLIC_KLIPY_API_KEY` as an EAS **production** variable with `--visibility sensitive` (`npm run release:set-klipy-key -- --dry-run` only checks what you paste). `npm run release:check` mentions it while it's missing. **Unverified until the first real run:** whether EAS accepts `--visibility sensitive` on an `EXPO_PUBLIC_` variable (sensitive values can't be read back, and Expo may refuse the combination because `EXPO_PUBLIC_` values are inlined into the bundle). If the command is refused, re-run with `plain` or `secret` visibility (edit `--visibility` in `scripts/setKlipyKey.sh`; the key is a public client key either way).
  3. The next production build (or over-the-air update, `eas update --environment production`) reads it. Details: [docs/2026/12/11/GIF_REACTIONS.md](../../docs/2026/12/11/GIF_REACTIONS.md).

- [ ] **#103 share intent: run `npm run release:setup-share` once** (from `apps/mobile`, before or after #103 merges). It signs you in where needed, runs one interactive iOS build in which EAS registers the share extension and its App Group (say yes to each), and uploads it to TestFlight. Then, on your iPhone: TestFlight → that build → Photos → Share → Angelia opens a new post. That last step is the only check a real device can do. `--check` tests the prerequisites without building.

## Debug users (feature/debug-users-friendly-errors)

- [ ] **After the merge deploys the website and the `debugProfiles` rules, add the debug users.** Open `https://angelia.moondreams.dev/admin`, sign in with the admin account (`nova@moondreams.dev`, the same email and password as in the app; its email must be verified), and add each tester's email under **Debug users**. Each sees **Details** on errors after their next app open. If the page says it can't change the list, the signed-in account isn't the admin (see [the feature doc](../../docs/2026/12/15/DEBUG_USERS_AND_FRIENDLY_ERRORS.md)). Tick this with the date.

## Account deletion (feature/account-deletion-request)

- [x] **Decided by the owner, 2026-12-14:** 14 days (`ACCOUNT_DELETION_WINDOW_DAYS`, one constant; the app, the web Data Deletion page and the privacy policy say "within 14 days"); Circles you host are deleted with the account, along with what members posted in them (the alternative, handing a Circle to a member, isn't built; [docs/2026/12/13/ACCOUNT_DELETION.md](../../docs/2026/12/13/ACCOUNT_DELETION.md)); an email alert when someone requests deletion (next item).
- [ ] **After the release deploys the `onAccountDeletionRequested` Function, set up the email alert once.** Needs your Google account (the one with access to the project). From `apps/mobile`:
  ```bash
  gcloud auth login                                # only if it says you're signed out
  npm run release:setup-deletion-alert -- --check  # prints what exists and what it would create; changes nothing
  npm run release:setup-deletion-alert             # asks for the email address, then creates the alert; safe to run again
  ```
  Tick this with the date. Afterwards a deletion request emails you, and the email says what to run. How it works and the exact `gcloud` commands: [docs/2026/12/13/ACCOUNT_DELETION.md](../../docs/2026/12/13/ACCOUNT_DELETION.md) ("Telling the owner a request came in").
- [ ] **Each request needs you:** the alert email tells you one came in (until it is set up, look weekly). Sign in once with `gcloud auth application-default login`, then from `apps/mobile`:
  ```bash
  npm run account-deletion -- list --production
  npm run account-deletion -- process <uid> --production            # dry run: lists everything it would delete
  npm run account-deletion -- process <uid> --production --apply    # after you've confirmed with the person
  npm run account-deletion -- process <uid> --production --apply    # again an hour later: sweeps anything written with a token still valid
  ```
  Once analytics ships (1.0.11), also delete the person in Google Analytics 4 (Explore → User explorer → their uid → Delete user); the script prints the steps. Crashlytics expires on its own after 90 days.

## Checks only production or a real device can show

- [ ] **#106** (your iPhone, real pushes) Read everything in the bell and Post activity, go to the home screen: no badge on Angelia's icon. Get a push, open its post from inside the app (not the push): the push leaves Notification Center.
- [ ] **GIF reactions** On a phone with the release (and the KLIPY key saved): open a post → the add-reaction button → the GIF tab lists real GIFs under "Powered by KLIPY" (and no ads); pick one: it shows as a larger thumbnail under the emoji reactions, tap removes it, long-press shows who reacted. Have a second account react to your post with a GIF: you get "reacted with a GIF".

The 1.0.10 post-release checks that used to be here (#84 invite preview, #87, #88, #89, #91) were each verified on the simulators in their PRs. The #84 backfill's own output confirmed its production writes (31 previews).
