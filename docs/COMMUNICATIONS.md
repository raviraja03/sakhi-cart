# Content and customer communication

CMS additions, corporate enquiries with quotations, customer support tickets with attachments, and notifications by
e-mail, SMS, WhatsApp and in-app (Milestone 2, requested as "Milestone 2, Phase 9"). Code: `apps/api/src/modules/notifications`,
`apps/api/src/integrations/messaging`, `apps/api/src/modules/backoffice` (`quotations.service.js`, `tickets.service.js`, CMS),
`apps/admin/src/modules/notifications`, `apps/storefront/src/pages/account`. Migration `0017_content_communication.sql`,
seeder `010_communication.js`.

## Decisions still open

| Decision | Where | Shipped |
|---|---|---|
| E-mail provider | `NOTIFY_EMAIL_PROVIDER=smtp` and `SMTP_*`, `EMAIL_FROM` | None. Production default is `disabled` |
| SMS provider, DLT sender id and DLT templates | `NOTIFY_SMS_PROVIDER=msg91`, `MSG91_*`; each SMS template's DLT id in Admin › Notifications | MSG91 adapter built, not run against MSG91. No DLT registration yet |
| WhatsApp Business account and Meta-approved templates | `NOTIFY_WHATSAPP_PROVIDER=meta`, `WHATSAPP_*`; each template's name in Admin › Notifications | Meta Cloud API adapter built, not run against Meta. No templates approved |
| Final wording of every message | Admin › Notifications › Message wording | Built-in English wording. Outside production it is seeded as approved; in production it is seeded as awaiting approval |
| Which events use which channels | Admin › Notifications › Events and channels | E-mail and in-app for most events; SMS for orders, shipping, cancellations and refunds; WhatsApp off everywhere |
| Which messages are essential (sent even after an opt-out) | `essential` in `catalog.js` | Sign-in codes; order, payment, cancellation and refund confirmations; seller account and payout notices; replies to the person's own requests |
| Hindi wording | Templates have a `locale`; only `en` exists | English only |

## Notifications

### Flow

1. A business change (order paid, shipment dispatched, refund completed, ...) calls `notify(event, ref, transaction)` inside its own
   transaction. The resolver for the event finds the recipients and the values for the message.
2. For each recipient and each channel the event uses, one row goes into `notifications`:
   - in-app: `SENT` straight away (it is the inbox);
   - e-mail, SMS, WhatsApp: `QUEUED`, or `SKIPPED` with the reason (below).
   The rows commit only if the business change commits. A notification error is logged and never undoes the change (savepoint).
3. A dedupe key (event, change, channel, recipient) with a unique index means a repeated request or webhook never sends twice.
4. The background sender (`worker.js`) wakes after the commit and every 5 seconds. It claims due rows with
   `FOR UPDATE SKIP LOCKED` (safe with several API instances) and sends them outside any transaction.
   - Sent: `SENT`, with the provider's message id.
   - Failed and worth retrying (network, 429, 5xx): queued again after 1, 5, 30 and 120 minutes, up to 5 attempts.
   - Failed for good (refused address, missing template id): `FAILED`, visible in the delivery log.
   - A row left `SENDING` by a stopped instance is queued again after 10 minutes, so delivery is at least once.
   Every attempt is kept in `notification_attempts`, which is append-only.
5. Staff can send a failed or cancelled message again (three more attempts) or cancel a waiting one. Sign-in codes are never re-sent.

Skip reasons: `NO_ADDRESS`, `NO_CONSENT` (WhatsApp without opt-in), `OPTED_OUT`, `NO_APPROVED_TEMPLATE`, `CHANNEL_NOT_CONFIGURED`.

### Events

