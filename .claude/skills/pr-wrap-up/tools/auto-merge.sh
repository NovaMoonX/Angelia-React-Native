#!/usr/bin/env bash
# auto-merge.sh <pr> "<why>": merge an upkeep PR without asking the owner (pr-wrap-up step 5, "Upkeep PRs").
#
# Refuses, and merges nothing, unless ALL of these hold:
#   - The PR is open, targets main, has no conflicts and no failing checks.
#   - Every changed file is an upkeep file: release notes, the testing guides, the release task list, dated docs
#     under docs/YYYY/, and the process docs (agents, skills, design and code rules, CLAUDE.md), Markdown only.
#     Never code, scripts (this one included), workflows, rules, Functions, config, the website or store answers.
#   - Merging ships nothing: if a changed file would start the Mobile release workflow, there is no `ota` merge
#     since the last update or release, and no rules, indexes or Functions change since the last backend deploy
#     (read from the REMOTE tags: a plain fetch keeps a moved tag stale, which hid this once on 2026-12-14).
# Then it takes the PR out of draft, cancels the store builds that starts, merges with a merge commit and says
# on the PR why it was merged without asking. <why> names what the owner already approved, or the upkeep done.
set -uo pipefail
pr=${1:-}; why=${2:-}
[ -n "$pr" ] && [ -n "$why" ] || { echo "usage: auto-merge.sh <pr> \"<why it needs no go>\""; exit 2; }
repo=$(gh repo view --json nameWithOwner --jq .nameWithOwner) || exit 1
refuse() { echo "✗ #$pr not merged: $*"; exit 1; }

read -r state base branch < <(gh pr view "$pr" --json state,baseRefName,headRefName --jq '"\(.state) \(.baseRefName) \(.headRefName)"') || exit 1
[ "$state" = OPEN ] || refuse "it is $state"
[ "$base" = main ] || refuse "it targets $base, not main"

# 1. Upkeep files only
allowed='^(apps/mobile/BETA_UPDATE_NOTES\.txt|apps/mobile/(TESTING|NOTIFICATION_TESTING|RELEASE_TASKS)\.md|docs/20[0-9]{2}/.*\.md|apps/mobile/docs/.*\.md|\.claude/(agents|skills)/.*\.md|\.github/copilot-instructions\.md|\.cursor/rules/.*\.(md|mdc)|CLAUDE\.md)$'
files=$(gh pr diff "$pr" --name-only) || exit 1
[ -n "$files" ] || refuse "it changes no files"
others=$(grep -vE "$allowed" <<<"$files" || true)
[ -z "$others" ] || refuse "these aren't upkeep files, so it needs the owner's go:"$'\n'"$others"

# 2. No conflicts, no failing checks
st=UNKNOWN; for _ in $(seq 1 12); do st=$(gh pr view "$pr" --json mergeable --jq .mergeable); [ "$st" = UNKNOWN ] || break; sleep 5; done
[ "$st" = MERGEABLE ] || refuse "GitHub says it is $st"
bad=$(gh pr view "$pr" --json statusCheckRollup --jq '[.statusCheckRollup[] | select((.conclusion // .state) as $c | $c == "FAILURE" or $c == "ERROR" or $c == "TIMED_OUT" or $c == "CANCELLED" or $c == "ACTION_REQUIRED") | .name] | join(", ")')
[ -z "$bad" ] || refuse "checks failing: $bad"

# 3. Merging ships nothing
if grep -E '^apps/mobile/' <<<"$files" | grep -vE '\.md$|^apps/mobile/BETA_UPDATE_NOTES\.txt$' | grep -q . ||
   { grep -qx 'apps/mobile/BETA_UPDATE_NOTES.txt' <<<"$files" && ! git show origin/main:.github/workflows/mobile-release.yml | grep -qF "'!apps/mobile/BETA_UPDATE_NOTES.txt'"; }; then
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
if [ "$(gh pr view "$pr" --json isDraft --jq .isDraft)" = true ]; then
  gh pr ready "$pr" || exit 1
  sleep 20
  for id in $(gh run list --workflow mobile-pr-builds.yml --branch "$branch" --json databaseId,status --jq '.[] | select(.status != "completed") | .databaseId'); do
    gh run cancel "$id" >/dev/null && echo "cancelled store-build run $id"
  done
fi
gh pr merge "$pr" --merge || exit 1
gh pr comment "$pr" --body "Merged without asking: upkeep only ($why). Rule: pr-wrap-up step 5, \"Upkeep PRs\"." >/dev/null
gh pr view "$pr" --json state,mergeCommit --jq '"✓ #'"$pr"' \(.state) \(.mergeCommit.oid[0:7])"'
