# Release tasks

Everything a person still has to do for a merged change that no workflow does: one-time production jobs, console
settings, and checks on a real phone once a release reaches it. **A PR that needs one adds it here in the same PR**
(as well as under "What you need to do" in its body). The release workflow's summary and `npm run release:check`
list every open item, so nothing in a merged PR's body is forgotten. Tick an item (`- [x]`, with the date) when
it's done, and delete ticked items after the next release. One-time scripts: [docs/one-time-scripts.md](docs/one-time-scripts.md).

## One-time production tasks

- [x] **#84: backfill the circle invite previews.** Done 2026-12-11: 49 circles, 31 previews written, 18 Daily circles skipped. Function deleted; code removed in #98.

- [ ] **GIF reactions: store the KLIPY key before the release that ships GIFs.** Without it the GIF tab says "GIFs aren't set up yet" (emoji still work) and GIF reactions from other people show only as placeholders, so the key must be in the EAS production environment **before the release build that ships GIFs**. **The Testing key is accepted for the first release** (owner decision 2026-12-11; production access has been requested separately, so this is not a blocker). A Testing key allows 100 API requests an hour shared by every user: the app stops calling KLIPY when that's reached and the GIF tab says "GIFs are taking a break" (see [the feature doc](../../docs/2026/12/11/GIF_REACTIONS.md)); to tell it's being hit, look for `[klipy-limit]` in the console logs. Read KLIPY's Terms of Service and privacy policy when creating the account (their links on klipy.com/developers returned 404 on 2026-12-11).
  1. KLIPY Partner Panel (linked from [docs.klipy.com/getting-started](https://docs.klipy.com/getting-started)) → API Keys → create the Angelia platform. A key in Testing mode is limited to 100 requests an hour: once KLIPY approves **Production** access, swap the key with `npm run release:set-klipy-key` (no app change needed). Also set the keyword/search blocks you want there (the app asks KLIPY for `content_filter=high`). **Keep ads OFF for this key** (API Keys → the key's advertising setting): KLIPY's rules forbid the app from filtering results, so the app shows no ads and would only render an empty cell and log a warning for one.
  2. From the repo root, paste the key when asked (it's hidden and never printed):
     ```bash
     npm run release:set-klipy-key
     ```
     It saves `EXPO_PUBLIC_KLIPY_API_KEY` as an EAS **production** variable with `--visibility sensitive` (`npm run release:set-klipy-key -- --dry-run` only checks what you paste). `npm run release:check` mentions it while it's missing. **Unverified until the first real run:** whether EAS accepts `--visibility sensitive` on an `EXPO_PUBLIC_` variable (sensitive values can't be read back, and Expo may refuse the combination because `EXPO_PUBLIC_` values are inlined into the bundle). If the command is refused, re-run with `plain` or `secret` visibility (edit `--visibility` in `scripts/setKlipyKey.sh`; the key is a public client key either way).
  3. The next production build (or over-the-air update, `eas update --environment production`) reads it. Details: [docs/2026/12/11/GIF_REACTIONS.md](../../docs/2026/12/11/GIF_REACTIONS.md).

## Checks once the release is on your phone (1.0.10)

- [ ] **#84** Open one of your circles' invite links on a signed-out phone (or a private browser tab): the circle's preview appears.
- [ ] **#87** Long-press one of your own conversation messages → Delete → Confirm: it disappears and stays gone. React to a message: the reaction sticks.
- [ ] **#88** Force-quit Angelia, have someone reply in a private-note thread with you, tap the push: the conversation opens (no blank screen).
- [ ] **#89** With unread activity on a connection's Daily Circle post, force-quit and reopen a few times: the bell and activity dots stay until you open the item.
- [ ] **#91** Scroll down the feed, leave the app for a while, come back: you're at the top with the newest posts.
- [ ] **GIF reactions** On a phone with the release (and the KLIPY key saved): open a post → the add-reaction button → the GIF tab lists real GIFs under "Powered by KLIPY" (and no ads); pick one: it shows as a larger thumbnail under the emoji reactions, tap removes it, long-press shows who reacted. Have a second account react to your post with a GIF: you get "reacted with a GIF".
