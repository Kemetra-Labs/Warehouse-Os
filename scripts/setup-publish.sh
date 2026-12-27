#!/usr/bin/env bash
# One-time setup for .github/workflows/publish.yml. Run it in Google Cloud Shell, signed in with the
# Google account that owns the Firebase project:
#
#   curl -fsSL https://raw.githubusercontent.com/Kemetra-Labs/Warehouse-Os/main/scripts/setup-publish.sh | bash
#
# It lets that one workflow, on main, publish without any stored key, and prepares what the app
# needs in Firebase. It publishes nothing. Running it again is safe. To move the store to another
# account, put CHANGE_OWNER=1 before `bash`, then publish.
set -Eeuo pipefail

REPO_ID=1415681806 # Kemetra-Labs/Warehouse-Os; the number cannot be taken over by a renamed repo
WORKFLOW=Kemetra-Labs/Warehouse-Os/.github/workflows/publish.yml@refs/heads/main
POOL=github
PROVIDER=warehouse-publish
SA_NAME=github-publish
DEFAULT_PROJECT=warehouse-os-dev
DB_LOCATION=europe-west1

say() { printf '\n%s\n' "$*"; }
stop() {
  printf '\n==============================\nSTOPPED: %s\n==============================\n' "$*" >&2
  exit 1
}
# The script itself may arrive on stdin (curl | bash), so answers come from the terminal.
ask() {
  local answer
  read -r -p "$1 " answer </dev/tty || stop 'No answer.'
  printf '%s' "$answer"
}

trap 'stop "Something failed (line $LINENO). Send Claude a picture of this screen."' ERR

