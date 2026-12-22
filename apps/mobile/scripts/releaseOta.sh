#!/usr/bin/env bash
# Over-the-air (EAS Update) updates for the production channel. See docs/release-process.md ("Over-the-air updates").
#   npm run release:ota -- --message "Fix the feed crash"   publish to every production build with the same native code (asks first)
#   npm run release:ota -- --dry-run                         the same checks and the plan; publishes nothing
#   npm run release:ota -- --check                           read-only: is the native code the same as a production build's?
#                                                            (the release workflow uses this to decide whether an `ota` PR can ship)
#                                                            A store build made on GitHub's machines isn't listed on EAS, so its
#                                                            release tag records the fingerprint ("fingerprint-<platform>: <hash>"
#                                                            in the mobile-v<version> tag's message); either record counts.
#   npm run release:ota -- --next                            read-only: prints the number the next update of this version would get
# An update is numbered within its version (1.0.10+1, +2, +3...): the JavaScript bundle is built with
# EXPO_PUBLIC_OTA_LABEL=<number> so Account shows it, and the commit is tagged mobile-v<version>-ota.<number>.
# The tag is created and pushed BEFORE the publish (the tags are the record of which numbers are taken) and deleted
# again, locally and on origin, if the publish fails.
# Options: --message/-m <text>  --dry-run  --yes/-y (skip the question)  --rollout <1-100> (percent of devices)
# Exit codes of --check: 0 same native code (an update reaches the builds), 10 native code changed (needs a version bump and a store build), 2 couldn't tell
# (including a failed `eas fingerprint:generate` or `eas build:list`: a failed lookup is never reported as "native code changed").
set -Eeuo pipefail
cd "$(dirname "$0")/.."
MOBILE="$(pwd)"
ROOT="$(cd ../.. && pwd)"

PLATFORMS=(ios android)
CHANNEL=production
ENVIRONMENT=production
BUILDS_URL="https://expo.dev/accounts/novamoon/projects/angelia/builds"

MESSAGE=""; DRY_RUN=0; YES=0; CHECK=0; NEXT=0; ROLLOUT=""
while (( $# )); do
  case "$1" in
    --message|-m) MESSAGE="${2:?--message needs a text}"; shift ;;
    --rollout) ROLLOUT="${2:?--rollout needs a number from 1 to 100}"; shift ;;
    --dry-run) DRY_RUN=1 ;;
    --yes|-y) YES=1 ;;
    --check) CHECK=1 ;;
    --next) NEXT=1 ;;
    -h|--help) sed -n '2,14p' "$0" | sed 's/^# *//'; exit 0 ;;
    *) echo "✗ Unknown option $1. Use --message, --dry-run, --yes, --rollout, --check or --next (--help lists them)." >&2; exit 2 ;;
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
# Prints nothing and succeeds when there are none; fails when `eas build:list` itself failed (not the same thing).
builds_for() { # platform [fingerprint]
  local args=(--platform "$1" --build-profile production --status finished --limit 1 --json --non-interactive)
  [[ -n "${2:-}" ]] && args+=(--fingerprint-hash "$2")
  { eas_cli build:list "${args[@]}" \
    | json 'j.map((b)=>[b.appBuildVersion,b.appVersion,(b.fingerprint&&b.fingerprint.hash)||"",String(b.completedAt||b.createdAt).slice(0,10),b.id].join("|")).join("\n")'; } 2>/dev/null
}

# The release tag of a store build made on GitHub's machines, as "tag|date", when its message records this fingerprint.
# Prints nothing when no release tag does.
tagged_build() { # platform fingerprint
  local tag date
  while IFS='|' read -r tag date; do
    [[ "$tag" =~ ^mobile-v[0-9]+\.[0-9]+\.[0-9]+$ ]] || continue
    if grep -qx "fingerprint-$1: $2" <<<"$(git -C "$ROOT" tag -l --format='%(contents)' "$tag")"; then echo "$tag|$date"; return 0; fi
  done < <(git -C "$ROOT" for-each-ref 'refs/tags/mobile-v*' --sort=-creatordate --format='%(refname:short)|%(creatordate:short)')
  return 0
}

