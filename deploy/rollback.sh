#!/usr/bin/env bash
# Switches the live site back to an earlier release. Takes effect immediately and needs no rebuild.
#
#   deploy/rollback.sh user@server                 go back to the release that was live before the last deployment
#   deploy/rollback.sh user@server 20261201-101500 go to a specific release (see the list printed by --list)
#   deploy/rollback.sh user@server --list          show the releases on the server and which one is live
#
# Settings: APP_DIR (default /var/www/sakhicart), SITE_URL (optional: run the post-rollback checks against it).
set -euo pipefail

TARGET="${1:-}"
if [ -z "$TARGET" ]; then echo "Usage: deploy/rollback.sh user@server [release|--list]" >&2; exit 2; fi
WANT="${2:-}"
APP_DIR="${APP_DIR:-/var/www/sakhicart}"
cd "$(dirname "$0")/.."

if [ "$WANT" = "--list" ]; then
  ssh "$TARGET" "APP_DIR='$APP_DIR' bash -s" <<'REMOTE'
live="$(readlink -f "$APP_DIR/current" 2>/dev/null || true)"
for r in $(ls -1t "$APP_DIR/releases"); do
  if [ "$(readlink -f "$APP_DIR/releases/$r")" = "$live" ]; then echo "$r   <- live"; else echo "$r"; fi
done
REMOTE
  exit 0
fi

ssh "$TARGET" "APP_DIR='$APP_DIR' WANT='$WANT' bash -s" <<'REMOTE'
set -euo pipefail
live="$(readlink -f "$APP_DIR/current")"
if [ -n "$WANT" ]; then
  dest="$APP_DIR/releases/$WANT"
else
  dest="$(cat "$APP_DIR/previous" 2>/dev/null || true)"
  if [ -z "$dest" ]; then
    # No recorded previous release: use the newest release that is not the live one.
    for r in $(ls -1t "$APP_DIR/releases"); do
      if [ "$(readlink -f "$APP_DIR/releases/$r")" != "$live" ]; then dest="$APP_DIR/releases/$r"; break; fi
    done
  fi
fi
[ -n "$dest" ] && [ -f "$dest/index.html" ] || { echo "No release to roll back to." >&2; exit 1; }
[ "$(readlink -f "$dest")" != "$live" ] || { echo "That release is already live." >&2; exit 1; }
ln -sfn "$dest" "$APP_DIR/current.next"
mv -Tf "$APP_DIR/current.next" "$APP_DIR/current"
echo "$live" > "$APP_DIR/previous"
echo "Rolled back. Live release is now: $(readlink -f "$APP_DIR/current")"
echo "(The release you left is $live. Run rollback again to return to it.)"
REMOTE

if [ -n "${SITE_URL:-}" ]; then deploy/verify.sh "${SITE_URL%/}"; fi
