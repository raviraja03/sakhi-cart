# Known issues and operations checklist

This document is for the people who will run Sakhi Cart in production: the client's operations lead, the developer on call and the finance and support leads.

It has four parts:

1. what is not done, or only partly done, and who must act;
2. the launch checklist;
3. the routine checks (daily, weekly, monthly);
4. incident responses.

It goes with [PRODUCTION_DEPLOYMENT.md](PRODUCTION_DEPLOYMENT.md) (how to deploy) and [TESTING_REPORT.md](TESTING_REPORT.md) (what was tested).

## 1. Known issues and open decisions

Severity:

- **Blocker**: launch with real customers must wait for it.
- **High**: fix before or soon after launch.
- **Medium**: plan it.
- **Low**: accepted for now.

### Blockers for a public launch with real money

| # | Issue | Why it matters | Who | What closes it |
|---|---|---|---|---|
| B1 | **Not deployed.** No server, domain or SSH access yet. | Nothing has run on the production host. | Client | Provide them, then follow PRODUCTION_DEPLOYMENT sections 3 to 7 and record the checklist result. |
| B2 | **Policies and seller agreement are drafts.** Shipping, returns, refunds, cancellation, privacy, grievance officer, seller terms. | Legal requirement (Consumer Protection (E-Commerce) Rules 2020) and TRD 19. | Client / legal | Approved texts published in the CMS. |
| B3 | **Payments are in test mode.** Live Razorpay needs account activation (KYC), the approved policies (B2) and written approval. | The API refuses live keys without `PAYMENTS_LIVE_APPROVED=true`. | Client | PRODUCTION_DEPLOYMENT section 11. |
| B4 | **Commercial rules are sample values.** Commission rates, shipping charge and free-shipping threshold, GST rates per category, return window, payout schedule. | Money is calculated from them. | Client / finance | Enter the approved values in the admin panel (Finance and Settings), with the four-eyes approval it enforces. |
| B5 | **Sample content.** Demo sellers, products, stories and photographs exist only in development databases; production starts empty. | Real sellers must be onboarded and their products approved. | Client | Seller onboarding through the live site. |

### Security and compliance

| # | Issue | Severity | Mitigation now | Fix |
|---|---|---|---|---|
| S1 | **No MFA for staff yet** (TRD 7.2 asks for it on SUPER_ADMIN). Sessions record `mfa_verified_at`, and `ADMIN_MFA_REQUIRED` would enforce it, but there is no enrolment/verification screen. | High | Strong staff passwords (checked), lockout after failed attempts, audited sign-ins, separate admin host; restrict it to office/VPN IPs in Nginx; few super admins. | Build TOTP enrolment, then set `ADMIN_MFA_REQUIRED=true`. |
| S2 | No malware scanning of uploads. Files are type-checked by content, size-limited and stored privately; images are re-encoded (which strips anything hidden in them); PDFs are not scanned. | Medium | Only reviewers open seller documents, through an authorised download. | ClamAV on the server or a cloud scanner before a document is reviewable. |
| S3 | No CAPTCHA on public forms (contact, corporate enquiry, sign-up). | Medium | Per-IP rate limits in the API and at Nginx; consent checkbox; staff can mark spam. | Add Cloudflare Turnstile or hCaptcha if spam appears. |
| S4 | Rate-limit counters are per API process (in memory). | Low (one API process) | One API instance (PM2 fork mode); Nginx limits per address in front. | Redis store before running several API instances. |
| S5 | Personal-data retention: one-time codes, sign-in attempts and dead sessions are now purged automatically (1 / 90 / 30 days). No policy yet for the audit log, closed support tickets, old enquiries or inactive accounts (they are kept). | Medium | Data is private and access-controlled. | Client decides retention periods (DPDP Act 2023), then add them to `src/jobs/retention.js`. |
| S6 | Dependency advisories: one high (unzipper, zip-slip on extraction) and moderate ones (uuid, glob), all pulled in by the spreadsheet export library exceljs 4.4.0 (its latest release). The API only writes spreadsheets; it never opens zip files or uses the affected uuid calls ([TESTING_REPORT](TESTING_REPORT.md) section 6). | Low | CI prints the full audit and fails on critical advisories. | Replace exceljs or upgrade when a fixed release appears; never use it to read uploaded files. |
| S7 | Secrets are in an env file on the server (mode 600), not a secret manager. | Low | Not in git, not in builds, not in logs; refused when weak. | Move to the host's secret manager if one is adopted; rotate yearly (section 3). |

