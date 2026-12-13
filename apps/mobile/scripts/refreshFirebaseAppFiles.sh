#!/usr/bin/env bash
# Puts freshly downloaded Firebase app files everywhere builds read them, in one go:
#   apps/mobile/GoogleService-Info.plist and apps/mobile/google-services.json (local dev builds),
#   the EAS environment variables GOOGLE_SERVICE_INFO_PLIST / GOOGLE_SERVICES_JSON (production, preview, development),
#   and the GitHub secrets GOOGLE_SERVICE_INFO_PLIST_B64 / GOOGLE_SERVICES_JSON_B64 (CI builds).
#
#   npm run release:refresh-firebase-files            takes the newest of each file from ~/Downloads
#   npm run release:refresh-firebase-files -- --check only reports what it would use and whether Analytics is on
#
# Download the files from Firebase console → Project settings → General → Your apps (the iOS app, then the
# Android app). Needs a signed-in eas and gh. Safe to re-run.
set -euo pipefail

MOBILE="$(cd "$(dirname "$0")/.." && pwd)"
REPO="NovaMoonX/Angelia-React-Native"
CHECK=0
[[ "${1:-}" == "--check" ]] && CHECK=1

newest() { # newest ~/Downloads file whose name starts with $1 and ends with $2 (browsers add " (1)")
  local f best="" ; for f in "$HOME/Downloads/$1"*"$2"; do [[ -f "$f" ]] || continue; [[ -z "$best" || "$f" -nt "$best" ]] && best="$f"; done
  echo "$best"
}

PLIST="$(newest GoogleService-Info .plist)"
JSON="$(newest google-services .json)"
[[ -n "$PLIST" ]] || { echo "✗ No GoogleService-Info*.plist in ~/Downloads. Download it from the Firebase console (Project settings → Your apps → iOS app)." >&2; exit 1; }
[[ -n "$JSON" ]] || { echo "✗ No google-services*.json in ~/Downloads. Download it from the Firebase console (Project settings → Your apps → Android app)." >&2; exit 1; }
echo "iOS file:     $PLIST ($(stat -f '%Sm' "$PLIST"))"
echo "Android file: $JSON ($(stat -f '%Sm' "$JSON"))"

# Sanity: the files must be for this app, not another project.
plutil -extract BUNDLE_ID raw "$PLIST" 2>/dev/null | grep -qx 'com.angelia.app' || { echo "✗ $PLIST is not for com.angelia.app." >&2; exit 1; }
grep -q '"package_name": *"com.angelia.app"' "$JSON" || { echo "✗ $JSON is not for com.angelia.app." >&2; exit 1; }

analytics="$(plutil -extract IS_ANALYTICS_ENABLED raw "$PLIST" 2>/dev/null || echo missing)"
if [[ "$analytics" == "true" ]]; then echo "✓ The iOS file says Google Analytics is on."
else echo "! The iOS file says IS_ANALYTICS_ENABLED=$analytics. If you just turned Analytics on, download the files again; otherwise turn it on first (Project settings → Integrations → Google Analytics)."; fi

if (( CHECK )); then echo "Check only: nothing changed."; exit 0; fi

command -v gh >/dev/null && gh auth status >/dev/null 2>&1 || { echo "✗ gh isn't signed in: run gh auth login, then this again." >&2; exit 1; }
cd "$MOBILE"
npx eas whoami >/dev/null 2>&1 || { echo "✗ eas isn't signed in: run npx eas login, then this again." >&2; exit 1; }

cp "$PLIST" "$MOBILE/GoogleService-Info.plist"
cp "$JSON" "$MOBILE/google-services.json"
[[ -d "$MOBILE/ios/Angelia" ]] && cp "$PLIST" "$MOBILE/ios/Angelia/GoogleService-Info.plist"
[[ -d "$MOBILE/android/app" ]] && cp "$JSON" "$MOBILE/android/app/google-services.json"
echo "✓ Copied into apps/mobile (and the native folders, if present)"

for env in production preview development; do
  for pair in GOOGLE_SERVICE_INFO_PLIST:GoogleService-Info.plist GOOGLE_SERVICES_JSON:google-services.json; do
    name="${pair%%:*}"; file="${pair#*:}"
    npx eas env:update --variable-name "$name" --variable-environment "$env" --type file --value "./$file" --non-interactive >/dev/null \
      || npx eas env:create --environment "$env" --name "$name" --type file --visibility sensitive --value "./$file" --non-interactive >/dev/null
    echo "✓ EAS $env: $name"
  done
done

base64 <"$MOBILE/GoogleService-Info.plist" | tr -d '\n' | gh secret set GOOGLE_SERVICE_INFO_PLIST_B64 --repo "$REPO"
base64 <"$MOBILE/google-services.json" | tr -d '\n' | gh secret set GOOGLE_SERVICES_JSON_B64 --repo "$REPO"
echo "✓ GitHub secrets GOOGLE_SERVICE_INFO_PLIST_B64 and GOOGLE_SERVICES_JSON_B64"
echo "Done. The next build on any channel uses the new files."
