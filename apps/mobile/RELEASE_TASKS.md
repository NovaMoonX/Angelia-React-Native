# Release tasks

Everything a person still has to do for a merged change that no workflow does: one-time production jobs, console
settings, and checks on a real phone once a release reaches it. **A PR that needs one adds it here in the same PR**
(as well as under "What you need to do" in its body). The release workflow's summary and `npm run release:check`
list every open item, so nothing in a merged PR's body is forgotten. Tick an item (`- [x]`, with the date) when
it's done, and delete ticked items after the next release. One-time scripts: [docs/one-time-scripts.md](docs/one-time-scripts.md).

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

## Checks once the release is on your phone (1.0.10)

- [ ] **#84** Open one of your circles' invite links on a signed-out phone (or a private browser tab): the circle's preview appears.
- [ ] **#87** Long-press one of your own conversation messages → Delete → Confirm: it disappears and stays gone. React to a message: the reaction sticks.
- [ ] **#88** Force-quit Angelia, have someone reply in a private-note thread with you, tap the push: the conversation opens (no blank screen).
- [ ] **#89** With unread activity on a connection's Daily Circle post, force-quit and reopen a few times: the bell and activity dots stay until you open the item.
- [ ] **#91** Scroll down the feed, leave the app for a while, come back: you're at the top with the newest posts.
