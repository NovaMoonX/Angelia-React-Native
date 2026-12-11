#!/usr/bin/env bash
# Stores the KLIPY API key as the EAS production environment variable EXPO_PUBLIC_KLIPY_API_KEY, which the
# GIF reactions read (src/lib/gif/klipyClient.ts). Production builds and over-the-air updates pick it up.
#   npm run release:set-klipy-key              asks for the key (hidden, never printed) and saves it
#   npm run release:set-klipy-key -- --dry-run asks and checks the key, saves nothing (nothing needs eas)
# The key is a public client key by design (it ships inside the app), but it is still never echoed, logged or
# put in a file: it is read from the prompt, passed to `eas env:create`, and scrubbed from anything printed.
# Without it the app works as before and the GIF tab says "GIFs aren't set up yet".
# Keep ads OFF for the key in the KLIPY Partner Panel: the app must not filter KLIPY's results (their rules).
set -Eeuo pipefail

MOBILE="$(cd "$(dirname "$0")/.." && pwd)"
NAME=EXPO_PUBLIC_KLIPY_API_KEY

DRY_RUN=0
for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=1 ;;
    -h|--help) sed -n '2,8p' "$0" | sed 's/^# *//'; exit 0 ;;
    *) echo "✗ Unknown option $arg. Use --dry-run, or nothing to save the key." >&2; exit 1 ;;
  esac
done

key=""
# Anything eas prints is shown with the key replaced, in case an error message repeats it.
scrub() { local text="$1"; [[ -n "$key" ]] && text="${text//"$key"/***}"; printf '%s' "$text"; }

EAS=(eas)
if (( ! DRY_RUN )); then
  if ! command -v eas >/dev/null 2>&1; then
    if command -v npx >/dev/null 2>&1; then
      EAS=(npx --yes eas-cli@latest)
      echo "• eas isn't installed, so this uses npx eas-cli@latest (or install it: npm install -g eas-cli)"
    else
      echo "✗ Needs eas (npm install -g eas-cli) or npx." >&2
      exit 1
    fi
  fi
  if ! (cd "$MOBILE" && "${EAS[@]}" whoami >/dev/null 2>&1); then
    echo "✗ eas isn't signed in. Run: cd apps/mobile && eas login   (the account that owns @novamoon/angelia)" >&2
    exit 1
  fi
fi

echo "KLIPY API key for the production app: KLIPY Partner Panel → API Keys (docs.klipy.com/getting-started)."
echo "A key in Testing mode is limited to 100 requests an hour for all users (fine for the first release; the app says GIFs are taking a break when it's reached). Request Production access there too."
printf 'Paste the key (hidden): ' >&2
# -s hides a pasted or typed key on a terminal; a piped line (tests) is read the same way.
read -rs key || true
[[ -t 0 ]] && echo >&2

if [[ -z "$key" ]]; then
  echo "✗ No key entered; nothing was saved." >&2
  exit 1
fi
# The key sits in a URL path, so it has no spaces or URL punctuation; real keys are long.
if [[ "${#key}" -lt 16 || "${#key}" -gt 256 || ! "$key" =~ ^[A-Za-z0-9_.~-]+$ ]]; then
  echo "✗ That doesn't look like a KLIPY key (16 to 256 letters, digits, - _ . ~; no spaces). Nothing was saved." >&2
  exit 1
fi

if (( DRY_RUN )); then
  echo "✓ Dry run: a ${#key}-character key was entered and looks fine. Nothing was saved."
  exit 0
fi

force=()
existing="$(cd "$MOBILE" && "${EAS[@]}" env:list --environment production 2>/dev/null | grep -oE '^[A-Z0-9_]+=' | tr -d '=' || true)"
if grep -qx "$NAME" <<<"$existing"; then
  printf '%s already exists in production. Replace it? [y/N] ' "$NAME" >&2
  answer=""
  read -r answer || true
  if [[ ! "$answer" =~ ^[Yy] ]]; then
    echo "• Left the existing $NAME as it is."
    exit 0
  fi
  force=(--force)
fi

if ! out="$(cd "$MOBILE" && "${EAS[@]}" env:create --environment production --name "$NAME" --value "$key" \
  --visibility sensitive --non-interactive ${force[@]+"${force[@]}"} 2>&1)"; then
  grep -vE '★|is now available|npm install -g eas-cli|outdated version|^\s*$' <<<"$(scrub "$out")" | tail -n 8 >&2 || true
  echo "✗ eas couldn't save $NAME. Nothing else was changed." >&2
  exit 1
fi

echo "✓ Saved $NAME (production, sensitive)."
echo "  It goes into the next production build and the next over-the-air update. Check it with: cd apps/mobile && eas env:list --environment production"
echo "  Before you release: in the KLIPY Partner Panel (API Keys) make sure ads are OFF for this key. The app never filters KLIPY's results, so an ad would show as an empty cell."
