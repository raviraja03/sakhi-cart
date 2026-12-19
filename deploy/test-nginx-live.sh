#!/usr/bin/env bash
# Tests the Milestone 2 Nginx files TOGETHER, as they are installed on the server, with a real nginx and WITHOUT root:
#   conf.d/sakhicart-upstream.conf + sakhicart-live.conf (storefront with the API) + sakhicart-admin.conf (admin host)
# A small stub stands in for the API on 127.0.0.1:4000 and echoes what it receives, so the routing can be checked:
# which paths reach the API and with which path, the page renderer for public pages, the fallback to the app shell when
# the API is down, the edge rate limits, the webhook passing unthrottled, static caching and security headers.
#
#   deploy/test-nginx-live.sh
#
# Needs nginx (or NGINX_BIN, plus NGINX_MIME for its mime.types), openssl, curl and python3. Linux or WSL. Port 4000 must
# be free (the stub listens there, on localhost). Uses ports 8080/8443 for the sites.
set -euo pipefail

REPO="$(cd "$(dirname "$0")/.." && pwd)"
NGINX_BIN="${NGINX_BIN:-nginx}"
NGINX_MIME="${NGINX_MIME:-/etc/nginx/mime.types}"
SHOP="demo.example.com"
ADMIN="admin.example.com"
T="$(mktemp -d)"

command -v "$NGINX_BIN" >/dev/null || { echo "nginx not found. Set NGINX_BIN=/path/to/nginx" >&2; exit 2; }
[ -f "$NGINX_MIME" ] || { echo "mime.types not found at $NGINX_MIME. Set NGINX_MIME." >&2; exit 2; }

STUB_PID=""
cleanup() {
  [ -f "$T/nginx.pid" ] && "$NGINX_BIN" -p "$T" -c "$T/conf/nginx.conf" -s stop 2>/dev/null || true
  [ -n "$STUB_PID" ] && kill "$STUB_PID" 2>/dev/null || true
  rm -rf "$T"
}
trap cleanup EXIT

mkdir -p "$T/conf/snippets" "$T/conf/conf.d" "$T/logs" "$T/tmp" "$T/shop/current/assets" "$T/admin/current/assets"
# Minimal stand-ins for the two builds (the real builds are checked by deploy/verify.sh).
printf '<!doctype html><title>shop shell</title><div id="root"></div>' > "$T/shop/current/index.html"
printf 'console.log(1)' > "$T/shop/current/assets/app-abc123.js"
printf 'User-agent: *\nDisallow: /\n' > "$T/shop/current/robots.txt"
printf '<!doctype html><title>admin shell</title>' > "$T/admin/current/index.html"
printf 'console.log(2)' > "$T/admin/current/assets/admin-abc123.js"
cp "$REPO/deploy/nginx/snippets/"*.conf "$T/conf/snippets/"
cp "$REPO/deploy/nginx/conf.d/sakhicart-upstream.conf" "$T/conf/conf.d/"
for h in "$SHOP" "$ADMIN"; do
  openssl req -x509 -newkey rsa:2048 -nodes -days 2 -keyout "$T/conf/$h.key" -out "$T/conf/$h.pem" -subj "/CN=$h" 2>/dev/null
done

rewrite() { # the shipped file with only ports, certificate paths, web roots and log paths changed
  sed -e 's#listen 80;#listen 8080;#; s#listen \[::\]:80;#listen [::]:8080;#' \
      -e 's#listen 443 ssl http2;#listen 8443 ssl http2;#; s#listen \[::\]:443 ssl http2;#listen [::]:8443 ssl http2;#' \
      -e "s#/etc/letsencrypt/live/\([a-z.]*\)/fullchain.pem#$T/conf/\1.pem#; s#/etc/letsencrypt/live/\([a-z.]*\)/privkey.pem#$T/conf/\1.key#" \
      -e "s#/var/www/sakhicart-admin/current#$T/admin/current#; s#/var/www/sakhicart/current#$T/shop/current#" \
      -e "s#/var/log/nginx#$T/logs#g; s#/var/www/certbot#$T/tmp#" "$1"
}
rewrite "$REPO/deploy/nginx/sakhicart-live.conf" > "$T/conf/live.conf"
rewrite "$REPO/deploy/nginx/sakhicart-admin.conf" > "$T/conf/admin.conf"

