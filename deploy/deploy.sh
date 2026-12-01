#!/usr/bin/env bash
# Builds the storefront and publishes it to the server as a new, timestamped release.
# The live site switches to it atomically (one symlink change), and the previous release is kept for rollback.
#
#   deploy/deploy.sh user@your-server
#
# Run it from the repository root, on the machine that builds (your laptop or a CI runner). Requires: node >= 20, npm,
# rsync, ssh. Nothing is built on the server. Settings (all optional except SITE_URL):
#   SITE_URL      public URL of the site, e.g. https://demo.example.com. Used for the build (canonical links, sitemap)
#                 and for the post-deploy health check. Falls back to VITE_SITE_URL in apps/storefront/.env.production.
#   ALLOW_INDEXING  "true" to let search engines index the site (default: not allowed, as this is a demo)
#   APP_DIR       install root on the server (default /var/www/sakhicart)
#   KEEP          number of releases to keep (default 5)
#   SKIP_TESTS    set to 1 to skip lint and tests (not recommended)
set -euo pipefail

TARGET="${1:-}"
if [ -z "$TARGET" ]; then echo "Usage: deploy/deploy.sh user@server" >&2; exit 2; fi
APP_DIR="${APP_DIR:-/var/www/sakhicart}"
KEEP="${KEEP:-5}"
cd "$(dirname "$0")/.."

ENV_FILE="apps/storefront/.env.production"
SITE_URL="${SITE_URL:-}"
if [ -z "$SITE_URL" ] && [ -f "$ENV_FILE" ]; then
  SITE_URL="$(grep -E '^VITE_SITE_URL=' "$ENV_FILE" | tail -1 | cut -d= -f2- | tr -d '"' || true)"
fi
if [ -z "$SITE_URL" ]; then
  echo "SITE_URL is not set. Pass SITE_URL=https://your-domain or set VITE_SITE_URL in $ENV_FILE." >&2
  exit 2
fi
SITE_URL="${SITE_URL%/}"
case "$SITE_URL" in https://*) ;; *) echo "SITE_URL must start with https:// (got $SITE_URL)." >&2; exit 2 ;; esac

export VITE_SITE_URL="$SITE_URL"
if [ -n "${ALLOW_INDEXING:-}" ]; then export VITE_ALLOW_INDEXING="$ALLOW_INDEXING"; fi

echo "==> Installing dependencies"
npm ci
if [ "${SKIP_TESTS:-0}" != "1" ]; then
  echo "==> Lint"
  npm run lint
  echo "==> Tests"
  npm test
fi
echo "==> Building for $SITE_URL"
npm run build

DIST="apps/storefront/dist"
[ -f "$DIST/index.html" ] || { echo "Build did not produce $DIST/index.html" >&2; exit 1; }

RELEASE="$(date -u +%Y%m%d-%H%M%S)"
echo "==> Uploading release $RELEASE to $TARGET:$APP_DIR/releases/"
ssh "$TARGET" "mkdir -p '$APP_DIR/releases/$RELEASE'"
rsync -az --delete "$DIST/" "$TARGET:$APP_DIR/releases/$RELEASE/"

echo "==> Activating"
ssh "$TARGET" "APP_DIR='$APP_DIR' KEEP='$KEEP' bash -s -- '$RELEASE'" < deploy/remote-activate.sh

echo "==> Verifying $SITE_URL"
if ! deploy/verify.sh "$SITE_URL"; then
  echo "Verification FAILED. The new release is live. To go back to the previous one run: deploy/rollback.sh $TARGET" >&2
  exit 1
fi
echo "Done. Release $RELEASE is live at $SITE_URL"
