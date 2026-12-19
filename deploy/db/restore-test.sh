#!/usr/bin/env bash
# Proves a backup can be restored: restores database.dump into a NEW scratch database, checks it, and drops it again.
# It never touches the live database (it refuses a target with the live database's name).
#
#   deploy/db/restore-test.sh /var/backups/sakhicart/20261218-020000
#   KEEP_RESTORED=1 deploy/db/restore-test.sh <backup folder>     # keep the scratch database to inspect it
#
# Checks: checksums match; pg_restore finishes without errors; every migration in the backup is present; the key
# tables' row counts match row-counts.txt (differences are reported; on a busy site a few are expected); the files
# archives are readable. Exit code 0 only if the restore itself succeeded.
#
# The role in API_ENV_FILE / DATABASE_URL must be allowed to CREATE DATABASE (or set RESTORE_ADMIN_URL to a role that
# can). Run it monthly and after any change to PostgreSQL, and record the result (docs/OPERATIONS_CHECKLIST.md).
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
SRC="${1:?usage: restore-test.sh <backup folder>}"
[ -f "$SRC/database.dump" ] || { echo "No database.dump in $SRC" >&2; exit 2; }

if [ -n "${RESTORE_ADMIN_URL:-}" ]; then DATABASE_URL="$RESTORE_ADMIN_URL"; export DATABASE_URL; fi
# shellcheck source=pg-env.sh
. "$HERE/pg-env.sh"
LIVE_DB="$PGDATABASE"
TARGET="${RESTORE_DB:-sakhicart_restore_test_$(date -u +%Y%m%d%H%M%S)}"
[ "$TARGET" != "$LIVE_DB" ] || { echo "Refusing to restore over the database the API uses ($LIVE_DB)." >&2; exit 2; }
case "$TARGET" in *restore*) ;; *) echo "The scratch database name must contain 'restore' (got $TARGET)." >&2; exit 2 ;; esac

FAIL=0
pass() { echo "  PASS  $*"; }
fail() { echo "  FAIL  $*"; FAIL=1; }
warn() { echo "  WARN  $*"; }

echo "== checksums"
if (cd "$SRC" && sha256sum --quiet -c SHA256SUMS); then pass "all files match SHA256SUMS"; else fail "checksum mismatch"; fi

echo "== restore into $TARGET"
cleanup() {
  if [ "${KEEP_RESTORED:-0}" != "1" ]; then
    PGDATABASE="$LIVE_DB" dropdb --if-exists "$TARGET" && echo "dropped scratch database $TARGET"
  else
    echo "kept scratch database $TARGET (drop it with: dropdb $TARGET)"
  fi
}
PGDATABASE="$LIVE_DB" createdb --encoding=UTF8 --template=template0 "$TARGET"
trap cleanup EXIT
START=$(date +%s)
if pg_restore --dbname="$TARGET" --no-owner --no-privileges --exit-on-error "$SRC/database.dump"; then
  pass "pg_restore completed in $(( $(date +%s) - START ))s"
else
  fail "pg_restore reported errors"
  exit 1
fi

echo "== contents"
q() { PGDATABASE="$TARGET" psql --no-psqlrc -tAq -c "$1"; }
ENC="$(q "SELECT pg_encoding_to_char(encoding) FROM pg_database WHERE datname = current_database()")"
[ "$ENC" = "UTF8" ] && pass "encoding UTF8" || fail "encoding is $ENC"
if [ -f "$SRC/row-counts.txt" ]; then
  while read -r table expected; do
    [ -n "$table" ] || continue
    if [ "$table" = "last_migration" ]; then
      got="$(q 'SELECT max(name) FROM schema_migrations')"
      [ "$got" = "$expected" ] && pass "latest migration $got" || fail "latest migration $got, backup says $expected"
      continue
    fi
    got="$(q "SELECT count(*) FROM $table")"
    if [ "$got" = "$expected" ]; then pass "$table: $got rows"; else warn "$table: $got rows, $expected when backed up"; fi
  done < "$SRC/row-counts.txt"
else
  warn "no row-counts.txt in the backup; only the restore itself was checked"
fi
# Constraints and triggers came back (the append-only ledger and audit protections are triggers).
TRIGGERS="$(q "SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal")"
[ "$TRIGGERS" -gt 0 ] && pass "$TRIGGERS triggers restored" || fail "no triggers restored"
FKS="$(q "SELECT count(*) FROM pg_constraint WHERE contype = 'f'")"
[ "$FKS" -gt 0 ] && pass "$FKS foreign keys restored" || fail "no foreign keys restored"

echo "== files"
for f in "$SRC"/files-*.tar.gz; do
  [ -e "$f" ] || { warn "no file archives in this backup (database-only backup?)"; break; }
  if n=$(tar -tzf "$f" | wc -l); then pass "$(basename "$f"): $n entries readable"; else fail "$(basename "$f") is not readable"; fi
done

echo
[ "$FAIL" = "0" ] && echo "Restore test PASSED ($SRC)" || echo "Restore test FAILED ($SRC)"
exit "$FAIL"
