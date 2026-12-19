#!/usr/bin/env bash
# Sourced by backup.sh and restore-test.sh. Turns the API's database setting into libpq environment variables
# (PGHOST, PGPORT, PGUSER, PGPASSWORD, PGDATABASE, PGSSLMODE), so the password never appears on a command line
# (where `ps` would show it to every user on the server) and is never printed.
#
# Reads, in order: DATABASE_URL already in the environment, or DATABASE_URL / DB_* from the API env file
# ($API_ENV_FILE, default /etc/sakhicart/api.env).
set -euo pipefail

API_ENV_FILE="${API_ENV_FILE:-/etc/sakhicart/api.env}"

read_setting() { # read_setting NAME -> value from the env file (last occurrence), without quotes
  [ -r "$API_ENV_FILE" ] || return 0
  { grep -E "^$1=" "$API_ENV_FILE" || true; } | tail -1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//' -e "s/^'//" -e "s/'$//"
}

if [ -z "${DATABASE_URL:-}" ]; then DATABASE_URL="$(read_setting DATABASE_URL)"; fi

if [ -n "${DATABASE_URL:-}" ]; then
  # node is installed on the server for the API; it parses the URL properly (percent-encoded passwords included).
  eval "$(DATABASE_URL="$DATABASE_URL" node -e '
    const u = new URL(process.env.DATABASE_URL);
    const q = (s) => "\x27" + String(s).replace(/\x27/g, "\x27\\\x27\x27") + "\x27";
    const out = {
      PGHOST: u.hostname || "localhost", PGPORT: u.port || "5432",
      PGUSER: decodeURIComponent(u.username), PGPASSWORD: decodeURIComponent(u.password),
      PGDATABASE: decodeURIComponent(u.pathname.replace(/^\//, "")),
    };
    const ssl = u.searchParams.get("sslmode") ?? (u.searchParams.get("ssl") === "true" ? "require" : null);
    if (ssl) out.PGSSLMODE = ssl;
    for (const [k, v] of Object.entries(out)) console.log(`export ${k}=${q(v)}`);
  ')"
else
  export PGHOST="${PGHOST:-$(read_setting DB_HOST)}"; PGHOST="${PGHOST:-localhost}"
  export PGPORT="${PGPORT:-$(read_setting DB_PORT)}"; PGPORT="${PGPORT:-5432}"
  export PGUSER="${PGUSER:-$(read_setting DB_USER)}"; PGUSER="${PGUSER:-sakhi}"
  export PGDATABASE="${PGDATABASE:-$(read_setting DB_NAME)}"; PGDATABASE="${PGDATABASE:-sakhi_cart}"
  if [ -z "${PGPASSWORD:-}" ]; then export PGPASSWORD="$(read_setting DB_PASSWORD)"; fi
  if [ "$(read_setting DB_SSL)" = "true" ]; then export PGSSLMODE="${PGSSLMODE:-require}"; fi
fi
unset DATABASE_URL
[ -n "${PGDATABASE:-}" ] || { echo "No database configured: set DATABASE_URL or DB_NAME in $API_ENV_FILE." >&2; exit 2; }
