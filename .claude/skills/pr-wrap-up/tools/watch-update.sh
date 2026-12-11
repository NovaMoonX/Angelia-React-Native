#!/usr/bin/env bash
# Watches an EAS update reach people: launches, unique users and crashes for its update group, from
# `eas update:insights` (EAS counts a launch when a device runs the update, which is the launch AFTER the
# one that downloaded it). Prints a line per check; stops at the first crash (exit 1) or once it has seen
# launches (exit 0), or after the time limit (exit 2: nobody has launched it yet, which is normal for a
# while: people open the app at their own pace).
#   watch-update.sh <update group id> [hours, default 6] [minutes between checks, default 30]
# Run it in the background right after publishing (orchestrate "Merging to main").
set -uo pipefail
group="${1:?update group id (eas update:list --branch production)}"; hours="${2:-6}"; every="${3:-30}"
deadline=$(( $(date +%s) + hours * 3600 )); seen=0
while :; do
  json=$(npx -y eas-cli@latest update:insights "$group" --days 7 --json 2>/dev/null || echo '{}')
  read -r launches users crashes < <(python3 -c '
import json, sys
try: d = json.loads(sys.argv[1])
except Exception: print("? ? ?"); sys.exit()
def total(*keys):
    found = []
    def walk(o):
        if isinstance(o, dict):
            for k, v in o.items():
                if k.lower() in keys and isinstance(v, (int, float)): found.append(v)
                walk(v)
        elif isinstance(o, list):
            for v in o: walk(v)
    walk(d)
    return int(max(found)) if found else 0
print(total("totallaunches", "launches"), total("totaluniqueusers", "uniqueusers"), total("totalcrashes", "crashes"))
' "$json")
  echo "$(date -u +%Y-%m-%dT%H:%MZ)  launches $launches  unique users $users  crashes $crashes"
  if [[ "$crashes" =~ ^[0-9]+$ ]] && (( crashes > 0 )); then
    echo "Crashes reported for this update. Look at them (EAS dashboard → Updates → this group) and consider rolling back:"
    echo "  eas update:republish --group <previous good group>   or   eas update:roll-back-to-embedded --channel production --runtime-version <runtime>"
    exit 1
  fi
  if [[ "$launches" =~ ^[0-9]+$ ]] && (( launches > 0 )); then seen=1; break; fi
  (( $(date +%s) > deadline )) && break
  sleep $(( every * 60 ))
done
(( seen )) && { echo "Reaching people, no crashes so far. Check again later: eas update:insights $group"; exit 0; }
echo "No launches yet after $hours h. Normal if few people opened the app twice since; check again later."; exit 2
