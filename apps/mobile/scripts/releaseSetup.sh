#!/usr/bin/env bash
# One-time setup for the mobile release pipeline (.github/workflows/mobile-release.yml and mobile-pr-builds.yml).
# Every step checks first and skips what is already done, and no secret is ever printed, so it is safe to re-run.
#   npm run release:setup          signs in to gcloud, firebase, gh and eas itself when they are signed out or expired,
#                                  then does every step a CLI can, and walks you through the few that need a browser
#   npm run release:check          read-only: reports what is missing and whether a release would get past its checks
#                                  (it reports a signed-out CLI, and never signs in)
# Set EXPO_TOKEN=<token> in front of either to also check the EAS credentials from here.
set -Eeuo pipefail
cd "$(dirname "$0")/../../.."
ROOT="$(pwd)"
MOBILE="$ROOT/apps/mobile"

PROJECT=angelia-020726
REPO="${RELEASE_REPO:-NovaMoonX/Angelia-React-Native}"
EXPO_ACCOUNT=novamoon
EXPO_FULL_NAME="@novamoon/angelia"
FIREBASE_SECRET=FIREBASE_SERVICE_ACCOUNT_ANGELIA_020726
PLAY_SA_NAME=eas-play-submit
# Roles the Firebase deploy account needs: the release workflow's backend deploy and version gate, plus the web deploys that share it.
CI_ROLES=(
  roles/firebasehosting.admin
  roles/firebaserules.admin
  roles/datastore.indexAdmin
  roles/datastore.user
  roles/cloudfunctions.admin
  roles/iam.serviceAccountUser
  roles/run.admin
  roles/cloudscheduler.admin
  roles/artifactregistry.admin
  roles/serviceusage.serviceUsageConsumer
  roles/firebase.viewer
)
EXPO_TOKENS_PAGE="https://expo.dev/accounts/$EXPO_ACCOUNT/settings/access-tokens"
ASC_KEYS_PAGE="https://appstoreconnect.apple.com/access/integrations/api"
ASC_APPS_PAGE="https://appstoreconnect.apple.com/apps"
PLAY_USERS_PAGE="https://play.google.com/console/users-and-permissions"
FIREBASE_SETTINGS_PAGE="https://console.firebase.google.com/project/$PROJECT/settings/general"
FIREBASE_AUTH_PAGE="https://console.firebase.google.com/project/$PROJECT/authentication/providers"

CHECK=0
for arg in "$@"; do
  case "$arg" in
    --check) CHECK=1 ;;
    -h|--help) sed -n '2,9p' "$0" | sed 's/^# *//'; exit 0 ;;
    *) echo "✗ Unknown option $arg. Use --check, or nothing to run the setup." >&2; exit 1 ;;
  esac
done
SELF="npm run release:setup"
CHECK_CMD="npm run release:check"

WORK="$(mktemp -d "${TMPDIR:-/tmp}/release-setup.XXXXXX")"
chmod 700 "$WORK"
CURRENT="starting"
on_exit() {
  local status=$?
  rm -rf "$WORK"
  if (( status != 0 && ! CHECK )); then
    echo "✗ Stopped at: $CURRENT. Fix that and run $SELF again; finished steps are skipped." >&2
  fi
}
trap on_exit EXIT

DONE_LIST=""; SKIPPED_LIST=""; BROWSER_LIST=""; PROBLEMS=""
add() { printf -v "$1" '%s%s\n' "${!1}" "$2"; }
join() { local IFS=,; local joined="$*"; echo "${joined//,/, }"; }
ok() { echo "✓ $*"; }
info() { echo "• $*"; }
# A problem in --check mode is listed in the summary; during setup it is printed and the step decides what to do.
problem() { echo "✗ $1"; [[ -n "${2:-}" ]] && echo "  → $2"; add PROBLEMS "$1${2:+ → $2}"; }

ask() { # question default(y|n)
  local answer=""
  if [[ "$2" == "y" ]]; then printf '%s [Y/n] ' "$1"; else printf '%s [y/N] ' "$1"; fi
  read -r answer || true
  [[ -z "$answer" ]] && answer="$2"
  [[ "$answer" =~ ^[Yy] ]]
}
# Waits for a browser step. Returns 1 when the user types s to skip it for now.
wait_user() {
  local answer=""
  printf '%s (Enter when done, s to skip for now) ' "$1"
  read -r answer || true
  [[ ! "$answer" =~ ^[Ss] ]]
}
prompt() { # variable question [default]
  local answer=""
  if [[ -n "${3:-}" ]]; then printf '%s [%s] ' "$2" "$3"; else printf '%s ' "$2"; fi
  read -r answer || true
  printf -v "$1" '%s' "${answer:-${3:-}}"
}
prompt_secret() { # variable question
  local answer=""
  printf '%s (hidden) ' "$2"
  read -rs answer || true
  echo
  printf -v "$1" '%s' "$answer"
}
# Runs a command quietly; on failure shows the end of its output (never a secret: none goes in argv) and returns 1.
run_quiet() {
  local out
  out="$("$@" 2>&1)" || { grep -vE '★|is now available|npm install -g eas-cli|outdated version|^\s*$' <<<"$out" | tail -n 8 >&2; return 1; }
}
open_url() {
  echo "   $1"
  [[ -n "${SSH_CONNECTION:-}" ]] && return 0
  if [[ "$(uname)" == "Darwin" ]]; then open "$1" 2>/dev/null || true
  elif command -v xdg-open >/dev/null 2>&1; then xdg-open "$1" >/dev/null 2>&1 || true; fi
}

# step "title" detect_fn run_fn
# detect_fn returns 0 when done (and may print why not). --check stops there; setup runs run_fn, which returns 2 for "skipped".
step() {
  local title="$1" detect="$2" run="$3" status=0 before="$PROBLEMS"
  CURRENT="$title"
  echo
  echo "── $title"
  if "$detect"; then
    add DONE_LIST "$title"
    return 0
  fi
  if (( CHECK )); then
    return 0
  fi
  # The run function is on the left of ||, so bash ignores set -e inside it: each command there checks its own result.
  "$run" || status=$?
  if (( status == 2 )); then
    info "Skipped for now: $title"
    add SKIPPED_LIST "$title"
  elif (( status != 0 )); then
    return "$status"
  else
    PROBLEMS="$before"
    add DONE_LIST "$title (set up now)"
  fi
}

# ---------------------------------------------------------------- tools and sign-in

HAVE_GH=0; HAVE_GCLOUD=0; HAVE_FIREBASE=0; HAVE_EAS=0; HAVE_TSX=0
EAS=(eas)
EXPO_TOKEN_VALUE="${EXPO_TOKEN:-}"
# The CLI checks below use your own sign-ins; a token in the environment is only used where this script asks for it.
unset EXPO_TOKEN

# Signs a CLI in. In a terminal this runs the interactive login itself (a browser opens, or it asks for a token), so the
# one script is all you run. Returns 1 without a terminal (CI, a pipe) or when the login fails; the caller then prints the
# command to run by hand.
sign_in() { # what's-wrong login-command...
  local why="$1"; shift
  [[ -t 0 ]] || { echo "✗ $why, and this isn't a terminal, so it can't sign in for you." >&2; return 1; }
  echo "$why. Signing in now: $*"
  "$@" || { echo "✗ The sign-in didn't finish." >&2; return 1; }
}