| Event | Recipient | Sent from |
|---|---|---|
| `account.registered` | Customer | Sign-up confirmed with the one-time code |
| `auth.otp` | The person signing in | Sent at once, never queued (below). Cannot be switched off |
| `seller.application_received`, `seller.information_requested`, `seller.approved`, `seller.rejected` | Seller owner | Onboarding and review |
| `product.approved`, `product.rejected` | Seller owner and staff | Catalogue moderation |
| `order.new_for_seller`, `order.confirmed`, `payment.confirmed` | Seller team; customer | Payment confirmed (webhook or verification) |
| `shipment.dispatched`, `shipment.delivery_update` | Customer | Seller dispatch, shipment updates (admin or seller) |
| `order.cancelled`, `order.cancelled_for_seller` | Customer; seller | Customer, seller, staff or sold-out cancellation, with the refund amount |
| `return.updated`, `return.requested_for_seller` | Customer; seller | Return requested, approved, received, refunded, rejected |
| `refund.updated` | Customer | Refund approved, completed, failed, rejected |
| `settlement.updated` | Seller owner | Settlement approved, payout paid (with UTR) or failed |
| `support.ticket_created`, `support.agent_replied` | Customer or the person who wrote in | Contact form, customer ticket, agent reply (not internal notes) |
| `enquiry.received` | The enquirer (e-mail only) | Corporate enquiry form |
| `enquiry.follow_up_due` | Assigned staff member | Follow-up reminder job (every 15 minutes) |

Guest orders are sent to the guest e-mail and phone given at checkout.

### Consent

| Channel | Rule |
|---|---|
| E-mail, SMS | Sent unless the person opted out on that channel. Essential messages are sent even then |
| WhatsApp | Only after an explicit opt-in, essential or not (WhatsApp Business policy) |
| In-app | Always (shown only to the signed-in person) |
| Someone without an account (guest, enquirer) | E-mail and SMS about their own order or request; never WhatsApp |

Customers change their choices on the profile page (`PUT /me/communication-preferences`). Every change is written to
`consent_events` (append-only, with source, IP and browser). Opting out cancels the person's waiting non-essential messages
on that channel, and every waiting WhatsApp message. Staff see the choices and their history on the customer page.

### Wording (templates)

- One template per event, channel and language, in versions: `DRAFT` → `PENDING_APPROVAL` → `APPROVED` (or `REJECTED` with a note).
  Approving a version retires the previous one. A database trigger fixes the wording once a version is submitted, and refuses to
  delete an approved or retired version, so the log always shows what was sent.
- Four eyes: the author cannot approve or reject their own version (API, plus a database check).
- Plain text only. Values are written `{{name}}` and must be among the event's values. Each channel has a length limit, and an
  SMS shows how many parts it uses. The e-mail HTML part is built from the text, with every character escaped.
- SMS and WhatsApp need the provider's own template id before approval: the DLT template id (MSG91) for SMS, the Meta template
  name for WhatsApp. The wording must match what is registered with the provider.
- Permissions: `notifications.view` (support agents, content managers), `notifications.manage` (draft, submit, switch events
  and channels, retry, cancel; content managers), `notifications.approve` (super admin).

### Providers

| Channel | Setting | Values |
|---|---|---|
| E-mail | `NOTIFY_EMAIL_PROVIDER` | `smtp` (any SMTP service), `log`, `disabled` |
| SMS | `NOTIFY_SMS_PROVIDER` | `msg91` (Flow API with DLT templates), `log`, `disabled` |
| WhatsApp | `NOTIFY_WHATSAPP_PROVIDER` | `meta` (Cloud API template messages), `log`, `disabled` |

- `log` is for development and tests. Messages go to an in-memory outbox and the server log and reach no one.
  Production refuses `log`.
- Production defaults to `disabled` for every channel. A provider that is selected but missing a setting stops the API at
  start-up rather than half-working.
- Credentials are read on the server only. The admin panel sees provider names and whether they are live, never keys.
  No credential is in any frontend build.
- `NOTIFY_WORKER=false` turns the sender off on an instance. `NOTIFY_TIMEOUT_MS` bounds each provider call.

### One-time codes

Sign-in and sign-up codes are sent straight away, through the e-mail or SMS provider, with the approved `auth.otp` wording.
They are never queued or retried: the person can ask for a new code. The log keeps the message with the code replaced by `••••••`.
If the channel is switched off, has no approved wording, or the provider fails, the request answers 503
`OTP_DELIVERY_UNAVAILABLE`, and the person can use their password. `OTP_DELIVERY=disabled` still switches codes off entirely.

