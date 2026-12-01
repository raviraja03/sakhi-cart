#!/usr/bin/env bash
# Tests deploy/nginx/sakhicart.conf against a real nginx WITHOUT root and without touching /etc/nginx.
# It starts a private nginx on ports 8080/8443 with a throw-away self-signed certificate, serves apps/storefront/dist,
# and runs deploy/verify.sh against it, plus a few negative checks (POST refused, dotfiles hidden, HTTP -> HTTPS).
#
#   npm run build            (build with VITE_SITE_URL=https://demo.example.com:8443 so the sitemap check can match)
#   deploy/test-nginx.sh
#
# Needs: nginx, openssl, curl. If nginx is not on PATH (or you have no root), point NGINX_BIN at a binary and, if
# needed, NGINX_MIME at its mime.types file. Linux or WSL.
set -euo pipefail

REPO="$(cd "$(dirname "$0")/.." && pwd)"
NGINX_BIN="${NGINX_BIN:-nginx}"
NGINX_MIME="${NGINX_MIME:-/etc/nginx/mime.types}"
DIST="$REPO/apps/storefront/dist"
HOST="demo.example.com"
T="$(mktemp -d)"

command -v "$NGINX_BIN" >/dev/null || { echo "nginx not found. Install it or set NGINX_BIN=/path/to/nginx" >&2; exit 2; }
[ -f "$NGINX_MIME" ] || { echo "mime.types not found at $NGINX_MIME. Set NGINX_MIME." >&2; exit 2; }
[ -f "$DIST/index.html" ] || { echo "No build found. Run: npm run build" >&2; exit 2; }
command -v openssl >/dev/null || { echo "openssl is required" >&2; exit 2; }

cleanup() { [ -f "$T/nginx.pid" ] && "$NGINX_BIN" -p "$T" -c "$T/conf/nginx.conf" -s stop 2>/dev/null || true; rm -rf "$T"; }
trap cleanup EXIT

mkdir -p "$T/conf/snippets" "$T/logs" "$T/site/releases/r1" "$T/tmp"
cp -r "$DIST/." "$T/site/releases/r1/"
ln -sfn "$T/site/releases/r1" "$T/site/current"
cp "$REPO/deploy/nginx/snippets/sakhicart-headers.conf" "$T/conf/snippets/"
openssl req -x509 -newkey rsa:2048 -nodes -days 2 -keyout "$T/conf/key.pem" -out "$T/conf/cert.pem" -subj "/CN=$HOST" 2>/dev/null

# The shipped config with only ports and paths rewritten (non-root cannot bind 80/443 or write /var/log).
sed -e 's#listen 80;#listen 8080;#; s#listen \[::\]:80;#listen [::]:8080;#' \
    -e 's#listen 443 ssl http2;#listen 8443 ssl http2;#; s#listen \[::\]:443 ssl http2;#listen [::]:8443 ssl http2;#' \
    -e "s#/etc/letsencrypt/live/$HOST/fullchain.pem#$T/conf/cert.pem#; s#/etc/letsencrypt/live/$HOST/privkey.pem#$T/conf/key.pem#" \
    -e "s#/var/www/sakhicart/current#$T/site/current#; s#/var/log/nginx#$T/logs#g; s#/var/www/certbot#$T/tmp#" \
    -e "s#https://$HOST\$request_uri#https://$HOST:8443\$request_uri#" \
    "$REPO/deploy/nginx/sakhicart.conf" > "$T/conf/site.conf"

cat > "$T/conf/nginx.conf" <<EOF
worker_processes 1;
pid $T/nginx.pid;
error_log $T/logs/main-error.log;
events { worker_connections 64; }
http {
  include $NGINX_MIME;
  access_log off;
  client_body_temp_path $T/tmp/body; proxy_temp_path $T/tmp/proxy; fastcgi_temp_path $T/tmp/fcgi; uwsgi_temp_path $T/tmp/uwsgi; scgi_temp_path $T/tmp/scgi;
  include $T/conf/site.conf;
}
EOF

echo "== nginx -t"
"$NGINX_BIN" -t -p "$T" -c "$T/conf/nginx.conf"
"$NGINX_BIN" -p "$T" -c "$T/conf/nginx.conf"
sleep 1

# curl is told to resolve the demo name to this machine and to accept the self-signed certificate.
export CURL_HOME="$T"
printf 'resolve = "%s:8443:127.0.0.1"\nresolve = "%s:8080:127.0.0.1"\ninsecure\n' "$HOST" "$HOST" > "$T/.curlrc"

RC=0
echo "== verify.sh"
INSECURE=1 "$REPO/deploy/verify.sh" "https://$HOST:8443" || RC=$?

echo "== extra checks"
expect() { if [ "$2" = "$3" ]; then echo "  PASS  $1"; else echo "  FAIL  $1 (expected $3, got $2)"; RC=1; fi; }
expect "HTTP redirects to HTTPS (301)" "$(curl -s -o /dev/null -w '%{http_code}' "http://$HOST:8080/shop")" 301
expect "POST is refused (405)" "$(curl -s -o /dev/null -w '%{http_code}' -X POST "https://$HOST:8443/")" 405
echo secret > "$T/site/releases/r1/.env"
expect "hidden files are not served (404)" "$(curl -s -o /dev/null -w '%{http_code}' "https://$HOST:8443/.env")" 404
expect "ACME challenge path stays reachable on HTTP (404, not redirect)" "$(curl -s -o /dev/null -w '%{http_code}' "http://$HOST:8080/.well-known/acme-challenge/test")" 404

echo
[ "$RC" -eq 0 ] && echo "Nginx configuration test PASSED" || echo "Nginx configuration test FAILED"
exit "$RC"
