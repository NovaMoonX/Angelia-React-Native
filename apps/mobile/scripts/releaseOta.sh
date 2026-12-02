#!/usr/bin/env bash
# Over-the-air (EAS Update) updates for the production channel. See docs/release-process.md ("Over-the-air updates").
#   npm run release:ota -- --message "Fix the feed crash"   publish to every production build with the same native code (asks first)
#   npm run release:ota -- --dry-run                         the same checks and the plan; publishes nothing
#   npm run release:ota -- --check                           read-only: is the native code the same as a production build's?
#                                                            (the release workflow uses this to choose a build or an update)
# Options: --message/-m <text>  --dry-run  --yes/-y (skip the question)  --rollout <1-100> (percent of devices)
# Exit codes of --check: 0 same native code (an update reaches the builds), 10 native code changed (needs a build), 2 couldn't tell.
set -Eeuo pipefail
cd "$(dirname "$0")/.."
MOBILE="$(pwd)"
ROOT="$(cd ../.. && pwd)"

PLATFORMS=(ios android)
CHANNEL=production
ENVIRONMENT=production
BUILDS_URL="https://expo.dev/accounts/novamoon/projects/angelia/builds"

MESSAGE=""; DRY_RUN=0; YES=0; CHECK=0; ROLLOUT=""
while (( $# )); do
  case "$1" in
    --message|-m) MESSAGE="${2:?--message needs a text}"; shift ;;
    --rollout) ROLLOUT="${2:?--rollout needs a number from 1 to 100}"; shift ;;
    --dry-run) DRY_RUN=1 ;;
    --yes|-y) YES=1 ;;
    --check) CHECK=1 ;;
    -h|--help) sed -n '2,8p' "$0" | sed 's/^# *//'; exit 0 ;;
    *) echo "✗ Unknown option $1. Use --message, --dry-run, --yes, --rollout or --check (--help lists them)." >&2; exit 2 ;;
  esac
  shift
done
if [[ -n "$ROLLOUT" ]] && ! [[ "$ROLLOUT" =~ ^[0-9]+$ && "$ROLLOUT" -ge 1 && "$ROLLOUT" -le 100 ]]; then
  echo "✗ --rollout must be a whole number from 1 to 100." >&2; exit 2
fi

die() { echo "✗ $1" >&2; [[ -n "${2:-}" ]] && echo "  → $2" >&2; exit "${3:-1}"; }

# eas-cli prints update banners; with --json its JSON goes to stdout and the rest to stderr.
if command -v eas >/dev/null 2>&1; then EAS=(eas); else EAS=(npx --yes eas-cli@latest); fi
eas_cli() { "${EAS[@]}" "$@"; }

# Reads JSON from stdin (skipping anything before the first { or [) and runs a JavaScript expression on it as `j`.
json() { node -e 'const s=require("fs").readFileSync(0,"utf8");const i=s.search(/[\[{]/);const j=JSON.parse(s.slice(i));const r=(function(j){return '"$1"'})(j);if(r!==undefined)console.log(r)'; }

fingerprint_of() { # platform → hash
  eas_cli fingerprint:generate --platform "$1" --environment "$ENVIRONMENT" --json --non-interactive 2>/dev/null | json 'j.hash'
}
# Finished production builds, newest first, as "buildNumber|appVersion|fingerprint|date|id" lines.
builds_for() { # platform [fingerprint]
  local args=(--platform "$1" --build-profile production --status finished --limit 1 --json --non-interactive)
  [[ -n "${2:-}" ]] && args+=(--fingerprint-hash "$2")
  eas_cli build:list "${args[@]}" 2>/dev/null \
    | json 'j.map((b)=>[b.appBuildVersion,b.appVersion,(b.fingerprint&&b.fingerprint.hash)||"",String(b.completedAt||b.createdAt).slice(0,10),b.id].join("|")).join("\n")'
}

# Prints one line per platform: the build whose fingerprint matches, or what the latest build has instead.
# Returns 0 when every platform has a matching build, 10 when one doesn't, 2 when it can't tell.
NATIVE_CHANGED=0
check_native() {
  local platform hash match latest
  for platform in "${PLATFORMS[@]}"; do
    hash="$(fingerprint_of "$platform" || true)"
    [[ -n "$hash" ]] || { echo "✗ Couldn't compute the $platform fingerprint (eas fingerprint:generate failed). Run it by hand: cd apps/mobile && eas fingerprint:generate --platform $platform --environment production" >&2; return 2; }
    match="$(builds_for "$platform" "$hash" || true)"
    if [[ -n "$match" ]]; then
      IFS='|' read -r number version _ date id <<<"$match"
      echo "✓ $platform  ${hash:0:7}  matches production build $number (v$version, $date): an update reaches it  $BUILDS_URL/$id"
    else
      NATIVE_CHANGED=1
      latest="$(builds_for "$platform" || true)"
      if [[ -n "$latest" ]]; then
        IFS='|' read -r number version fp date _ <<<"$latest"
        echo "• $platform  ${hash:0:7}  no production build has this fingerprint (the latest is build $number, v$version, ${fp:0:7}, $date)"
      else
        echo "• $platform  ${hash:0:7}  no finished production build yet"
      fi
    fi
  done
  (( NATIVE_CHANGED == 0 )) || return 10
}

