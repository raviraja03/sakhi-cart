# Deployment guide: Linux VPS with Nginx

This guide deploys the Sakhi Cart **Milestone 1 storefront** (a static single-page app with demo data) to a Linux VPS
behind Nginx with HTTPS. It covers first-time setup, every later deployment, rollback and the launch checklist.

> **For the production marketplace (Milestone 2) follow [PRODUCTION_DEPLOYMENT.md](PRODUCTION_DEPLOYMENT.md).** It covers the
> API, the background worker, PostgreSQL, backups and restore tests, the live storefront and the admin panel, and refers back to
> sections 3 to 9 here for the static-site steps (DNS, certificates, the storefront release script). Operational duties and known
> issues are in [OPERATIONS_CHECKLIST.md](OPERATIONS_CHECKLIST.md).

> **Status: prepared and tested locally, not yet deployed.** No server, domain or certificate was available while this was
> written, so nothing here has been run against a real VPS. Section 12 lists exactly what was and was not verified. Do not
> describe the site as "live" until you have followed section 9 on the real server.

## 1. What is being deployed

- The output of `npm run build` (`apps/storefront/dist`): HTML, JavaScript, CSS, fonts, product photographs, `robots.txt`
  and `sitemap.xml`. All of it is static files.
- There is **no Node server, database or API** to run in Milestone 1. Nginx serves the files. Products, sellers and orders are
  sample data inside the JavaScript; demo orders and forms never leave the visitor's browser.
- Milestone 2 adds the API (Express, PostgreSQL) and the admin panel. Section 15 covers the admin panel and its Nginx site.

How a request is served:

```
Browser --HTTPS--> Nginx --> /var/www/sakhicart/current  (symlink to the live release)
                                 +-- releases/20261201-101500/   (previous, kept for rollback)
                                 +-- releases/20261201-143000/   (live)
```

Each deployment uploads a **new timestamped folder** and then switches one symlink. Visitors never see a half-uploaded site,
and rollback is the same one-link switch.

## 2. What you need

| Item | Notes |
|---|---|
| A Linux VPS | Ubuntu 22.04 or 24.04 LTS (Debian 12 also works). 1 vCPU and 1 GB RAM is plenty for static files. |
| A domain name | For example `demo.sakhicart.in`. You must be able to create DNS records for it. |
| SSH access | A user that can run `sudo`, using an SSH key (not a password). |
| A build machine | Your laptop or a CI runner with Node.js 24, npm, `rsync` and `ssh`. Nothing is built on the server. |

Replace `demo.example.com` everywhere below with your real domain.

## 3. DNS

Create these records at your DNS provider and wait for them to propagate:

| Type | Name | Value |
|---|---|---|
| `A` | `demo` (or `@` for the bare domain) | your server's IPv4 address |
| `AAAA` | same | your server's IPv6 address (only if the server has one) |

Check: `dig +short demo.example.com` must print your server's IP. Do not continue until it does, because Let's Encrypt
validates the domain over HTTP.

## 4. Prepare the server (once)

```bash
# 4.1 Update and install packages
sudo apt update && sudo apt -y upgrade
sudo apt -y install nginx rsync curl ufw certbot

# 4.2 Firewall: allow only SSH and web traffic
sudo ufw allow OpenSSH
sudo ufw allow "Nginx Full"          # ports 80 and 443
sudo ufw --force enable
sudo ufw status

# 4.3 Folders. The deploy user owns the releases, Nginx only needs to read them.
sudo mkdir -p /var/www/sakhicart/releases /var/www/certbot
sudo chown -R "$USER":"$USER" /var/www/sakhicart
sudo chmod 755 /var/www /var/www/sakhicart /var/www/certbot
```

`$USER` is the account you will deploy with (it must be the same account `deploy/deploy.sh` logs in as).

## 5. Domain and SSL certificate (once)

Nginx cannot start the HTTPS site until the certificate files exist, and certbot needs a working HTTP site to prove you own
the domain. So there are two steps: a temporary HTTP-only site, then the real one.

