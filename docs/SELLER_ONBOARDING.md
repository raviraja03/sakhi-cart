# Seller and SHG onboarding

Milestone 2, Phase 2. Lets women entrepreneurs, SHGs, cooperatives and artisans apply to sell, and lets reviewers verify
them. **Nothing is ever approved automatically**: approval is an explicit action by a person with the `sellers.approve`
permission, after a review has been started and every required document has been approved. Authentication and
authorization rules are in [AUTH_SECURITY.md](AUTH_SECURITY.md).

## The application life cycle

```mermaid
stateDiagram-v2
  [*] --> DRAFT: seller registers
  DRAFT --> SUBMITTED: owner submits (checklist complete)
  SUBMITTED --> UNDER_REVIEW: reviewer starts review
  UNDER_REVIEW --> MORE_INFO_REQUIRED: reviewer asks (reason required)
  MORE_INFO_REQUIRED --> SUBMITTED: owner fixes and resubmits
  SUBMITTED --> MORE_INFO_REQUIRED
  UNDER_REVIEW --> APPROVED: approver approves (documents approved)
  SUBMITTED --> REJECTED: reason required
  UNDER_REVIEW --> REJECTED
  MORE_INFO_REQUIRED --> REJECTED
  APPROVED --> SUSPENDED: admin suspends (sessions ended)
  SUSPENDED --> APPROVED: admin reinstates
```

Seven statuses are shown to people (DRAFT, SUBMITTED, UNDER_REVIEW, MORE_INFO_REQUIRED, APPROVED, REJECTED, SUSPENDED).
They are stored as two columns: `sellers.verification_status` (the first six) and `sellers.status` (`PENDING`, `ACTIVE`,
`SUSPENDED`, `CLOSED`). A suspended seller shows as SUSPENDED; the database still forbids `ACTIVE` unless the
verification status is `APPROVED`.

| Status | Applicant can edit | Applicant can upload / delete documents | Seller portal permissions |
|---|---|---|---|
| DRAFT, MORE_INFO_REQUIRED | yes | yes | none |
| SUBMITTED, UNDER_REVIEW, REJECTED | no (409 `APPLICATION_LOCKED`) | no | none |
| APPROVED | profile fields only (see below) | no | enabled |
| SUSPENDED | no | no | none (status screen only) |

A rejected application is final. The applicant sees the reason and is told to contact support; starting a new
application with a new account is a business decision not yet made.

## What an applicant provides

**At sign-up (client feedback, Phase 6)** only seller name, mobile number, state and district are required (state and
district from the district master; today Rajasthan). Group name, seller type, e-mail and password are optional then.
The account is verified and signed in by mobile number; an e-mail given at sign-up is the application contact e-mail.
Everything below is completed on the application page before submission; the submission and approval rules did not
change. See IMPLEMENTATION_NOTES.md, "Client feedback Phase 6".


Group or enterprise name, seller type, contact person, mobile number, e-mail, address, state, district, PIN code, product
categories (1 to 8 of the active top-level categories), business description, artisan story, verification documents, and
bank details for payouts. Bank details **do not block submission** ("when required"): they are needed before the first
payout. If bank details are given, a bank proof document becomes mandatory.

### Required documents (proposed, not final)

Which documents to demand is a client decision (PRD 11). The proposal below lives in one place,
`apps/api/src/modules/onboarding/rules.js`, and the form reads it from the API, so changing it needs no UI change.

| Always | SHG | Cooperative | If bank details given | If GSTIN given | Optional |
|---|---|---|---|---|---|
| Identity proof, address proof | SHG certificate | Group registration | Bank proof | GST certificate | PAN, ODOP, GI, up to 5 other |

## Documents and private storage

- Files are stored under a **server-generated key** (`sellers/<seller id>/<uuid>.<pdf|jpg|png>`) in a private directory
  (`STORAGE_DIR`), mode 0600, never under a public path. Only the key and metadata are in the database.
- **There is no public URL.** Owners and reviewers download through authenticated endpoints that check ownership first
  (another seller's document id is a 404), and send `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`
  and `Cache-Control: no-store`. Every reviewer download is audited.
- **Validation** (`fileCheck.js`): size limit (default 5 MB, `UPLOAD_MAX_BYTES`), type decided from the file's bytes (PDF,
  JPEG, PNG), the claimed type and file extension must agree with those bytes, PDFs containing JavaScript, launch actions
  or embedded files are refused, file names are sanitised (display only), SHA-256 is recorded, at most 25 live documents
  and 5 "other" documents per seller, 40 uploads per hour per user, uploads accepted only on one endpoint.
- Replacing a document soft-deletes the old row (history is kept) and removes the old file. An approved document cannot
  be replaced or removed.
- **Not done:** malware scanning (no ClamAV or cloud scanner integrated) and image re-encoding. A PDF's scripts can also hide
  inside compressed object streams that a byte scan cannot see. Treat reviewers' machines accordingly (open files in a
  sandboxed viewer) until scanning exists.
