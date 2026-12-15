#!/usr/bin/env bash
# Builds the admin panel (apps/admin) and publishes it to the server as a new, timestamped release, the same way
# deploy.sh does for the storefront (atomic symlink switch; the previous release is kept for rollback).
#
#   ADMIN_URL=https://admin.example.com STOREFRONT_URL=https://demo.example.com deploy/deploy-admin.sh user@your-server
#
# Settings:
#   ADMIN_URL       public URL of the admin host (required; used for the post-deploy check)
#   STOREFRONT_URL  public storefront URL, for "view on storefront" links (optional)
#   APP_DIR         install root on the server (default /var/www/sakhicart-admin)
#   KEEP            number of releases to keep (default 5)
#   SKIP_TESTS      set to 1 to skip the admin lint and tests (not recommended)
# The API is deployed separately; see docs/DEPLOYMENT.md ("Admin panel") for the Nginx site and CORS_ORIGINS.
# Roll back with: APP_DIR=/var/www/sakhicart-admin deploy/rollback.sh user@your-server
set -euo pipefail

TARGET="${1:-}"
if [ -z "$TARGET" ]; then echo "Usage: ADMIN_URL=https://admin.your-domain deploy/deploy-admin.sh user@server" >&2; exit 2; fi
ADMIN_URL="${ADMIN_URL:-}"
case "$ADMIN_URL" in https://*) ;; *) echo "ADMIN_URL must be set and start with https:// (got '$ADMIN_URL')." >&2; exit 2 ;; esac
ADMIN_URL="${ADMIN_URL%/}"
APP_DIR="${APP_DIR:-/var/www/sakhicart-admin}"
KEEP="${KEEP:-5}"
cd "$(dirname "$0")/.."

export VITE_API_BASE_URL=/api/v1
if [ -n "${STOREFRONT_URL:-}" ]; then export VITE_STOREFRONT_URL="${STOREFRONT_URL%/}"; fi

echo "==> Installing dependencies"
npm ci
if [ "${SKIP_TESTS:-0}" != "1" ]; then
  echo "==> Lint and tests (admin)"
  npm run lint -w apps/admin
  npm run test -w apps/admin
fi
echo "==> Building the admin panel"
npm run build -w apps/admin

DIST="apps/admin/dist"
[ -f "$DIST/index.html" ] || { echo "Build did not produce $DIST/index.html" >&2; exit 1; }

RELEASE="$(date -u +%Y%m%d-%H%M%S)"
echo "==> Uploading release $RELEASE to $TARGET:$APP_DIR/releases/"
ssh "$TARGET" "mkdir -p '$APP_DIR/releases/$RELEASE'"
rsync -az --delete "$DIST/" "$TARGET:$APP_DIR/releases/$RELEASE/"

echo "==> Activating"
ssh "$TARGET" "APP_DIR='$APP_DIR' KEEP='$KEEP' bash -s -- '$RELEASE'" < deploy/remote-activate.sh

echo "==> Checking $ADMIN_URL"
CURL=(curl -sS --max-time 20 -o /dev/null -w '%{http_code}')
FAILS=0
check() { local got; got="$("${CURL[@]}" "$ADMIN_URL$1" || echo 000)"; if [ "$got" = "$2" ]; then echo "  PASS  $1 -> $2"; else echo "  FAIL  $1 -> expected $2, got $got"; FAILS=$((FAILS + 1)); fi; }
check /healthz 200
check / 200
check /orders 200                 # client-side route falls back to index.html
check /api/v1/health 200          # the API is reachable through this host
check /api/v1/admin/dashboard 401 # and refuses anonymous requests
if [ "$FAILS" -gt 0 ]; then
  echo "Verification FAILED. The new release is live. To go back: APP_DIR=$APP_DIR deploy/rollback.sh $TARGET" >&2
  exit 1
fi
echo "Done. Release $RELEASE is live at $ADMIN_URL"