```bash
# 5.1 Copy the project's Nginx files to the server (run on YOUR machine, from the repository root)
scp deploy/nginx/sakhicart-bootstrap.conf deploy/nginx/sakhicart.conf you@your-server:/tmp/
scp deploy/nginx/snippets/sakhicart-headers.conf you@your-server:/tmp/

# 5.2 On the server: put your domain into the files
sudo sed -i 's/demo\.example\.com/YOUR.DOMAIN/g' /tmp/sakhicart-bootstrap.conf /tmp/sakhicart.conf
sudo install -m 644 /tmp/sakhicart-headers.conf /etc/nginx/snippets/sakhicart-headers.conf

# 5.3 Temporary HTTP-only site
sudo install -m 644 /tmp/sakhicart-bootstrap.conf /etc/nginx/sites-available/sakhicart.conf
sudo ln -sf /etc/nginx/sites-available/sakhicart.conf /etc/nginx/sites-enabled/sakhicart.conf
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx
curl -i http://YOUR.DOMAIN/        # expect 200 "certificate setup in progress"

# 5.4 Get the certificate (replace the email; it is used only for expiry warnings)
sudo certbot certonly --webroot -w /var/www/certbot -d YOUR.DOMAIN \
     --email you@your-email.example --agree-tos --no-eff-email

# 5.5 Switch to the real site (HTTP redirects to HTTPS)
sudo install -m 644 /tmp/sakhicart.conf /etc/nginx/sites-available/sakhicart.conf
sudo nginx -t && sudo systemctl reload nginx
```

**Automatic renewal.** Certbot installs a systemd timer that renews certificates before they expire. Make Nginx pick up the new
certificate after each renewal, then test the whole renewal path:

```bash
sudo mkdir -p /etc/letsencrypt/renewal-hooks/deploy
printf '#!/bin/sh\nsystemctl reload nginx\n' | sudo tee /etc/letsencrypt/renewal-hooks/deploy/reload-nginx >/dev/null
sudo chmod +x /etc/letsencrypt/renewal-hooks/deploy/reload-nginx
sudo systemctl list-timers | grep certbot
sudo certbot renew --dry-run
```

Optional: also serve `www.YOUR.DOMAIN`. Add the DNS record, include it in the `-d` list when requesting the certificate, and add a
third `server` block that does `return 301 https://YOUR.DOMAIN$request_uri;` for that name.

The Nginx files, in short (see the comments inside them for every line):

| File | Purpose |
|---|---|
| `deploy/nginx/sakhicart.conf` | The site: HTTP to HTTPS redirect, TLS, gzip, caching rules, SPA fallback, `/healthz`, blocked hidden files |
| `deploy/nginx/sakhicart-bootstrap.conf` | Temporary HTTP-only site used only to obtain the first certificate |
| `deploy/nginx/snippets/sakhicart-headers.conf` | Security headers (CSP, HSTS, X-Frame-Options, ...) |

## 6. Configure the build

Settings are read **when the site is built**, not when it runs. On the machine that builds:

```bash
cp apps/storefront/.env.production.example apps/storefront/.env.production
```

Edit `apps/storefront/.env.production`:

| Variable | Meaning |
|---|---|
| `VITE_SITE_URL` | **Required.** The live address, `https://YOUR.DOMAIN`, no trailing slash. Used in canonical links, share previews and the sitemap. |
| `VITE_ALLOW_INDEXING` | Leave **unset** while this is a demo. Then every page says `noindex` and `robots.txt` blocks all crawlers. See section 10 before enabling. |
| `VITE_CONTACT_*` | Optional replacements for the sample contact details on the Contact page. |

`.env.production` is git-ignored. **Never put a secret in any `VITE_*` variable:** these values are compiled into the public
JavaScript. Milestone 1 needs no secrets.

## 7. Test the Nginx configuration before the first deploy (recommended)

`deploy/test-nginx.sh` starts a private Nginx (no root needed) with this project's real config, a throw-away certificate and your
build, then runs the checks in section 9 plus a few negative ones. It works on Linux or WSL and needs `nginx`, `openssl`, `curl`:

```bash
VITE_SITE_URL=https://demo.example.com:8443 npm run build   # the test serves on port 8443
deploy/test-nginx.sh
```

## 8. Deploy

From the repository root, on the build machine:

