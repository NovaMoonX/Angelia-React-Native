#!/usr/bin/env bash
# mark-ready: the only way a PR gets the `ready-for-you` label. It checks the PR is reviewable by the owner
# first and refuses (exit 1, with reasons) when it isn't.
#
#   bash .claude/skills/pr-wrap-up/tools/mark-ready.sh <pr>            check, then label
#   bash .claude/skills/pr-wrap-up/tools/mark-ready.sh <pr> --check    check only
#
# The rule it enforces (owner, 2026-12-14: "if there is a visual component … or something that can be gauged
# visually, then it should get a screenshot. Until then, these things are not ready for me"):
#   - A PR that changes app or website code (apps/mobile/src, apps/web/src) has a `## Screenshots` section in its
#     BODY (not a comment) with a Before | After table and at least two images, and every image URL loads.
#   - The only way out is a line in that section starting `Not visual:` with the reason (e.g. a pure refactor or a
#     server-only change). The owner reads that reason, so it must be true.
#   - The images cover both platforms: at least one named or labelled ios/iphone and one android, unless the section
#     has a line starting `One platform:` with the reason (e.g. an iOS-only API). #103 sat for days with Android never
#     built, and the owner asked whether Android was "guaranteed" (2026-12-15).
# It also refuses when the PR has no `## Older versions` or `## When it fails` section (pr-wrap-up body shape).
set -uo pipefail

PR="${1:-}"; MODE="${2:-}"
[[ -n "$PR" ]] || { sed -n '2,13p' "$0"; exit 2; }
REPO="$(gh repo view --json nameWithOwner --jq .nameWithOwner)"

body="$(gh pr view "$PR" --json body --jq .body)"
files="$(gh pr view "$PR" --json files --jq '.files[].path')"
problems=()

if grep -qE '^(apps/mobile/src/|apps/web/src/)' <<<"$files"; then
  section="$(awk '/^## Screenshots/{on=1; next} on && /^## /{exit} on' <<<"$body")"
  if [[ -z "$section" ]]; then
    problems+=("it changes app or website code but its body has no '## Screenshots' section")
  elif grep -qE '^\s*Not visual:' <<<"$section"; then
    echo "• Screenshots: marked not visual ($(grep -m1 -E '^\s*Not visual:' <<<"$section" | sed 's/^ *//'))"
  else
    imgs="$(grep -oE '<img[^>]+src="[^"]+"' <<<"$section" | sed -E 's/.*src="([^"]+)".*/\1/')"
    count="$(grep -c . <<<"$imgs" || true)"
    grep -qi 'before' <<<"$section" && grep -qi 'after' <<<"$section" \
      || problems+=("the Screenshots section has no Before | After table")
    (( count >= 2 )) || problems+=("the Screenshots section has $count image(s); a change needs at least a before and an after")
    while read -r url; do
      [[ -z "$url" ]] && continue
      code="$(curl -s -o /dev/null -w '%{http_code}' -I "$url")"
      [[ "$code" == 200 ]] || problems+=("image doesn't load ($code): $url")
    done <<<"$imgs"
    (( count >= 2 )) && echo "• Screenshots: $count images in the body, all checked"
    tags="$(grep -oE '<img[^>]+>' <<<"$section")"
    if grep -qE '^\s*One platform:' <<<"$section"; then
      echo "• Platforms: one only ($(grep -m1 -E '^\s*One platform:' <<<"$section" | sed 's/^ *//'))"
    else
      grep -qiE 'ios|iphone' <<<"$tags" || problems+=("no iOS screenshot (name or alt with ios/iphone); add one or a 'One platform: <why>' line")
      grep -qi 'android' <<<"$tags" || problems+=("no Android screenshot (name or alt with android); add one or a 'One platform: <why>' line")
    fi
  fi
else
  echo "• Screenshots: not needed (no app or website code changed)"
fi

for heading in '## Older versions' '## When it fails'; do
  grep -qF "$heading" <<<"$body" || problems+=("its body has no '$heading' section")
done

if (( ${#problems[@]} )); then
  echo "✗ #$PR is not ready for the owner:"
  printf '  - %s\n' "${problems[@]}"
  exit 1
fi

echo "✓ #$PR passes the ready check"
[[ "$MODE" == "--check" ]] && exit 0
gh api -X POST "repos/$REPO/issues/$PR/labels" -f "labels[]=ready-for-you" --jq '"labels: " + ([.[].name]|join(","))'
