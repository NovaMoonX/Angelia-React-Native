#!/usr/bin/env bash
# auto-merge.sh <pr> "<why>": merge an upkeep PR without asking the owner (pr-wrap-up step 5, "Upkeep PRs").
# auto-merge.sh --decided <pr> "<the owner's words, and where>": merge a PR that only carries out what the owner
#   already decided (pr-wrap-up step 5, "Owner-decided PRs"). It may ship an over-the-air update; see below.
# --dry-run runs every check and stops before changing anything.
#
# Upkeep mode refuses, and merges nothing, unless ALL of these hold:
#   - The PR is open, targets main, has no conflicts, no failing checks and none still running.
#   - Every changed file is an upkeep file: release notes, the testing guides, the release task list, dated docs
#     under docs/YYYY/, and the process docs (agents, skills, design and code rules, CLAUDE.md), Markdown only.
#     Also the store listing notes and store answers (APP_STORE_LISTING.txt, docs/store/*.md): repo records the owner
#     copies into the consoles, so merging them changes no store (owner, 2026-12-16, on #133: "133 shouldn't have
#     waited on me"). Never code, scripts (this one included), workflows, rules, Functions, config or the website.
#   - Merging ships nothing: if a changed file would start the Mobile release workflow, there is no `ota` merge
#     since the last update or release, and no rules, indexes or Functions change since the last backend deploy
#     (read from the REMOTE tags: a plain fetch keeps a moved tag stale, which hid this once on 2026-12-14).
# --decided mode skips the upkeep file list and the "ships nothing" check, and instead refuses unless ALL hold:
#   - The PR is open, targets main, has no conflicts and no failing checks, and passes mark-ready.sh --check
#     (screenshots in the body for anything visible) with the `ready-for-you` label already on it.
#   - It ships over the air at most: no version bump or native change (a store build), no rules, indexes,
#     Storage rules or Functions (a backend deploy, its own or one pending since the last deploy), no .claude/
#     (agent authority and gates), no website. App code it changes needs the `ota` label, so it isn't left pooled.
# Then it takes the PR out of draft, cancels the store builds that starts, merges with a merge commit and says
# on the PR why it was merged without asking. <why> names what the owner already approved, or the upkeep done.
set -uo pipefail
mode=upkeep; dry=0
while [ "${1:-}" = --decided ] || [ "${1:-}" = --dry-run ]; do [ "$1" = --decided ] && mode=decided || dry=1; shift; done
pr=${1:-}; why=${2:-}
[ -n "$pr" ] && [ -n "$why" ] || { echo "usage: auto-merge.sh [--decided] [--dry-run] <pr> \"<why it needs no go>\""; exit 2; }
repo=$(gh repo view --json nameWithOwner --jq .nameWithOwner) || exit 1
refuse() { echo "✗ #$pr not merged: $*"; exit 1; }

read -r state base branch < <(gh pr view "$pr" --json state,baseRefName,headRefName --jq '"\(.state) \(.baseRefName) \(.headRefName)"') || exit 1
[ "$state" = OPEN ] || refuse "it is $state"
[ "$base" = main ] || refuse "it targets $base, not main"

files=$(gh pr diff "$pr" --name-only) || exit 1
[ -n "$files" ] || refuse "it changes no files"

if [ "$mode" = upkeep ]; then
  # 1. Upkeep files only
  allowed='^(APP_STORE_LISTING\.txt|docs/store/.*\.md|apps/mobile/BETA_UPDATE_NOTES\.txt|apps/mobile/(TESTING|NOTIFICATION_TESTING|RELEASE_TASKS)\.md|docs/20[0-9]{2}/.*\.md|apps/mobile/docs/.*\.md|\.claude/(agents|skills)/.*\.md|\.github/copilot-instructions\.md|\.cursor/rules/.*\.(md|mdc)|CLAUDE\.md)$'
  others=$(grep -vE "$allowed" <<<"$files" || true)
  [ -z "$others" ] || refuse "these aren't upkeep files, so it needs the owner's go:"$'\n'"$others"
else
  # 1. Owner-decided: ships over the air at most
  never='^(apps/mobile/(app\.config\.js|app\.json|eas\.json|package(-lock)?\.json|ios/|android/|plugins/|firestore\.rules|firestore\.indexes\.json|storage\.rules|functions/)|\.claude/|apps/web/)'
  hit=$(grep -E "$never" <<<"$files" || true)
  [ -z "$hit" ] || refuse "these need the owner's go even for a decided change (store build, backend, agent authority or website):"$'\n'"$hit"
  gh pr view "$pr" --json labels --jq '.labels[].name' | grep -qx ready-for-you || refuse "it has no ready-for-you label: run mark-ready.sh first"
  bash "$(dirname "$0")/mark-ready.sh" "$pr" --check >/dev/null || refuse "mark-ready.sh --check fails on it now"
  if grep -E '^apps/mobile/' <<<"$files" | grep -vE '\.md$|^apps/mobile/BETA_UPDATE_NOTES\.txt$' | grep -q .; then
    gh pr view "$pr" --json labels --jq '.labels[].name' | grep -qx ota || refuse "it changes the app but has no ota label, so it would pool instead of shipping: label it, or ask"
  fi
  git fetch -q origin main '+refs/tags/*:refs/tags/*' || refuse "couldn't fetch main and the release tags"
  version=$(git show origin/main:apps/mobile/app.config.js | grep -oE "version: '[0-9]+\.[0-9]+\.[0-9]+'" | head -1 | grep -oE '[0-9.]+[0-9]')
  [ -n "$version" ] || refuse "couldn't read the app version"
  git rev-parse -q --verify "refs/tags/mobile-v$version" >/dev/null || refuse "$version isn't released yet (no mobile-v$version tag), so this merge would build for the stores"
  backend=$(git diff --name-only refs/tags/mobile-backend-deployed origin/main -- apps/mobile/firestore.rules apps/mobile/firestore.indexes.json apps/mobile/storage.rules apps/mobile/functions)
  [ -z "$backend" ] || refuse "backend changes since the last deploy would deploy with it:"$'\n'"$backend"
