# Admin panel

The Sakhi Cart admin panel is a separate React app (`apps/admin`) for platform staff. It runs on its own host and talks only
to the API (`/api/v1/admin/...`). Every number and list comes from PostgreSQL through the API. The panel holds no
statistics of its own. (Requested as "Milestone 2, Phase 4".)

The staff screens that used to live in the storefront (`/admin/...`) have been removed. That URL now shows a page linking to
the admin app (`VITE_ADMIN_URL`).

## Running it locally

```bash
npm run db:local                 # embedded PostgreSQL on 127.0.0.1:55432 (leave running)
npm run db:migrate && npm run db:seed   # development seeds include a super admin, a sample seller, products and sample orders
npm run api:dev                  # http://localhost:4000
npm run admin:dev                # http://localhost:5175  (proxies /api and /media to the API)
```

Sign in with the seeded admin (`SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` in `apps/api/.env`; if the password is not set,
the seed prints a generated one). Add `http://localhost:5175` to the API's `CORS_ORIGINS`. The API checks the Origin header
on sign-in and on every change, even through the Vite proxy.

Seeder `006_demo_orders` (development only) creates 4 sample customers and 12 sample orders over the last 24 days in
different states (one still awaiting payment, so not yet placed), with payments, shipments, one return, one completed and one pending refund, a corporate enquiry and a
support ticket. Every sample record is labelled "sample" and uses `example.test` addresses. Shipment events are
append-only, so `db:seed:undo` keeps the sample orders and removes only the enquiry and ticket. Recreate the dev database
to remove the orders.

## Modules and who can use them

The menu shows a module only if the user holds one of its permissions. The API checks the permission again on every request.

| Module | Path | Permissions | What it does |
|---|---|---|---|
| Dashboard | `/` | any admin | Sales, orders, customers, active sellers, pending applications, active products, pending product approvals, returns and cancellations, revenue trend (7/30/90/365 days, Asia/Kolkata days), recent activity. Each section appears only with the matching permission (sales need `reports.view`). |
| Orders | `/orders` | `orders.view`, `orders.manage`, `orders.cancel`, `shipments.manage`, `refunds.approve` | Search and filter by status, payment status, seller and date. Order detail with items, payments, shipments and timeline. Cancel with a reason. Shipment status updates roll up to the seller order and the order. Returns (request, approve, reject, receive, close). Refund workflow: request, approve or reject, mark completed or failed. |
| Customers | `/customers` | `customers.view`, `customers.manage` | Search, profile, orders, addresses, tickets, e-mail / SMS / WhatsApp choices and their history. Suspend or reactivate. Opening a profile is written to the audit log. |
| Sellers | `/sellers` | `sellers.*` | Applications and verification (Phase 3 of the onboarding work), seller profile, suspend or reactivate, performance (sales, orders, cancellations, returns over 30/90/365 days), storefront district (link a seller to a district of their state when their spelling did not match; shows whether the link was matched automatically, chosen by the seller from the district list (client feedback Phase 6) or assigned by an admin, and an admin link is never overwritten; `sellers.review`, audited). The "Explore products by district" homepage section is added hidden; turn it on in Content > Homepage sections. Client feedback Phase 6: the seller page has a "Registration and profile completion" section (seller name, mobile, state, district from the list or typed, completion percentage, missing items marked as needed for approval or optional); a seller who has not chosen a type shows "Type not chosen yet". Approve stays blocked until the application is complete. From Phase 6 on, a new seller's account has no sign-in e-mail: the e-mail shown is the application contact e-mail, which the seller typed and nobody verified. A typed district not in the list shows "(typed by the seller)" and can be linked with the existing storefront-district action. |
| Products | `/products` | `products.*` | Moderation queue, approve or reject with a reason, edit fields, feature, verify or reject ODOP / SHG / Handmade claims (`products.verify_claims`). GI claims link to GI verification. |
| GI verification | `/gi-verifications` | `products.verify_claims` | Client feedback Phase 5. Queue of submitted GI applications with tabs (To review, Correction required, Approved, Rejected, Withdrawn, All) and counts, search by product, seller, GI name or reference. Case page: GI details including the private proprietor and authorised-user fields, documents (each download audited), checklist, product and seller, full history. Start review, approve (optional validity date, never in the past), request correction (remarks required), reject or revoke approval (reason required). Approval needs a submitted, complete application; a reviewer who belongs to the seller is refused. Every action is audited and notifies the seller. English only. See IMPLEMENTATION_NOTES.md ("Client feedback Phase 5"). |
| Categories | `/categories` | `categories.manage` | Two-level tree, slugs, visibility, sort order, category images (re-encoded to WebP). |
| Finance | `/finance` | `payments.view`, `payments.reconcile`, `commissions.*`, `settlements.*` | Overview, transactions, commission rules (propose, approve, version, end), the seller ledger and adjustments, settlements (generate, approve, reject, cancel, statement), payouts (start, confirm with UTR, fail, bank-statement reconciliation), reconciliation. See [FINANCE.md](FINANCE.md). |
| Content | `/cms` | `cms.manage`, `collections.manage` | Banners (English and Hindi text, button label, desktop and phone images, order and schedule), homepage sections (order, visibility, and the collection and size of the product sections), featured collections, About and other pages, artisan stories, brand stories, journal, FAQs, policies. Text is plain text only (no HTML). |
| Corporate enquiries | `/enquiries` | `enquiries.manage` | List and filter (including by quotation status), assign, status, internal notes, follow-up date with a reminder to the owner, last contacted, quotations (draft, sent, accepted, declined, withdrawn, expired). See [COMMUNICATIONS.md](COMMUNICATIONS.md). |
| Support | `/support` | `support.handle` | Tickets, replies and internal notes with up to three attachments, assignment, priority and status, first response time. Replies are sent to the customer. |
| Notifications | `/notifications` | `notifications.view`, `notifications.manage`, `notifications.approve` | Overview (sent, failed, skipped, queue, providers), events and channels, message wording with versions and second-person approval, delivery log with attempts, retry and cancel. See [COMMUNICATIONS.md](COMMUNICATIONS.md). |
| Reports | `/reports` | `reports.view`, `reports.export` | Sales, products, sellers, orders and reconciliation, by period. CSV and XLSX export (`reports.export`). Every export is audited. |
| Settings | `/settings` | `users.manage`, `roles.manage`, `settings.manage`, `audit.view` | Admin users and their roles, role permissions (super admin only), marketplace settings, audit log. |

