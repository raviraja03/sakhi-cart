# Checkout, payments and orders

How Sakhi Cart takes money: the server-priced checkout, Razorpay payments, orders, cancellations and refunds.
(Requested as "Milestone 2, Phase 6".) Decisions made for this phase:

- **Gateway: Razorpay**, through an adapter (`apps/api/src/integrations/payments/`), so another gateway can be added
  later. It is tested in **test mode only**; no live keys were requested or used.
- **Prices include GST.** Checkout shows the GST contained in the prices, using the category's rate, then its parent's,
  then the default rate. Nothing is added on top.

## The rules the code enforces

| Rule | How |
|---|---|
| Never trust browser prices | The order is priced from the catalogue on the server (`checkout/pricing.js`). The browser sends only the address and the total it showed. If the server's total differs, the order stops with `PRICE_CHANGED` and the new breakdown. |
| One PostgreSQL transaction per order | Inside one transaction: lock the cart, re-price it, re-check the coupon (row lock), hold the stock, write the order, its seller groups, items, address and price breakdown, count the coupon use, close the cart. If any step fails, nothing is written. |
| No duplicate orders | Placing an order and starting a payment need an `Idempotency-Key` header. A retry with the same key returns the same order. A different body with that key is refused (422). A request still running gets 409. The closed cart also stops a second order made with a new key. |
| No overselling | Stock is held with a conditional update (`on_hand − reserved ≥ quantity`), in variant order to avoid deadlocks. It was tested with two customers racing for the last unit: exactly one order. |
| Paid only when the gateway says so | Either a webhook signed with the webhook secret, or the browser's Checkout signature (key secret) **and then** the server fetching the payment from Razorpay's API. The browser redirect alone changes nothing. Amount and currency must match, or the payment is not applied. |
| Webhooks processed once | Each event is stored with a unique (provider, event id). Replays are answered 200 and ignored. A failed processing attempt is recorded and processed again when Razorpay retries. |
| Refunds never exceed the payment | A database trigger (`refunds_within_payment`) and the services both check it. |
| Separation of duties (staff refunds) | The person who requests a refund cannot approve it. Approval sends it to Razorpay. Refunds from rules (customer cancellation, sold out while paying, duplicate payment, payment for an expired order) need no approval because the amount follows from the rule. |

## Flow

1. **Cart.** The cart is stored in the database: variants, quantities and a coupon (`POST /cart/coupon`). Every read
   re-checks prices and stock, and the cart totals come from the same pricing engine as checkout.
2. **Quote.** `POST /checkout/quote` returns the items, any problems, the coupon result, the shipping charge for the PIN
   code, the GST included and the total.
3. **Place the order.** `POST /checkout/orders` returns the order (`PENDING_PAYMENT`, stock held until `payment_due_at`)
   and the Razorpay payment details (key id, gateway order id, amount). The cart is closed.
4. **Pay.** The storefront opens Razorpay Checkout (UPI, cards, net banking and wallets, as enabled on the Razorpay
   account). The result goes to `POST /checkout/orders/:id/verify`, where the server checks the signature and asks
   Razorpay for the payment.
   - Captured: the order is **CONFIRMED**, the held stock becomes sales and `placed_at` is set.
   - Authorised only: the server captures it first.
   - Failed: the attempt is marked FAILED and the customer can pay again (`POST /checkout/orders/:id/pay` creates a new
     attempt with a new gateway order).
   - Gateway unreachable: the order stays unpaid and the webhook or reconciliation finishes it. The order page checks
     every few seconds.
5. **Webhook.** `POST /api/v1/webhooks/razorpay` handles `payment.captured`, `payment.authorized`, `payment.failed`,
   `order.paid`, `refund.processed` and `refund.failed` the same way.

## Edge cases handled

- **The gateway times out when creating its order.** The order is kept; "Pay now" retries the same attempt.
- **Paid after the hold ran out.** The units are taken again if they are still there. Any that are not are cancelled and
  refunded automatically (or the whole payment, if nothing is left).
- **Paid twice** (two attempts, or two payments on one gateway order). The second payment is recorded separately and
  refunded in full automatically.
- **Unpaid past the deadline.** Every minute the sweeper asks Razorpay first (a payment may have gone through without its
  webhook). Then it cancels the order, releases the stock, gives back the coupon use and puts the items back in the
  customer's cart. If Razorpay cannot be reached, the order is **not** cancelled, because its state is unknown.
- **A payment arrives for a cancelled order.** It is refunded in full automatically.
- **Refund sending fails.** Each refund's id is sent as the Razorpay receipt, and Razorpay is checked for it before
  retrying, so a retry never refunds twice. Retries back off (30 seconds doubling, up to 8 attempts), then the refund is
  marked FAILED. Finance can send it again (`POST /admin/refunds/:id/retry`).
- **Reconciliation.** Every minute, payment attempts that are still open and older than two minutes are checked with
  Razorpay. Finance can run it at once (`POST /admin/finance/payments/reconcile`) or for one payment.

## Orders

- An order has a unique number (`SC…`), one **seller group** (`seller_orders`) per seller, with its share of the discount
  and shipping, and items with snapshots of title, variant, SKU, photo, unit price, discount, GST rate and GST included.
