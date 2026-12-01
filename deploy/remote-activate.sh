#!/usr/bin/env bash
# Runs ON THE SERVER (sent over ssh by deploy.sh). Switches the live site to an uploaded release.
#   APP_DIR=/var/www/sakhicart KEEP=5 bash remote-activate.sh <release-name>
# The switch is atomic: a new symlink is created beside the old one and renamed over it, so a visitor never sees a
# half-deployed site. Nginx follows the symlink on every request, so no reload is needed.
set -euo pipefail

RELEASE="${1:?release name required}"
APP_DIR="${APP_DIR:-/var/www/sakhicart}"
KEEP="${KEEP:-5}"
NEW="$APP_DIR/releases/$RELEASE"

[ -f "$NEW/index.html" ] || { echo "Release $RELEASE is missing or has no index.html." >&2; exit 1; }
[ -d "$NEW/assets" ]     || { echo "Release $RELEASE has no assets/ folder." >&2; exit 1; }

PREVIOUS=""
if [ -L "$APP_DIR/current" ]; then PREVIOUS="$(readlink -f "$APP_DIR/current")"; fi

ln -sfn "$NEW" "$APP_DIR/current.next"
mv -Tf "$APP_DIR/current.next" "$APP_DIR/current"
if [ -n "$PREVIOUS" ] && [ "$PREVIOUS" != "$(readlink -f "$NEW")" ]; then echo "$PREVIOUS" > "$APP_DIR/previous"; fi
echo "Live release: $(readlink -f "$APP_DIR/current")"
[ -n "$PREVIOUS" ] && echo "Previous release: $PREVIOUS"

# Keep the newest $KEEP releases, never deleting the live one or the one to roll back to.
LIVE="$(readlink -f "$APP_DIR/current")"
PREV_KEEP="$(cat "$APP_DIR/previous" 2>/dev/null || true)"
ls -1dt "$APP_DIR"/releases/*/ 2>/dev/null | sed 's:/$::' | tail -n +"$((KEEP + 1))" | while read -r old; do
  if [ "$(readlink -f "$old")" != "$LIVE" ] && [ "$(readlink -f "$old")" != "$PREV_KEEP" ]; then
    echo "Removing old release $old"
    rm -rf -- "$old"
  fi
done