fi

# 2. No conflicts, no failing checks
st=UNKNOWN; for _ in $(seq 1 12); do st=$(gh pr view "$pr" --json mergeable --jq .mergeable); [ "$st" = UNKNOWN ] || break; sleep 5; done
[ "$st" = MERGEABLE ] || refuse "GitHub says it is $st"
bad=$(gh pr view "$pr" --json statusCheckRollup --jq '[.statusCheckRollup[] | select((.conclusion // .state) as $c | $c == "FAILURE" or $c == "ERROR" or $c == "TIMED_OUT" or $c == "CANCELLED" or $c == "ACTION_REQUIRED") | .name] | join(", ")')
[ -z "$bad" ] || refuse "checks failing: $bad"
# A check still running has an empty conclusion, which the line above reads as "not failing": #138's preview
# check was still pending when a dry run said it would merge (2026-12-16). Refuse until every check has finished.
running=$(gh pr view "$pr" --json statusCheckRollup --jq '[.statusCheckRollup[] | select((.status // "COMPLETED") != "COMPLETED" or ((.state // "") | IN("PENDING", "EXPECTED"))) | .name] | join(", ")')
[ -z "$running" ] || refuse "checks still running: $running (wait for them: watch-runs.sh $pr)"

# 3. Merging ships nothing (upkeep only)
if [ "$mode" = upkeep ] && { grep -E '^apps/mobile/' <<<"$files" | grep -vE '\.md$|^apps/mobile/BETA_UPDATE_NOTES\.txt$' | grep -q . ||
   { grep -qx 'apps/mobile/BETA_UPDATE_NOTES.txt' <<<"$files" && ! git show origin/main:.github/workflows/mobile-release.yml | grep -qF "'!apps/mobile/BETA_UPDATE_NOTES.txt'"; }; }; then
  git fetch -q origin main '+refs/tags/*:refs/tags/*' || refuse "couldn't fetch main and the release tags"
  version=$(git show origin/main:apps/mobile/app.config.js | grep -oE "version: '[0-9]+\.[0-9]+\.[0-9]+'" | head -1 | grep -oE '[0-9.]+[0-9]')
  [ -n "$version" ] || refuse "couldn't read the app version"
  last=$(git tag -l "mobile-v$version-ota.*" | sort -t. -k4 -n | tail -1); [ -n "$last" ] || last="mobile-v$version"
  git rev-parse -q --verify "refs/tags/$last" >/dev/null || refuse "no tag $last, so a merge could release $version"
  for n in $(git log --merges --first-parent --format=%s "$last..origin/main" | grep -oE 'pull request #[0-9]+' | grep -oE '[0-9]+'); do
    gh api "repos/$repo/issues/$n/labels" --jq '.[].name' | grep -qx ota && refuse "#$n (ota) merged since $last: this merge would publish an over-the-air update"
  done
  backend=$(git diff --name-only refs/tags/mobile-backend-deployed origin/main -- apps/mobile/firestore.rules apps/mobile/firestore.indexes.json apps/mobile/storage.rules apps/mobile/functions)
  [ -z "$backend" ] || refuse "backend changes since the last deploy would deploy with it:"$'\n'"$backend"
fi

# 4. Merge
[ "$dry" = 1 ] && { echo "✓ #$pr would merge ($mode); --dry-run, so nothing changed"; exit 0; }
if [ "$(gh pr view "$pr" --json isDraft --jq .isDraft)" = true ]; then
  gh pr ready "$pr" || exit 1
  sleep 20
  for id in $(gh run list --workflow mobile-pr-builds.yml --branch "$branch" --json databaseId,status --jq '.[] | select(.status != "completed") | .databaseId'); do
    gh run cancel "$id" >/dev/null && echo "cancelled store-build run $id"
  done
fi
gh pr merge "$pr" --merge || exit 1
if [ "$mode" = upkeep ]; then
  gh pr comment "$pr" --body "Merged without asking: upkeep only ($why). Rule: pr-wrap-up step 5, \"Upkeep PRs\"." >/dev/null
else
  gh pr comment "$pr" --body "Merged without asking: it does only what the owner decided ($why). Rule: pr-wrap-up step 5, \"Owner-decided PRs\"." >/dev/null
fi
gh pr view "$pr" --json state,mergeCommit --jq '"✓ #'"$pr"' \(.state) \(.mergeCommit.oid[0:7])"'