- Every change is written to `order_status_history`.
- **The customer** sees the order list and full details (`GET /me/orders/:id/details`): seller groups, items, shipments,
  payments, refunds and a timeline. The customer can cancel:
  - an unpaid order (nothing was charged);
  - all or some items whose seller has not shipped them. The units go back on sale, and the refund is started at once:
    the cancelled lines' totals, or, when nothing is left, everything not yet refunded, shipping included.
- **Partial fulfilment.** Each seller group has its own status, and shipments roll up into the order status (partly
  shipped, partly delivered). Shipped items are handled by returns.
- **Partial refunds.** Staff can refund any amount up to what is still refundable, per item or per order, and customer
  cancellations refund per line.

## Money

All amounts are integer paise. A discount is shared between the eligible lines, and shipping between the seller groups,
by largest remainder, so the parts always add up exactly. The check `total = subtotal − discount + shipping + tax` holds
for orders and seller groups (`tax` is the tax added on top, which is 0 because prices include GST).

The pricing settings, all editable in the admin panel (Settings):

- `checkout.shipping_flat_minor`: one charge per order. The default is ₹99 until the setting is changed.
- `checkout.free_shipping_threshold_minor`: free shipping from this amount, measured after discounts. Empty means never.
- `tax.default_gst_rate_bp`: the default GST rate. Each category can override it.
- `checkout.stock_reservation_minutes`: the payment window (stock hold).

**These are business decisions.** The development seed uses sample values (₹99, free from ₹1,499, 5% GST, and coupons
SAKHI10, WELCOME100 and FREESHIP).

## Setting up Razorpay test mode

1. In the Razorpay dashboard, switch to **Test mode** and create API keys.
2. Add a webhook pointing at `https://<your domain>/api/v1/webhooks/razorpay`, with a secret you choose. Subscribe it to
   `payment.authorized`, `payment.captured`, `payment.failed`, `order.paid`, `refund.processed` and `refund.failed`.
3. Put them in `apps/api/.env` (never in the repository):
   `RAZORPAY_KEY_ID=rzp_test_…`, `RAZORPAY_KEY_SECRET=…`, `RAZORPAY_WEBHOOK_SECRET=…`.
   Outside production, a live key (`rzp_live_…`) is refused at start-up. Setting only some of the three is also refused.
4. Pay with Razorpay's documented test cards or test UPI ids. No real money moves.

Locally, a webhook needs a public URL (a tunnel such as ngrok, or a staging server). Without one, payments are still
confirmed through the verify call and the reconciliation sweeper. The API logs `payments: RAZORPAY (test mode)` at
start-up.

**Production:** use live keys only on the production server, from its environment, and the live site's security headers
(`deploy/nginx/snippets/sakhicart-headers-live.conf` allows only Razorpay's script, window and endpoints).

## Admin panel

- **Coupons** (`coupons.manage`): create, edit, pause, re-date and change limits. Once a coupon has been used, its code,
  type, value and seller are fixed.
- **Category GST rate** (`categories.manage`).
- **Refunds:** approval sends the refund to Razorpay. A gateway refund cannot be marked completed or failed by hand
  (Razorpay reports it), and a failed one can be sent again.
- **Reconcile now** (`payments.reconcile`).

## Tests

- `apps/api/tests/checkout.test.js`, against real PostgreSQL. Razorpay is simulated: a test-only in-memory gateway
  (`tests/helpers/fakeRazorpay.js`) runs behind the **real adapter**, so its HTTP calls, error handling and signature
  checks are exercised. The tests cover:
  - server pricing, coupons and a stale total;
  - one order per idempotency key;
  - forged signatures, declined payments and retries;
  - signed, invalid and duplicate webhooks;
  - gateway timeouts while creating the order, while confirming the payment, and while processing a webhook;
  - unpaid orders expiring, with a reconciled payment kept and a late payment refunded;
  - two customers racing for the last unit;
  - double payment;
  - partial then full customer cancellation with refunds;
  - the database refund guard, refund retry after a timeout, and staff refunds with separation of duties.
- `tests/pricing.test.js`: the pricing engine (allocation, GST extraction, coupons, shipping).
- `tests/backoffice/coupons.test.js`: coupon administration, category GST rates and reconciliation permissions.
- `apps/storefront/src/features/checkout/livePayments.test.js`: the browser side, with Razorpay's window and the API
  simulated. Only the server's confirmation counts as paid; declined and dismissed payments are handled; retries use new
  idempotency keys.

## Not done yet / decisions needed

- **No real Razorpay test-mode run.** No test keys were available here, so everything is tested against the simulated
  gateway. With test keys in `.env`, the same flow can be tried in a browser.
- Cash on delivery is not offered.
- No invoices or GST invoices.
- No shipping aggregator: every valid PIN code is served at the flat rate, with an estimated 3 to 8 days.
- No notifications (e-mail or SMS) for orders or refunds.
- Guest checkout is not offered: customers sign in, and the guest cart is merged at sign-in.
- Seller payouts (Razorpay Route) are not built. Settlements stay as in the admin panel.
