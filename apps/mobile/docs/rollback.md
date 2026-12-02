# Rolling Back a Release

What "rolling back" means for each thing a merge to `main` ships, how to do it for a given PR or version, and how to go forward again. The release pipeline itself is in [release-process.md](./release-process.md).

**There is no single undo button.** A release is five separate things, and each rolls back differently:

| Layer | What a merge to `main` changes | Can it be reverted? | Fastest stop |
|---|---|---|---|
| iOS binary | A new build in **TestFlight** (App Store production is promoted by hand) | No. You stop it spreading and ship a newer build | Expire the TestFlight build |
| Android binary | A new release on the **internal testing** track (production is promoted by hand) | No. Android never downgrades an installed app | Ship a higher `versionCode`; halt rollouts on non-internal tracks |
| Version gate | `appConfig/mobile` → `iosVersion` / `androidVersion` (new version only) | Yes | `npm run release:rollback-version` |
| Backend | Firestore rules, indexes, Storage rules and Functions changed since the `mobile-backend-deployed` tag | Yes, by deploying the old files | Deploy the previous files by hand |
| OTA (EAS Update) | Nothing: no workflow publishes updates | Yes, if someone published one by hand | `eas update:republish` / `eas update:roll-back-to-embedded` |
| Web (`apps/web`) | Nothing from a mobile release; its own workflow deploys it | Yes | Firebase Hosting → Rollback |

---

## 1. First minutes: stop the damage

1. **Find what shipped.** For a PR: `gh pr view <number> --json mergeCommit --jq .mergeCommit.oid`. Then:
   - Which version contains it: `git fetch --tags && git tag --contains <sha> 'mobile-v*'`. If there's none, it shipped as a build of the current version but didn't publish a new version gate.
   - The release run: `gh run list --workflow mobile-release.yml --commit <sha>`. Its summary links both EAS builds; EAS build messages read `Release <version> (<sha7>)`.
   - For a version: the tag `mobile-v<version>` points at the merge commit that published it.
2. **Stop more releases while you work** (every merge touching `apps/mobile` releases):
   `gh workflow disable mobile-release.yml` and `gh workflow disable mobile-pr-builds.yml`. Turn them back on with `gh workflow enable …` before merging the fix.
3. **Pick the layers that are broken**: the table above. A broken rule or Function is fixed in minutes by redeploying it (section 5). A broken binary can't be recalled: stop it spreading (sections 2 to 4), then ship a fixed build (section 8).

---

## 2. iOS

Every release goes to **TestFlight**, and the in-app update prompt sends iOS users to TestFlight ("Open TestFlight"), so TestFlight is where iOS users get builds.

**Stop a TestFlight build from being installed:** App Store Connect → Apps → Angelia → **TestFlight** → under Builds, **iOS** → click the build → **Test Information** tab → **Expire Build**. Account Holder, Admin or App Manager only. Testers can no longer install that build; they can install an earlier, unexpired build from the TestFlight app. Apple documents no way to un-expire a build, so treat it as permanent. Builds expire on their own after 90 days. Only expire a build that does real harm; for anything milder, lowering the version gate (section 4) and shipping the fix is enough.

