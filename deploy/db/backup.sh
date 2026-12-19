#!/usr/bin/env bash
# Backs up Sakhi Cart: the PostgreSQL database (pg_dump custom format) and the private and public file stores (seller
# verification documents, support attachments, product photographs). Run daily from cron, and always before migrations
# (deploy/api/remote-release.sh calls it).
#
#   deploy/db/backup.sh                     # full backup: database + files
#   deploy/db/backup.sh --db-only           # database only (the pre-migration backup)
#
# Settings (environment):
#   API_ENV_FILE     the API's env file with DATABASE_URL or DB_*          (default /etc/sakhicart/api.env)
#   BACKUP_DIR       where backups go                                       (default /var/backups/sakhicart)
#   RETAIN_DAYS      delete backups older than this                         (default 14)
#   STORAGE_DIR      private documents                                      (default: STORAGE_DIR from the env file)
#   MEDIA_DIR        product photographs                                    (default: MEDIA_DIR from the env file)
#   OFFSITE_CMD      optional command run with the backup folder as $1 to copy it off the server, e.g.
#                    'rclone copy "$1" offsite:sakhicart-backups/'  or  'aws s3 cp --recursive "$1" s3://bucket/path/'
#
# Output: $BACKUP_DIR/<UTC timestamp>/ with database.dump, files-*.tar.gz, row-counts.txt (for the restore test) and
# SHA256SUMS. Nothing is ever deleted from the database. The backup folder is created mode 700: it holds personal data
# and encrypted bank details, so keep it, and any off-site copy, private. The DATA_ENCRYPTION_KEY is NOT in the backup:
# store it separately (a password manager); without it the bank account numbers in a restored database are unreadable.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=pg-env.sh
. "$HERE/pg-env.sh"

DB_ONLY=0
[ "${1:-}" = "--db-only" ] && DB_ONLY=1
BACKUP_DIR="${BACKUP_DIR:-/var/backups/sakhicart}"
RETAIN_DAYS="${RETAIN_DAYS:-14}"
STORAGE_DIR="${STORAGE_DIR:-$(read_setting STORAGE_DIR)}"
MEDIA_DIR="${MEDIA_DIR:-$(read_setting MEDIA_DIR)}"

STAMP="$(date -u +%Y%m%d-%H%M%S)"
OUT="$BACKUP_DIR/$STAMP"
umask 077
mkdir -p "$OUT"

log() { echo "[$(date -u +%FT%TZ)] $*"; }

log "database $PGDATABASE on $PGHOST:$PGPORT -> $OUT/database.dump"
# Custom format: compressed, restorable table by table, and pg_restore can check it. One consistent snapshot.
pg_dump --format=custom --compress=6 --no-owner --no-privileges --file="$OUT/database.dump.partial"
mv "$OUT/database.dump.partial" "$OUT/database.dump"
pg_restore --list "$OUT/database.dump" > /dev/null # the archive is readable

# Row counts of the tables that matter most, for the restore test to compare against. Taken right after the dump: on a
# busy site a few rows may differ (the restore test reports differences, it does not fail on them).
psql --no-psqlrc --tuples-only --no-align --field-separator=' ' --quiet -c "
  SELECT 'schema_migrations', count(*) FROM schema_migrations UNION ALL
  SELECT 'users', count(*) FROM users UNION ALL
  SELECT 'sellers', count(*) FROM sellers UNION ALL
  SELECT 'products', count(*) FROM products UNION ALL
  SELECT 'orders', count(*) FROM orders UNION ALL
  SELECT 'order_items', count(*) FROM order_items UNION ALL
  SELECT 'payments', count(*) FROM payments UNION ALL
  SELECT 'refunds', count(*) FROM refunds UNION ALL
  SELECT 'commission_entries', count(*) FROM commission_entries UNION ALL
  SELECT 'seller_settlements', count(*) FROM seller_settlements UNION ALL
  SELECT 'payout_transactions', count(*) FROM payout_transactions UNION ALL
  SELECT 'audit_logs', count(*) FROM audit_logs" > "$OUT/row-counts.txt"
echo "last_migration $(psql --no-psqlrc -tAq -c 'SELECT max(name) FROM schema_migrations')" >> "$OUT/row-counts.txt"

if [ "$DB_ONLY" = "0" ]; then
  for pair in "documents:$STORAGE_DIR" "media:$MEDIA_DIR"; do
    name="${pair%%:*}"; dir="${pair#*:}"
    if [ -n "$dir" ] && [ -d "$dir" ]; then
      log "files ($name) $dir -> files-$name.tar.gz"
      tar -czf "$OUT/files-$name.tar.gz" -C "$dir" .
    else
      log "WARNING: $name folder not found (${dir:-not set}); skipped"
    fi
  done
fi

(cd "$OUT" && sha256sum ./* > SHA256SUMS)
log "done: $(du -sh "$OUT" | cut -f1) in $OUT"

if [ -n "${OFFSITE_CMD:-}" ]; then
  log "copying off-site"
  bash -c "$OFFSITE_CMD" offsite "$OUT"
fi

# Retention: only folders that look like our timestamps, only older than RETAIN_DAYS, never the one just made.
find "$BACKUP_DIR" -mindepth 1 -maxdepth 1 -type d -name '20[0-9][0-9][01][0-9][0-3][0-9]-[0-9][0-9][0-9][0-9][0-9][0-9]' \
  -mtime +"$RETAIN_DAYS" ! -path "$OUT" -print -exec rm -rf {} + | sed 's/^/removed old backup /'
echo "$OUT"
