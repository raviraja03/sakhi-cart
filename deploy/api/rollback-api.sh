#!/usr/bin/env bash
# Switches the API and worker back to an earlier release (code only; the database is not touched).
#
#   deploy/api/rollback-api.sh deploy@your-server --list         # releases, the live one marked
#   deploy/api/rollback-api.sh deploy@your-server                # back to the release before the last deployment
#   deploy/api/rollback-api.sh deploy@your-server <release>      # to a specific release
#
# Safe because migrations are additive: an earlier release runs on the newer schema. If a release ever needs a
# destructive migration, its notes must say that rolling back past it is not possible without a database restore.
set -euo pipefail

TARGET="${1:?usage: rollback-api.sh user@server [--list|<release>]}"
WANT="${2:-}"
APP_ROOT="${APP_ROOT:-/srv/sakhicart/api}"

ssh "$TARGET" "APP_ROOT='$APP_ROOT' WANT='$WANT' bash -s" <<'REMOTE'
set -euo pipefail
LIVE="$(readlink -f "$APP_ROOT/current")"
if [ "$WANT" = "--list" ]; then
  for r in $(ls -1dt "$APP_ROOT"/releases/*/ | sed 's:/$::'); do
    mark="  "; [ "$(readlink -f "$r")" = "$LIVE" ] && mark="* "
    echo "$mark$(basename "$r")  $(cat "$r/REVISION" 2>/dev/null || true)"
  done
  exit 0
fi
if [ -n "$WANT" ]; then TO="$APP_ROOT/releases/$WANT"; else TO="$(cat "$APP_ROOT/previous" 2>/dev/null || true)"; fi
[ -n "$TO" ] && [ -f "$TO/apps/api/src/server.js" ] || { echo "No such release to roll back to (${TO:-none recorded}). Use --list." >&2; exit 1; }
[ "$(readlink -f "$TO")" != "$LIVE" ] || { echo "$(basename "$TO") is already live." >&2; exit 1; }
ln -sfn "$TO" "$APP_ROOT/current.next"
mv -Tf "$APP_ROOT/current.next" "$APP_ROOT/current"
echo "$LIVE" > "$APP_ROOT/previous"
pm2 startOrReload "$APP_ROOT/current/deploy/api/ecosystem.config.cjs" --update-env
for _ in $(seq 1 30); do
  if curl -fsS --max-time 3 http://127.0.0.1:4000/health/ready >/dev/null 2>&1; then
    pm2 save >/dev/null
    echo "Rolled back to $(basename "$TO"); the API is ready. Run again without arguments to return to $(basename "$LIVE")."
    exit 0
  fi
  sleep 2
done
echo "Rolled back to $(basename "$TO") but the API is not ready: check pm2 logs sakhicart-api." >&2
exit 1
REMOTE