missing_tool() { # name install-hint
  if (( CHECK )); then problem "$1 isn't installed" "$2"; return 0; fi
  echo "✗ $1 isn't installed. $2" >&2
  exit 1
}

check_tools() {
  CURRENT="Checking the tools"
  echo "── Tools and sign-in"
  command -v node >/dev/null 2>&1 || missing_tool node "Install Node.js 22 from https://nodejs.org"
  if command -v gh >/dev/null 2>&1; then HAVE_GH=1; else missing_tool gh "Install it: brew install gh (or https://cli.github.com)"; fi
  if command -v gcloud >/dev/null 2>&1; then HAVE_GCLOUD=1; else missing_tool gcloud "Install it: brew install --cask google-cloud-sdk (or https://cloud.google.com/sdk/docs/install)"; fi
  if command -v firebase >/dev/null 2>&1; then HAVE_FIREBASE=1; else missing_tool firebase "Install it: npm install -g firebase-tools"; fi
  if command -v eas >/dev/null 2>&1; then HAVE_EAS=1
  elif command -v npx >/dev/null 2>&1; then EAS=(npx --yes eas-cli@latest); HAVE_EAS=1; info "eas isn't installed, so this uses npx eas-cli@latest (or install it: npm install -g eas-cli)"
  else missing_tool eas "Install it: npm install -g eas-cli"; fi
  if [[ -x "$ROOT/node_modules/.bin/tsx" ]]; then HAVE_TSX=1
  elif (( CHECK )); then problem "The repo's packages aren't installed, so the API checks can't run" "npm ci (in the repo root)"
  else
    info "Installing the repo's packages (npm ci), which the checks need…"
    npm ci --silent
    HAVE_TSX=1
  fi
  (( HAVE_GH )) && check_gh
  (( HAVE_GCLOUD )) && check_gcloud
  (( HAVE_FIREBASE )) && check_firebase
  (( HAVE_EAS )) && check_eas
  # Everything signed in. The rest of the setup pastes keys and asks questions, so it needs a terminal.
  if (( ! CHECK )); then
    [[ -t 0 ]] || { echo "✗ Run this in a terminal, so you can paste keys and answer questions." >&2; exit 1; }
  fi
  return 0
}

check_gh() {
  if ! gh auth status --hostname github.com >/dev/null 2>&1; then
    if (( CHECK )); then problem "gh isn't signed in" "gh auth login"; HAVE_GH=0; return 0; fi
    sign_in "gh isn't signed in" gh auth login || { echo "  → Run: gh auth login" >&2; exit 1; }
    gh auth status --hostname github.com >/dev/null 2>&1 || { echo "✗ gh still isn't signed in. Run: gh auth login" >&2; exit 1; }
  fi
  local login permission
  login="$(gh api user --jq .login 2>/dev/null || true)"
  permission="$(gh repo view "$REPO" --json viewerPermission --jq .viewerPermission 2>/dev/null || true)"
  if [[ "$permission" != "ADMIN" ]]; then
    local fix="gh auth switch (to the account that owns $REPO), or gh auth refresh -h github.com -s repo,workflow"
    if (( CHECK )); then problem "gh is signed in as ${login:-?}, which is ${permission:-not a collaborator} on $REPO; setting secrets needs admin" "$fix"; HAVE_GH=0; return 0; fi
    echo "✗ gh is signed in as ${login:-?}, which is ${permission:-not a collaborator} on $REPO. Repository secrets need an admin. Run: $fix" >&2
    exit 1
  fi
  ok "gh: signed in as $login (admin on $REPO)"
}

check_gcloud() {
  local account current
  account="$(gcloud auth list --filter=status:ACTIVE --format='value(account)' 2>/dev/null | head -n1 || true)"
  if [[ -z "$account" ]] || ! gcloud auth print-access-token >/dev/null 2>&1; then
    local why="isn't signed in"; [[ -n "$account" ]] && why="sign-in for $account has expired"
    if (( CHECK )); then problem "gcloud $why" "gcloud auth login"; HAVE_GCLOUD=0; return 0; fi
    sign_in "gcloud $why" gcloud auth login || { echo "  → Run: gcloud auth login" >&2; exit 1; }
    account="$(gcloud auth list --filter=status:ACTIVE --format='value(account)' | head -n1)"
    gcloud auth print-access-token >/dev/null 2>&1 || { echo "✗ gcloud still isn't signed in. Run: gcloud auth login" >&2; exit 1; }
  fi
  if ! gcloud projects describe "$PROJECT" --format='value(projectId)' >/dev/null 2>&1; then
    local fix="gcloud auth login (with the Google account that owns $PROJECT), or gcloud config set account <that account>"
    if (( CHECK )); then problem "gcloud is signed in as $account, which can't see $PROJECT" "$fix"; HAVE_GCLOUD=0; return 0; fi
    echo "✗ gcloud is signed in as $account, which can't see $PROJECT. Run: $fix" >&2
    exit 1
  fi
  current="$(gcloud config get-value project 2>/dev/null || true)"
  ok "gcloud: signed in as $account, can see $PROJECT"
  [[ "$current" != "$PROJECT" ]] && info "gcloud's default project is '${current:-none}'; that's fine, every command here names $PROJECT itself."
  return 0
}

# `firebase login:list` still shows an account after its token expired, so make one real call (from a temp dir, so a failure's firebase-debug.log doesn't land in the repo).
firebase_reaches_project() {
  local out
  out="$(cd "$WORK" && firebase projects:list --json 2>/dev/null || true)"
  grep -q "\"$PROJECT\"" <<<"$out"
}
check_firebase() {
  if ! firebase_reaches_project; then
    if (( CHECK )); then problem "The firebase CLI can't reach $PROJECT (signed out, expired, wrong account, or offline)" "firebase login --reauth"; HAVE_FIREBASE=0; return 0; fi
    sign_in "The firebase CLI can't reach $PROJECT (signed out, expired, wrong account, or offline; a fresh sign-in fixes it if you're online)" firebase login --reauth \
      || { echo "  → Run: firebase login --reauth" >&2; exit 1; }
    firebase_reaches_project || { echo "✗ The firebase CLI still can't see $PROJECT. Run: firebase login --reauth (with the account that owns it)" >&2; exit 1; }
  fi
  ok "firebase: can reach $PROJECT"
}

eas_in_mobile() { (cd "$MOBILE" && "${EAS[@]}" "$@"); }
check_eas() {
  local who
  who="$(eas_in_mobile whoami 2>/dev/null | grep -vE '^\s*$|eas-cli|upgrade|npm install|outdated|★' | head -n1 || true)"
  if [[ -z "$who" || "$who" == *"Not logged in"* ]]; then
    if (( CHECK )); then problem "eas isn't signed in" "cd apps/mobile && eas login"; HAVE_EAS=0; return 0; fi
    sign_in "eas isn't signed in" eas_in_mobile login || { echo "  → Run: cd apps/mobile && eas login" >&2; exit 1; }
    who="$(eas_in_mobile whoami 2>/dev/null | grep -vE '^\s*$|eas-cli|upgrade|npm install|outdated|★' | head -n1 || true)"
    if [[ -z "$who" || "$who" == *"Not logged in"* ]]; then echo "✗ eas still isn't signed in. Run: cd apps/mobile && eas login" >&2; exit 1; fi
  fi
  ok "eas: signed in as $who"
}