# Prints one line per platform: the build whose fingerprint matches, or what the latest build has instead.
# Returns 0 when every platform has a matching build, 10 when one doesn't, 2 when it can't tell (a failed eas call).
NATIVE_CHANGED=0
check_native() {
  local platform hash match tagged latest number version fp date id tag
  git -C "$ROOT" fetch --tags --force --quiet 2>/dev/null || echo "⚠ Couldn't fetch tags, so a store build made on GitHub's machines may be missed." >&2
  for platform in "${PLATFORMS[@]}"; do
    hash="$(fingerprint_of "$platform" || true)"
    [[ -n "$hash" ]] || { echo "✗ Couldn't compute the $platform fingerprint (eas fingerprint:generate failed). Run it by hand: cd apps/mobile && eas fingerprint:generate --platform $platform --environment production" >&2; return 2; }
    listed=1
    match="$(builds_for "$platform" "$hash")" || { match=""; listed=0; }
    tagged=""
    [[ -n "$match" ]] || tagged="$(tagged_build "$platform" "$hash")"
    # A release tag that records this fingerprint is enough on its own; otherwise a failed lookup can't tell.
    if (( ! listed )) && [[ -z "$tagged" ]]; then
      echo "✗ Couldn't list the $platform production builds (eas build:list failed), and no release tag records ${hash:0:7}, so the native code can't be compared. This is not a native-code change. Run it by hand: cd apps/mobile && eas build:list --platform $platform --build-profile production --status finished --limit 1" >&2
      return 2
    fi
    if [[ -n "$match" ]]; then
      IFS='|' read -r number version _ date id <<<"$match"
      echo "✓ $platform  ${hash:0:7}  matches production build $number (v$version, $date): an update reaches it  $BUILDS_URL/$id"
    elif [[ -n "$tagged" ]]; then
      IFS='|' read -r tag date <<<"$tagged"
      echo "✓ $platform  ${hash:0:7}  matches the store build released as $tag ($date, built on GitHub's machines): an update reaches it"
    else
      NATIVE_CHANGED=1
      latest="$(builds_for "$platform")" || latest="?"
      if [[ "$latest" == "?" ]]; then
        echo "• $platform  ${hash:0:7}  no production build has this fingerprint (couldn't read the latest build for comparison)"
      elif [[ -n "$latest" ]]; then
        IFS='|' read -r number version fp date _ <<<"$latest"
        echo "• $platform  ${hash:0:7}  no production build has this fingerprint (the latest is build $number, v$version, ${fp:0:7}, $date)"
      else
        echo "• $platform  ${hash:0:7}  no finished production build yet"
      fi
    fi
  done
  (( NATIVE_CHANGED == 0 )) || return 10
}

app_version() { grep -oE "version: '[0-9]+\.[0-9]+\.[0-9]+'" app.config.js | head -1 | grep -oE "[0-9]+\.[0-9]+\.[0-9]+" || true; }
# The next update number of a version: one more than the highest mobile-v<version>-ota.<N> tag (the tags are the record).
next_ota_number() { # version
  local highest
  highest="$(git -C "$ROOT" tag --list "mobile-v$1-ota.*" | sed -E 's/.*-ota\.//' | grep -E '^[0-9]+$' | sort -n | tail -n1 || true)"
  echo $(( ${highest:-0} + 1 ))
}

if (( NEXT )); then
  git -C "$ROOT" fetch --tags --force --quiet 2>/dev/null || echo "::warning::Couldn't fetch tags, so the number may be out of date." >&2
  version="$(app_version)"
  [[ -n "$version" ]] || die "Couldn't read the version from app.config.js." "" 2
  next="$(next_ota_number "$version")"
  [[ "$next" =~ ^[0-9]+$ ]] || die "Couldn't work out the next update number for $version." "" 2
  echo "$next"
  exit 0
fi

if (( CHECK )); then
  rc=0; check_native || rc=$?
  case $rc in
    0) echo "Native code and app version are the same as a production build's on every platform: an update reaches it." ;;
    10) echo "Native code or the app version changed since the last store build: an update would reach no one. This needs a version bump (and a store build)." ;;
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

