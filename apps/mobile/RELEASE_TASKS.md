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

## One-time production tasks

- [x] **Usage and crash reports: Google Analytics is on for the Firebase project.** Confirmed by the owner 2026-12-14. The `IS_ANALYTICS_ENABLED` key in `GoogleService-Info.plist` reads `false`, but current Firebase SDKs ignore it; analytics follows the project's Google Analytics link. No new app files are needed. If the app files ever do change, `npm run release:refresh-firebase-files` puts them in `apps/mobile`, EAS and the CI secrets in one go.
- [ ] **Usage and crash reports: first-build check (lead, no owner step).** On the first 1.0.11 build, confirm events arrive in DebugView (`npm run start:analytics`, see docs/analytics.md) and that a test crash reaches Crashlytics with its fixed label.

- [ ] **Usage and crash reports: after 1.0.11 is on phones.** Analytics → Admin → Data settings → Data retention: 14 months. Admin → Custom definitions → create event-scoped dimensions for the params worth slicing by: `media_type`, `source`, `reason`, `via`, `outcome`, `step`, `kind`, `target`, `circle_kind`, `origin`, `notification_type`, `method`. Crashlytics: open the dashboard once a first report has arrived and finish its setup prompt.

- [x] **#84: backfill the circle invite previews.** Done 2026-12-11: 49 circles, 31 previews written, 18 Daily circles skipped. Function deleted; code removed in #98.

## Checks only production or a real device can show

None open. The 1.0.10 post-release checks that used to be here (#84 invite preview, #87, #88, #89, #91) were each verified on the simulators in their PRs. The #84 backfill's own output confirmed its production writes (31 previews).
