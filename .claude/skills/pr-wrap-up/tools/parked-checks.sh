#!/usr/bin/env bash
# parked-checks: every open PR's "Not checked" items and pending device checks, so a cleared blocker gets its parked
# checks re-run the same day (pr-wrap-up step 8). Read-only. Run at each owner check-in and after any setup fix.
#
#   bash .claude/skills/pr-wrap-up/tools/parked-checks.sh
set -uo pipefail

found=0
while IFS=$'\t' read -r num title; do
  body="$(gh api "repos/{owner}/{repo}/pulls/$num" --jq .body)" || { echo "#$num: couldn't read the body (?)"; found=1; continue; }
  notchecked="$(awk '/<summary><b>Not checked/{on=1; next} on && /<\/details>/{exit} on' <<<"$body" | grep -E '^\s*-' || true)"
  pending="$(grep -iE '^\s*-.*\b(pending|not yet (checked|verified|tested)|untested)\b' <<<"$body" || true)"
  [[ -z "$notchecked$pending" ]] && continue
  found=1
  echo "#$num $title"
  [[ -n "$notchecked" ]] && sed 's/^/  /' <<<"$notchecked"
  [[ -n "$pending" ]] && sed 's/^/  (pending) /' <<<"$pending"
  echo
done < <(gh pr list --state open --limit 50 --json number,title --jq '.[] | "\(.number)\t\(.title)"')

(( found )) || echo "No parked checks in open PRs."
