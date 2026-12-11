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
  1. Open [klipy.com](https://klipy.com), scroll to the footer link "Privacy Policy" and confirm it opens a page (`klipy.com/support/privacy-policy` returned 404 on 2026-12-11). If the address differs, edit the two places that hold it: the `href` next to the `TODO(owner)` comment in `apps/web/src/screens/PrivacyPolicy.tsx` and the KLIPY row in the services table of `docs/store/PRIVACY_AND_DATA_DISCLOSURES.md`. If KLIPY has no policy page, tell the engineer before the release.
  2. Apple: App Store Connect → Apps → Angelia → App Privacy → Edit. Make sure these are ticked as collected, linked to the user, not used for tracking, purpose App Functionality: Name, Email Address, Photos or Videos, Audio Data, Other User Content, User ID, Device ID, and **Search History** (new: the words typed in the GIF search). Publish. It takes effect with the next version you submit for review.
  3. Google: Play Console → Angelia → Policy and programs → App content → Data safety → Manage. Make sure **App activity → In-app search history** and **Personal info → User IDs** are collected **and shared** (with KLIPY), optional/required as in the table in the file above. Save, and send for review with the next release.
  4. Tick this item with the date, and note the date under "Last reviewed" in `docs/store/PRIVACY_AND_DATA_DISCLOSURES.md`.
  5. Also answer the five open questions at the bottom of that file (analytics wording, the unused location prompt, what KLIPY keeps, in-app account deletion, an in-app privacy-policy link).

## One-time production tasks

- [x] **#84: backfill the circle invite previews.** Done 2026-12-11: 49 circles, 31 previews written, 18 Daily circles skipped. Function deleted; code removed in #98.

## Checks only production or a real device can show

None open. The 1.0.10 post-release checks that used to be here (#84 invite preview, #87, #88, #89, #91) were each verified on the simulators in their PRs. The #84 backfill's own output confirmed its production writes (31 previews).