Default staff roles (seeder `001`): Super admin (everything, MFA required), Seller verifier, Catalogue manager, Order
operations, Finance manager, Support agent, Content manager. A super admin can change which permissions each staff role
holds. The Super admin role, and the customer and seller roles, cannot be edited.

## Rules the API enforces

- **Separation of duties.** The person who requests a refund cannot approve it. The person who generates a settlement
  cannot approve it, and the author of a commission rule cannot approve it.
- **Reasons are required** for cancellations, rejections (refunds, returns, products, sellers) and suspensions.
- **Audit log.** Every change records who, what, before and after, the request ID and the IP address. So do customer
  profile views and report exports.
- **Money** is stored in integer paise and shown in rupees. Reports print rupees with two decimals.
- **Exports** neutralise spreadsheet formulas (cells starting with `=`, `+`, `-`, `@`, tab or carriage return). CSV is
  UTF-8 with a byte-order mark, so Excel shows ₹ and Hindi correctly.
- **Settings** accept only known keys with typed values (`settings.service.js`). Some are public (`GET /api/v1/settings/public`)
  and some are read-only (currency INR, time zone Asia/Kolkata).
- **Uploaded images** (categories, banners, content) are size-limited, type-checked by content, and re-encoded with sharp,
  which drops metadata.
- **Public forms.** The storefront's corporate enquiry and contact forms post to `/api/v1/enquiries` and
  `/api/v1/support/messages`. Both are rate-limited and require consent.

## UI conventions

All lists are paginated on the server and filtered on the server. Filters live in the URL, so a filtered view can be
bookmarked or shared. Every list has a loading skeleton, an empty state and an error state with retry. Destructive or
irreversible actions ask for confirmation, and for a reason where the API needs one. Results show as toasts. Forms are
validated with zod and show the API's field errors next to the field.

## Tests

- API: `apps/api/tests/backoffice/*.test.js` (dashboard, customers, sellers, categories, products, orders, finance, cms,
  service, reports, settings) and `tests/encoding.test.js`. They run against real PostgreSQL and cover each module's rules,
  permissions and audit entries.
- Admin app: `apps/admin/src/tests/*.test.jsx`, with the API mocked: navigation by permission, lists, filters, dialogs and
  workflows for every module.

## Deployment

See [DEPLOYMENT.md](DEPLOYMENT.md), section 15: `deploy/nginx/sakhicart-admin.conf` and `deploy/deploy-admin.sh`.

## Not built yet / decisions needed

- **Checkout is not built**, so real orders do not exist yet. The order, finance and report screens work on the sample
  orders and on the tests' orders.
- **No payment gateway.** Refunds and payouts are recorded manually with the bank or gateway reference. Nothing is sent to
  a provider.
- **No e-mail, SMS or WhatsApp provider connected.** Notifications are built ([COMMUNICATIONS.md](COMMUNICATIONS.md)), but production sends nothing
  until a provider is chosen and configured on the server, and the wording is approved.
- **Business decisions:** commission rates and the finance terms listed in [FINANCE.md](FINANCE.md), cash on delivery and
  free-shipping threshold.
- **Uploaded images** are not scanned for malware. Admin MFA enrolment is not built: MFA is enforced only when configured.
- The development database created before the UTF-8 fix uses WIN1252 encoding. Recreate it (see DEPLOYMENT.md
  troubleshooting) so that ₹ and Hindi text work. `npm run db:check` reports the encoding.