```bash
SITE_URL=https://YOUR.DOMAIN deploy/deploy.sh you@your-server
```

The script: installs dependencies (`npm ci`), runs lint and the test suite (stops on any failure), builds, uploads to
`/var/www/sakhicart/releases/<timestamp>/`, switches the `current` symlink atomically, keeps the newest 5 releases, then runs
`deploy/verify.sh` against the live URL. Options: `ALLOW_INDEXING=true`, `APP_DIR`, `KEEP`, `SKIP_TESTS=1`.

If the verification step fails, the new release is already live. Roll back (section 11) and investigate.

**Doing it by hand** (if you prefer no scripts):

```bash
npm ci && npm run build
rsync -az --delete apps/storefront/dist/ you@your-server:/var/www/sakhicart/releases/manual-1/
ssh you@your-server 'ln -sfn /var/www/sakhicart/releases/manual-1 /var/www/sakhicart/current'
```

## 9. Verify the live site

Automated checks (also run by `deploy.sh`):

```bash
deploy/verify.sh https://YOUR.DOMAIN
```

It checks: home and `/healthz` return 200; deep links such as `/shop`, `/products/anything`, `/checkout` return the app (SPA
fallback); the hashed JavaScript is served with `Cache-Control: ... immutable`; a missing `/assets/...` file is a real 404, not
`index.html`; `index.html` is not cached; security headers and HSTS are present; `robots.txt` and `sitemap.xml` exist and the
sitemap uses your domain; text assets are gzip compressed.

Then check by hand in a browser (also on a phone):

- [ ] `http://YOUR.DOMAIN` redirects to `https://YOUR.DOMAIN` and shows a padlock.
- [ ] Home page loads with the logo, photos and fonts; no console errors (DevTools, Console).
- [ ] Open `/shop`, pick a product, add it to the cart, go through the demo checkout to the confirmation page.
- [ ] Refresh on a deep link such as `/products/<any-product>`: the page loads (no Nginx 404).
- [ ] Contact and Corporate enquiry forms show the demo confirmation.
- [ ] `https://YOUR.DOMAIN/robots.txt` says `Disallow: /` (demo) and `/sitemap.xml` lists your domain.
- [ ] Certificate: `echo | openssl s_client -connect YOUR.DOMAIN:443 -servername YOUR.DOMAIN 2>/dev/null | openssl x509 -noout -dates`
- [ ] Optional external checks: SSL Labs (ssllabs.com/ssltest) and securityheaders.com.

## 10. Launch checklist (leaving "demo" mode)

The site ships as a **demo that search engines must ignore**. Before real customers or search engines should see it:

1. Replace sample sellers, products, prices, stories, reviews and photographs with real, consented content.
2. Replace the sample contact details, and have the draft policies, FAQ and seller agreement approved and legally reviewed.
3. Decide on real shipping, return, refund and payment rules (PRD section 11). The demo checkout takes no payment at all.
4. Build with `VITE_ALLOW_INDEXING=true` (or `ALLOW_INDEXING=true deploy/deploy.sh ...`) and redeploy. Check `robots.txt` now says
   `Allow: /` with a `Sitemap:` line, then submit `/sitemap.xml` in Google Search Console and Bing Webmaster Tools.
5. Known SEO limit: this is a client-rendered single-page app. Google runs JavaScript, but link-preview bots (WhatsApp, Facebook,
   Slack) read only `index.html`, so shared product links show the site-wide preview, not the product's. Fixing that needs
   server-side rendering or pre-rendering, which is planned with Milestone 2.

## 11. Rollback

Every release stays on the server (newest 5). Rolling back switches the symlink back; it takes effect at once and needs no rebuild.

```bash
deploy/rollback.sh you@your-server --list              # releases, with the live one marked
deploy/rollback.sh you@your-server                     # back to the release before the last deployment
deploy/rollback.sh you@your-server 20261201-101500     # to a specific release
SITE_URL=https://YOUR.DOMAIN deploy/rollback.sh you@your-server   # and re-run the live checks afterwards
```

Running it again returns to the newer release. Manual rollback: `ln -sfn /var/www/sakhicart/releases/<release> /var/www/sakhicart/current`.