- **Production storage** is a directory on a Docker volume (`documents`) for now. S3-compatible storage is a later
  driver behind the same three functions in `src/integrations/storage.js`.

## Bank details

The account number is encrypted with AES-256-GCM (`DATA_ENCRYPTION_KEY`), bound to the seller id so a ciphertext copied
to another row will not decrypt. Only the last four digits are ever returned by the API or written to logs and the audit
trail. **Nothing in the API decrypts it**: the payout phase will, on the server. Changing bank details returns the account
to `PENDING`. On approval the account is marked `VERIFIED` only if the seller's bank-proof document was approved; this is
a document check, **not** a bank penny-drop verification. Losing the key loses the numbers; there is no key-rotation job yet.

## What a reviewer can do

| Action | Endpoint | Permission |
|---|---|---|
| List (drafts hidden), open one application | `GET /admin/sellers`, `/:id` | `sellers.view` |
| Start review | `POST /:id/start-review` | `sellers.review` |
| Approve or reject a document (note required to reject) | `POST /:id/documents/:docId/review` | `sellers.review` |
| Open an uploaded document (audited) | `GET /:id/documents/:docId/file` | `sellers.review` |
| Request more information (reason required) | `POST /:id/request-info` | `sellers.review` |
| Internal note (never visible to the applicant) | `POST /:id/notes` | `sellers.review` |
| Approve (only from UNDER_REVIEW, all required documents approved, profile complete) | `POST /:id/approve` | `sellers.approve` |
| Reject (reason required, shown to the applicant) | `POST /:id/reject` | `sellers.approve` |
| Suspend / reinstate | `POST /:id/suspend`, `/reinstate` | `sellers.suspend` |

SELLER_VERIFIER holds view, review and approve. SUPER_ADMIN holds all, including suspend. State changes lock the seller
row, so two reviewers acting at once cannot both succeed. Every action writes an audit entry (actor, before, after,
request id) in the same transaction, and a row in `seller_verification_events`, the append-only history. Reviewers see the
whole history; applicants see only entries marked visible (status changes, document decisions with their notes, reasons).

## What approval switches on

Seller-portal permissions are never stored per user. They are derived on every request from an **ACTIVE** seller plus an
active membership plus the SELLER_OWNER role. Approving therefore enables them at once, for the applicant's existing
session as well, and the approval response and audit entry list exactly which permissions were enabled
(`seller_products.manage`, `seller_inventory.manage`, `seller_orders.manage`, `seller_finance.view`,
`seller_profile.manage`). Approval also re-checks that the owner's membership is active and the role is granted. Before
approval an applicant can sign in, but business routes answer `403 SELLER_NOT_ACTIVE` and their permission list is empty.

## After approval: editing the profile

Owners (and any staff member the owner granted `seller_profile.manage`; none by default) may change contact details,
street address and city, short bio, description, story, member count and categories. **Locked** after approval, because
reviewers verified them: name, legal name, type, GSTIN, state, district and PIN code. They are rejected as unknown fields
even if sent directly. Bank details can be changed by the owner only and go back to verification.

## Endpoints

Applicant (`/api/v1`, seller token, owner only): `GET|PATCH /seller/application`, `PUT /seller/application/bank`,
`POST /seller/application/documents` (multipart), `GET|DELETE /seller/application/documents/:id`,
`POST /seller/application/submit`. Approved seller: `GET|PATCH /seller/profile`, `PUT /seller/profile/bank`.
Public: `GET /seller-onboarding/options`. Reviewers: table above. All are in the OpenAPI document.

## Screens (storefront)

`/become-a-seller` (public information and call to action; the Milestone 1 demo form still shows when no API is
configured), `/seller/sign-up`, `/seller/sign-in`, `/seller/application` (status, checklist, form, documents, bank, submit,
history, onboarding steps), `/seller/profile` (approved sellers), and for staff `/admin/sign-in`, `/admin/sellers`,
`/admin/sellers/:id`. The admin screens live in the storefront bundle as lazy-loaded routes for now; a separate admin
app is a Milestone 2 later-phase item. Hiding a screen is not security: the API enforces everything.

## Known gaps

| Gap | Note |
|---|---|
| No e-mail / SMS notifications | No provider chosen. Applicants must sign in to see a status change or a reviewer's request. |
| Registration needs OTP delivery | A new seller must verify a code. In production this returns 503 until a provider is added (see AUTH_SECURITY.md). |
| No malware scan, no image re-encoding | See above. |
| No penny-drop bank verification | Document check only. |
| Rejected applicants cannot reapply | Business rule not decided. |
| Locked-field changes after approval | There is no "request a change" workflow; support must change them. |
| No ownership transfer or second owner | One active owner per seller (database rule). |
| Required document list | Proposal, to be confirmed by the client. |
| Admin UI is basic | Review queue and review page only; no bulk actions, assignment or SLA timers. |