# ---------------------------------------------------------------- GitHub helpers

# Output is captured before grep: `cmd | grep -q` can fail under pipefail when grep exits early and cmd gets SIGPIPE.
secret_exists() { local names; names="$(gh secret list --repo "$REPO" --json name --jq '.[].name' 2>/dev/null || true)"; grep -qx "$1" <<<"$names"; }
variable_value() { gh variable get "$1" --repo "$REPO" 2>/dev/null || true; }
set_secret_from_stdin() { gh secret set "$1" --repo "$REPO" >/dev/null || { echo "✗ Couldn't save the $1 secret (gh secret set failed)." >&2; return 1; }; ok "Saved the $1 repository secret"; }

# ---------------------------------------------------------------- 1. EAS project link

config_project_id() { grep -oE "projectId: '[0-9a-f-]+'" "$MOBILE/app.config.js" | head -n1 | grep -oE "[0-9a-f-]{36}" || true; }
eas_link_done() {
  (( HAVE_EAS )) || { info "Can't check without a signed-in eas."; return 1; }
  local config_id info_out eas_id full
  config_id="$(config_project_id)"
  info_out="$(eas_in_mobile project:info 2>/dev/null || true)"
  eas_id="$(grep -E '^ID' <<<"$info_out" | awk '{print $2}')"
  full="$(grep -E '^fullName' <<<"$info_out" | awk '{print $2}')"
  if [[ -z "$config_id" ]]; then
    problem "app.config.js has no extra.eas.projectId" "cd apps/mobile && eas init, then copy the projectId it prints into app.config.js → extra.eas.projectId"
    return 1
  fi
  if [[ "$eas_id" != "$config_id" || "$full" != "$EXPO_FULL_NAME" ]]; then
    problem "app.config.js points at EAS project $config_id, but your eas account sees '${full:-nothing}' (${eas_id:-no access})" "sign in to eas as a member of the $EXPO_ACCOUNT account (eas logout && eas login)"
    return 1
  fi
  ok "apps/mobile is linked to $EXPO_FULL_NAME ($config_id)"
}
eas_link_run() { return 1; }

# ---------------------------------------------------------------- 2. EAS production environment variables