**Nginx config rollback:** keep a copy before editing (`sudo cp /etc/nginx/sites-available/sakhicart.conf{,.bak}`). If
`nginx -t` fails, nothing has been applied; fix the file or restore the copy.

## 12. What was and was not verified

Verified while preparing this release (on a Windows machine with WSL Ubuntu 24.04):

- `deploy/nginx/sakhicart.conf` passes `nginx -t` on **real nginx 1.24.0** (the version in Ubuntu 24.04) and serves the production
  build correctly, using a self-signed certificate and ports 8080/8443: SPA fallback, immutable caching of `/assets`, no caching of
  `index.html`, real 404s for missing build files, security headers and HSTS, gzip, HTTP to HTTPS redirect, POST refused (405),
  hidden files refused. `deploy/verify.sh` passes all of its checks against that server.
- The release-switch, pruning and rollback logic of `remote-activate.sh` and `rollback.sh` pass a scripted test on Linux.
- The storefront runs without console errors or blocked resources under the exact Content-Security-Policy in the headers file.

**Not verified** (needs your server):

- Anything involving a real VPS, DNS, `ufw`, Let's Encrypt issuance and renewal, or the real domain.
- `deploy.sh` end to end over SSH and rsync (its build, lint and test steps are the standard npm scripts, and the server-side steps
  were tested separately as above).
- HSTS and TLS settings under SSL Labs; behaviour behind a CDN or load balancer (none is assumed).

## 13. Operations

| Task | How |
|---|---|
| See logs | `sudo tail -f /var/log/nginx/sakhicart.access.log` and `...error.log` |
| Update the site | Run `deploy/deploy.sh` again |
| Check certificate renewal | `sudo certbot certificates` and `sudo systemctl list-timers \| grep certbot` |
| Uptime monitoring | Point a monitor at `https://YOUR.DOMAIN/healthz` (returns `ok`) |
| Disk use | Each release is about 12 MB; `KEEP` limits how many are retained |
| Change Nginx settings | Edit, `sudo nginx -t`, then `sudo systemctl reload nginx` |

Caching, so you know what to expect after a deployment:

| Files | Cache rule | Why |
|---|---|---|
| `/assets/*` (JS, CSS, fonts, product photos; names contain a content hash) | 1 year, `immutable` | A changed file gets a new name |
| `index.html` and all page URLs | `no-cache` | It names the current hashed files, so browsers must re-check |
| favicon, app icons, share image in the web root | 7 days | Rarely change |
| `robots.txt`, `sitemap.xml` | 1 hour | So launch-day changes show up quickly |

After a deployment, a visitor who left a tab open may try to load a script that no longer exists. The app handles this: it
shows "A new version is available" with a Reload button instead of a broken page.

## 14. Troubleshooting

| Symptom | Likely cause and fix |
|---|---|
| `nginx -t` says it cannot load the certificate | The certificate does not exist yet. Use the bootstrap config first (section 5), and check the domain in `ssl_certificate` paths. |
| certbot fails with a 404 or timeout | DNS does not point at this server yet, port 80 is blocked (`ufw status`), or the bootstrap config is not enabled. |
| Page loads but is blank, console shows blocked resources | A `Content-Security-Policy` violation. Read the console message, then extend the policy deliberately in `sakhicart-headers.conf`. |
| Refreshing `/shop` gives an Nginx 404 | The SPA fallback is missing: `location /` must contain `try_files $uri /index.html;`. |
| Old version still shows after deploying | `current` points at the old release (`readlink -f /var/www/sakhicart/current`), or a CDN or proxy is caching `index.html`. |
| `403 Forbidden` | Nginx cannot read the files: check `chmod 755` on the folders and that `current` is a valid link. |
| `deploy.sh` stops at `SITE_URL must start with https://` | Set `SITE_URL=https://YOUR.DOMAIN` or `VITE_SITE_URL` in `.env.production`. |
| Sitemap lists `localhost` | The site was built without `VITE_SITE_URL`. Set it and redeploy. |

## 15. Admin panel (apps/admin)