## Customer support

- **Customers** (My account › Help and support):
  - open a request, optionally about one of their own orders, with up to three files (PDF, JPEG, PNG, WebP, 5 MB each);
  - follow the conversation, reply with files, and mark the request solved;
  - replying to a resolved request opens it again; a closed one takes no replies.
- **Order pages** have "Get help with this order".
- **Files** are checked from their bytes, stored privately under `support/<ticket>/`, and downloaded only as attachments.
  - A customer can open only files on their own requests, and never files on an internal note.
  - Files of a failed message are removed again.
- **Staff** reply or add internal notes with files, assign, set status and priority, and resolve.
  - A reply is sent to the customer: in-app, and by e-mail when e-mail is switched on.
  - Internal notes and system lines are never shown or sent to the customer.

## Corporate enquiries

- The enquiry form stores the enquiry and sends an acknowledgement e-mail to the enquirer.
- Staff assign an owner, set status, add notes and record contacts, and set a follow-up time.
  - When the time arrives, the owner is reminded once per follow-up date, in-app and by e-mail, and the timeline shows the reminder.
- **Quotations.** A quotation is numbered (`QT5001`) and versioned per enquiry, and at most one is open at a time.
  - Draft (amount in paise including GST, valid-until date, what is quoted, terms) → sent (the enquiry becomes Quoted) →
    accepted (Won) or declined (with the customer's reason).
  - A draft or sent quotation can be withdrawn and a revised version drafted.
  - A sent quotation past its date becomes Expired.
  - The quotation document itself is prepared and e-mailed by the team. The system records its terms and outcome.
- The enquiry list filters by quotation status and shows the latest quotation.

## Content (CMS)

Already built in the admin panel phase: homepage banners, section order and visibility, featured collections
(`show_on_homepage`), featured products (collections and the product "featured" switch), About and other pages, artisan
stories, FAQs, and versioned policies published only with legal approval. Added now:

- **Brand stories.** A page type of their own (`BRAND_STORY`), published at `/cms/brand-stories` and shown in the journal.
- **Product sections.** Best sellers, New arrivals and Festive choose their collection and how many products they show
  (Content › Homepage sections › settings).
- **The live storefront reads the CMS.** The About page (CMS page `about`), the FAQ page (published FAQs), and each policy page:
  - a policy is published under its page slug, for example `shipping-policy`, `returns-and-exchange`, `refund-policy`,
    `privacy-policy` or `terms`;
  - a published policy replaces the built-in draft and its "draft" notice;
  - until something is published, the built-in copy is shown.

## API

- **Staff:** `/admin/notifications/*` (overview, events, templates and their actions, preview, log, retry, cancel),
  `/admin/customers/:id/communication`, `/admin/enquiries/:id/quotations`, `/admin/quotations/:id[/send|accept|decline|withdraw]`,
  `/admin/support/attachments/:id`, and file uploads on `/admin/support/tickets/:id/messages`.
- **Customers:** `/me/notifications` (list, read, read-all), `/me/communication-preferences`, `/me/support/*`.
- **Public:** `/cms/brand-stories`.

All are in the OpenAPI document (`/api/v1/docs`).

## Verification

Covered by API integration tests against PostgreSQL:
- outbox, commit and rollback, dedupe;
- consent: opt-out, essential messages, WhatsApp opt-in and cancellation on withdrawal;
- event and channel switches; skip reasons;
- retries with back-off, permanent failure, staff retry and cancel, stale recovery;
- the four-eyes rule, the wording trigger, SMS template ids;
- one-time codes blanked in the log, and 503 when the channel is off;
- inbox; MSG91 and WhatsApp request formats with a simulated provider;
- support files and access rules; quotations, reminders and expiry; brand stories and section settings.

Admin and storefront screens are tested with the API simulated. Not verified:
- a real SMTP server, MSG91 or Meta account (none was available);
- DLT and WhatsApp template registration;
- the screens in a real browser against a running API.
