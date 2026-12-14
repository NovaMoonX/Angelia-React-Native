#!/usr/bin/env bash
# Emails the owner when someone asks to delete their account (docs/2026/12/13/ACCOUNT_DELETION.md).
# The Cloud Function `onAccountDeletionRequested` writes one log line, `account_deletion_requested`, for each
# request. This script creates what turns that line into an email, in Google Cloud Monitoring:
#   1. an email notification channel (an existing one for the same address is reused), and
#   2. a log-based alerting policy on the marker, sending to that channel.
# Run it once after the Function is deployed (the release does that). It asks for the email address; none is stored.
# Safe to re-run: it finds what exists and creates only what is missing. It uses gcloud only, no keys or secrets.
#   npm run release:setup-deletion-alert           ask for the address, then create what is missing
#   npm run release:setup-deletion-alert -- --check   print what exists and what it would create; changes nothing
#   npm run release:setup-deletion-alert -- --email you@example.com   skip the question
set -Eeuo pipefail

PROJECT=angelia-020726
POLICY_NAME="Angelia: account deletion requested"
CHANNEL_NAME="Angelia owner email"
MARKER=account_deletion_requested
# A log-based alert can notify at most once per period (300s is the shortest Google allows). A second request inside
# five minutes is not lost: it is still in the logs and in `npm run account-deletion -- list --production`.
RATE_LIMIT=300s
AUTO_CLOSE=604800s

CHECK=0
EMAIL=""
while (( $# > 0 )); do
  case "$1" in
    --check) CHECK=1 ;;
    --email) shift; EMAIL="${1:-}"; [[ -n "$EMAIL" ]] || { echo "✗ --email needs an address." >&2; exit 1; } ;;
    -h|--help) sed -n '2,11p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "✗ Unknown option $1. Use --check, --email <address>, or nothing." >&2; exit 1 ;;
  esac
  shift
done

ok() { echo "✓ $*"; }
info() { echo "• $*"; }
would() { echo "+ would create: $*"; }
fail() { echo "✗ $1" >&2; [[ -n "${2:-}" ]] && echo "  → $2" >&2; exit 1; }

command -v gcloud >/dev/null 2>&1 || fail "gcloud is not installed." "brew install --cask gcloud-cli, then run gcloud auth login."

ACCOUNT="$(gcloud auth list --filter=status:ACTIVE --format='value(account)' 2>/dev/null | head -n 1 || true)"
[[ -n "$ACCOUNT" ]] || fail "Not signed in to gcloud." "Run gcloud auth login, then run this again."
info "Signed in as $ACCOUNT, project $PROJECT."

WORK="$(mktemp -d "${TMPDIR:-/tmp}/deletion-alert.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT
ERR="$WORK/err"

# Runs gcloud, keeping its error text for a clear message instead of a bare exit code.
g() { gcloud "$@" --project="$PROJECT" 2>"$ERR" || { echo "✗ gcloud $* failed:" >&2; sed 's/^/  /' "$ERR" >&2; return 1; }; }

# The channel commands are still beta; policies are GA.
if ! gcloud beta monitoring channels list --help >/dev/null 2>&1; then
  fail "gcloud beta is not installed." "Run gcloud components install beta, then run this again."
fi

if [[ -z "$EMAIL" && $CHECK -eq 0 ]]; then
  printf 'Email address for deletion alerts: '
  read -r EMAIL || true
fi
EMAIL="$(echo "$EMAIL" | tr '[:upper:]' '[:lower:]' | tr -d '[:space:]')"
if [[ -n "$EMAIL" && ! "$EMAIL" =~ ^[^@]+@[^@]+\.[^@]+$ ]]; then
  fail "\"$EMAIL\" doesn't look like an email address."
fi
if [[ -z "$EMAIL" && $CHECK -eq 0 ]]; then
  fail "No address given." "Run this again and type the address, or pass --email you@example.com."
fi

