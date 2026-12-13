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

## Account deletion (feature/account-deletion-request)

- [ ] **Decision: confirm the 14 days.** The app, the web Data Deletion page and the privacy policy promise "within 14 days" (`ACCOUNT_DELETION_WINDOW_DAYS`, one constant). Say if you want a different number.
- [ ] **Decision: Circles you host are deleted with the account, along with what members posted in them.** The alternative (hand a Circle to a member) isn't built. See [docs/2026/12/13/ACCOUNT_DELETION.md](../../docs/2026/12/13/ACCOUNT_DELETION.md).
- [ ] **Each request needs you:** nothing tells you one came in, so look weekly. Sign in once with `gcloud auth application-default login`, then from `apps/mobile`:
  ```bash
  npm run account-deletion -- list --production
  npm run account-deletion -- process <uid> --production            # dry run: lists everything it would delete
  npm run account-deletion -- process <uid> --production --apply    # after you've confirmed with the person
  ```

## Checks only production or a real device can show

None open. The 1.0.10 post-release checks that used to be here (#84 invite preview, #87, #88, #89, #91) were each verified on the simulators in their PRs. The #84 backfill's own output confirmed its production writes (31 previews).