### Product and integrations

| # | Issue | Severity | Notes |
|---|---|---|---|
| P1 | **No shipping provider integration.** Sellers enter courier and tracking by hand; no PIN-code serviceability, rate quote, label or tracking webhooks. | High (operationally) | The PIN check on the product page is an estimate. Choose an aggregator (Shiprocket, Delhivery, ...) (TRD 18). |
| P2 | **No payout provider.** Payouts are recorded manually with the bank UTR after the bank transfer (duplicate-prevented, reconciled against bank statements). | Medium | Works for launch volumes; RazorpayX Payouts later. |
| P3 | E-mail, SMS and WhatsApp are built but **disabled** until provider accounts, DLT registration and WhatsApp template approval exist. Sign-in by one-time code is off until SMS or e-mail is live. | High | COMMUNICATIONS.md. Customers still see in-app messages; password sign-in works. |
| P4 | No third-party error tracker (Sentry or similar). | Medium | Logs, health endpoints and uptime alerts (section 3). Choose a provider and sign its data-processing terms. |
| P5 | Search engines: product and category pages are pre-rendered for crawlers and link previews by the API (titles, descriptions, images, structured data), but the page body is still rendered in the browser. Not yet checked with real WhatsApp/Facebook previews or Search Console. | Medium | At launch: build with `VITE_ALLOW_INDEXING=true` and `SEO_ALLOW_INDEXING=true`, submit the sitemap, test previews. |
| P6 | Accessibility: an automated axe-core check runs on the key pages in the end-to-end suite ([TESTING_REPORT](TESTING_REPORT.md)), but there has been no Safari/Firefox pass, no real-device pass, and no assistive-technology user testing. | Medium | Before launch, a manual pass on an Android phone, an iPhone, Firefox and with a screen reader. |
| P7 | Hindi: the architecture is ready (UTF-8 everywhere, locale on content), the content is not translated. | Low | Client decides launch languages (TRD 18). |
| P8 | The homepage hero uses three openly licensed craft photographs (credited on /image-credits) as site artwork; all other demo photographs and products exist only in development databases. | Low | Replace the hero photos with the client's own if preferred (apps/storefront/src/components/home/HeroSection.jsx). |
| P9 | Images are served by the API through Nginx with year-long caching. A CDN is not set up. | Low | Add a CDN in front of `/media/` and `/assets/` if traffic or geography needs it. |

### Infrastructure

| # | Issue | Severity | Notes |
|---|---|---|---|
| I1 | Backups are daily dumps; point-in-time recovery (WAL archiving) is not configured, so up to a day of orders could be lost in a disaster. | High | Configure WAL archiving or use a managed PostgreSQL with PITR (PRODUCTION_DEPLOYMENT section 4). |
| I2 | Single server: no redundancy. | Medium | MVP target 99.5 %/month (TRD 13) is achievable; keep a tested restore procedure and a provider snapshot schedule. |
| I3 | The backup and restore scripts were written for the server and checked for syntax and logic, but not yet run end to end against PostgreSQL 16 on the server ([TESTING_REPORT](TESTING_REPORT.md) section 5). | High | Run a backup and a restore test on the first day (section 2). |

## 2. Launch checklist

Tick each box with a date and initials; keep this file (or a copy) as the launch record.

**Before the first deployment**

- [ ] Server, domain (shop and admin host names), SSH key access (B1).
- [ ] Hosting decisions recorded: provider, size, backup retention, off-site location, SLA (TRD 18).
- [ ] Off-site backup bucket created, with credentials stored on the server only.
- [ ] Uptime monitor account; alert recipients (two people) and an escalation phone number.

**Deployment** (PRODUCTION_DEPLOYMENT sections 3 to 7)

- [ ] `nginx -t` passes on the server; SSL Labs grade A; securityheaders.com grade A.
- [ ] `deploy-api.sh` completed: migrations applied, `/health/ready` and `/health/jobs` green.
- [ ] First super admin created; sample data absent (production seeds reference data only).
- [ ] Backup cron installed; first backup run by hand; **restore test passed** on the server (I3).
- [ ] Uptime checks on all five URLs in PRODUCTION_DEPLOYMENT section 10, with a test alert received.

**Functional sign-off on the production server (Razorpay test mode)**

