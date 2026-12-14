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

- [ ] **Account deletion in the app: update the Play answer, once the update is live.** Play Console → Angelia → Policy and programs → App content → Data safety → Manage → "Data deletion": say users can request deletion **in the app and on the web**, with the URL `https://angelia-020726.web.app/data-deletion` (it now says so). No data type changes; Apple needs nothing beyond the update (the Delete account row is in the app). Tick this with the date.

## One-time production tasks

- [x] **#84: backfill the circle invite previews.** Done 2026-12-11: 49 circles, 31 previews written, 18 Daily circles skipped. Function deleted; code removed in #98.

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

The 1.0.10 post-release checks that used to be here (#84 invite preview, #87, #88, #89, #91) were each verified on the simulators in their PRs. The #84 backfill's own output confirmed its production writes (31 previews).