The admin panel is a second static single-page app. Unlike the storefront it needs the **API** (`apps/api`, Node 24 with
PostgreSQL), which must already be running on the server, by default on `127.0.0.1:4000`. Deploying the API itself (process
manager, environment file, migrations, worker) is in [PRODUCTION_DEPLOYMENT.md](PRODUCTION_DEPLOYMENT.md). See also
[ADMIN_PANEL.md](ADMIN_PANEL.md).

Serve the admin panel from its **own host name** (for example `admin.your-domain`). Nginx proxies `/api/` and `/media/`
on that host to the API. The browser then sees a single origin: the refresh cookie stays `SameSite=Strict` and no CORS
preflights are needed.

```bash
# Once: DNS A record for admin.your-domain, certificate as in section 5 (bootstrap config with the admin host), then:
sudo mkdir -p /var/www/sakhicart-admin/releases && sudo chown -R deploy:deploy /var/www/sakhicart-admin
sudo cp deploy/nginx/conf.d/sakhicart-upstream.conf /etc/nginx/conf.d/   # shared API upstream and rate-limit zones
sudo cp deploy/nginx/sakhicart-admin.conf /etc/nginx/sites-available/
sudo sed -i 's/admin.example.com/admin.your-domain/g' /etc/nginx/sites-available/sakhicart-admin.conf
sudo ln -s /etc/nginx/sites-available/sakhicart-admin.conf /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
```

In the API's `.env` on the server, list the admin origin. The API checks `Origin` on sign-in, token refresh and every change:

```
CORS_ORIGINS=https://your-domain,https://admin.your-domain
TRUST_PROXY=1
```

Every deployment, from the repository root on your machine:

```bash
ADMIN_URL=https://admin.your-domain STOREFRONT_URL=https://your-domain deploy/deploy-admin.sh deploy@your-server
```

The script runs the admin lint and tests, builds `apps/admin/dist`, uploads a timestamped release, and switches
`/var/www/sakhicart-admin/current`. It then checks that the app, a client-side route, `/api/v1/health` and the refusal of an
anonymous admin request all answer as expected. To roll back:
`APP_DIR=/var/www/sakhicart-admin deploy/rollback.sh deploy@your-server`.

Optional hardening: restrict the admin host to office or VPN addresses with the commented `allow` / `deny` lines in the
config, and set `ADMIN_MFA_REQUIRED=true` once MFA enrolment exists.

**Verified:** the admin build, and this config loaded into real nginx 1.24 together with the live storefront config and
`conf.d/sakhicart-upstream.conf` (`deploy/test-nginx-live.sh`: 24 checks, including the API proxy, rate limits and headers).
**Not verified:** the script end to end on a server.

## 16. Storefront on the API (Milestone 2)

Once the storefront is built with `VITE_API_BASE_URL=/api/v1`, it needs the API on the same host. Use
`deploy/nginx/sakhicart-live.conf` **instead of** `sakhicart.conf`. It keeps the same static-file rules and adds:

- `/api/` and `/media/`, proxied to the API on `127.0.0.1:4000`;
- `/sitemap.xml`, generated live by the API;
- the product, category, seller, collection, craft, region and journal pages, and the home page, sent through the API's
  page renderer. Crawlers and link previews then get each page's own title, description, image and structured data. If
  the API is unavailable, Nginx serves the normal app shell instead.

On the API, set these in `.env`:

```
PUBLIC_SITE_URL=https://your-domain
STOREFRONT_INDEX_FILE=/var/www/sakhicart/current/index.html
SEO_ALLOW_INDEXING=false            # true only together with VITE_ALLOW_INDEXING=true
CORS_ORIGINS=https://your-domain    # plus the admin host, if any
TRUST_PROXY=1
```

Build the storefront with `VITE_API_BASE_URL=/api/v1` (in `apps/storefront/.env.production`). `deploy.sh` is otherwise
unchanged. Both site files use the `upstream sakhicart_api` block and the rate-limit zones from
`deploy/nginx/conf.d/sakhicart-upstream.conf`; copy that file to `/etc/nginx/conf.d/` first.

**Verified:** the page renderer and sitemap through the API (automated tests), and a production build of the storefront
driven in headless Edge against the API, and this config in real nginx 1.24 (`deploy/test-nginx-live.sh`, 24 checks).
**Not verified:** on a server with a real domain and certificate.
