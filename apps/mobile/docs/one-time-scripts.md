# One-time scripts (backfills and data fixes)

A one-time script changes production data once: a backfill for a new collection, a data fix, a migration. They are
easy to forget and easy to get wrong, so every one follows these steps. The first one, `backfillPublicChannelInvitePreviews`
(#84), was missed at the 1.0.10 release and its documented command failed on macOS; these steps exist so neither happens again.

## 1. Write it

- **A private HTTPS Cloud Function** in `apps/mobile/functions/src/index.ts` (`onRequest` with `invoker: 'private'`): only a
  signed-in Google Cloud account with access to the project can call it. Never a script on a laptop with a service-account key.
- **`?dryRun=true` counts and writes nothing.** The response is JSON with every count: total looked at, would write / wrote,
  and each skip reason (e.g. `{"dryRun":true,"totalChannels":49,"wouldWrite":31,"skippedDaily":18}`).
- **Idempotent:** running it twice gives the same result (overwrite with the same shape, or skip what's done).
- **Batched** (≤ 500 writes per batch) and logs one summary line.
- **Compatible with every installed app version** while it runs: it only adds or fills what the current rules and clients
  expect (see "Older app versions" in `.github/copilot-instructions.md`).

## 2. Test it

- Against the emulators with seeded data (`npm run seed`), dry run then real, and check the counts against the seed.
- **Run the exact commands you will hand over, as written, in macOS zsh.** For the emulator, the URL is
  `http://127.0.0.1:5011/angelia-020726/us-central1/<name>`; no token is needed there.

## 3. Hand it over

Put it in `apps/mobile/RELEASE_TASKS.md` in the same PR, with the commands in this form (a token substituted by the shell;
`xargs -I{}` fails on macOS because an identity token is longer than it allows):

```bash
curl -X POST -H "Authorization: Bearer $(gcloud auth print-identity-token)" \
  "https://us-central1-angelia-020726.cloudfunctions.net/<name>?dryRun=true"
curl -X POST -H "Authorization: Bearer $(gcloud auth print-identity-token)" \
  "https://us-central1-angelia-020726.cloudfunctions.net/<name>"
```

and what to check afterwards in the app. The release deploys the function; the owner (or a session with their go-ahead)
runs it after the release's backend deploy, dry run first, and pastes the output.

## 4. Clean up

- Tick the `RELEASE_TASKS.md` item with the date and the counts from the output.
- **Remove the function from `functions/src/index.ts` in the next PR**, with anything only it used. The release workflow
  deploys Functions with `--force`, so a function that's in production but not in the code is deleted on the next deploy;
  one left in the code is re-created even if someone deleted it by hand.
- Leave a one-line comment where it was, pointing at this doc and the date it ran (git history keeps the code).

## History

| Ran | Function | Result |
|---|---|---|
| 2026-12-11 | `backfillPublicChannelInvitePreviews` (#84) | 49 circles: 31 previews written, 18 Daily skipped. Deleted by hand the same day; code removed in #98 |
