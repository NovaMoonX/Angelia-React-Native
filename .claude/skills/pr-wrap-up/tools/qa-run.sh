#!/bin/bash
# Re-seeds the emulators, cold-launches the app, gets to a screen, and saves a screenshot.
#
# usage: qa-run.sh <ios|android> <shot-name> [--link <angelia://url>] [--push <payload.apns> [--background]] [--flow <flow.yaml>]
#
#   --link        open a deep link after launch (e.g. angelia://conversation?postId=fixture-post-alex-snow)
#   --push        iOS only: deliver a push with `xcrun simctl push` and open it from Notification Center.
#                 The app is closed first (cold start) unless --background is given.
#   --flow        run a Maestro flow last (relative paths resolve from apps/mobile/.maestro)
#
# Devices: IOS_UDID (default: the booted simulator) / ANDROID_SERIAL (default: the first adb device).
# Output: apps/mobile/.qa/shots/<platform>/<shot-name>.png (gitignored).
# Prerequisites: `npm run emulators`, `npm run start:emulators`, a fixture account signed in (see SEEDING.md).
set -uo pipefail
ROOT="$(git rev-parse --show-toplevel)"
MOBILE="$ROOT/apps/mobile"
FLOWS="$MOBILE/.maestro"
OUT="$MOBILE/.qa/shots"
export MAESTRO_CLI_NO_ANALYTICS=1 MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED=true

PLATFORM="${1:?ios or android}"; NAME="${2:?shot name}"; shift 2
LINK=""; PUSH=""; BACKGROUND=0; FLOW=""
while [ $# -gt 0 ]; do
  case "$1" in
    --link) LINK="$2"; shift 2 ;;
    --push) PUSH="$2"; shift 2 ;;
    --background) BACKGROUND=1; shift ;;
    --flow) FLOW="$2"; shift 2 ;;
    *) echo "unknown option $1" >&2; exit 2 ;;
  esac
done
resolve_flow() { case "$1" in /*) echo "$1" ;; *) [ -f "$1" ] && echo "$(cd "$(dirname "$1")" && pwd)/$(basename "$1")" || echo "$FLOWS/$1" ;; esac; }

if [ "$PLATFORM" = ios ]; then
  DEVICE="${IOS_UDID:-$(xcrun simctl list devices booted | grep -oE '[0-9A-F-]{36}' | head -1)}"
else
  DEVICE="${ANDROID_SERIAL:-$(adb devices | awk 'NR>1 && $2=="device" {print $1; exit}')}"
fi
[ -n "$DEVICE" ] || { echo "no $PLATFORM device found" >&2; exit 1; }

maestro_run() { maestro --device "$DEVICE" test "$@" > "$MOBILE/.qa/last-flow.log" 2>&1 || echo "flow failed: $(grep -E 'FAILED' "$MOBILE/.qa/last-flow.log" | head -2)"; }
mkdir -p "$OUT/$PLATFORM"
# Close the app before re-seeding: rewriting a signed-in user's documents under a live app can
# leave its next write waiting ~90 s on the emulator.
if [ "$PLATFORM" = ios ]; then
  xcrun simctl terminate "$DEVICE" com.angelia.app 2>/dev/null
else
  adb -s "$DEVICE" shell am force-stop com.angelia.app
  # Image URLs the emulators hand out point at 127.0.0.1:9209 (Storage), which inside the Android
  # emulator is the phone itself; forward it (and Metro) to the Mac.
  adb -s "$DEVICE" reverse tcp:9209 tcp:9209 >/dev/null
  adb -s "$DEVICE" reverse tcp:8081 tcp:8081 >/dev/null
fi
(cd "$MOBILE" && npm run -s seed >/dev/null) || { echo "seed failed (are the emulators running?)" >&2; exit 1; }

launch() {
  if [ "$PLATFORM" = ios ]; then
    xcrun simctl terminate "$DEVICE" com.angelia.app 2>/dev/null; sleep 1
    xcrun simctl launch "$DEVICE" com.angelia.app >/dev/null
  else
    adb -s "$DEVICE" shell am force-stop com.angelia.app; sleep 1
    adb -s "$DEVICE" shell monkey -p com.angelia.app -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1
  fi
  sleep 14
  maestro_run "$FLOWS/dismiss-overlays.yaml"
}

if [ -n "$PUSH" ]; then
  [ "$PLATFORM" = ios ] || { echo "--push is iOS only (simctl); on Android use the inbox or a deep link" >&2; exit 2; }
  if [ "$BACKGROUND" = 1 ]; then
    launch
    printf 'appId: com.angelia.app\n---\n- pressKey: home\n' > "$MOBILE/.qa/home.yaml"; maestro_run "$MOBILE/.qa/home.yaml"; sleep 2
  else
    xcrun simctl terminate "$DEVICE" com.angelia.app 2>/dev/null; sleep 1
  fi
  xcrun simctl push "$DEVICE" com.angelia.app "$(resolve_flow "$PUSH")" >/dev/null; sleep 2
  maestro_run "$FLOWS/open-latest-notification.yaml"
  sleep 10
else
  launch
fi

if [ -n "$LINK" ]; then
  if [ "$PLATFORM" = ios ]; then
    xcrun simctl openurl "$DEVICE" "$LINK"; sleep 2; maestro_run "$FLOWS/confirm-open-link.yaml"
  else
    adb -s "$DEVICE" shell am start -W -a android.intent.action.VIEW -d "$LINK" com.angelia.app >/dev/null 2>&1
  fi
  sleep 5
fi

[ -n "$FLOW" ] && { maestro_run "$(resolve_flow "$FLOW")"; sleep 2; }

if [ "$PLATFORM" = ios ]; then
  xcrun simctl io "$DEVICE" screenshot "$OUT/$PLATFORM/$NAME.png" >/dev/null 2>&1
else
  adb -s "$DEVICE" exec-out screencap -p > "$OUT/$PLATFORM/$NAME.png"
fi
echo "$OUT/$PLATFORM/$NAME.png"
