# Release tasks

Everything a person still has to do for a merged change that no workflow does: one-time production jobs, console
settings, and checks on a real phone once a release reaches it. **A PR that needs one adds it here in the same PR**
(as well as under "What you need to do" in its body). The release workflow's summary and `npm run release:check`
list every open item, so nothing in a merged PR's body is forgotten. Tick an item (`- [x]`, with the date) when
it's done, and delete ticked items after the next release. One-time scripts: [docs/one-time-scripts.md](docs/one-time-scripts.md).

## One-time production tasks

- [x] **#84: backfill the circle invite previews.** Done 2026-12-11: 49 circles, 31 previews written, 18 Daily circles skipped. Function deleted; code removed in #98.

- [ ] **#103 share intent: run `npm run release:setup-share` once** (from `apps/mobile`, before or after #103 merges). It signs you in where needed, runs one interactive iOS build in which EAS registers the share extension and its App Group (say yes to each), and uploads it to TestFlight. Then, on your iPhone: TestFlight → that build → Photos → Share → Angelia opens a new post. That last step is the only check a real device can do. `--check` tests the prerequisites without building.

## Checks once the release is on your phone (1.0.10)

- [ ] **#84** Open one of your circles' invite links on a signed-out phone (or a private browser tab): the circle's preview appears.
- [ ] **#87** Long-press one of your own conversation messages → Delete → Confirm: it disappears and stays gone. React to a message: the reaction sticks.
- [ ] **#88** Force-quit Angelia, have someone reply in a private-note thread with you, tap the push: the conversation opens (no blank screen).
- [ ] **#89** With unread activity on a connection's Daily Circle post, force-quit and reopen a few times: the bell and activity dots stay until you open the item.
- [ ] **#91** Scroll down the feed, leave the app for a while, come back: you're at the top with the newest posts.
