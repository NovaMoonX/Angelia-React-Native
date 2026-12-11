#!/usr/bin/env bash
# One-time setup for "Share to Angelia" on iOS, and a TestFlight build to try it on your iPhone.
#
#   npm run release:setup-share            # does it (asks before building)
#   npm run release:setup-share -- --check # read-only: checks everything it needs, builds nothing
#
# Why it's needed: the share sheet entry is an iOS app extension (com.angelia.app.share-extension) that shares
# an App Group (group.com.angelia.app.shared-media) with the app. Apple needs both registered and the extension needs its own
# provisioning profile. CI builds run non-interactively and can't create those, so this runs ONE build
# interactively: EAS asks to sign in to your Apple account and offers to register/create each missing piece
# (answer yes to every one). After that, every CI build (PR builds and releases) signs the extension itself.
#
# What you get: an iOS build with the pr profile (production settings, its own pr-builds update channel), uploaded
# to TestFlight. Install it there and share a photo from Photos to Angelia: that's the one check only a real
# iPhone can do (the simulator ignores signing and App Groups).
set -euo pipefail

ROOT="$(git rev-parse --show-toplevel)"
MOBILE="$ROOT/apps/mobile"
CHECK=0
[[ "${1:-}" == "--check" ]] && CHECK=1
EAS=(npx -y eas-cli@latest)

ok() { echo "✓ $*"; }
fail() { echo "✗ $1"; [[ -n "${2:-}" ]] && echo "  → $2"; exit 1; }

cd "$MOBILE"
echo "── Share to Angelia: iOS one-time setup"

grep -q "expo-share-intent" app.config.js \
  || fail "This checkout doesn't have the share extension (expo-share-intent isn't in app.config.js)" \
          "run it from the share-intent branch, or from main once that PR is merged: git checkout feature/share-intent"
ok "This checkout has the share extension"

[[ -f GoogleService-Info.plist ]] \
  || fail "apps/mobile/GoogleService-Info.plist is missing" "download it from the Firebase console (Project settings → Your apps → iOS)"
ok "GoogleService-Info.plist is here"

command -v gh >/dev/null 2>&1 || fail "gh isn't installed" "brew install gh"
ASC_APP_ID="$(gh variable get ASC_APP_ID 2>/dev/null || true)"
[[ -n "$ASC_APP_ID" ]] || fail "The ASC_APP_ID repository variable isn't set" "npm run release:setup"
ok "App Store Connect app: $ASC_APP_ID"

if ! who="$("${EAS[@]}" whoami 2>/dev/null | head -n1)" || [[ -z "$who" ]]; then
  if (( CHECK )); then fail "Not signed in to EAS" "npx eas-cli login"; fi
  echo "• Signing in to EAS…"
  "${EAS[@]}" login
  who="$("${EAS[@]}" whoami | head -n1)"
fi
ok "EAS: signed in as $who"

if (( CHECK )); then
  echo
  echo "Ready. Run without --check to build (about 20–30 minutes, then TestFlight processing)."
  exit 0
fi

cat <<EOF

What happens next:
  1. EAS asks to sign in to your Apple account (Apple ID, then a 2-factor code). Say yes.
  2. It offers to register com.angelia.app.share-extension, to create the App Group group.com.angelia.app.shared-media
     and add it to both identifiers, and to create provisioning profiles. Say yes to each.
  3. It builds iOS in the cloud (about 20–30 minutes) and uploads it to TestFlight.
  4. When TestFlight shows the build (Internal Testing), install it, open Photos, pick a photo,
     Share → Angelia: a new post opens with the photo.
Nothing is released to Family & Friends and nothing is deployed.
EOF
read -r -p "Start? [Y/n] " answer
[[ -z "$answer" || "$answer" =~ ^[Yy] ]] || { echo "Stopped; nothing was done."; exit 0; }

# Point the pr submit profile at the App Store Connect app for this run only (CI does the same), then put
# eas.json back however the build ends.
cp eas.json "$MOBILE/.eas.json.bak"
trap 'mv -f "$MOBILE/.eas.json.bak" "$MOBILE/eas.json"' EXIT
ASC_APP_ID="$ASC_APP_ID" node -e "const fs=require('fs');const j=JSON.parse(fs.readFileSync('eas.json','utf8'));j.submit.pr=j.submit.pr||{};j.submit.pr.ios={...(j.submit.pr.ios||{}),ascAppId:process.env.ASC_APP_ID};fs.writeFileSync('eas.json',JSON.stringify(j,null,2))"

"${EAS[@]}" build --platform ios --profile pr --auto-submit --message "Share to Angelia: one-time iOS setup and TestFlight test build"

echo
ok "Done. Every CI build now signs the share extension by itself."
echo "  Try it: TestFlight → this build → Photos → Share → Angelia. Then tell Claude it worked (or what you saw)."
