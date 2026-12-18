# Seller dashboard

The seller portal in the storefront (`/seller`) for sellers, Self Help Groups (SHGs) and their staff. It is written in
plain language for people who are new to selling online: short sentences, one clear next step, every status shown as
words with an icon (never by colour alone), and an explanation on every empty screen. It works on phones: the menu
scrolls sideways and lists become cards.

API: `apps/api/src/modules/seller/`. Screens: `apps/storefront/src/pages/seller/` and `features/seller/`. OpenAPI: the
"Seller dashboard" tag at `/api/v1/docs`.

## Areas

| Screen | Path | Who sees it (permission) | What it does |
|---|---|---|---|
| Home | `/seller` | every active member; each section by its permission | To-do list, total / pending / completed orders, total sales, pending payouts, paid out, 30-day sales chart, products on sale, low and out of stock |
| Orders | `/seller/orders`, `/seller/orders/:id` | `seller_orders.manage` | New → Confirmed → Ready to ship → Dispatched → Delivered, Cancelled. Courier, tracking number and link, delivery updates, cancel with automatic refund |
| Returns | `/seller/returns` | `seller_orders.manage` | Return requests with reasons; accept, refuse (with a reason the customer reads), mark received (optionally back in stock); refund status |
| Products | `/seller/products` | `seller_products.manage` | Add and edit, photos, variants, price, stock, submit for review, rejection reasons (built in the catalogue phase) |
| Stock | `/seller/inventory` | `seller_inventory.manage` | Quantities, adjustments, low-stock alerts, stock movement history (built in the catalogue phase) |
| Earnings | `/seller/earnings` | `seller_finance.view` (owner) | Gross sales, refund adjustments, commission, net earnings, pending settlements, completed payouts, per-item earnings, payout details with bank reference (UTR) |
| Reports | `/seller/reports` | sales and products: `seller_finance.view`; orders: `seller_orders.manage` | Sales by day, product performance, orders; any period up to a year; CSV download (opens in Excel) |
| Store profile | `/seller/profile` | `seller_profile.manage` (owner) | Profile picture and cover picture, description, story, address, contact details, bank details |

Staff can be given products, stock and orders only. Money, the store profile and the application stay with the owner.
The menu hides what a role cannot use, but that is only convenience: the API checks every request.

## Order flow

```
PENDING (New) --accept--> ACCEPTED (Confirmed) --pack--> PACKED (Ready to ship) --dispatch--> SHIPPED (Dispatched) --> DELIVERED
     \______________________ cancel (before dispatch) _____________________/
```

- Sellers see an order only once it is paid (or cash on delivery). Unpaid orders may never be paid, so they are hidden.
- **Confirm** moves the customer's order from Confirmed to Being prepared.
- **Dispatch** records the courier (required), tracking number and tracking link (optional; the link must start with `https://`,
  checked by the API and by a database constraint, because the customer clicks it). The shipment starts as "with the
  courier", and the customer's order becomes shipped (or partly shipped when other sellers have not shipped yet).
  A shipment that staff created earlier and that has not moved is reused.
- **Delivery updates**: on the way, out for delivery, delivered, delivery failed, plus tracking corrections. A shipment
  never moves backwards and a delivered one cannot change. Delivered rolls up to the seller order and the customer's order.
  Until a courier integration exists, delivery is recorded by hand (by the seller or staff). It starts the earning: see below.
- **Cancel** (before dispatch): all of the seller's items or some of them, with a reason (out of stock, cannot be made
  in time, cannot deliver to the address, or another reason written for the customer). The customer is refunded
  automatically through the payment gateway for those lines, or for everything still unrefunded (shipping included)
  when nothing is left in the order. Units go back in stock only if the seller ticks "put back in stock" (a seller who
  has run out should not create stock that does not exist). The refund is recorded as started by `SELLER`. This uses the
  same code as customer cancellation (`cancelPaidItems` in `modules/checkout/orders.service.js`).

Every change is in the order history and the audit log.

## Returns

Customers' return requests (opened by support today) are listed with the item, quantity, value and reason. The seller
can accept, refuse (reason required, shown to the customer) or mark the item received (optionally back in stock). The
refund is created and approved by the platform's finance team (two people), and the seller sees its status.

## Money

All figures come from the finance ledger staff use (`commission_entries`, `seller_settlements`, `payout_transactions`).

| Figure | Meaning |
|---|---|
| Gross sales | The seller's items in paid (or cash-on-delivery) orders, at the price the customer paid |
| Refund adjustments | Items cancelled after payment, plus returns refunded to the customer |
| Commission deductions | The platform's commission on delivered items, worked out by finance after delivery |
| Net earnings | Delivered items after commission and adjustments: what the platform owes over time |
| Not counted yet | Sold items not delivered yet (or delivered but commission not worked out yet) |
| Pending settlements | In the return window, ready for the next payout, or in a payout being prepared (each counted once) |
| Completed payouts | Transfers to the seller's bank account, with the bank reference (UTR) |

Commission rates, the return window (hold period) and the payout schedule are the client's decisions and are set by
finance in the admin panel. Nothing is assumed: an item without an approved commission rule is not counted until one is approved.
Since Phase 8 the page also shows settlement statements (every line, CSV download), payout history, commission by rate and the full ledger
(sales, delivery charges, refunds, adjustments with their reason). See [FINANCE.md](FINANCE.md).
Only the last four digits of the bank account are ever shown.

## Data isolation

- Every route runs `authenticate` → seller audience → `requireSeller()`, which takes the seller from the signed-in
  membership (an `X-Seller-Id` header can only pick a seller the user belongs to). The id is never read from the URL or body.
- Every query has `seller_id = :sellerId`. Another seller's order, shipment, return, settlement or report row is "not found" (404).
  Updates check ownership first; `seller_id` on those rows never changes, so the check cannot be raced.
- Customer data: the delivery name, phone and address while the order is open (needed to ship), with a reminder to use
  them only for this order. Never the customer's account, e-mail, other sellers' items, the order's payment or total.
  Reports and returns carry no customer names or contact details (the orders report has the delivery city and state).
- Documents: the seller's own application documents only (application routes are owner-only).
- Report downloads are recorded in the audit log.

Tests: `apps/api/tests/seller/portal.test.js` (each area, and isolation between two sellers, staff limits and customers),
plus `tests/isolation.test.js`.

## Store images

Profile picture and cover picture (`POST /seller/profile/images/{logo|cover}`, multipart, JPG / PNG / WebP, at least
400 px on the shorter side). Images are decoded and re-encoded to WebP, so location and camera data are removed, and
stored under `sellers/<seller id>/`. The public seller page shows them (the "illustrative photo" note is only shown for a
cover taken from product photos). They are not reviewed before publishing; staff can remove anything unsuitable, and
every change is in the audit log.

## Not built yet

- Customers cannot request a return online yet (support opens it for them); no e-mail / SMS notifications for new orders.
- No courier integration: no pickup booking, labels, live tracking or automatic delivery status.
- Payouts are made by finance as manual bank transfers confirmed with the UTR (FINANCE.md); no payout provider is approved yet.
- One seller per login in the screens (the API supports choosing with `X-Seller-Id`).
- No invoices or GST reports for sellers.
