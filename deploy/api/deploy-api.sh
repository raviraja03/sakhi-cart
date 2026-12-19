#!/usr/bin/env bash
# Releases the API (and its worker) to the server. Run from the repository root on your machine or a CI runner:
#
#   deploy/api/deploy-api.sh deploy@your-server
#
# What it does:
#   1. refuses to run with uncommitted changes in apps/api or deploy/ (what is released is exactly a commit);
#   2. runs the API lint and the full API test suite (needs a test PostgreSQL; see apps/api/README.md) unless SKIP_TESTS=1;
#   3. packs that commit (`git archive`: no .env, no node_modules, nothing untracked) and uploads it to
#      $APP_ROOT/releases/<timestamp>-<commit>/;
#   4. runs deploy/api/remote-release.sh on the server: install, database backup, migrations, switch, health check,
#      automatic return to the previous release if the new one does not become ready.
#
# Settings: APP_ROOT (default /srv/sakhicart/api), KEEP (releases kept, default 5), SKIP_TESTS=1 (not recommended),
# PUBLIC_URL (e.g. https://your-domain: checks /api/v1/health/ready through Nginx afterwards).
set -euo pipefail

TARGET="${1:-}"
[ -n "$TARGET" ] || { echo "Usage: deploy/api/deploy-api.sh user@server" >&2; exit 2; }
APP_ROOT="${APP_ROOT:-/srv/sakhicart/api}"
KEEP="${KEEP:-5}"
cd "$(dirname "$0")/../.."

if [ -n "$(git status --porcelain -- apps/api deploy package.json package-lock.json)" ]; then
  echo "Uncommitted changes in apps/api, deploy/ or the root package files. Commit them first: a release is a commit." >&2
  exit 1
fi
COMMIT="$(git rev-parse --short=10 HEAD)"
RELEASE="$(date -u +%Y%m%d-%H%M%S)-$COMMIT"

if [ "${SKIP_TESTS:-0}" != "1" ]; then
  echo "==> API lint and tests"
  npm run lint -w apps/api
  npm test -w apps/api
fi

echo "==> Packing $COMMIT"
TARBALL="$(mktemp -t sakhicart-api-XXXXXX.tar.gz)"
trap 'rm -f "$TARBALL"' EXIT
# The lockfile covers every workspace, so the other workspaces' package.json files must be present for `npm ci`.
git archive --format=tar.gz -o "$TARBALL" HEAD \
  package.json package-lock.json apps/api apps/storefront/package.json apps/admin/package.json deploy/api deploy/db

echo "==> Uploading release $RELEASE to $TARGET:$APP_ROOT/releases/"
ssh "$TARGET" "mkdir -p '$APP_ROOT/releases/$RELEASE' && tar -xzf - -C '$APP_ROOT/releases/$RELEASE'" < "$TARBALL"
ssh "$TARGET" "echo '$COMMIT' > '$APP_ROOT/releases/$RELEASE/REVISION'"

echo "==> Installing and activating on the server"
ssh "$TARGET" "APP_ROOT='$APP_ROOT' KEEP='$KEEP' bash -s -- '$RELEASE'" < deploy/api/remote-release.sh

if [ -n "${PUBLIC_URL:-}" ]; then
  echo "==> Checking ${PUBLIC_URL%/}/api/v1/health/ready through Nginx"
  curl -fsS --max-time 10 "${PUBLIC_URL%/}/api/v1/health/ready" >/dev/null && echo "ready" || { echo "NOT ready through Nginx" >&2; exit 1; }
fi
echo "Done. API release $RELEASE ($COMMIT) is live. Roll back with: deploy/api/rollback-api.sh $TARGET"
