#!/usr/bin/env bash
# Uploads build/deploy/site/ to Cloudflare with the pinned wrangler: tools/deploy/deploy.sh [--dry-run]
#
# Called by `make deploy`, `make deploy-upload` and `make deploy-dry-run`; the Makefile builds the site first
# (the app's files at its root: the app is served at the root of DEPLOY_HOST) and passes DEPLOY_ENV_FILE.
#
# Settings, from the environment or else from $DEPLOY_ENV_FILE (KEY=VALUE lines, mode 600, outside the repo):
#   CLOUDFLARE_API_TOKEN   the API token (not needed for --dry-run)
#   CLOUDFLARE_ACCOUNT_ID  32 hex digits; fills in ${CLOUDFLARE_ACCOUNT_ID} of wrangler.jsonc
#   DEPLOY_HOST            the hostname the app is served on, e.g. example.com; the target of the redirects below
# The rendered config is build/deploy/wrangler.jsonc. --dry-run uses dummy values for missing settings and never
# passes the token to wrangler.
#
# The app's old address, /deu-trainer and everything under it on any host the Worker serves, answers 301 with the
# same path on https://$DEPLOY_HOST/: site/_redirects, written here (Cloudflare reads it and does not serve it).
#
# Routes are not deployed: the Worker's custom domain (DEPLOY_HOST) and the old route are made once by hand in the
# dashboard, so the token needs no zone permission. A config with a `routes` or `route` key is refused.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/../.."
readonly OUT=build/deploy SITE=build/deploy/site WRANGLER=tools/deploy/node_modules/.bin/wrangler
readonly KEYS=(CLOUDFLARE_API_TOKEN CLOUDFLARE_ACCOUNT_ID DEPLOY_HOST)

die() {
  echo "deploy: $*" >&2
  exit 1
}

dry_run=0
case "${1-}" in
  --dry-run) dry_run=1 ;;
  "") ;;
  *) die "usage: $0 [--dry-run]" ;;
esac

# KEY=VALUE lines of the env file; a variable already set in the environment wins. Nothing is evaluated.
load_env_file() {
  local file=$1 line key value mode
  mode=$(stat -c %a "$file" 2>/dev/null || stat -f %Lp "$file")
  [[ $mode == 600 || $mode == 400 ]] || die "$file is mode $mode; run: chmod 600 $file"
  while IFS= read -r line || [[ -n $line ]]; do
    line=${line%$'\r'}
    [[ $line =~ ^[[:space:]]*(#|$) ]] && continue
    [[ $line =~ ^[[:space:]]*(export[[:space:]]+)?([A-Z_]+)=(.*)$ ]] || die "$file: cannot read a line (KEY=VALUE expected)"
    key=${BASH_REMATCH[2]} value=${BASH_REMATCH[3]}
    [[ $key != CLOUDFLARE_ZONE_ID ]] || die "$file: CLOUDFLARE_ZONE_ID is no longer used (routes are managed by hand); remove the line"
    [[ " ${KEYS[*]} " == *" $key "* ]] || die "$file: unknown setting $key"
    [[ $value =~ ^\"(.*)\"$ || $value =~ ^\'(.*)\'$ ]] && value=${BASH_REMATCH[1]}
    if [[ -z ${!key-} ]]; then
      printf -v "$key" '%s' "$value"
      export "${key?}"
    fi
  done <"$file"
}

if [[ -n ${DEPLOY_ENV_FILE-} && -f $DEPLOY_ENV_FILE ]]; then
  load_env_file "$DEPLOY_ENV_FILE"
  echo "deploy: settings not in the environment read from $DEPLOY_ENV_FILE"
fi

if ((dry_run)); then
  : "${CLOUDFLARE_ACCOUNT_ID:=00000000000000000000000000000000}"
  : "${DEPLOY_HOST:=example.com}"
else
  for key in "${KEYS[@]}"; do
    [[ -n ${!key-} ]] || die "$key is not set (environment, or ${DEPLOY_ENV_FILE:-an env file})"
  done
fi
[[ $CLOUDFLARE_ACCOUNT_ID =~ ^[0-9a-f]{32}$ ]] || die "CLOUDFLARE_ACCOUNT_ID must be 32 hex digits"
[[ $DEPLOY_HOST =~ ^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$ ]] || die "DEPLOY_HOST must be a lowercase hostname"

# Only the app goes up: the site is one build of it, its index.html and sw.js at the root.
for f in index.html sw.js; do
  [[ -f $SITE/$f ]] || die "$SITE/$f missing; build first (make deploy-build)"
done
[[ -x $WRANGLER ]] || die "$WRANGLER missing; run: make deploy-tools"

config=$(<wrangler.jsonc)
# Without routes in the config wrangler would enable workers.dev, and with them it would need zone permissions.
[[ ! $config =~ \"routes?\"[[:space:]]*: ]] ||
  die "wrangler.jsonc has a routes key; routes are managed by hand in the dashboard, remove it"
[[ $config =~ \"workers_dev\":[[:space:]]*false ]] || die "wrangler.jsonc must say \"workers_dev\": false"
[[ $config =~ \"preview_urls\":[[:space:]]*false ]] || die "wrangler.jsonc must say \"preview_urls\": false"
config=${config//"\${CLOUDFLARE_ACCOUNT_ID}"/$CLOUDFLARE_ACCOUNT_ID}
config=${config//'"./tools/deploy/'/'"../../tools/deploy/'}
placeholder='\$\{[A-Z_]+\}'
[[ ! $config =~ $placeholder ]] || die "wrangler.jsonc has a placeholder this script does not fill in: ${BASH_REMATCH[0]}"
printf '%s\n' "$config" >"$OUT/wrangler.jsonc"
# Static rule first: wrangler reads static rules only before the first one with a splat.
printf '%s\n' "/deu-trainer https://$DEPLOY_HOST/ 301" \
  "/deu-trainer/* https://$DEPLOY_HOST/:splat 301" >"$SITE/_redirects"

# The version message names the commit, so `wrangler versions list` shows what is live.
commit=$(git rev-parse --short=12 HEAD 2>/dev/null || echo unknown)
[[ -z $(git status --porcelain 2>/dev/null) ]] || commit+="-dirty"
where=${GITHUB_ACTIONS:+"GitHub run $GITHUB_RUN_ID"}
message="$commit from ${where:-a local run}"

export WRANGLER_SEND_METRICS=false WRANGLER_SEND_ERROR_REPORTS=false
echo "deploy: the app for https://$DEPLOY_HOST/ (domain and route set by hand; $message)"
if ((dry_run)); then
  env -u CLOUDFLARE_API_TOKEN "$WRANGLER" deploy --config "$OUT/wrangler.jsonc" --message "$message" --dry-run
else
  "$WRANGLER" deploy --config "$OUT/wrangler.jsonc" --message "$message"
fi
