#!/usr/bin/env bash
# Runs ON THE SERVER (sent over ssh by deploy/api/deploy-api.sh). Installs an uploaded API release and switches to it:
#
#   1. install production dependencies into the new release (nothing is built on the server; no dev dependencies)
#   2. link the release to the server's secrets (/etc/sakhicart/api.env) and persistent folders
#   3. BACK UP the database (deploy/db/backup.sh --db-only); stop if the backup fails
#   4. apply pending migrations with the NEW code (forward only; never drops data; one runner at a time via a lock)
#   5. switch the `current` symlink and reload the API and worker under PM2
#   6. wait for /health/ready; if it does not come up, switch back to the previous release and reload again
#
#   APP_ROOT=/srv/sakhicart/api KEEP=5 bash remote-release.sh <release-name>
#
# Database rollback is deliberately NOT automatic: migrations are written to be additive, so the previous release runs
# on the migrated schema. Restoring the pre-migration backup would lose every order taken since, and is a decision for
# a person (docs/PRODUCTION_DEPLOYMENT.md, "Rolling back").
set -euo pipefail

RELEASE="${1:?release name required}"
APP_ROOT="${APP_ROOT:-/srv/sakhicart/api}"
KEEP="${KEEP:-5}"
ENV_FILE="${API_ENV_FILE:-/etc/sakhicart/api.env}"
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:4000/health/ready}"
NEW="$APP_ROOT/releases/$RELEASE"

log() { echo "[$(date -u +%FT%TZ)] $*"; }
[ -f "$NEW/apps/api/src/server.js" ] || { echo "Release $RELEASE is missing or incomplete." >&2; exit 1; }
[ -r "$ENV_FILE" ] || { echo "$ENV_FILE is missing or unreadable. Create it from apps/api/.env.example (section 5 of the guide)." >&2; exit 1; }
command -v pm2 >/dev/null || { echo "pm2 is not installed (npm install -g pm2)." >&2; exit 1; }

log "installing production dependencies"
cd "$NEW"
npm ci --omit=dev --workspace @sakhi-cart/api --include-workspace-root=false --no-audit --no-fund
ln -sfn "$ENV_FILE" "$NEW/apps/api/.env"

# Live payment keys need explicit approval (the API itself also refuses to start without it).
if grep -Eq '^RAZORPAY_KEY_ID=rzp_live_' "$ENV_FILE" && ! grep -Eq '^PAYMENTS_LIVE_APPROVED=true' "$ENV_FILE"; then
  echo "The env file holds LIVE Razorpay keys but PAYMENTS_LIVE_APPROVED=true is not set." >&2
  echo "Going live with payments needs explicit approval: see docs/PRODUCTION_DEPLOYMENT.md." >&2
  exit 1
fi

cd "$NEW/apps/api"
log "configuration and database check"
node database/cli.js check

PENDING="$(node database/cli.js migrate:status | grep -c '^\s*\[ \]' || true)"
if [ "$PENDING" -gt 0 ]; then
  log "$PENDING pending migration(s): backing up the database first"
  API_ENV_FILE="$ENV_FILE" bash "$NEW/deploy/db/backup.sh" --db-only
  log "applying migrations"
  node database/cli.js migrate
else
  log "no pending migrations"
fi

PREVIOUS=""
[ -L "$APP_ROOT/current" ] && PREVIOUS="$(readlink -f "$APP_ROOT/current")"

switch_to() {
  ln -sfn "$1" "$APP_ROOT/current.next"
  mv -Tf "$APP_ROOT/current.next" "$APP_ROOT/current"
  # startOrReload starts the apps the first time and does a graceful reload afterwards. --update-env picks up changes.
  pm2 startOrReload "$APP_ROOT/current/deploy/api/ecosystem.config.cjs" --update-env
}

wait_ready() {
  for _ in $(seq 1 30); do
    if curl -fsS --max-time 3 "$HEALTH_URL" >/dev/null 2>&1; then return 0; fi
    sleep 2
  done
  return 1
}

log "switching to $RELEASE"
switch_to "$NEW"
if wait_ready; then
  log "API ready on the new release"
  pm2 save >/dev/null
else
  echo "The API did not become ready within 60 s on release $RELEASE." >&2
  pm2 logs sakhicart-api --lines 40 --nostream >&2 || true
  if [ -n "$PREVIOUS" ] && [ "$PREVIOUS" != "$(readlink -f "$NEW")" ]; then
    echo "Rolling back to $PREVIOUS (code only; the database keeps the applied migrations)." >&2
    switch_to "$PREVIOUS"
    wait_ready && echo "Previous release is serving again." >&2 || echo "The previous release is not ready either: investigate now." >&2
  fi
  exit 1
fi

[ -n "$PREVIOUS" ] && [ "$PREVIOUS" != "$(readlink -f "$NEW")" ] && echo "$PREVIOUS" > "$APP_ROOT/previous"

# Keep the newest $KEEP releases, never the live one or the one to roll back to.
LIVE="$(readlink -f "$APP_ROOT/current")"
PREV_KEEP="$(cat "$APP_ROOT/previous" 2>/dev/null || true)"
ls -1dt "$APP_ROOT"/releases/*/ 2>/dev/null | sed 's:/$::' | tail -n +"$((KEEP + 1))" | while read -r old; do
  if [ "$(readlink -f "$old")" != "$LIVE" ] && [ "$(readlink -f "$old")" != "$PREV_KEEP" ]; then
    log "removing old release $old"
    rm -rf -- "$old"
  fi
done
log "done: $(readlink -f "$APP_ROOT/current")"
