# Release tasks

Everything a person still has to do for a merged change that no workflow does: one-time production jobs, console
settings, and checks on a real phone once a release reaches it. **A PR that needs one adds it here in the same PR**
(as well as under "What you need to do" in its body). The release workflow's summary and `npm run release:check`
list every open item, so nothing in a merged PR's body is forgotten. Tick an item (`- [x]`, with the date) when
it's done, and delete ticked items after the next release.

## One-time production tasks

- [x] **#84: backfill the circle invite previews** (done 2026-12-11: 49 circles, 31 previews written, 18 Daily circles skipped, 0 errors; still to do: the signed-out phone check below) (once; its function has been live since the 1.0.10 backend deploy on 2026-12-11, not run yet). Existing circles' invite links show a preview only after their Host edits the circle, until this runs. Dry run first, then without `?dryRun=true`:
  `curl -X POST -H "Authorization: Bearer $(gcloud auth print-identity-token)" "https://us-central1-angelia-020726.cloudfunctions.net/backfillPublicChannelInvitePreviews?dryRun=true"` (not `xargs -I{}`: macOS refuses a token that long)
  Then open one of your circles' invite links on a signed-out phone: the preview appears. Runbook: `apps/mobile/functions/README.md`.

## Checks once the release is on your phone (1.0.10)

- [ ] **#87** Long-press one of your own conversation messages → Delete → Confirm: it disappears and stays gone. React to a message: the reaction sticks.
- [ ] **#88** Force-quit Angelia, have someone reply in a private-note thread with you, tap the push: the conversation opens (no blank screen).
- [ ] **#89** With unread activity on a connection's Daily Circle post, force-quit and reopen a few times: the bell and activity dots stay until you open the item.
- [ ] **#91** Scroll down the feed, leave the app for a while, come back: you're at the top with the newest posts.
