#!/usr/bin/env bash
# Checks a running Sakhi Cart site over HTTP(S). Used by deploy.sh after every deployment, and by hand:
#   deploy/verify.sh https://demo.example.com
# It checks what the Nginx configuration promises: SPA fallback, caching rules, real 404s for missing build files,
# security headers, robots and sitemap. Exit code 0 means everything passed.
set -uo pipefail

BASE="${1:-}"
if [ -z "$BASE" ]; then echo "Usage: deploy/verify.sh https://your-domain" >&2; exit 2; fi
BASE="${BASE%/}"
FAILS=0
CURL=(curl -sS --max-time 20)
[ "${INSECURE:-0}" = "1" ] && CURL+=(-k)

ok()   { echo "  PASS  $1"; }
fail() { echo "  FAIL  $1"; FAILS=$((FAILS + 1)); }
status() { "${CURL[@]}" -o /dev/null -w '%{http_code}' "$1" 2>/dev/null || echo 000; }
header() { "${CURL[@]}" -I "$2" 2>/dev/null | tr -d '\r' | grep -i "^$1:" | head -1 | cut -d: -f2- | sed 's/^ *//'; }
expect_status() { local got; got="$(status "$BASE$1")"; [ "$got" = "$2" ] && ok "$1 -> $2" || fail "$1 -> expected $2, got $got"; }

echo "Verifying $BASE"
case "$BASE" in https://*) ;; *) echo "  (note: $BASE is not https)";; esac

# The shell and SPA fallback: deep links must return the app, not a server 404.
expect_status "/" 200
expect_status "/healthz" 200
for p in /shop /about /faq /products/anything-goes /category/clothing-apparel /checkout /does/not/exist; do expect_status "$p" 200; done
HTML="$("${CURL[@]}" "$BASE/shop" 2>/dev/null)"
echo "$HTML" | grep -q '<div id="root">' && ok "deep link /shop serves the app shell" || fail "deep link /shop did not return index.html"

# Build output: the hashed script named in index.html must exist, with immutable caching and a JavaScript type.
SCRIPT="$(echo "$HTML" | grep -o '/assets/index-[^"]*\.js' | head -1)"
if [ -n "$SCRIPT" ]; then
  expect_status "$SCRIPT" 200
  CC="$(header cache-control "$BASE$SCRIPT")"
  echo "$CC" | grep -q 'immutable' && ok "hashed assets are cached as immutable ($CC)" || fail "hashed asset Cache-Control is '$CC', expected immutable"
  CT="$(header content-type "$BASE$SCRIPT")"
  echo "$CT" | grep -qi 'javascript' && ok "script content type is $CT" || fail "script content type is '$CT'"
else
  fail "could not find the hashed index-*.js in the page"
fi
expect_status "/assets/missing-file-abc123.js" 404     # must NOT fall back to index.html
expect_status "/missing-image.png" 404

# index.html must not be cached for long, or users would keep pointing at deleted files.
CC="$(header cache-control "$BASE/")"
echo "$CC" | grep -Eqi 'no-cache|no-store|max-age=0' && ok "index.html is not cached ($CC)" || fail "index.html Cache-Control is '$CC'"

# Security headers.
for h in x-content-type-options content-security-policy referrer-policy x-frame-options; do
  [ -n "$(header "$h" "$BASE/")" ] && ok "header $h present" || fail "header $h missing"
done
case "$BASE" in https://*) [ -n "$(header strict-transport-security "$BASE/")" ] && ok "HSTS present" || fail "Strict-Transport-Security missing";; esac

# Search engine files.
expect_status "/robots.txt" 200
expect_status "/sitemap.xml" 200
"${CURL[@]}" "$BASE/sitemap.xml" 2>/dev/null | grep -q "<loc>$BASE/" && ok "sitemap lists URLs for $BASE" || fail "sitemap.xml does not list URLs for $BASE (was it built with VITE_SITE_URL?)"
echo "  INFO  robots.txt says: $("${CURL[@]}" "$BASE/robots.txt" 2>/dev/null | grep -Ei '^(Disallow: /$|Allow: /$)' | head -1)"

# Compression of text assets.
ENC="$("${CURL[@]}" -I -H 'Accept-Encoding: gzip' "$BASE${SCRIPT:-/}" 2>/dev/null | tr -d '\r' | grep -i '^content-encoding:' | head -1)"
echo "$ENC" | grep -qi gzip && ok "text assets are gzip compressed" || fail "no gzip on ${SCRIPT:-/}"

echo
if [ "$FAILS" -eq 0 ]; then echo "All checks passed."; else echo "$FAILS check(s) failed."; fi
exit "$FAILS"