# 1. The email channel
ALL_EMAIL_CHANNELS="$(g beta monitoring channels list --filter='type="email"' --format='value(name,labels.email_address,displayName)')" || exit 1
CHANNEL=""
if [[ -n "$EMAIL" ]]; then
  CHANNEL="$(echo "$ALL_EMAIL_CHANNELS" | awk -F'\t' -v e="$EMAIL" 'tolower($2) == e { print $1; exit }')"
fi
if [[ -n "$ALL_EMAIL_CHANNELS" ]]; then
  info "Email channels in the project (name, address, label):"
  echo "$ALL_EMAIL_CHANNELS" | sed 's/^/    /'
else
  info "No email channels in the project yet."
fi
if [[ -n "$CHANNEL" ]]; then
  ok "A channel for $EMAIL already exists, reusing it: $CHANNEL"
elif [[ -n "$EMAIL" ]]; then
  if (( CHECK )); then
    would "email channel \"$CHANNEL_NAME\" for $EMAIL"
  else
    CHANNEL="$(g beta monitoring channels create --display-name="$CHANNEL_NAME" --type=email \
      --channel-labels="email_address=$EMAIL" --format='value(name)')" || exit 1
    ok "Created the email channel for $EMAIL: $CHANNEL"
  fi
else
  info "No address given (--check): can't say whether a channel would be created or reused."
fi

# 2. The alerting policy
POLICY="$(g monitoring policies list --filter="display_name=\"$POLICY_NAME\"" --format='value(name)' | head -n 1)" || exit 1
if [[ -n "$POLICY" ]]; then
  ok "The alerting policy exists: $POLICY"
  ATTACHED="$(g monitoring policies describe "$POLICY" --format='value(notificationChannels)')" || exit 1
  info "It notifies: ${ATTACHED:-nobody}"
  if [[ -n "$CHANNEL" && "$ATTACHED" != *"$CHANNEL"* ]]; then
    if (( CHECK )); then
      would "attach the channel for $EMAIL to the existing policy"
    else
      g monitoring policies update "$POLICY" --add-notification-channels="$CHANNEL" >/dev/null || exit 1
      ok "Added the channel for $EMAIL to the policy."
    fi
  elif [[ -n "$CHANNEL" ]]; then
    ok "The policy already notifies the channel for $EMAIL."
  fi
else
  if (( CHECK )); then
    would "log-based alerting policy \"$POLICY_NAME\" on $MARKER${EMAIL:+, notifying $EMAIL}"
  else
    # conditionMatchedLog is the log-based condition; notificationRateLimit is required for it.
    # https://cloud.google.com/logging/docs/alerting/log-based-alerts
    cat >"$WORK/policy.json" <<JSON
{
  "displayName": "$POLICY_NAME",
  "documentation": {
    "content": "Someone asked to delete their Angelia account. Run: cd apps/mobile && npm run account-deletion -- list --production. Steps: docs/2026/12/13/ACCOUNT_DELETION.md. The log line holds the uid only.",
    "mimeType": "text/markdown"
  },
  "combiner": "OR",
  "conditions": [
    {
      "displayName": "Log line $MARKER",
      "conditionMatchedLog": {
        "filter": "resource.type=\"cloud_run_revision\" AND severity=WARNING AND jsonPayload.message=\"$MARKER\""
      }
    }
  ],
  "alertStrategy": {
    "notificationRateLimit": { "period": "$RATE_LIMIT" },
    "autoClose": "$AUTO_CLOSE"
  },
  "notificationChannels": ["$CHANNEL"]
}
JSON
    g monitoring policies create --policy-from-file="$WORK/policy.json" >/dev/null || exit 1
    ok "Created the alerting policy \"$POLICY_NAME\", notifying $EMAIL."
  fi
fi

if (( CHECK )); then
  echo "Nothing was changed (--check). Run without --check to create what is missing."
else
  echo "Done. To test it: ask to delete a throwaway account in the app and watch for the email (a few minutes)."
  echo "Alerting policies: https://console.cloud.google.com/monitoring/alerting?project=$PROJECT"
fi