# api METHOD URL [JSON]: prints the answer. On an HTTP error it fails and shows what Google said.
api() {
  local out
  local args=(-sS --fail-with-body -X "$1" "$2"
    -H "Authorization: Bearer $TOKEN" -H "x-goog-user-project: $PROJECT")
  if [ $# -gt 2 ]; then args+=(-H 'Content-Type: application/json' -d "$3"); fi
  for _ in 1 2 3 4 5 6; do
    if out=$(curl "${args[@]}"); then
      printf '%s' "$out"
      return 0
    fi
    # A service that was just turned on needs a moment.
    [[ "$out" == *SERVICE_DISABLED* ]] || break
    sleep "${RETRY_SECONDS:-10}"
  done
  printf '%s\n' "$out" >&2
  return 1
}

# Google needs a little time before a new account or permission works.
retry() {
  for _ in 1 2 3 4 5 6; do
    if "$@" >/dev/null 2>/tmp/setup-publish.err; then return 0; fi
    sleep "${RETRY_SECONDS:-10}"
  done
  cat /tmp/setup-publish.err >&2
  return 1
}

# mark_owner UID true|false: sets the claim, keeps the account's other ones.
mark_owner() {
  local claims
  claims=$(jq -c --arg u "$1" --argjson on "$2" \
    '([.users[]? | select(.localId == $u)][0].customAttributes // "{}" | fromjson) + {warehouseOwner: $on}' <<<"$users")
  api POST "https://identitytoolkit.googleapis.com/v1/projects/$PROJECT/accounts:update" \
    "$(jq -n --arg u "$1" --arg c "$claims" '{localId: $u, customAttributes: $c}')" >/dev/null
}

main() {
  local account number site marked sa pool_path condition apps users uid others choice op i

  account=$(gcloud config get-value account 2>/dev/null)
  [ -n "$account" ] || stop 'Not signed in to Google. Press Authorize when Google asks, then run this again.'
  say "Google account: $account"

  PROJECT=${1:-$DEFAULT_PROJECT}
  if ! number=$(gcloud projects describe "$PROJECT" --format='value(projectNumber)' 2>/dev/null) ||
    [ -z "$number" ]; then
    echo "This account cannot open the project $PROJECT. It can open:"
    gcloud projects list --format='value(projectId)' || true
    stop "Sign in with the Google account that made the Firebase project, or send Claude the list above."
  fi
  say "1/6 Project $PROJECT: turning on what is needed"
  gcloud services enable firebase.googleapis.com firebasehosting.googleapis.com \
    firebaserules.googleapis.com firestore.googleapis.com identitytoolkit.googleapis.com \
    iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com \
    cloudresourcemanager.googleapis.com serviceusage.googleapis.com \
    --project "$PROJECT" --quiet
  TOKEN=$(gcloud auth print-access-token)

  say '2/6 Database'
  if ! gcloud firestore databases describe --database='(default)' --project "$PROJECT" \
    >/dev/null 2>/tmp/setup-publish.err; then
    grep -qiE 'NOT_FOUND|does not exist' /tmp/setup-publish.err || {
      cat /tmp/setup-publish.err >&2
      stop 'Could not read the database.'
    }
    echo "There is no database yet. It will be made in $DB_LOCATION (Belgium). The place cannot be changed later."
    [ "$(ask 'Type yes to make it:')" = yes ] || stop 'No database was made.'
    gcloud firestore databases create --database='(default)' --location="$DB_LOCATION" \
      --type=firestore-native --project "$PROJECT" --quiet
  fi

  say '3/6 Web app and site'
  apps=$(api GET "https://firebase.googleapis.com/v1beta1/projects/$PROJECT/webApps?pageSize=100")
  if [ "$(jq '[.apps[]? | select((.state // "ACTIVE") == "ACTIVE")] | length' <<<"$apps")" = 0 ]; then
    op=$(api POST "https://firebase.googleapis.com/v1beta1/projects/$PROJECT/webApps" \
      '{"displayName":"Warehouse OS"}' | jq -r .name)
    for i in 1 2 3 4 5 6 7 8 9 10; do
      [ "$(api GET "https://firebase.googleapis.com/v1beta1/$op" | jq -r '.done // false')" = true ] && break
      [ "$i" = 10 ] && stop 'The web app is taking long. Run this again in a minute.'
      sleep "${RETRY_SECONDS:-3}"
    done
  fi
  site=$(api GET "https://firebasehosting.googleapis.com/v1beta1/projects/$PROJECT/sites?pageSize=100" |
    jq -r '[.sites[]? | select(.type == "DEFAULT_SITE")][0].name // empty | split("/") | last')
  if [ -z "$site" ]; then
    api POST "https://firebasehosting.googleapis.com/v1beta1/projects/$PROJECT/sites?siteId=$PROJECT" '{}' >/dev/null ||
      stop "The address $PROJECT.web.app could not be prepared."
    site=$PROJECT
  fi

  say '4/6 Google sign-in'
  if [ "$(api GET "https://identitytoolkit.googleapis.com/admin/v2/projects/$PROJECT/defaultSupportedIdpConfigs/google.com" \
    2>/dev/null | jq -r '.enabled // false' 2>/dev/null)" != true ]; then
    stop "Google sign-in is off. Open this page, choose Google, turn it on and save, then run this again:
https://console.firebase.google.com/project/$PROJECT/authentication/providers"
  fi

  say '5/6 The owner of the store'
  users=$(api GET "https://identitytoolkit.googleapis.com/v1/projects/$PROJECT/accounts:batchGet?maxResults=1000")
  marked=$(jq -c '[.users[]? | select((.customAttributes // "{}" | fromjson).warehouseOwner == true)]' <<<"$users")
  uid=
  if [ "$(jq length <<<"$marked")" = 1 ] && [ -z "${CHANGE_OWNER:-}" ]; then uid=$(jq -r '.[0].localId' <<<"$marked"); fi
  if [ -z "$uid" ]; then
    # Only a verified email counts: anybody could have typed the owner's address.
    others=$(jq -c '[.users[]? | select(.emailVerified == true and .email != null)]' <<<"$users")
    if [ -z "${CHANGE_OWNER:-}" ]; then
      uid=$(jq -r --arg e "$account" \
        '[.[] | select((.email | ascii_downcase) == ($e | ascii_downcase))][0].localId // empty' <<<"$others")
    fi
    if [ -z "$uid" ] && [ "$(jq length <<<"$others")" != 0 ]; then
      echo 'Which account opens the store?'
      jq -r 'to_entries[] | "  \(.key + 1)) \(.value.email)"' <<<"$others"
      echo "  0) $account (the one you use now)"
      choice=$(ask 'Type the number:')
      [[ "$choice" =~ ^[0-9]{1,4}$ ]] || stop 'That is not a number from the list.'
      if [ "$choice" != 0 ]; then
        uid=$(jq -r --argjson n "$choice" '.[$n - 1].localId // empty' <<<"$others")
        [ -n "$uid" ] || stop 'That is not a number from the list.'
      else
        uid=$(jq -r --arg e "$account" \
          '[.[] | select((.email | ascii_downcase) == ($e | ascii_downcase))][0].localId // empty' <<<"$others")
      fi
    fi
    if [ -z "$uid" ]; then
      # Signing in with Google later joins this same account, because the email is the same.
      uid=$(api POST "https://identitytoolkit.googleapis.com/v1/projects/$PROJECT/accounts" \
        "$(jq -n --arg e "$account" '{email: $e, emailVerified: true}')" | jq -r '.localId // empty')
      [ -n "$uid" ] || stop 'The owner account could not be made.'
    fi
    for i in $(jq -r '.[].localId' <<<"$marked"); do
      [ "$i" = "$uid" ] || mark_owner "$i" false
    done
    mark_owner "$uid" true
  fi
  api GET "https://identitytoolkit.googleapis.com/v1/projects/$PROJECT/accounts:batchGet?maxResults=1000" |
    jq -r --arg u "$uid" '.users[] | select(.localId == $u) | "The store opens for: \(.email // .localId)"'

  say '6/6 Letting GitHub publish'
  sa=$SA_NAME@$PROJECT.iam.gserviceaccount.com
  gcloud iam service-accounts describe "$sa" --project "$PROJECT" >/dev/null 2>&1 ||
    gcloud iam service-accounts create "$SA_NAME" --display-name='GitHub publish' --project "$PROJECT" --quiet
  for role in firebasehosting.admin firebaserules.admin datastore.indexAdmin firebase.viewer \
    firebaseauth.viewer serviceusage.serviceUsageConsumer serviceusage.apiKeysViewer; do
    retry gcloud projects add-iam-policy-binding "$PROJECT" --member="serviceAccount:$sa" \
      --role="roles/$role" --condition=None --quiet || stop "Could not give the permission $role."
  done

  gcloud iam workload-identity-pools describe "$POOL" --location=global --project "$PROJECT" >/dev/null 2>&1 ||
    gcloud iam workload-identity-pools create "$POOL" --location=global --display-name=GitHub \
      --project "$PROJECT" --quiet
  condition="assertion.repository_id == '$REPO_ID' && assertion.ref == 'refs/heads/main' && assertion.event_name == 'workflow_dispatch' && assertion.workflow_ref == '$WORKFLOW'"
  local verb=create-oidc
  if gcloud iam workload-identity-pools providers describe "$PROVIDER" --workload-identity-pool="$POOL" \
    --location=global --project "$PROJECT" >/dev/null 2>&1; then verb=update-oidc; fi
  retry gcloud iam workload-identity-pools providers "$verb" "$PROVIDER" --workload-identity-pool="$POOL" \
    --location=global --project "$PROJECT" --issuer-uri=https://token.actions.githubusercontent.com \
    --attribute-mapping='google.subject=assertion.sub,attribute.repository_id=assertion.repository_id' \
    --attribute-condition="$condition" --quiet || stop 'Could not connect GitHub.'
  pool_path=projects/$number/locations/global/workloadIdentityPools/$POOL
  retry gcloud iam service-accounts add-iam-policy-binding "$sa" --project "$PROJECT" \
    --role=roles/iam.workloadIdentityUser \
    --member="principalSet://iam.googleapis.com/$pool_path/attribute.repository_id/$REPO_ID" \
    --quiet || stop 'Could not connect GitHub.'

  printf '\n==============================\nDONE. Nothing was published yet.\nSend Claude this line:\n\n   %s %s %s\n\n==============================\n' \
    "$PROJECT" "$number" "$site"
}

main "$@"