ENV_FILES=(GOOGLE_SERVICES_JSON:google-services.json GOOGLE_SERVICE_INFO_PLIST:GoogleService-Info.plist)
eas_env_names() { eas_in_mobile env:list --environment production 2>/dev/null | grep -oE '^[A-Z0-9_]+=' | tr -d '=' || true; }
eas_env_done() {
  (( HAVE_EAS )) || { info "Can't check without a signed-in eas."; return 1; }
  local names missing=() pair
  names="$(eas_env_names)"
  for pair in "${ENV_FILES[@]}" EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID:; do
    grep -qx "${pair%%:*}" <<<"$names" || missing+=("${pair%%:*}")
  done
  # Needed before the release (or over-the-air update) that ships GIF reactions: without it the GIF tab says GIFs
  # aren't set up. The rest of the app works, so it's reported rather than failed. Any KLIPY key is enough: the first
  # release ships on the Testing key (100 requests an hour, owner decision 2026-12-11), so there's no production-key check.
  grep -qx EXPO_PUBLIC_KLIPY_API_KEY <<<"$names" || problem "EXPO_PUBLIC_KLIPY_API_KEY (the GIF reactions' KLIPY key, ads off) isn't set in production. Needed before GIF reactions ship" "npm run release:set-klipy-key"
  if (( ${#missing[@]} == 0 )); then
    ok "EAS production environment has GOOGLE_SERVICES_JSON, GOOGLE_SERVICE_INFO_PLIST and EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID"
    return 0
  fi
  problem "EAS production environment is missing: $(join "${missing[@]}") (production builds read these)" "$SELF uploads them from apps/mobile, or see $FIREBASE_SETTINGS_PAGE"
  return 1
}
eas_env_run() {
  local names pair name file client_id skipped=0
  names="$(eas_env_names)"
  for pair in "${ENV_FILES[@]}"; do
    name="${pair%%:*}"; file="${pair#*:}"
    grep -qx "$name" <<<"$names" && continue
    if [[ ! -f "$MOBILE/$file" ]]; then
      echo "   apps/mobile/$file isn't here. Download it: Firebase console → Project settings → General → Your apps → the $([[ $file == *.plist ]] && echo iOS || echo Android) app → $file"
      open_url "$FIREBASE_SETTINGS_PAGE"
      wait_user "   Save it as apps/mobile/$file." || { skipped=1; continue; }
      [[ -f "$MOBILE/$file" ]] || { echo "✗ apps/mobile/$file still isn't there." >&2; return 1; }
    fi
    run_quiet eas_in_mobile env:create --environment production --name "$name" --type file --visibility sensitive --value "./$file" --non-interactive || return 1
    ok "Uploaded apps/mobile/$file as $name (production, sensitive)"
  done
  if ! grep -qx EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID <<<"$names"; then
    echo "   EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID is the Google sign-in Web client ID:"
    echo "   Firebase console → Authentication → Sign-in method → Google → Web SDK configuration → Web client ID"
    open_url "$FIREBASE_AUTH_PAGE"
    prompt client_id "   Paste the Web client ID (ends in .apps.googleusercontent.com), or Enter to skip:"
    if [[ "$client_id" == *.apps.googleusercontent.com ]]; then
      run_quiet eas_in_mobile env:create --environment production --name EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID --value "$client_id" --visibility sensitive --non-interactive || return 1
      ok "Saved EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID (production)"
    else
      skipped=1
    fi
  fi
  (( skipped )) && return 2
  return 0
}

# ---------------------------------------------------------------- 3. EXPO_TOKEN secret

expo_token_valid() { # token
  local out
  out="$(EXPO_TOKEN="$1" eas_in_mobile project:info 2>/dev/null || true)"
  grep -q "$EXPO_FULL_NAME" <<<"$out"
}
expo_token_done() {
  (( HAVE_GH )) || { info "Can't check without gh."; return 1; }
  if ! secret_exists EXPO_TOKEN; then
    problem "The EXPO_TOKEN repository secret is missing (every EAS build and submit from GitHub needs it)" "$SELF"
    return 1
  fi
  if [[ -n "$EXPO_TOKEN_VALUE" ]]; then
    if expo_token_valid "$EXPO_TOKEN_VALUE"; then ok "EXPO_TOKEN secret exists, and the token you passed in works for $EXPO_FULL_NAME"
    else problem "The EXPO_TOKEN you passed in can't read $EXPO_FULL_NAME (revoked, expired, or another account)" "make a new one at $EXPO_TOKENS_PAGE and run $SELF"; return 1; fi
  else
    ok "EXPO_TOKEN secret exists (GitHub never shows it again; the CI dry run tests it)"
  fi
}
expo_token_run() {
  local token
  echo "   Make an access token for GitHub Actions. Either works:"
  echo "   • Robot user (keeps working if you change your password): Add robot → name it github-actions, role Developer → create its token"
  echo "   • Personal access token: Personal access tokens → Create token → name it github-actions"
  open_url "$EXPO_TOKENS_PAGE"
  prompt_secret token "   Paste the token here, or press Enter to skip:"
  [[ -n "$token" ]] || return 2
  if ! expo_token_valid "$token"; then
    echo "✗ That token can't read $EXPO_FULL_NAME (mistyped, or made under an account without access). Nothing was saved." >&2
    return 1
  fi
  ok "The token works for $EXPO_FULL_NAME"
  printf %s "$token" | set_secret_from_stdin EXPO_TOKEN || return 1
  EXPO_TOKEN_VALUE="$token"
  add BROWSER_LIST "Expo access token ($EXPO_TOKENS_PAGE)"
}

# ---------------------------------------------------------------- EAS credentials (read with the token through the Expo API)

CREDS=""; CREDS_READ=0
read_eas_credentials() {
  CREDS=""; CREDS_READ=0
  [[ -n "$EXPO_TOKEN_VALUE" ]] && (( HAVE_TSX )) || return 0
  CREDS="$(cd "$MOBILE" && EXPO_TOKEN="$EXPO_TOKEN_VALUE" "$ROOT/node_modules/.bin/tsx" scripts/checkReleaseAccess.ts expo --keys 2>/dev/null || true)"
  grep -q '^@token=ok' <<<"$CREDS" && CREDS_READ=1
  return 0
}
cred() { grep "^@$1=" <<<"$CREDS" | head -n1 | cut -d= -f2-; }
need_creds_note() {
  if [[ -n "$EXPO_TOKEN_VALUE" ]]; then
    info "Couldn't read the EAS credentials with that token: $(grep -m1 '^✗' <<<"$CREDS" | sed 's/^✗ //')"
  else
    info "Can't read the EAS credentials without a token. To check them here: EXPO_TOKEN=<token> $CHECK_CMD (or use the CI dry run)."
  fi
}

eas_build_creds_done() {
  if (( ! CREDS_READ )); then need_creds_note; (( CHECK )) && return 0; return 1; fi
  local ok_all=0
  if [[ -n "$(cred iosBuild)" ]]; then ok "EAS has the iOS App Store distribution certificate and provisioning profile"
  else problem "EAS has no iOS App Store build credentials" "cd apps/mobile && eas credentials --platform ios → production → Build Credentials → All"; ok_all=1; fi
  if [[ -n "$(cred androidKeystore)" ]]; then ok "EAS has the default Android keystore"
  else problem "EAS has no default Android keystore" "cd apps/mobile && eas credentials --platform android → production → Keystore"; ok_all=1; fi
  return $ok_all
}
eas_build_creds_run() {
  if (( ! CREDS_READ )); then
    if ask "   Open 'eas credentials' to look at the build credentials yourself?" n; then
      eas_in_mobile credentials --platform ios || true
      eas_in_mobile credentials --platform android || true

    fi
    return 2
  fi
  if [[ -z "$(cred iosBuild)" ]]; then
    echo "   In the menu: production → \"Build Credentials: Manage everything needed to build your project\" → \"All: Set up all the required credentials to build your project\" (signs in to your Apple account)."
    eas_in_mobile credentials --platform ios || true
  fi
  if [[ -z "$(cred androidKeystore)" ]]; then
    echo "   In the menu: production → \"Keystore: Manage everything needed to build your project\" → \"Set up a new keystore\"."
    echo "   Only do this if the app has never been uploaded to Google Play with another key; Play rejects uploads signed with a new key."
    ask "   Continue?" n || return 2
    eas_in_mobile credentials --platform android || true
  fi
  read_eas_credentials
  [[ -n "$(cred iosBuild)" && -n "$(cred androidKeystore)" ]] || { echo "✗ EAS still lacks build credentials." >&2; return 1; }
}

# ---------------------------------------------------------------- 4. App Store Connect API key → GitHub

ASC_P8_PATH=""; ASC_KEY_ID=""
asc_secrets_done() {
  (( HAVE_GH )) || { info "Can't check without gh."; return 1; }
  local missing=() name app_id
  for name in ASC_API_KEY_ID ASC_API_ISSUER_ID ASC_API_KEY_P8; do secret_exists "$name" || missing+=("$name secret"); done
  app_id="$(variable_value ASC_APP_ID)"
  [[ -n "$app_id" ]] || missing+=("ASC_APP_ID variable")
  if (( ${#missing[@]} == 0 )); then
    ok "ASC_API_KEY_ID, ASC_API_ISSUER_ID, ASC_API_KEY_P8 secrets and ASC_APP_ID variable ($app_id) are set"
    return 0
  fi
  problem "Missing on GitHub: $(join "${missing[@]}") (ASC_APP_ID: iOS submissions fail without it; the key: the release waits a blind 45 minutes for TestFlight)" "$SELF"
  return 1
}
asc_secrets_run() {
  local issuer app_id p8 candidate
  echo "   1. Create an App Store Connect API key (only the Account Holder or an Admin can):"
  echo "      App Store Connect → Users and Access → Integrations → App Store Connect API → Team Keys → Generate API Key (or +)"
  echo "      Name: GitHub release · Access: App Manager → Generate → Download API Key (the .p8 downloads only once)"
  open_url "$ASC_KEYS_PAGE"
  echo "      The Issuer ID is shown above the keys table; the Key ID is in the key's row."
  echo "   2. The app's Apple ID: App Store Connect → Apps → Angelia → App Information (under General) → Apple ID (a number)"
  echo "      $ASC_APPS_PAGE"
  wait_user "   Have the Key ID, Issuer ID, .p8 file and Apple ID ready?" || return 2
  prompt ASC_KEY_ID "   Key ID (10 characters):"
  [[ "$ASC_KEY_ID" =~ ^[A-Z0-9]{10}$ ]] || { echo "✗ A Key ID is 10 capital letters and digits." >&2; return 1; }
  prompt issuer "   Issuer ID:"
  [[ "$issuer" =~ ^[0-9a-f-]{36}$ ]] || { echo "✗ An Issuer ID looks like 69a6de70-…-…; copy it from above the keys table." >&2; return 1; }
  candidate=""
  for p8 in "$MOBILE/AuthKey_$ASC_KEY_ID.p8" "$HOME/Downloads/AuthKey_$ASC_KEY_ID.p8"; do [[ -f "$p8" ]] && { candidate="$p8"; break; }; done
  prompt ASC_P8_PATH "   Path to AuthKey_$ASC_KEY_ID.p8:" "$candidate"
  ASC_P8_PATH="${ASC_P8_PATH/#\~/$HOME}"
  [[ -f "$ASC_P8_PATH" ]] || { echo "✗ No file at $ASC_P8_PATH." >&2; return 1; }
  prompt app_id "   Apple ID of the app:" "$(variable_value ASC_APP_ID)"
  [[ "$app_id" =~ ^[0-9]+$ ]] || { echo "✗ The Apple ID is a number, e.g. 6741234567." >&2; return 1; }

  echo "   Checking the key against App Store Connect…"
  (cd "$MOBILE" && ASC_API_KEY_ID="$ASC_KEY_ID" ASC_API_ISSUER_ID="$issuer" ASC_API_KEY_P8_PATH="$ASC_P8_PATH" ASC_APP_ID="$app_id" \
    "$ROOT/node_modules/.bin/tsx" scripts/checkReleaseAccess.ts asc) || { echo "  Nothing was saved." >&2; return 1; }

  printf %s "$ASC_KEY_ID" | set_secret_from_stdin ASC_API_KEY_ID || return 1
  printf %s "$issuer" | set_secret_from_stdin ASC_API_ISSUER_ID || return 1
  set_secret_from_stdin ASC_API_KEY_P8 <"$ASC_P8_PATH" || return 1
  run_quiet gh variable set ASC_APP_ID --repo "$REPO" --body "$app_id" || return 1
  ok "Set the ASC_APP_ID repository variable to $app_id"
  add BROWSER_LIST "App Store Connect API key ($ASC_KEYS_PAGE)"
  echo "   Keep the .p8 in your password manager; App Store Connect won't let you download it again."
}

# ---------------------------------------------------------------- 5. App Store Connect key on EAS

eas_asc_done() {
  if (( ! CREDS_READ )); then need_creds_note; (( CHECK )) && return 0; return 1; fi
  local key; key="$(cred ascKey)"
  if [[ -n "$key" ]]; then ok "EAS submits to TestFlight with App Store Connect API key $key"; return 0; fi
  problem "EAS has no App Store Connect API key for submissions (PR builds and the release can't reach TestFlight)" "$SELF"
  return 1
}
eas_asc_run() {
  if (( ! CREDS_READ )); then ask "   Couldn't check whether EAS already has an App Store Connect key. Set one up now?" n || return 2; fi
  echo "   EAS keeps its own copy of the key to submit from its servers. In the menu that opens:"
  echo "   production → \"App Store Connect: Manage your API Key\" → \"Set up your project to use an API Key for EAS Submit\""
  echo "   → if it offers keys already on your Expo account, pick the one above; otherwise \"[Add a new key]\" and answer No to"
  echo "     generating one, then give it: ${ASC_P8_PATH:-the AuthKey_<KEY ID>.p8 path}, Key ID ${ASC_KEY_ID:-<KEY ID>}, Team key, and the Issuer ID."
  ask "   Open 'eas credentials --platform ios' now?" y || return 2
  eas_in_mobile credentials --platform ios || true
  read_eas_credentials
  if (( CREDS_READ )) && [[ -z "$(cred ascKey)" ]]; then echo "✗ EAS still has no submission key for iOS." >&2; return 1; fi
  (( CREDS_READ )) || return 2
}

# ---------------------------------------------------------------- 6. Google Play service account on EAS

eas_play_done() {
  if (( ! CREDS_READ )); then need_creds_note; (( CHECK )) && return 0; return 1; fi
  local key; key="$(cred playKey)"
  if [[ -n "$key" ]]; then ok "EAS submits to Google Play as $key"; return 0; fi
  problem "EAS has no Google service account key for Play submissions (Android builds can't reach the internal track)" "$SELF"
  return 1
}
play_sa_email() { echo "$PLAY_SA_NAME@$PROJECT.iam.gserviceaccount.com"; }
eas_play_run() {
  local key_path="" email created_key=0 out answer
  if (( ! CREDS_READ )); then ask "   Couldn't check whether EAS already has a Google Play key. Set one up now?" n || return 2; fi
  prompt key_path "   Already have a JSON key for a service account with Play Console access? Its path (Enter to create one now):"
  key_path="${key_path/#\~/$HOME}"
  if [[ -z "$key_path" ]]; then
    (( HAVE_GCLOUD )) || { echo "✗ Creating the service account needs a signed-in gcloud." >&2; return 1; }
    email="$(play_sa_email)"
    run_quiet gcloud services enable androidpublisher.googleapis.com --project="$PROJECT" || return 1
    ok "The Google Play Android Developer API is on in $PROJECT"
    if gcloud iam service-accounts describe "$email" --project="$PROJECT" >/dev/null 2>&1; then
      ok "Service account $email already exists"
    else
      run_quiet gcloud iam service-accounts create "$PLAY_SA_NAME" --project="$PROJECT" --display-name="EAS Submit to Google Play" || return 1
      ok "Created service account $email"
    fi
    echo "   Invite it in the Play Console (the one step Google only offers in the browser):"
    echo "   Play Console → Users and permissions → Invite new users → Email address: $email"
    echo "   → App permissions → Add app → Angelia, then tick:"
    echo "     App access: View app information (read-only) · Draft apps: Edit and delete draft apps"
    echo "     Releases: Release to production, exclude devices, and use Play App Signing; Release apps to testing tracks;"
    echo "               Manage testing tracks and edit tester lists · Store presence: Manage store presence"
    echo "   → Apply → Invite user"
    open_url "$PLAY_USERS_PAGE"
    wait_user "   Invited?" || return 2
    add BROWSER_LIST "Play Console invite for $email ($PLAY_USERS_PAGE)"
    key_path="$WORK/play-key.json"
    if ! out="$(gcloud iam service-accounts keys create "$key_path" --iam-account="$email" --project="$PROJECT" 2>&1)"; then
      if grep -q disableServiceAccountKeyCreation <<<"$out"; then
        echo "✗ Your organization blocks service account keys (iam.disableServiceAccountKeyCreation). An Organization Policy Administrator can allow them for this project:" >&2
        echo "  gcloud resource-manager org-policies disable-enforce iam.disableServiceAccountKeyCreation --project=$PROJECT" >&2
      else
        echo "$out" >&2
      fi
      return 1
    fi
    chmod 600 "$key_path"
    created_key=1
    ok "Created a JSON key for $email (kept in a private temp folder, deleted when this script ends)"
  fi
  [[ -f "$key_path" ]] || { echo "✗ No file at $key_path." >&2; return 1; }
  while ! (cd "$MOBILE" && PLAY_KEY_PATH="$key_path" "$ROOT/node_modules/.bin/tsx" scripts/checkReleaseAccess.ts play); do
    printf '   A new invite can take a few minutes to apply. Enter to try again, s to continue anyway, q to stop: '
    read -r answer || true
    [[ "$answer" =~ ^[Ss] ]] && break
    [[ "$answer" =~ ^[Qq] ]] && return 1
  done
  echo "   Now give the key to EAS. In the menu that opens:"
  echo "   production → \"Google Service Account\" → \"Manage your Google Service Account Key for Play Store Submissions\""
  echo "   → \"Set up a Google Service Account Key for Play Store Submissions\" → upload a new key → path: $key_path"
  echo "   EAS may first say \"Oops! Looks like you uploaded a google-services.json\": that's the app's Firebase config it"
  echo "   found in the project, not a problem. At \"Path to Google Service Account file\" type the path above (the"
  echo "   api-000….json text there is only a placeholder). Then Go back until you can Exit."
  ask "   Open 'eas credentials --platform android' now?" y || return 2
  eas_in_mobile credentials --platform android || true
  (( created_key )) && info "The temp copy of the key is deleted when this script ends; EAS keeps its own copy."
  read_eas_credentials
  if (( CREDS_READ )) && [[ -z "$(cred playKey)" ]]; then echo "✗ EAS still has no Play submission key." >&2; return 1; fi
  (( CREDS_READ )) || return 2
}

# ---------------------------------------------------------------- 7. Firebase deploy service account

CI_SA=""
# The account whose key is in FIREBASE_SERVICE_ACCOUNT_ANGELIA_020726: the web deploys use the same secret, so the latest
# live Hosting release made by a service account names it.
find_ci_sa() {
  [[ -n "$CI_SA" ]] && return 0
  local token
  token="$(gcloud auth print-access-token 2>/dev/null)" || return 1
  CI_SA="$(curl -sf -H "Authorization: Bearer $token" -H "x-goog-user-project: $PROJECT" \
    "https://firebasehosting.googleapis.com/v1beta1/sites/$PROJECT/channels/live/releases?pageSize=25" 2>/dev/null \
    | node -e 'let s="";process.stdin.on("data",(d)=>{s+=d;}).on("end",()=>{try{const r=(JSON.parse(s).releases||[]).map((x)=>{return (x.releaseUser||{}).email||"";}).find((e)=>{return e.endsWith(".gserviceaccount.com");});process.stdout.write(r||"");}catch{}});' || true)"
  [[ -n "$CI_SA" ]]
}
sa_roles() { gcloud projects get-iam-policy "$PROJECT" --flatten='bindings[].members' --filter="bindings.members:serviceAccount:$1" --format='value(bindings.role)' 2>/dev/null; }
missing_ci_roles() {
  local have role
  have="$(sa_roles "$CI_SA")"
  grep -qx roles/owner <<<"$have" && return 0
  for role in "${CI_ROLES[@]}"; do grep -qx "$role" <<<"$have" || echo "$role"; done
}
ci_sa_done() {
  (( HAVE_GH )) || { info "Can't check without gh."; return 1; }
  if ! secret_exists "$FIREBASE_SECRET"; then
    problem "The $FIREBASE_SECRET repository secret is missing (backend deploy, version gate and web deploys need it)" "$SELF"
    return 1
  fi
  (( HAVE_GCLOUD )) || { info "$FIREBASE_SECRET exists; can't check its roles without a signed-in gcloud."; return 1; }
  if ! find_ci_sa; then
    problem "Couldn't tell which service account $FIREBASE_SECRET holds (no live Hosting release by a service account)" "$SELF asks you"
    return 1
  fi
  local missing
  missing="$(missing_ci_roles)"
  if [[ -z "$missing" ]]; then
    ok "$FIREBASE_SECRET exists; its account $CI_SA has every role the release uses"
    return 0
  fi
  problem "$CI_SA (in $FIREBASE_SECRET) lacks: $(tr '\n' ' ' <<<"$missing" | sed 's/ *$//; s/ /, /g')" "$SELF grants them"
  return 1
}
ci_sa_run() {
  (( HAVE_GCLOUD )) || { echo "✗ Granting roles needs a signed-in gcloud." >&2; return 1; }
  if ! secret_exists "$FIREBASE_SECRET"; then
    local email key="$WORK/firebase-ci-key.json"
    prompt email "   Service account to deploy as (it gets a new key):" "firebase-adminsdk-fbsvc@$PROJECT.iam.gserviceaccount.com"
    gcloud iam service-accounts keys create "$key" --iam-account="$email" --project="$PROJECT" >/dev/null 2>&1 \
      || { echo "✗ Couldn't create a key for $email. Run: gcloud iam service-accounts keys create key.json --iam-account=$email --project=$PROJECT" >&2; return 1; }
    set_secret_from_stdin "$FIREBASE_SECRET" <"$key" || return 1
    CI_SA="$email"
  fi
  if ! find_ci_sa; then
    gcloud iam service-accounts list --project="$PROJECT" --format='value(email)'
    prompt CI_SA "   Which of these is the account in $FIREBASE_SECRET?"
  else
    ask "   The web deploys run as $CI_SA. Is that the account in $FIREBASE_SECRET?" y || prompt CI_SA "   Its email:"
  fi
  local role
  for role in $(missing_ci_roles); do
    run_quiet gcloud projects add-iam-policy-binding "$PROJECT" --member="serviceAccount:$CI_SA" --role="$role" --condition=None --quiet || return 1
    ok "Granted $role to $CI_SA"
  done
}

# `eas build` on a GitHub runner reads the app config before uploading, and the config points at the Firebase
# app files, which aren't in git. The workflows write them from these secrets (base64 of the files here).
CI_FILE_SECRETS=(GOOGLE_SERVICE_INFO_PLIST_B64:GoogleService-Info.plist GOOGLE_SERVICES_JSON_B64:google-services.json)
ci_files_done() {
  (( HAVE_GH )) || { info "Can't check without gh."; return 1; }
  local entry missing=()
  for entry in "${CI_FILE_SECRETS[@]}"; do secret_exists "${entry%%:*}" || missing+=("${entry%%:*}"); done
  if (( ${#missing[@]} == 0 )); then ok "GitHub has the Firebase app files for CI builds"; return 0; fi
  problem "Missing repository secrets for CI builds: $(join "${missing[@]}")" "$SELF saves them from the files in apps/mobile"
  return 1
}
ci_files_run() {
  local entry name file
  for entry in "${CI_FILE_SECRETS[@]}"; do
    name="${entry%%:*}"; file="$MOBILE/${entry#*:}"
    secret_exists "$name" && continue
    [[ -f "$file" ]] || { echo "✗ $file is missing: download it from the Firebase console (Project settings → Your apps)." >&2; return 1; }
    base64 <"$file" | tr -d '\n' | set_secret_from_stdin "$name" || return 1
  done
}

# The deploy account can't turn APIs on, and `firebase deploy` stops when one it needs is off (the first
# CI release stopped on cloudbilling.googleapis.com). An owner turns them on once, here.
DEPLOY_APIS=(cloudbilling.googleapis.com cloudfunctions.googleapis.com cloudbuild.googleapis.com
  artifactregistry.googleapis.com cloudscheduler.googleapis.com run.googleapis.com eventarc.googleapis.com
  pubsub.googleapis.com storage.googleapis.com firestore.googleapis.com firebaserules.googleapis.com
  firebasestorage.googleapis.com firebaseextensions.googleapis.com)
missing_deploy_apis() {
  local enabled api
  enabled="$(gcloud services list --enabled --project="$PROJECT" --format='value(config.name)' 2>/dev/null)" || return 2
  for api in "${DEPLOY_APIS[@]}"; do grep -qx "$api" <<<"$enabled" || echo "$api"; done
}
deploy_apis_done() {
  (( HAVE_GCLOUD )) || { info "Can't check the Google Cloud APIs without a signed-in gcloud."; return 1; }
  local missing rc=0
  missing="$(missing_deploy_apis)" || rc=$?
  if (( rc )); then problem "Couldn't list the APIs enabled on $PROJECT" "gcloud services list --enabled --project=$PROJECT"; return 1; fi
  if [[ -z "$missing" ]]; then ok "Every Google Cloud API the backend deploy uses is on"; return 0; fi
  problem "APIs the backend deploy needs are off: $(tr '\n' ' ' <<<"$missing" | sed 's/ *$//; s/ /, /g')" "$SELF turns them on"
  return 1
}
deploy_apis_run() {
  (( HAVE_GCLOUD )) || { echo "✗ Turning on APIs needs a signed-in gcloud (as a project owner)." >&2; return 1; }
  local missing
  missing="$(missing_deploy_apis)" || return 1
  [[ -z "$missing" ]] && return 0
  # shellcheck disable=SC2086
  run_quiet gcloud services enable $missing --project="$PROJECT" || return 1
  ok "Turned on: $(tr '\n' ' ' <<<"$missing" | sed 's/ *$//; s/ /, /g')"
}

# ---------------------------------------------------------------- 8. Release preflight (what the workflow checks before building)

DEFAULT_BRANCH=""
WORKFLOW_ON_DEFAULT=0
remote_tag() { # prints yes, no or error
  local rc=0
  git ls-remote --exit-code --tags origin "refs/tags/$1" >/dev/null 2>&1 || rc=$?
  case $rc in 0) echo yes ;; 2) echo no ;; *) echo error ;; esac
}
preflight_done() {
  local failed=0 config_version constant_version tag whats_new_out
  local open_tasks
  open_tasks="$(grep -E '^- \[ \]' "$MOBILE/RELEASE_TASKS.md" 2>/dev/null || true)"
  if [[ -n "$open_tasks" ]]; then
    info "Open items in RELEASE_TASKS.md (steps a person still owes for merged changes):"
    sed -E 's/^- \[ \] /    • /' <<<"$open_tasks" | cut -c1-220
  else
    ok "RELEASE_TASKS.md has no open items"
  fi
  config_version="$(grep -oE "version: '[0-9]+\.[0-9]+\.[0-9]+'" "$MOBILE/app.config.js" | head -1 | grep -oE "[0-9]+\.[0-9]+\.[0-9]+" || true)"
  constant_version="$(grep -oE "APP_VERSION = '[0-9]+\.[0-9]+\.[0-9]+'" "$MOBILE/src/models/constants.ts" | grep -oE "[0-9]+\.[0-9]+\.[0-9]+" || true)"
  if [[ -n "$config_version" && "$config_version" == "$constant_version" ]]; then
    ok "app.config.js and APP_VERSION agree on $config_version"
  else
    problem "app.config.js version ($config_version) and APP_VERSION in src/models/constants.ts ($constant_version) differ; the release stops at its first step" "make them match"
    failed=1
  fi
  if (( HAVE_TSX )); then
    if whats_new_out="$(cd "$MOBILE" && APP_VERSION="$config_version" "$ROOT/node_modules/.bin/tsx" scripts/checkWhatsNew.ts 2>&1)"; then
      ok "${whats_new_out#✓ }"
    else
      problem "${whats_new_out#✗ }" "add the release to WHATS_NEW in apps/mobile/src/constants/whatsNew.ts"
      failed=1
    fi
  fi
  if (( HAVE_GH )); then
    tag="mobile-v$config_version"
    case "$(remote_tag "$tag")" in
      yes) info "$tag is already tagged: a merge now pools for the next release, or ships over the air if its PR is labeled ota (bump the version to release)." ;;
      no) info "$tag isn't tagged yet: the next merge to main is a release: store builds, then the version gate for $config_version." ;;
      *) info "Couldn't reach origin to look up tags (offline, or git can't authenticate)." ;;
    esac
    case "$(remote_tag mobile-backend-deployed)" in
      yes) info "mobile-backend-deployed exists: the next release deploys only rules / indexes / Functions changed since it." ;;
      no) info "No mobile-backend-deployed tag yet: the first release deploys Firestore rules, indexes, Storage rules and every Function." ;;
    esac
    DEFAULT_BRANCH="$(gh repo view "$REPO" --json defaultBranchRef --jq .defaultBranchRef.name 2>/dev/null || echo main)"
    local workflow
    workflow="$(gh api -H 'Accept: application/vnd.github.raw+json' "repos/$REPO/contents/.github/workflows/mobile-release.yml?ref=$DEFAULT_BRANCH" 2>/dev/null || true)"
    if grep -q 'dry_run' <<<"$workflow"; then
      WORKFLOW_ON_DEFAULT=1
      ok "mobile-release.yml (with the dry run) is on $DEFAULT_BRANCH"
    else
      info "mobile-release.yml with the dry run isn't on $DEFAULT_BRANCH yet; it can run once its PR merges."
    fi
  fi
  if node -e 'JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"))' "$MOBILE/eas.json" 2>/dev/null; then
    ok "eas.json is valid JSON"
  else
    problem "apps/mobile/eas.json isn't valid JSON" "fix the syntax"; failed=1
  fi
  if (( HAVE_EAS && HAVE_TSX )); then
    local platform
    for platform in ios android; do
      if eas_in_mobile config --platform "$platform" --profile production --non-interactive --json >"$WORK/config-$platform.json" 2>"$WORK/config-$platform.err"; then
        ok "eas config resolves the production profile for $platform"
      else
        problem "eas config can't resolve the production profile for $platform: $(grep -vE '^\s*$|eas-cli|upgrade|outdated|★' "$WORK/config-$platform.err" | head -n2 | tr '\n' ' ')" "cd apps/mobile && eas config --platform $platform --profile production"
        failed=1
      fi
    done
  else
    info "Skipped resolving eas.json + app.config.js (needs eas and npm ci)."
  fi
  return $failed
}
preflight_run() { return 1; }