- [ ] Customer: sign up, browse, search, add to cart, check out, pay (test), see the order, cancel an item, and get a partial refund.
- [ ] Payment failure: a declined test payment leaves the order unpaid and the stock released after the hold time.
- [ ] Seller: apply, upload documents, get approved, add a product, see it approved, fulfil an order (confirm, pack, dispatch, deliver), process a return.
- [ ] Admin: seller verification, product moderation, order operations, refund approval (by a second person), settlement generation, approval by a second person, payout recorded with UTR.
- [ ] Each staff role checked against what it must not see (finance hidden from support, and so on).
- [ ] Webhook deliveries succeed in the Razorpay dashboard (test mode).

**Go-live with real customers**

- [ ] B2 policies published; B4 commercial values entered and approved.
- [ ] B3 live payments approved in writing; live keys installed on the server; one real purchase and refund made.
- [ ] Message providers live (P3), or a decision recorded to launch without them.
- [ ] Indexing switched on (P5); sitemap submitted to Google Search Console and Bing.
- [ ] Support contact details real; grievance officer named on the site.

## 3. Routine operations

**Daily (about 10 minutes, support or operations lead)**

- [ ] Uptime monitor: no open alerts overnight.
- [ ] Admin dashboard: orders waiting to be confirmed by sellers for more than a day; returns waiting.
- [ ] Admin, Finance: payment exceptions (paid at the gateway but not in Sakhi Cart, or the reverse); refunds failed or stuck.
- [ ] Admin, Notifications: failed messages (once providers are live).
- [ ] Support tickets and corporate enquiries not answered within the target time.
- [ ] Developer: `pm2 status` (both online, few restarts); `grep -c '"level":50' /var/log/sakhicart/api.out.log` compared with yesterday.

**Weekly**

- [ ] Backup log: seven successful runs; the off-site copy present.
- [ ] PostgreSQL slow-query log (over 500 ms): anything new? Compare with the performance baseline in TESTING_REPORT.
- [ ] Disk use under 70 % (`df -h`); database size trend.
- [ ] `sudo apt list --upgradable`: security updates (unattended-upgrades applies them; reboot if the kernel changed, at a quiet hour).
- [ ] Settlements due this week generated and sent for approval.

**Monthly**

- [ ] **Restore test** (`deploy/db/restore-test.sh`) on the latest backup. Record the result in the log below.
- [ ] `npm audit --omit=dev` on the release branch; plan upgrades for any new advisory.
- [ ] Access review: staff accounts and roles (Admin, Settings, Users). Remove leavers the same day they leave, not monthly.
- [ ] Certificate expiry more than 30 days out (`sudo certbot certificates`).
- [ ] Bank statement reconciliation completed for payouts (Admin, Finance).

**Yearly**

- [ ] Rotate `JWT_ACCESS_SECRET` (all users must sign in again) and `OTP_HMAC_SECRET`; rotate the database password and the Razorpay webhook secret. `DATA_ENCRYPTION_KEY` rotation needs a re-encryption step: plan it with the developer.
- [ ] Review retention periods (S5), the access model, and this checklist.

**Operations log**

| Date | Check | Result | By |
|---|---|---|---|
| | | | |

## 4. Incident response

1. **Detect.** An uptime alert, a customer report, or an error spike in the logs.
2. **Triage** (the on-call developer, within 30 minutes):
   - Is checkout affected? Is data at risk?
   - `/health/ready` and `/health/jobs`;
   - `pm2 status`;
   - `pm2 logs --lines 200`;
   - disk space;
   - PostgreSQL running (`systemctl status postgresql`).
3. **Contain.**
   - Bad release: `deploy/api/rollback-api.sh` (code only, instant).
   - Under attack: tighten the Nginx limits or block addresses (`deny`), and switch the admin host to IP allow-listing.
   - Leaked secret: rotate it (section 3) and revoke all sessions (Admin, Users, revoke sessions, or rotate `JWT_ACCESS_SECRET`).
4. **Payments.** If payments may be affected, check the Razorpay dashboard against Admin, Finance, Payments. The payment sweep reconciles open orders with the gateway every minute once the API is back. Never mark an order paid by hand without the gateway's record.
5. **Data loss or corruption.** Stop writes (`pm2 stop sakhicart-api sakhicart-worker`), take a fresh backup of the current state **before** any repair, then decide on a restore (PRODUCTION_DEPLOYMENT section 9) with the business owner.
6. **Personal-data breach.** Escalate to the business owner at once. Under the DPDP Act 2023, the Data Protection Board and affected people must be informed. If payment or card data could be involved, also inform Razorpay. Preserve logs; do not delete evidence.
7. **Afterwards.** A short written review within a week: timeline, cause, what changes. Add a test or a check for it.
