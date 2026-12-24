# Production deployment guide (Milestone 2)

This guide puts the whole of Sakhi Cart into production on one Linux server:

- the customer storefront;
- the seller/SHG dashboard, which is part of the storefront app under `/seller`;
- the admin panel, on its own host name;
- the API, with its background worker;
- PostgreSQL;
- Nginx with HTTPS, daily backups, monitoring and rollback.

It replaces the Milestone 1 static-only setup in [DEPLOYMENT.md](DEPLOYMENT.md). That guide still describes the static-file mechanics this one reuses.

> **Status: prepared and tested locally; not yet run on the real server.** No server, domain or SSH access has been
> provided yet (PROJECT_PROGRESS open issue 17). So every host name, IP address and account below is a placeholder:
> `YOUR.DOMAIN`, `admin.YOUR.DOMAIN`, `deploy@your-server`. [Section 15](#15-what-was-verified-and-how) lists exactly
> what was verified locally and what can only be verified on the server.

Ground rules for whoever runs this:

- **Never delete production data.** No step here drops a table, truncates or runs `migrate:down`. Migrations only move forward, and a backup is taken automatically before them.
- **Never expose credentials.** Secrets live only in `/etc/sakhicart/api.env` on the server (mode 600). They never go into git, chat, tickets, screenshots or `VITE_*` build variables.
- **Payments stay in test mode** (`rzp_test_` keys) until going live is approved in writing ([section 11](#11-going-live-with-payments)). The API refuses live keys unless `PAYMENTS_LIVE_APPROVED=true`.

## Contents

1. [Architecture on the server](#1-architecture-on-the-server)
2. [What you need](#2-what-you-need)
3. [Server preparation (once)](#3-server-preparation-once)
4. [PostgreSQL (once)](#4-postgresql-once)
5. [API configuration (once)](#5-api-configuration-once)
6. [Nginx, domains and HTTPS (once)](#6-nginx-domains-and-https-once)
7. [First deployment](#7-first-deployment)
8. [Every later deployment](#8-every-later-deployment)
9. [Backups and restore testing](#9-backups-and-restore-testing)
10. [Monitoring, logs and alerts](#10-monitoring-logs-and-alerts)
11. [Going live with payments](#11-going-live-with-payments)
12. [Rolling back](#12-rolling-back)
13. [Docker alternative](#13-docker-alternative)
14. [Troubleshooting](#14-troubleshooting)
15. [What was verified, and how](#15-what-was-verified-and-how)

## 1. Architecture on the server

```
Internet ── 443 ──> Nginx ──┬── YOUR.DOMAIN          storefront files    /var/www/sakhicart/current
                            │                         /api/, /media/, product & category pages ─┐
                            └── admin.YOUR.DOMAIN    admin files         /var/www/sakhicart-admin/current
                                                      /api/, /media/ ──────────────────────────┤
                                                                                               v
                         PM2: sakhicart-api     node apps/api/src/server.js   127.0.0.1:4000 (HTTP only)
                         PM2: sakhicart-worker  node apps/api/src/worker.js   background jobs, 127.0.0.1:4001 health
                                                      │
                         PostgreSQL 16          127.0.0.1:5432 (never public)
                         Files                  /var/lib/sakhicart/storage (private), /var/lib/sakhicart/media (photos)
                         Backups                /var/backups/sakhicart (+ off-site copy)
```

| Piece | Where | Release folders | Switch |
|---|---|---|---|
| Storefront and seller dashboard | `/var/www/sakhicart/releases/<time>/` | 5 kept | `current` symlink (`deploy/deploy.sh`) |
| Admin panel | `/var/www/sakhicart-admin/releases/<time>/` | 5 kept | `current` symlink (`deploy/deploy-admin.sh`) |
| API and worker | `/srv/sakhicart/api/releases/<time>-<commit>/` | 5 kept | `current` symlink plus `pm2 reload` (`deploy/api/deploy-api.sh`) |
| Secrets | `/etc/sakhicart/api.env` (600) | not versioned | |
| Uploaded files | `/var/lib/sakhicart/{storage,media}` | outside releases | never touched by deploys |

**Background jobs.** The worker process runs every job:

- stock-hold expiry;
- the payment sweep (expiry, reconciliation, refund retries);
- the seller ledger;
- the e-mail/SMS/WhatsApp sender;
- enquiry reminders;
- housekeeping.

The API runs with `RUN_JOBS=false` and only answers requests. Each job records a heartbeat, and `GET /api/v1/health/jobs` reports a job that has stopped or keeps failing ([section 10](#10-monitoring-logs-and-alerts)).

## 2. What you need

| Item | Notes |
|---|---|
| Linux server | Ubuntu 24.04 LTS. 2 vCPU, 4 GB RAM and 40 GB SSD is enough for launch (API, worker, PostgreSQL and Nginx on one machine). |
| Domain | DNS control for `YOUR.DOMAIN` and `admin.YOUR.DOMAIN`. |
| SSH | A `deploy` user with an SSH key and `sudo` (password-less SSH login disabled for root). |
| Build machine | Your laptop or CI with Node 24 LTS (20+ works; 20 is past end-of-life, so use 24 on the server), npm, git, rsync, ssh. Nothing is built on the server. |
| Off-site backup target | Any S3-compatible bucket or rclone remote, in another account or region. |
| Payment gateway | Razorpay **test** keys to start; live keys only after [section 11](#11-going-live-with-payments). |
| Message providers (optional at launch) | SMTP account, MSG91 (DLT-registered), Meta WhatsApp Business; see [COMMUNICATIONS.md](COMMUNICATIONS.md). |

**Decisions still open** (from the TRD section 18; [OPERATIONS_CHECKLIST.md](OPERATIONS_CHECKLIST.md) tracks them):

- hosting provider and server size;
- backup retention;
- service-level target;
- payment go-live date;
- message providers;
- shipping aggregator.

## 3. Server preparation (once)

```bash
# 3.1 Packages
sudo apt update && sudo apt -y upgrade
sudo apt -y install nginx postgresql-16 postgresql-client-16 certbot rsync curl ufw unattended-upgrades
sudo dpkg-reconfigure -plow unattended-upgrades            # automatic security updates

# 3.2 Node.js 24 LTS (NodeSource) and PM2. Node 20 reached end-of-life in April 2026: do not run it in production.
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt -y install nodejs
sudo npm install -g pm2
pm2 startup systemd -u deploy --hp /home/deploy            # run the printed command: PM2 starts on boot
pm2 install pm2-logrotate                                   # rotates PM2 logs (default 10 MB x 30 files)

# 3.3 Firewall: SSH and web only. PostgreSQL (5432), the API (4000) and the worker (4001) stay closed.
sudo ufw allow OpenSSH && sudo ufw allow "Nginx Full" && sudo ufw --force enable

# 3.4 Folders, owned by the deploy user
sudo mkdir -p /srv/sakhicart/api/releases /var/www/sakhicart/releases /var/www/sakhicart-admin/releases /var/www/certbot \
              /var/lib/sakhicart/storage /var/lib/sakhicart/media /var/backups/sakhicart /var/log/sakhicart /etc/sakhicart
sudo chown -R deploy:deploy /srv/sakhicart /var/www/sakhicart /var/www/sakhicart-admin /var/lib/sakhicart \
                            /var/backups/sakhicart /var/log/sakhicart
sudo chmod 700 /var/lib/sakhicart/storage /var/backups/sakhicart
sudo chmod 755 /var/www /var/www/sakhicart /var/www/sakhicart-admin /var/www/certbot

# 3.5 SSH hardening (keep your current session open while testing a second login)
sudo sed -i 's/^#\?PasswordAuthentication .*/PasswordAuthentication no/; s/^#\?PermitRootLogin .*/PermitRootLogin no/' /etc/ssh/sshd_config
sudo systemctl reload ssh
```

Nginx reads the photographs through the API (`/media/` is proxied), so `/var/lib/sakhicart/media` does not need to be readable by `www-data`.

## 4. PostgreSQL (once)

PostgreSQL listens on localhost only (the Ubuntu default). Create an application role that owns its database, not a superuser:

```bash
sudo -u postgres psql <<'SQL'
CREATE ROLE sakhi_app LOGIN PASSWORD 'GENERATE-A-LONG-RANDOM-PASSWORD';
CREATE DATABASE sakhi_cart OWNER sakhi_app ENCODING 'UTF8' TEMPLATE template0;
\c sakhi_cart
CREATE EXTENSION IF NOT EXISTS pg_trgm;
SQL
```

`pg_trgm` (fuzzy search) is the only extension the schema uses. Migration 0011 creates it if it is missing, which needs more rights than the application role has, so it is created here as `postgres`.

The restore test ([section 9](#9-backups-and-restore-testing)) creates and drops scratch databases. Give it a separate role rather than widening `sakhi_app`:

```bash
sudo -u postgres psql -c "CREATE ROLE sakhi_restore LOGIN CREATEDB PASSWORD 'ANOTHER-LONG-RANDOM-PASSWORD';"
```

Recommended settings for a 4 GB server (`/etc/postgresql/16/main/conf.d/sakhicart.conf`, then `sudo systemctl restart postgresql`):

```
shared_buffers = 1GB
effective_cache_size = 3GB
work_mem = 16MB
maintenance_work_mem = 256MB
max_connections = 50                 # API pool 10 + worker pool 10 + tools
log_min_duration_statement = 500ms   # slow-query log, reviewed weekly (OPERATIONS_CHECKLIST)
log_line_prefix = '%m [%p] %u@%d '
timezone = 'UTC'
```

For point-in-time recovery, add WAL archiving: `archive_mode = on` plus an `archive_command` to the off-site store. Or use a managed PostgreSQL with PITR. The daily dumps in [section 9](#9-backups-and-restore-testing) are the minimum; PITR narrows the loss window from up to a day to minutes.

## 5. API configuration (once)

```bash
# From the repository root on your machine: copy the template (placeholders only) to the server.
scp deploy/api/api.env.production.example deploy@your-server:/tmp/api.env

# On the server:
sudo install -o deploy -g deploy -m 600 /tmp/api.env /etc/sakhicart/api.env && rm /tmp/api.env
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"   # JWT_ACCESS_SECRET
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"   # OTP_HMAC_SECRET (a different value)
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"      # DATA_ENCRYPTION_KEY
nano /etc/sakhicart/api.env
```

Fill in:

- `DATABASE_URL`, with the `sakhi_app` password;
- the three secrets above;
- `CORS_ORIGINS`;
- `PUBLIC_SITE_URL` and `ADMIN_SITE_URL`;
- the Razorpay **test** keys.

Store `DATA_ENCRYPTION_KEY` in the organisation's password manager too. Every setting is explained in the template. The API refuses to start if a required one is missing or unsafe, and names it.

## 6. Nginx, domains and HTTPS (once)

1. DNS: `A` (and `AAAA`) records for `YOUR.DOMAIN` and `admin.YOUR.DOMAIN` pointing at the server. Wait until `dig +short` shows them.
2. Certificates: follow [DEPLOYMENT.md section 5](DEPLOYMENT.md#5-domain-and-ssl-certificate-once) once for each host name. It uses the temporary bootstrap site, `certbot certonly --webroot`, and the renewal hook that reloads Nginx.
3. Install the Milestone 2 site files (from your machine, then on the server):

```bash
scp deploy/nginx/conf.d/sakhicart-upstream.conf deploy/nginx/sakhicart-live.conf deploy/nginx/sakhicart-admin.conf \
    deploy/nginx/snippets/sakhicart-headers-live.conf deploy/nginx/snippets/sakhicart-headers.conf deploy@your-server:/tmp/

sudo sed -i 's/demo\.example\.com/YOUR.DOMAIN/g' /tmp/sakhicart-live.conf
sudo sed -i 's/admin\.example\.com/admin.YOUR.DOMAIN/g' /tmp/sakhicart-admin.conf
sudo install -m 644 /tmp/sakhicart-upstream.conf /etc/nginx/conf.d/sakhicart-upstream.conf
sudo install -m 644 /tmp/sakhicart-headers-live.conf /tmp/sakhicart-headers.conf /etc/nginx/snippets/
sudo install -m 644 /tmp/sakhicart-live.conf /etc/nginx/sites-available/sakhicart.conf
sudo install -m 644 /tmp/sakhicart-admin.conf /etc/nginx/sites-available/sakhicart-admin.conf
sudo ln -sf /etc/nginx/sites-available/sakhicart.conf /etc/nginx/sites-enabled/
sudo ln -sf /etc/nginx/sites-available/sakhicart-admin.conf /etc/nginx/sites-enabled/
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx
```

What the site files do:

- redirect HTTP to HTTPS, with TLS 1.2 and 1.3 and HSTS;
- add security headers, including a CSP that allows Razorpay Checkout;
- proxy `/api/` and `/media/` to the API;
- send product, category, seller, collection, craft, region and journal pages through the API's page renderer, falling back to the plain app if the API is down;
- serve `/sitemap.xml` from the API;
- apply edge rate limits:
  - sign-in, OTP and registration: 10 a minute per address, burst 20;
  - the rest of the API: 20 a second, burst 60;
  - Razorpay webhooks: none.

To restrict the admin host to office or VPN addresses, use the commented `allow`/`deny` lines in `sakhicart-admin.conf`. Recommended once the staff IP ranges are known.

## 7. First deployment

From the repository root on the build machine, with a clean, committed checkout of the release branch:

```bash
# 7.1 API and worker: tests, upload, install, backup, migrations, start under PM2, health check.
deploy/api/deploy-api.sh deploy@your-server

# 7.2 Reference data only (roles, permissions, categories, notification wording). Run this BEFORE 7.3: the super admin
#     needs the SUPER_ADMIN role this creates. --reference-only never runs the sample-data seeders, whatever NODE_ENV is
#     (in production they are skipped anyway); notification wording is seeded as PENDING_APPROVAL.
ssh deploy@your-server 'cd /srv/sakhicart/api/current/apps/api && node database/cli.js seed --reference-only'

# 7.3 Create the first super admin. The password is typed at a hidden prompt and passed in the environment, so it is
#     not echoed, not in shell history and not in the process list. It must be 12+ characters (the script checks).
ssh -t deploy@your-server 'cd /srv/sakhicart/api/current/apps/api && read -rsp "New admin password: " ADMIN_PASSWORD && echo && \
  ADMIN_PASSWORD="$ADMIN_PASSWORD" node scripts/create-admin.js --email you@YOUR.DOMAIN --name "Your Name"'

# 7.4 Storefront (built against the API) and admin panel.
cp apps/storefront/.env.production.example apps/storefront/.env.production   # set VITE_SITE_URL; VITE_API_BASE_URL=/api/v1
SITE_URL=https://YOUR.DOMAIN deploy/deploy.sh deploy@your-server
ADMIN_URL=https://admin.YOUR.DOMAIN STOREFRONT_URL=https://YOUR.DOMAIN deploy/deploy-admin.sh deploy@your-server

# 7.5 Backups from tonight (section 9), then monitoring (section 10).
```

Then check by hand, on a phone as well as a laptop:

- [ ] `https://YOUR.DOMAIN` loads with real categories; a product page loads; `/sitemap.xml` lists live URLs.
- [ ] Sign up as a customer, add to cart, check out with Razorpay **test** mode (test card `4111 1111 1111 1111` or UPI `success@razorpay`), and see the order as Paid.
- [ ] `https://admin.YOUR.DOMAIN`: sign in as the super admin and see that order.
- [ ] A test seller signs up at `/seller/sign-up`; the admin approves them; the seller adds a product; the admin approves it; it appears on the storefront.
- [ ] `curl -s https://YOUR.DOMAIN/api/v1/health/ready` gives `ready`; `/api/v1/health/jobs` gives `ok` within two minutes of the worker starting.
- [ ] Razorpay dashboard (test mode), Webhooks: the test payment's webhook delivered with 200.

## 8. Every later deployment

```bash
git switch main && git pull --ff-only          # the commit being released
deploy/api/deploy-api.sh deploy@your-server    # only if apps/api changed
SITE_URL=https://YOUR.DOMAIN deploy/deploy.sh deploy@your-server
ADMIN_URL=https://admin.YOUR.DOMAIN STOREFRONT_URL=https://YOUR.DOMAIN deploy/deploy-admin.sh deploy@your-server
```

Order matters when a release changes the API contract. Deploy the API first: it accepts the old and new storefront. The scripts stop at the first failure: lint, tests, build, migration, or health check.

**Migrations run safely.** `remote-release.sh` does four things:

- counts pending migrations;
- takes a database backup first (and stops if the backup fails);
- applies the migrations with an advisory lock, so two deployments cannot run them at once;
- only then switches the code.

Migrations are written to be additive (new tables, new nullable columns, new constraints validated against existing rows). That means the previous release keeps working on the new schema, and a code rollback is always possible. A release that ever needs a destructive change must say so in its notes and be planned as two releases.

## 9. Backups and restore testing

**What is backed up:**

- the database (`pg_dump` custom format, one consistent snapshot);
- the private documents folder (seller verification documents, support attachments);
- the product photographs.

`deploy/db/backup.sh` writes a folder per run with checksums, plus a row-count manifest for the restore test.

```bash
# Once, on the server: daily at 02:30 IST (21:00 UTC), with an off-site copy and 14 days kept locally.
crontab -e
# 0 21 * * * OFFSITE_CMD='rclone copy "$1" offsite:sakhicart-backups/$(basename "$1")' RETAIN_DAYS=14 /srv/sakhicart/api/current/deploy/db/backup.sh >> /var/log/sakhicart/backup.log 2>&1

# By hand, any time:
/srv/sakhicart/api/current/deploy/db/backup.sh
```

**Restore test (monthly, and after any PostgreSQL upgrade).** This restores a backup into a new scratch database, checks it, and drops it. The live database is never touched; the script refuses its name.

```bash
RESTORE_ADMIN_URL='postgres://sakhi_restore:...@127.0.0.1:5432/postgres' \
  /srv/sakhicart/api/current/deploy/db/restore-test.sh /var/backups/sakhicart/<latest folder>
```

It checks:

- the checksums;
- that `pg_restore` finishes with no errors;
- the latest migration;
- the row counts against the manifest;
- that triggers and foreign keys are present;
- that the file archives are readable.

Record the result in the operations log ([OPERATIONS_CHECKLIST.md](OPERATIONS_CHECKLIST.md)).

**A real restore** (disaster recovery) is a decision for the person in charge. It loses everything after the backup. Procedure:

1. Stop the apps: `pm2 stop sakhicart-api sakhicart-worker`.
2. Restore into a **new** database: `createdb sakhi_cart_restored`, then `pg_restore --no-owner -d sakhi_cart_restored database.dump`.
3. Point `DATABASE_URL` at it, restore the two file archives into `/var/lib/sakhicart/...`, and start the apps.
4. Reconcile payments made after the backup from the Razorpay dashboard: the payment sweep re-checks open orders automatically.

Keep the old database until the restored one is confirmed.

## 10. Monitoring, logs and alerts

**Health endpoints**, to point an external uptime monitor at, such as UptimeRobot, Better Stack or Healthchecks.io. Check every minute and alert after 2 to 3 failures:

| URL | Healthy | Means when failing |
|---|---|---|
| `https://YOUR.DOMAIN/healthz` | `200 ok` | Nginx or the server is down |
| `https://YOUR.DOMAIN/api/v1/health/ready` | `200` | API down, database unreachable, or migrations pending |
| `https://YOUR.DOMAIN/api/v1/health/jobs` | `200` | a background job stopped (worker down) or keeps failing: stock holds, payment sweep or e-mails are stalling |
| `https://admin.YOUR.DOMAIN/healthz` | `200 ok` | admin site down |
| certificate expiry | more than 14 days left | renewal broken (`sudo certbot renew --dry-run`) |

**Processes.** PM2 restarts a crashed process, with exponential back-off, and restarts on boot.

- `pm2 status` lists the processes;
- `pm2 monit` shows live CPU and memory;
- `pm2 logs sakhicart-api` shows the API log;
- `curl -s 127.0.0.1:4001/health/jobs` gives the worker's own view of its jobs.

**Logs.**

| Source | Location |
|---|---|
| API and worker: structured JSON (pino), one line per request with request id, status and duration; no passwords, OTPs, tokens or card data | `/var/log/sakhicart/*.log`, rotated by pm2-logrotate |
| Nginx | `/var/log/nginx/sakhicart*.log`, rotated by logrotate |
| PostgreSQL slow queries (over 500 ms) | `/var/log/postgresql/` |
| Backups | `/var/log/sakhicart/backup.log` |

Every API error response carries a `requestId`; search the logs for it: `grep <requestId> /var/log/sakhicart/api.out.log`.

**Error monitoring.** There is no third-party error tracker yet: it needs a provider choice, such as Sentry or Better Stack, and a data-processing agreement. Until then:

- each uptime monitor alerts on the health URLs above;
- run `pm2 logs --err` and `grep '"level":50' /var/log/sakhicart/api.out.log` daily (level 50 is an error, 60 is fatal);
- check the admin panel's notification log (failed messages) and payment exceptions (Finance) daily.

[OPERATIONS_CHECKLIST.md](OPERATIONS_CHECKLIST.md) lists the daily, weekly and monthly checks.

**Server metrics.** Use the hosting provider's CPU, RAM and disk graphs with alerts at 80 % disk. `df -h /var/lib/postgresql /var/backups` shows the two folders that grow.

## 11. Going live with payments

Real money starts moving only when **all** of these are true. Record who approved each, and when.

1. The refund, cancellation and shipping policies are approved and published. So is the seller agreement (PRD, TRD section 19).
2. Razorpay account activation (KYC) is complete for the business entity. The settlement bank account is verified.
3. A full test-mode run has passed on the production server: payment, failure, refund and webhook delivery.
4. The business owner has approved going live **in writing**: date, scope and who is on call.

Then, on the server only, follow these steps. Never send live keys over chat or e-mail; copy them from the Razorpay dashboard directly into the file.

```bash
nano /etc/sakhicart/api.env    # RAZORPAY_KEY_ID=rzp_live_..., RAZORPAY_KEY_SECRET=..., RAZORPAY_WEBHOOK_SECRET=...,
                               # PAYMENTS_LIVE_APPROVED=true
pm2 reload /srv/sakhicart/api/current/deploy/api/ecosystem.config.cjs --update-env
pm2 logs sakhicart-api --lines 20 --nostream   # shows: payments: razorpay (LIVE)
```

In the Razorpay dashboard (live mode), create the webhook `https://YOUR.DOMAIN/api/v1/webhooks/razorpay` with the same secret and the events listed in the template. Make one small real purchase and refund it. To go back to test mode, put the test keys back and set `PAYMENTS_LIVE_APPROVED=false`.

## 12. Rolling back

| What | Command | Notes |
|---|---|---|
| API and worker code | `deploy/api/rollback-api.sh deploy@your-server` (`--list` to see releases) | Instant; the schema stays (migrations are additive). Waits for `/health/ready`. |
| Storefront | `deploy/rollback.sh deploy@your-server` | Symlink switch. |
| Admin panel | `APP_DIR=/var/www/sakhicart-admin deploy/rollback.sh deploy@your-server` | Symlink switch. |
| Nginx config | `sudo cp /etc/nginx/sites-available/sakhicart.conf{.bak,} && sudo nginx -t && sudo systemctl reload nginx` | Keep a `.bak` before every edit. |
| Database | Not automatic: see "A real restore" in [section 9](#9-backups-and-restore-testing) | A restore loses newer orders: a decision for a person, never a reflex. |

If a new API release does not become ready within 60 seconds, `remote-release.sh` switches back to the previous release by itself and exits with an error.

## 13. Docker alternative

`docker-compose.yml` runs the same pieces in containers:

- `postgres`;
- `migrate`, a one-off;
- `api`, with `RUN_JOBS=false`;
- `worker`;
- `backup`, a one-off.

The API and worker containers are read-only, drop all capabilities and run as a non-root user. Use it if the client prefers Docker to PM2. Nginx stays on the host, with the same site files: the API is published on `127.0.0.1:4000`.

```bash
cp .env.example .env              # POSTGRES_PASSWORD and the secrets; never committed
docker compose up -d postgres
docker compose run --rm migrate   # explicit release step
docker compose up -d --build api worker
docker compose run --rm backup    # writes ./backups/<time>/
```

For rollback, tag images per release (`docker build -t sakhi-cart-api:<commit> ...`) and start the previous tag. For production, a managed database is preferable to the `postgres` container.

## 14. Troubleshooting

| Symptom | Likely cause and fix |
|---|---|
| `deploy-api.sh` stops with "Uncommitted changes" | Commit first: a release is a commit. |
| API not ready after deploy; log says "Missing required production settings" | A value in `/etc/sakhicart/api.env` is missing or unsafe; the message names it. |
| `/health/ready` 503 with `pending_migrations` | Run `node database/cli.js migrate` in `/srv/sakhicart/api/current/apps/api` (the deploy script normally does this). |
| `/health/jobs` 503, job `never` or `stale` | The worker is not running: `pm2 status`, `pm2 logs sakhicart-worker`. It refuses to start while migrations are pending. |
| `/health/jobs` 503, job `failing` | The job's error is in `pm2 logs sakhicart-worker` and in `job_heartbeats.last_error`. |
| Sign-in answers 429 | Edge limit (10 a minute per address) or the API's lockout after repeated wrong passwords; wait, or check for an attack in the Nginx log. |
| Checkout says payments are unavailable | Razorpay keys not set, or not all three set; or live keys without `PAYMENTS_LIVE_APPROVED=true`. |
| Payment taken but order still unpaid | Webhook not reaching the server (Razorpay dashboard, Webhooks). The payment sweep reconciles within minutes anyway. |
| Product links shared on WhatsApp show the generic preview | `STOREFRONT_INDEX_FILE` or `PUBLIC_SITE_URL` not set, or the API is down (the shell fallback has only site-wide tags). |

## 15. What was verified, and how

Verified locally on 18 December 2026; the [testing report](TESTING_REPORT.md) has the details.

- **Nginx.** `sakhicart-live.conf`, `sakhicart-admin.conf` and `conf.d/sakhicart-upstream.conf` were loaded **together** into real nginx 1.24.0, the Ubuntu 24.04 package, with `deploy/test-nginx-live.sh`. `nginx -t` passes. 24 routing checks pass against a stub API:
  - pages go to the renderer and fall back when the API is down;
  - assets, caching, security headers and HSTS;
  - the edge rate limit on sign-in, with none on webhooks;
  - the admin host and its noindex header.
- **Production install.** The production dependency install (`npm ci --omit=dev --workspace @sakhi-cart/api`) was run from a `git archive` of the repository, exactly as the release script does. No dev dependencies are installed, and the image library (sharp) works.
- **API.** The full API test suite, the browser end-to-end suite, and the background worker with its health endpoint.
- **Templates.** The production environment template parses through the API's own configuration checks.

Not verified, because they need the real server:

- DNS, certificates, `ufw`, PM2 under systemd, `deploy-api.sh` and `remote-release.sh` over SSH;
- `backup.sh` with the server's PostgreSQL 16;
- off-site copy, cron, and real provider credentials (Razorpay live, SMTP, MSG91, WhatsApp).

The first deployment ([section 7](#7-first-deployment)) is the test of these. Run its checklist in full and record the result.