if (( CHECK )); then
  rc=0; check_native || rc=$?
  case $rc in
    0) echo "Native code and app version are the same as a production build's on every platform: a merge ships as an update." ;;
    10) echo "Native code or the app version changed since the production builds: a merge needs a new build, and an update would reach no one." ;;
  esac
  exit "$rc"
fi

# ---------------------------------------------------------------- publishing

command -v git >/dev/null 2>&1 || die "git isn't installed."
command -v node >/dev/null 2>&1 || die "node isn't installed."
[[ -x "$ROOT/node_modules/.bin/expo" ]] || die "The repo's packages aren't installed." "npm ci (in the repo root)"

echo "── Checks"
branch="$(git -C "$ROOT" rev-parse --abbrev-ref HEAD)"
sha="$(git -C "$ROOT" rev-parse HEAD)"
sha7="${sha:0:7}"
if [[ -n "$(git -C "$ROOT" status --porcelain)" ]]; then
  die "The working tree has uncommitted changes, so what you'd publish isn't what's on GitHub." "commit or stash them: git status"
fi
git -C "$ROOT" fetch origin main --quiet || die "Couldn't fetch origin/main (offline, or git can't authenticate)."
main_sha="$(git -C "$ROOT" rev-parse origin/main)"
if [[ "$sha" != "$main_sha" ]]; then
  die "HEAD ($sha7 on $branch) isn't the tip of origin/main (${main_sha:0:7}). An update should be exactly what's merged." "git switch main && git pull, then run this again"
fi
echo "✓ clean, and HEAD $sha7 is origin/main"

config_version="$(grep -oE "version: '[0-9]+\.[0-9]+\.[0-9]+'" app.config.js | head -1 | grep -oE "[0-9]+\.[0-9]+\.[0-9]+" || true)"
constant_version="$(grep -oE "APP_VERSION = '[0-9]+\.[0-9]+\.[0-9]+'" src/models/constants.ts | grep -oE "[0-9]+\.[0-9]+\.[0-9]+" || true)"
[[ -n "$config_version" && "$config_version" == "$constant_version" ]] \
  || die "app.config.js version ($config_version) and APP_VERSION in src/models/constants.ts ($constant_version) differ." "make them match"
echo "✓ app.config.js and APP_VERSION agree on $config_version"

signed_in="$(eas_cli whoami 2>/dev/null | grep -vE '^\s*$|eas-cli|upgrade|npm install|outdated|★' | head -n1 || true)"
[[ -n "$signed_in" && "$signed_in" != *"Not logged in"* ]] || die "eas isn't signed in." "eas login (or set EXPO_TOKEN)"
echo "✓ eas: signed in as $signed_in"

paused="$(eas_cli channel:list --json --non-interactive 2>/dev/null | json 'j.currentPage.filter((c)=>c.name==="'"$CHANNEL"'").map((c)=>c.isPaused).join()' || true)"
[[ "$paused" != "true" ]] || die "The $CHANNEL channel is paused, so devices wouldn't be served the update." "eas channel:resume $CHANNEL"
[[ -n "$paused" ]] || die "No $CHANNEL channel found on EAS." "npm run release:check lists the channels"

rc=0; check_native || rc=$?
if (( rc == 2 )); then exit 2; fi
if (( rc == 10 )); then
  die "No production build has this native code and app version, so an update would reach no one." \
    "A merge to main builds it (mobile-release.yml). Not sure it changed? Update eas-cli and run npm ci, then: eas fingerprint:compare --build-id <latest build id> --environment production" 10
fi

[[ -n "$MESSAGE" ]] || MESSAGE="$(git -C "$ROOT" log -1 --format=%s)"
MESSAGE="$MESSAGE ($sha7)"
cmd=("${EAS[@]}" update --channel "$CHANNEL" --environment "$ENVIRONMENT" --message "$MESSAGE" --non-interactive)
[[ -n "$ROLLOUT" ]] && cmd+=(--rollout-percentage "$ROLLOUT")

echo
echo "── Plan"
echo "  Publish   $sha7 ($branch), app version $config_version"
echo "  To        the $CHANNEL channel, for iOS and Android${ROLLOUT:+, to $ROLLOUT% of devices}"
echo "  Message   $MESSAGE"
echo "  Reaches   only the production builds listed above; devices download it on a launch and run it from the next launch"
printf "  Command  "; printf " %q" "${cmd[@]}"; echo
if (( DRY_RUN )); then
  echo
  echo "Dry run: nothing was published."
  exit 0
fi
if (( ! YES )); then
  [[ -t 0 ]] || die "Not a terminal: pass --yes to publish without being asked."
  printf 'Publish this update to every device on the %s channel? [y/N] ' "$CHANNEL"
  read -r answer || true
  [[ "$answer" =~ ^[Yy] ]] || { echo "Cancelled."; exit 1; }
fi
"${cmd[@]}"
echo
echo "Published. Check it: eas update:list --branch $CHANNEL --limit 1"
echo "Undo it: see docs/rollback.md → OTA updates (eas update:republish / eas update:roll-back-to-embedded)."