config_version="$(app_version)"
constant_version="$(grep -oE "APP_VERSION = '[0-9]+\.[0-9]+\.[0-9]+'" src/models/constants.ts | grep -oE "[0-9]+\.[0-9]+\.[0-9]+" || true)"
[[ -n "$config_version" && "$config_version" == "$constant_version" ]] \
  || die "app.config.js version ($config_version) and APP_VERSION in src/models/constants.ts ($constant_version) differ." "make them match"
echo "✓ app.config.js and APP_VERSION agree on $config_version"

git -C "$ROOT" fetch origin --tags --force --quiet || die "Couldn't fetch tags from origin (they number the updates)."
git -C "$ROOT" rev-parse -q --verify "refs/tags/mobile-v$config_version" >/dev/null \
  || die "Version $config_version hasn't been released (no mobile-v$config_version tag), so no store build carries it and an update would reach no one." \
         "Merge the PR that bumped it: that builds, submits and tags the version. Then publish updates." 10
number="$(next_ota_number "$config_version")"
[[ "$number" =~ ^[0-9]+$ ]] || die "Couldn't work out the next update number for $config_version, so nothing was published."
tag="mobile-v$config_version-ota.$number"
echo "✓ $config_version is released; this is update $number ($tag)"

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
    "Bump the version (app.config.js and APP_VERSION) in a PR: merging it builds and releases it (mobile-release.yml). Not sure native code changed? Update eas-cli and run npm ci, then: eas fingerprint:compare --build-id <latest build id> --environment production" 10
fi

[[ -n "$MESSAGE" ]] || MESSAGE="$(git -C "$ROOT" log -1 --format=%s)"
MESSAGE="$config_version+$number: $MESSAGE ($sha7)"
cmd=("${EAS[@]}" update --channel "$CHANNEL" --environment "$ENVIRONMENT" --message "$MESSAGE" --non-interactive)
[[ -n "$ROLLOUT" ]] && cmd+=(--rollout-percentage "$ROLLOUT")

echo
echo "── Plan"
echo "  Publish   $sha7 ($branch), app version $config_version, update $number"
echo "  Tag       $tag on $sha7, pushed before the publish (deleted again if the publish fails)"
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

# Tag first. The tags are the record of which numbers are taken, so a publish whose tag then failed to push would
# hand the same number to the next update. A tag that already exists (here or on origin) is a collision: stop.
tag_rc=0; git -C "$ROOT" ls-remote --exit-code --tags origin "refs/tags/$tag" >/dev/null 2>&1 || tag_rc=$?
case $tag_rc in
  0) die "The tag $tag already exists on origin, so update $number was already published (or claimed by someone else). Nothing was published." "run again to take the next number" ;;
  2) ;;
  *) die "Couldn't check origin for the tag $tag (git ls-remote failed). Nothing was published." ;;
esac
git -C "$ROOT" tag "$tag" "$sha" || die "Couldn't create the tag $tag (it already exists here?). Nothing was published."
if ! git -C "$ROOT" push origin "refs/tags/$tag"; then
  git -C "$ROOT" tag -d "$tag" >/dev/null || true
  die "Couldn't push the tag $tag (a collision, or no access). Nothing was published."
fi
echo "✓ Tagged $tag"

# The bundle is built with these, so Account can show "Version $config_version+$number" (AppVersionFooter).
if ! EXPO_PUBLIC_OTA_LABEL="$number" EXPO_PUBLIC_OTA_SHA="$sha7" "${cmd[@]}"; then
  echo "✗ The publish failed, so update $number was not published. Removing the tag $tag so the number is free again." >&2
  git -C "$ROOT" push --delete origin "refs/tags/$tag" \
    || echo "⚠ Couldn't delete $tag on origin. Delete it by hand, or the next update skips number $number: git push --delete origin $tag" >&2
  git -C "$ROOT" tag -d "$tag" >/dev/null || true
  exit 1
fi
echo
echo "Published as $config_version update $number. Check it: eas update:list --branch $CHANNEL --limit 1"
echo "Undo it: see docs/rollback.md → OTA updates (eas update:republish / eas update:roll-back-to-embedded)."
