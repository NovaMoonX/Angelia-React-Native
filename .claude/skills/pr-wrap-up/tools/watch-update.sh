#!/usr/bin/env bash
# Watches an EAS update reach people, from `eas update:insights --json` for its update group: per platform,
# `totals.installs` (devices that ran it: the launch AFTER the one that downloaded it), `totals.uniqueUsers`,
# `totals.failedInstalls` and `totals.crashRatePercent`. Prints a line per check and watches for the whole time
# limit, since crashes show up after the first installs.
#   exit 1  a crash rate above 0 or a failed install: look, and consider rolling back (it prints how)
#   exit 3  it couldn't read the insights (3 checks in a row, or the last one), so it can't see the update: never "fine"
#   exit 0  installs seen, no crashes or failed installs by the time limit
#   exit 2  nobody has run it yet by the time limit (normal for a while: people open the app at their own pace)
#   watch-update.sh <update group id> [hours, default 6] [minutes between checks, default 30]
# Run it in the background right after publishing (orchestrate "Merging to main").
# Until 2026-12-15 it looked for "launches"/"crashes" fields that the JSON doesn't have and read a failed fetch as
# zero, so every watch printed 0 whatever happened. A missing field or failed fetch now prints "?" and counts as a miss.
set -uo pipefail
group="${1:?update group id (eas update:list --branch production)}"; hours="${2:-6}"; every="${3:-30}"
deadline=$(( $(date +%s) + hours * 3600 )); seen=0; misses=0
while :; do
  out=$(npx -y eas-cli@latest update:insights "$group" --days 7 --json 2>&1); rc=$?
  read -r installs users failed crash < <(python3 -c '
import json, sys
s = sys.argv[1]; i = s.find("{")
try:
    d = json.loads(s[i:]) if i >= 0 else None
    ps = d["platforms"]
    t = [p["totals"] for p in ps]
    print(sum(x["installs"] for x in t), sum(x["uniqueUsers"] for x in t),
          sum(x["failedInstalls"] for x in t), max([x["crashRatePercent"] for x in t] or [0]))
except Exception:
    print("? ? ? ?")
' "$out")
  now=$(date -u +%Y-%m-%dT%H:%MZ)
  if [ "$rc" -ne 0 ] || [ "$installs" = "?" ]; then
    misses=$(( misses + 1 ))
    echo "$now  couldn't read the insights (rc $rc): $(grep -m1 -iE 'error|not found|denied' <<<"$out" || head -c 200 <<<"$out")"
    (( misses >= 3 )) && { echo "Couldn't read this update's insights 3 times in a row, so this watch can't see it. Fix the command before trusting any zero."; exit 3; }
  else
    misses=0
    echo "$now  installs $installs  unique users $users  failed installs $failed  crash rate ${crash}%"
    if python3 -c 'import sys; sys.exit(0 if float(sys.argv[1]) > 0 or int(sys.argv[2]) > 0 else 1)' "$crash" "$failed"; then
      echo "Crashes or failed installs for this update. Look (EAS dashboard → Updates → this group) and consider rolling back:"
      echo "  eas update:republish --group <previous good group>   or   eas update:roll-back-to-embedded --channel production --runtime-version <runtime>"
      exit 1
    fi
    (( installs > 0 )) && (( ! seen )) && { seen=1; echo "First installs: it is reaching people. Watching for crashes until the time limit."; }
  fi
  (( $(date +%s) > deadline )) && break
  sleep $(( every * 60 ))
done
(( misses > 0 )) && { echo "The last check couldn't read the insights, so this watch can't vouch for the update. Run it again."; exit 3; }
(( seen )) && { echo "Reached people with no crashes or failed installs in $hours h. Check again later: eas update:insights $group"; exit 0; }
echo "Nobody has run it yet after $hours h. Normal if few people opened the app twice since; check again later."; exit 2
