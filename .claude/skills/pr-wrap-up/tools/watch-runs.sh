#!/usr/bin/env bash
# Waits for every GitHub Actions run on a commit (a PR head or a merge commit on main) to finish, then reports each
# one; a failed run prints its failed steps' log tail so the cause is visible without opening GitHub.
#   watch-runs.sh <sha|branch|PR number> [timeout minutes, default 240]
# Exit 0: every run succeeded (or was skipped/cancelled on purpose). 1: a run failed. 2: timed out or nothing ran.
# Run it in the background (run_in_background) right after opening, pushing to or merging a PR; see orchestrate
# "Merge and release monitoring".
set -uo pipefail
target="${1:?sha, branch or PR number}"; timeout_min="${2:-240}"
if [[ "$target" =~ ^[0-9]+$ ]]; then sha=$(gh pr view "$target" --json headRefOid --jq .headRefOid)
elif git rev-parse -q --verify "origin/$target" >/dev/null 2>&1; then git fetch -q origin "$target"; sha=$(git rev-parse "origin/$target")
else sha=$(git rev-parse -q --verify "$target^{commit}" 2>/dev/null || echo "$target"); fi  # gh run list --commit needs the full sha: a short one matched no runs (2026-12-16)
echo "Watching runs on ${sha:0:7} (up to $timeout_min min)"
deadline=$(( $(date +%s) + timeout_min * 60 )); seen_at=0
while :; do
  runs=$(gh run list --commit "$sha" --limit 50 --json databaseId,name,status,conclusion,event 2>/dev/null || echo '[]')
  total=$(jq 'length' <<<"$runs"); open=$(jq '[.[] | select(.status != "completed")] | length' <<<"$runs")
  if (( total > 0 )) && (( seen_at == 0 )); then seen_at=$(date +%s); fi
  # Done once every run has finished and nothing new has appeared for a minute (a run can start another).
  if (( total > 0 && open == 0 )) && (( $(date +%s) - seen_at > 60 )); then break; fi
  if (( $(date +%s) > deadline )); then echo "Timed out: $open of $total run(s) still going."; jq -r '.[] | "  \(.name): \(.status)"' <<<"$runs"; exit 2; fi
  if (( total == 0 )) && (( $(date +%s) - (deadline - timeout_min * 60) > 600 )); then echo "No runs started on ${sha:0:7} within 10 minutes."; exit 2; fi
  sleep 30
done
failed=0
while IFS=$'\t' read -r id name conclusion; do
  echo "$conclusion  $name  (https://github.com/$(gh repo view --json nameWithOwner --jq .nameWithOwner)/actions/runs/$id)"
  if [[ "$conclusion" == "failure" || "$conclusion" == "timed_out" ]]; then
    failed=1
    gh run view "$id" --log-failed 2>/dev/null | sed -E 's/^[^\t]*\t[^\t]*\t[0-9TZ:.-]+ //' | grep -vE '^\s*$|\[36;1m|##\[(group|endgroup)\]|^\s*(shell|env):' | sed -E 's/\x1b\[[0-9;]*m//g' | tail -30 | sed 's/^/    /'
  fi
done < <(jq -r '.[] | [.databaseId, .name, .conclusion] | @tsv' <<<"$runs")
# Warnings (e.g. a TestFlight hand-off that only warns) don't fail a run; list them so they aren't missed.
for id in $(jq -r '.[] | select(.conclusion == "success") | .databaseId' <<<"$runs"); do
  gh run view "$id" --log 2>/dev/null | grep -o '##\[warning\].*' | sort -u | sed 's/^/    warning: /' | head -5
done
exit $failed