# ---------------------------------------------------------------- 9. Over-the-air updates (EAS Update)

# Read-only. Reports the update setup and what the next merge to main would do (build or update).
ota_done() {
  local failed=0 cfg_out policy url project_id kind text fix
  project_id="$(config_project_id)"
  if [[ -x "$ROOT/node_modules/.bin/expo" ]]; then
    cfg_out="$(cd "$MOBILE" && "$ROOT/node_modules/.bin/expo" config --json --type public 2>/dev/null || true)"
    {
      read -r policy
      read -r url
    } < <(node -e 'const s=require("fs").readFileSync(0,"utf8");try{const j=JSON.parse(s.slice(s.indexOf("{")));console.log((j.runtimeVersion&&j.runtimeVersion.policy)||"none");console.log((j.updates&&j.updates.url)||"none")}catch(e){console.log("unreadable");console.log("unreadable")}' <<<"$cfg_out")
    if [[ "$policy" == "fingerprint" ]]; then
      ok "runtimeVersion policy is fingerprint: an update reaches exactly the builds with the same native code"
    else
      problem "runtimeVersion policy is '$policy', not fingerprint, so updates are tied to the wrong builds (the release workflow assumes fingerprint)" "set runtimeVersion: { policy: 'fingerprint' } in app.config.js"
      failed=1
    fi
    if [[ -n "$project_id" && "$url" == *"$project_id" ]]; then
      ok "updates.url points at the EAS project"
    else
      problem "updates.url ($url) doesn't end in the EAS project id ($project_id)" "set updates.url to https://u.expo.dev/$project_id in app.config.js"
      failed=1
    fi
  else
    info "Skipped the runtime version check (needs npm ci)."
  fi

  if (( HAVE_EAS )) && eas_in_mobile channel:list --json --non-interactive >"$WORK/channels.json" 2>/dev/null; then
    while IFS='|' read -r kind text fix; do
      case "$kind" in
        ok) ok "$text" ;;
        info) info "$text" ;;
        problem) problem "$text" "$fix"; failed=1 ;;
      esac
    done < <(node -e '
      const s=require("fs").readFileSync(process.argv[1],"utf8");
      const j=JSON.parse(s.slice(s.search(/[\[{]/)));
      const by=Object.fromEntries(j.currentPage.map((c)=>[c.name,c]));
      for(const name of ["development","preview","production"]){
        const c=by[name];
        if(!c){console.log("problem|EAS channel "+name+" doesn'"'"'t exist (builds with that profile get no updates)|cd apps/mobile && eas channel:create "+name);continue}
        let m;try{m=JSON.parse(c.branchMapping).data}catch(e){m=[]}
        const names=m.map((x)=>(c.updateBranches.find((b)=>b.id===x.branchId)||{}).name);
        if(names.length!==1||names[0]!==name)console.log("problem|channel "+name+" points at "+(names.join(", ")||"no branch")+", not the branch "+name+"|cd apps/mobile && eas channel:edit "+name+" --branch "+name);
        else console.log("ok|channel "+name+" → branch "+name);
        if(c.isPaused)console.log(name==="production"?"problem|The production channel is paused, so no device is served updates|cd apps/mobile && eas channel:resume production":"info|channel "+name+" is paused");
      }
      const b=by.production&&by.production.updateBranches[0];
      const g=b&&b.updateGroups[0];
      if(g)console.log("info|Latest update on production: \""+g[0].message+"\", runtime "+g[0].runtimeVersion+", "+String(g[0].createdAt).slice(0,10)+" (it reaches only builds with that exact runtime version)");
      else console.log("info|No update has been published to production yet");
    ' "$WORK/channels.json")
  else
    info "Skipped the channel check (needs a signed-in eas)."
  fi

  if (( HAVE_EAS )); then
    local native_out native_rc=0 config_version
    info "Comparing this checkout's native fingerprint with the production builds (about 20 seconds)…"
    native_out="$(bash "$MOBILE/scripts/releaseOta.sh" --check 2>&1)" || native_rc=$?
    sed 's/^/  /' <<<"$native_out"
    case $native_rc in
      0|10) ;;
      *) problem "Couldn't compare the native fingerprint with the production builds" "bash apps/mobile/scripts/releaseOta.sh --check"; failed=1 ;;
    esac
    config_version="$(grep -oE "version: '[0-9]+\.[0-9]+\.[0-9]+'" "$MOBILE/app.config.js" | head -1 | grep -oE "[0-9]+\.[0-9]+\.[0-9]+" || true)"
    if (( native_rc == 0 )); then
      info "An update could ship from this checkout: a PR labeled ota would ship as the next update of $config_version. Without the label it pools for the next release (and a new version, with no mobile-v$config_version tag yet, always builds)."
    elif (( native_rc == 10 )); then
      info "Native code (or the version) changed since the last store build: an ota PR from this checkout would fail the release until the version is bumped. A version bump builds and submits new binaries."
    fi
  fi
  return $failed
}

# ---------------------------------------------------------------- run

if (( CHECK )); then echo "Read-only check: nothing below changes anything."; fi
check_tools
if (( CHECK && ${#PROBLEMS} > 0 )); then echo "  (Some checks below are skipped until the sign-ins above work.)"; fi

step "EAS project link" eas_link_done eas_link_run
step "EAS production environment variables" eas_env_done eas_env_run
step "EXPO_TOKEN GitHub secret" expo_token_done expo_token_run
if (( ! CHECK )) && [[ -z "$EXPO_TOKEN_VALUE" ]] && (( HAVE_EAS )); then
  echo
  echo "To check the EAS credentials, this needs an Expo token for a moment (any token with access to $EXPO_FULL_NAME; it isn't saved)."
  prompt_secret EXPO_TOKEN_VALUE "Paste one, or press Enter to skip those checks:"
  if [[ -n "$EXPO_TOKEN_VALUE" ]] && ! expo_token_valid "$EXPO_TOKEN_VALUE"; then
    info "That token can't read $EXPO_FULL_NAME, so the EAS credential checks are skipped."
    EXPO_TOKEN_VALUE=""
  fi
fi
read_eas_credentials
step "EAS build credentials" eas_build_creds_done eas_build_creds_run
step "App Store Connect API key (GitHub secrets + ASC_APP_ID)" asc_secrets_done asc_secrets_run
step "App Store Connect key on EAS" eas_asc_done eas_asc_run
step "Google Play service account on EAS" eas_play_done eas_play_run
step "Firebase deploy service account and roles" ci_sa_done ci_sa_run
step "Google Cloud APIs the backend deploy uses" deploy_apis_done deploy_apis_run
step "Firebase app files for CI builds (GitHub secrets)" ci_files_done ci_files_run
CURRENT="Release preflight"
echo
echo "── Release preflight"
preflight_done || true
CURRENT="Over-the-air updates"
echo
echo "── Over-the-air updates (EAS Update)"
ota_done || true

DRY_RUN_CMD="gh workflow run mobile-release.yml --repo $REPO --ref ${DEFAULT_BRANCH:-main} -f dry_run=true && sleep 5 && gh run watch --repo $REPO \$(gh run list --repo $REPO --workflow mobile-release.yml --limit 1 --json databaseId --jq '.[0].databaseId')"

echo
echo "Summary"
if (( CHECK )); then
  if [[ -z "$PROBLEMS" ]]; then
    echo "✓ Nothing missing that this machine can see."
  else
    echo "To fix:"; printf '%s' "$PROBLEMS" | sed 's/^/  ✗ /'
  fi
  if (( WORKFLOW_ON_DEFAULT )); then
    echo "The CI dry run tests the secrets themselves (GitHub never shows them back) and builds nothing:"
    echo "  $DRY_RUN_CMD"
  fi
  [[ -z "$PROBLEMS" ]]
  exit $?
fi

[[ -n "$DONE_LIST" ]] && { echo "Done:"; printf '%s' "$DONE_LIST" | sed 's/^/  ✓ /'; }
[[ -n "$SKIPPED_LIST" ]] && { echo "Skipped for now (run $SELF again to finish them):"; printf '%s' "$SKIPPED_LIST" | sed 's/^/  • /'; }
[[ -n "$BROWSER_LIST" ]] && { echo "Browser steps you did (verified from here where possible):"; printf '%s' "$BROWSER_LIST" | sed 's/^/  • /'; }
if [[ -n "$PROBLEMS" ]]; then echo "Still open:"; printf '%s' "$PROBLEMS" | sed 's/^/  ✗ /'; fi
if (( WORKFLOW_ON_DEFAULT )); then
  if ask "Start the release workflow's dry run now? It checks every secret from GitHub and builds, submits and deploys nothing." y; then
    CURRENT="CI dry run"
    gh workflow run mobile-release.yml --repo "$REPO" --ref "$DEFAULT_BRANCH" -f dry_run=true
    sleep 5
    gh run watch --repo "$REPO" "$(gh run list --repo "$REPO" --workflow mobile-release.yml --limit 1 --json databaseId --jq '.[0].databaseId')" --exit-status
  else
    echo "Run it later with: $DRY_RUN_CMD"
  fi
else
  echo "Once mobile-release.yml is merged, test everything from GitHub (builds nothing): gh workflow run mobile-release.yml -f dry_run=true"
fi
echo "Check any time (read-only): $CHECK_CMD"
