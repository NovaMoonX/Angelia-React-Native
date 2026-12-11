# Release tasks

Everything a person still has to do for a merged change that no workflow does: one-time production jobs, console
settings, and checks on a real phone once a release reaches it. **A PR that needs one adds it here in the same PR**
(as well as under "What you need to do" in its body). The release workflow's summary and `npm run release:check`
list every open item, so nothing in a merged PR's body is forgotten. Tick an item (`- [x]`, with the date) when
it's done, and delete ticked items after the next release. One-time scripts: [docs/one-time-scripts.md](docs/one-time-scripts.md).

## One-time production tasks

- [x] **#84: backfill the circle invite previews.** Done 2026-12-11: 49 circles, 31 previews written, 18 Daily circles skipped. Function deleted; code removed in #98.

- [ ] **share-intent: the first iOS build after it merges needs the share extension's identity.** Run it once interactively (`eas build --platform ios --profile production`, or `eas credentials --platform ios` first) and say yes when EAS offers to register `com.angelia.app.share-extension`, create the App Group `group.com.angelia.app` and add it to both App IDs, and create the extension's provisioning profile. Details: `docs/2026/12/11/SHARE_INTENT.md` → "Deploy and the first build".

## Checks once the release is on your phone (1.0.10)

- [ ] **#84** Open one of your circles' invite links on a signed-out phone (or a private browser tab): the circle's preview appears.
- [ ] **#87** Long-press one of your own conversation messages → Delete → Confirm: it disappears and stays gone. React to a message: the reaction sticks.
- [ ] **#88** Force-quit Angelia, have someone reply in a private-note thread with you, tap the push: the conversation opens (no blank screen).
- [ ] **#89** With unread activity on a connection's Daily Circle post, force-quit and reopen a few times: the bell and activity dots stay until you open the item.
- [ ] **#91** Scroll down the feed, leave the app for a while, come back: you're at the top with the newest posts.
- [ ] **share-intent** In Photos (iPhone) and Gallery (Android) select a photo → Share → Angelia: a new post opens with it attached. With a half-written post open first, share again: the shared post opens on top, and Cancel returns to the half-written one.