**If the version was promoted to the App Store by hand,** you can't put the previous version back. Instead:
- **Pause the phased release** (if it's on): Apps → Angelia → the version marked Ready for Distribution → **Phased Release for Automatic Updates** → **Pause Phased Release** → Save. You get 30 days of pause in total. This only stops automatic updates; people can still update by hand.
- **Remove it from sale** only as a last resort (Pricing and Availability). It stops new downloads of every version.
- Ship the revert as a new version (section 8) and ask for an expedited review at https://developer.apple.com/contact/app-store/?topic=expedite.

## 3. Android

Every release goes to the **internal testing** track (`eas.json` → `submit.production.android.track`).

- **Internal testing can't be halted.** Google allows halting on every track except internal. To roll internal testers back, ship the revert as a new build. EAS gives it a higher `versionCode` automatically (`appVersionSource: remote` + `autoIncrement`), and Android only installs higher version codes. A version code can never be reused.
- **Closed, open or production track** (if you promoted the release by hand): Play Console → Angelia → the track (Testing → Closed testing / Open testing, or Production) → **Releases** tab → **Manage rollout** → **Halt rollout**. This works on staged and fully rolled-out releases. The previous release on that track is served to new and not-yet-updated users. It doesn't work on the first release of a track, and it can't remove the build from devices that already installed it. **Manage rollout → Resume rollout** resumes it.

## 4. The version gate (`appConfig/mobile`)

`npm run release:publish-version` writes `iosVersion` / `androidVersion` for every new version. The app shows a dismissible "update available" prompt to devices **strictly behind** that value (`src/hooks/useFeedModals.ts`) and remembers a dismissal per value. If the fields are empty, it falls back to a legacy `minVersions.ios` / `minVersions.android` map. See [ota-modals.md](./ota-modals.md).

When a release is broken, lower the gate to the last good version, so devices still behind it aren't prompted onto the broken build. Devices already on the broken version aren't affected: they are ahead of the gate.

```bash
cd apps/mobile
# A service account key with Firestore write access, or your own: gcloud auth application-default login
export GOOGLE_APPLICATION_CREDENTIALS=/path/to/service-account.json
npm run release:rollback-version -- --from 1.0.11 --to 1.0.10 --dry-run   # shows the change
npm run release:rollback-version -- --from 1.0.11 --to 1.0.10              # makes it
# one platform only: add --platforms ios (or android)
```

The script refuses to guess. Both versions must be given as `x.y.z`. `--from` must match what the doc holds now, so a stale command can't undo a newer release. `--to` must be lower. The write fails if the doc changes between the read and the write. It touches only `iosVersion` / `androidVersion`. By hand: [Firestore console → appConfig/mobile](https://console.firebase.google.com/project/angelia-020726/firestore/databases/-default-/data/~2FappConfig~2Fmobile).

Leave the `mobile-v<broken version>` tag in place. It records what shipped, and it stops the workflow from publishing the gate for that version again.

## 5. Backend (rules, indexes, Functions)

`mobile-release.yml` deploys `apps/mobile/firestore.rules`, `firestore.indexes.json`, `storage.rules` and `functions/`, only those that changed since the moving `mobile-backend-deployed` tag. Then it moves the tag to the merge commit. The deploy runs **before** the build, so a backend change is live within minutes of the merge, even if the build fails later.

**Fast path (minutes): deploy the last good files by hand.**

```bash
git fetch --tags
good=mobile-v1.0.10                     # or the commit before the bad PR: <merge-sha>^1
git diff --name-only "$good" origin/main -- apps/mobile/firestore.rules apps/mobile/firestore.indexes.json apps/mobile/storage.rules apps/mobile/functions
git worktree add /tmp/angelia-rollback "$good"
cd /tmp/angelia-rollback/apps/mobile
npm --prefix functions ci && npm --prefix functions run build      # only if functions/ changed
npx firebase-tools@15 deploy --project angelia-020726 --only firestore:rules,storage   # list only what changed: firestore:rules, firestore:indexes, storage, functions
cd - && git worktree remove /tmp/angelia-rollback
```

- Deploy only the targets the diff lists. Use `--only`, never a bare `firebase deploy`: `firebase.json` also has a `hosting` section.
- **Functions:** if the bad PR added a Function, the CLI offers to delete it because the old code doesn't have it. Answer for that case. A Function that was renamed or deleted comes back.
- **Indexes:** the CLI offers to delete indexes that aren't in the old file. Say no unless you know they're unused.
- Data written while the bad rules or Functions were live stays as it is. Check whether it needs cleaning up.
- If the broken PR also shipped a binary that depends on the new backend, rolling the backend back can break that binary. Roll back both, or forward-fix.

**How this interacts with `mobile-backend-deployed`:** after a manual rollback, the tag still points at the bad commit, so it now claims more than production has. That's fine as long as the next release changes those files again. The revert PR (section 8) does: those files differ from the tag, so the release redeploys them, now with the reverted content, and moves the tag. If you roll back by hand and never merge a revert, later releases won't redeploy those files, and production drifts from `main`. To force a full redeploy on the next release, delete the tag: `git push origin :refs/tags/mobile-backend-deployed`.

**Slow path:** merging the revert PR deploys the reverted backend files at the start of the release run, before the build.

## 6. OTA updates (EAS Update)

The app has `expo-updates` (`app.config.js` → `updates.url`, `runtimeVersion: { policy: 'appVersion' }`). Production builds use the `production` channel (`eas.json`). **No workflow publishes updates, so a normal release has nothing OTA to roll back.** The newest update on the `production` branch targets runtime 1.0.7 (`eas update:list --branch production`), and builds from 1.0.8 onward ignore it.

If someone published an update by hand and it broke things:

```bash
cd apps/mobile
eas update:list --branch production                     # find the last good update group
eas update:republish --group <good-group-id> --message "Roll back to <good>"    # serve it again as the newest update
# or send devices back to the JavaScript inside their binary:
eas update:roll-back-to-embedded --channel production --runtime-version <x.y.z> --message "Roll back to embedded"
# or let the CLI walk you through either: eas update:rollback
# stop the channel serving updates at all: eas channel:pause production (eas channel:resume production to undo)
```

Devices pick up the change the next time they check for updates (normally on launch). Going forward: `eas update --channel production --environment production --message "<fix>"`.

## 7. Web

This repo has a web app, but a mobile release never deploys it:

- **`apps/web`** is a Vite site (home, about, privacy policy, data deletion, invite/connect redirect pages). `.github/workflows/firebase-hosting-merge.yml` deploys it to the Firebase Hosting **live** channel of site `angelia-020726` (angelia.moondreams.dev, angelia-020726.web.app) on merges that touch `apps/web/**`. `firebase-hosting-pull-request.yml` gives PRs preview channels.
- The Expo app's own web target (`app.config.js` → `web`, `npm run web`) is for development only. No production web build of the mobile app exists.

**Rolling back the site:** Firebase console → Hosting → the `angelia-020726` site's Dashboard → release history (**View full history**) → the ⋮ menu on the last good release → **Rollback**. It takes effect at once. From the CLI: `firebase hosting:clone angelia-020726@<VERSION_ID> angelia-020726:live` (the version ID is in that same history). Going forward: a revert PR touching `apps/web` redeploys the site.

If a production web build of the Expo app is ever added to Hosting, it rolls back the same way. It would also share the backend, so check section 5 too.

> ⚠️ The older standalone web repo (`~/dev/angelia`) also targets `angelia-020726` and has its own `firestore.rules` and `storage.rules`. Its `npm run fbdeploy` runs a bare `firebase deploy`, which would overwrite this repo's Firestore and Storage rules and the live site. Don't deploy from it.

---

## 8. Going forward: revert, release, re-land

1. **Revert on a branch:**
   ```bash
   git switch main && git pull
   git switch -c revert/pr-<number>
   git revert -m 1 <merge-sha>      # a merge commit; for a squash-merged PR: git revert <sha>
   ```
2. **Make it a new version.** Bump `app.config.js` `version` and `APP_VERSION` together, and do the rest of the release prep ([release-process.md §1](./release-process.md#1-pre-release-prep)). A new version gives the stores a distinguishable build. Its version gate also prompts everyone on the broken version to update to the fixed one. Re-releasing the same version number would ship builds but never move the gate.
3. **Re-enable the workflows** if you disabled them, then **merge**. `mobile-release.yml` deploys the reverted backend files, builds, submits to TestFlight and Play internal, publishes the gate for the new version and tags it. No manual gate step is needed: the new version is higher than everything before it.
4. **Restore distribution deliberately.** Leave halted Play rollouts halted. The new release replaces them. Promote the new build to the App Store or Play production by hand, as usual.
5. **Re-land the original change:** `git switch -c reland/pr-<number> && git revert <revert-sha>`, fix the bug on top, and open a PR. It ships as yet another version, with the normal PR builds for testing first.