cat > "$T/conf/nginx.conf" <<EOF
worker_processes 1;
pid $T/nginx.pid;
error_log $T/logs/main-error.log;
events { worker_connections 64; }
http {
  include $NGINX_MIME;
  access_log off;
  client_body_temp_path $T/tmp/body; proxy_temp_path $T/tmp/proxy; fastcgi_temp_path $T/tmp/fcgi; uwsgi_temp_path $T/tmp/uwsgi; scgi_temp_path $T/tmp/scgi;
  include $T/conf/conf.d/*.conf;
  include $T/conf/live.conf;
  include $T/conf/admin.conf;
}
EOF
# Site files include "snippets/..." relative to the prefix's conf directory.
echo "== nginx -t (both sites and the shared upstream, together)"
"$NGINX_BIN" -t -p "$T/conf" -c "$T/conf/nginx.conf"

# The stub API: answers JSON describing the request; /api/v1/seo/page returns HTML like the real renderer.
cat > "$T/stub.py" <<'PY'
import json, sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
class H(BaseHTTPRequestHandler):
    def _answer(self):
        body = json.dumps({"path": self.path, "method": self.command, "originalUri": self.headers.get("X-Original-URI"),
                           "proto": self.headers.get("X-Forwarded-Proto"), "realIp": self.headers.get("X-Real-IP")}).encode()
        if self.path.startswith("/api/v1/seo/page"):
            if (self.headers.get("X-Original-URI") or "").startswith("/products/missing"):
                self.send_response(404); self.send_header("Content-Type", "text/html"); self.end_headers(); self.wfile.write(b"<title>not found</title>"); return
            self.send_response(200); self.send_header("Content-Type", "text/html"); self.send_header("Content-Security-Policy", "default-src 'none'"); self.end_headers()
            self.wfile.write(b"<!doctype html><title>rendered " + (self.headers.get("X-Original-URI") or "").encode() + b"</title>"); return
        self.send_response(200); self.send_header("Content-Type", "application/json"); self.end_headers(); self.wfile.write(body)
    do_GET = do_POST = do_HEAD = _answer
    def log_message(self, *a): pass
ThreadingHTTPServer(("127.0.0.1", 4000), H).serve_forever()
PY
python3 "$T/stub.py" & STUB_PID=$!
"$NGINX_BIN" -p "$T/conf" -c "$T/conf/nginx.conf"
sleep 1

export CURL_HOME="$T"
printf 'resolve = "%s:8443:127.0.0.1"\nresolve = "%s:8443:127.0.0.1"\nresolve = "%s:8080:127.0.0.1"\ninsecure\nsilent\n' "$SHOP" "$ADMIN" "$SHOP" > "$T/.curlrc"
S="https://$SHOP:8443"; A="https://$ADMIN:8443"
RC=0
expect() { if [ "$2" = "$3" ]; then echo "  PASS  $1"; else echo "  FAIL  $1 (expected '$3', got '$2')"; RC=1; fi; }
contains() { if printf '%s' "$2" | grep -q -- "$3"; then echo "  PASS  $1"; else echo "  FAIL  $1 (no '$3' in: $(printf '%s' "$2" | head -c 200))"; RC=1; fi; }
code() { curl -o /dev/null -w '%{http_code}' "$@"; }
header() { curl -D - -o /dev/null "$2" | tr -d '\r' | grep -i "^$1:" | head -1 | cut -d' ' -f2-; }

echo "== storefront host"
expect "HTTP redirects to HTTPS" "$(code "http://$SHOP:8080/shop")" 301
contains "API calls reach the API unchanged" "$(curl "$S/api/v1/categories?x=1")" '"path": "/api/v1/categories?x=1"'
contains "the API is told the original scheme and client address" "$(curl "$S/api/v1/categories")" '"proto": "https", "realIp": "127.0.0.1"'
contains "product pages go through the page renderer with the original URI" "$(curl "$S/products/indigo-cushion?ref=wa")" 'rendered /products/indigo-cushion?ref=wa'
contains "the home page goes through the renderer" "$(curl "$S/")" 'rendered /'
expect "a missing product is a real 404" "$(code "$S/products/missing-thing")" 404
contains "renderer pages carry the site's CSP, not the API's" "$(header content-security-policy "$S/products/x")" "script-src"
contains "the sitemap comes from the API" "$(curl "$S/sitemap.xml")" '/api/v1/seo/sitemap.xml'
contains "client-side routes get the app shell" "$(curl "$S/checkout")" 'shop shell'
expect "hashed assets are cached for a year" "$(header cache-control "$S/assets/app-abc123.js")" "public, max-age=31536000, immutable"
expect "a missing asset is a 404, not the shell" "$(code "$S/assets/nope.js")" 404
expect "POST to a page is refused" "$(code -X POST "$S/products/x")" 405
expect "media is read-only" "$(code -X POST "$S/media/x.webp")" 405
contains "HSTS is sent" "$(header strict-transport-security "$S/checkout")" "max-age="
expect "/healthz answers" "$(curl "$S/healthz")" "ok"

echo "== edge rate limits"
n429=0; for _ in $(seq 1 30); do [ "$(code -X POST "$S/api/v1/auth/login")" = 429 ] && n429=$((n429+1)); done
expect "sign-in is limited after the burst (30 quick attempts -> some 429)" "$([ $n429 -ge 5 ] && echo limited || echo "not limited ($n429)")" limited
expect "token refresh is not under the sign-in limit" "$(code -X POST "$S/api/v1/auth/refresh")" 200
w429=0; for _ in $(seq 1 40); do [ "$(code -X POST "$S/api/v1/webhooks/razorpay")" = 429 ] && w429=$((w429+1)); done
expect "Razorpay webhooks are never rate limited at the edge" "$w429" 0

echo "== admin host"
contains "the admin app is served" "$(curl "$A/orders/123")" 'admin shell'
expect "the admin app is never indexed" "$(header x-robots-tag "$A/")" "noindex, nofollow"
contains "the admin host proxies the API" "$(curl "$A/api/v1/admin/orders")" '"path": "/api/v1/admin/orders"'

echo "== API down"
kill "$STUB_PID"; STUB_PID=""; sleep 1
contains "public pages fall back to the app shell" "$(curl "$S/products/indigo-cushion")" 'shop shell'
expect "the fallback is a 200" "$(code "$S/products/indigo-cushion")" 200
expect "API calls report 502" "$(code "$S/api/v1/categories")" 502

echo
[ "$RC" -eq 0 ] && echo "Nginx (live + admin) test PASSED" || echo "Nginx (live + admin) test FAILED"
exit "$RC"
