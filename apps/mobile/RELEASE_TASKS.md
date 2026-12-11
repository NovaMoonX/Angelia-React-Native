# Release tasks

Everything a person still has to do for a merged change that no workflow or agent can do. **A PR that needs one adds it here in the same PR** (and under "What you need to do" in its body). The release workflow's summary and `npm run release:check` list every open item, so nothing in a merged PR's body is forgotten. Tick an item (`- [x]`, with the date) when it's done, and delete ticked items after the next release. One-time scripts: [docs/one-time-scripts.md](docs/one-time-scripts.md).

**Only what needs the owner goes here:**
- credentials and sign-ins
- store and console settings
- decisions
- running a one-time production script
- a check that **only production or a real device can show**: real push delivery, real-device signing and App Groups, store review, live data a script changed

Agents verify everything else on the simulators and emulators before the PR is ready, so "check it on your phone" items don't belong here. Write each item as a script to run where possible.

## One-time production tasks

- [x] **#84: backfill the circle invite previews.** Done 2026-12-11: 49 circles, 31 previews written, 18 Daily circles skipped. Function deleted; code removed in #98.

## Checks only production or a real device can show

None open. The 1.0.10 post-release checks that used to be here (#84 invite preview, #87, #88, #89, #91) were each verified on the simulators in their PRs. The #84 backfill's own output confirmed its production writes (31 previews).
