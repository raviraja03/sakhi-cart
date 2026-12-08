# Authentication and authorization

Implemented in `apps/api` (Milestone 2, authentication phase). The browser side is in `apps/storefront/src/data/auth`
and `src/features/auth`. Every rule below is enforced **in the API**; the React route guard is only a convenience.

## Who can sign in where

| Portal (token `aud`) | Who | Sign-in | Eligibility checked on every sign-in and every refresh |
|---|---|---|---|
| `customer` | CUSTOMER | password (e-mail or mobile) or one-time code | user `ACTIVE`, has the CUSTOMER role |
| `seller` | SELLER_OWNER, SELLER_STAFF | password (owner); staff by one-time code | user `ACTIVE`, an active membership on a seller that is not `CLOSED`; permissions only while the seller is `ACTIVE` (approved) |
| `admin` | SUPER_ADMIN, SELLER_VERIFIER, CATALOGUE_MANAGER, ORDER_OPERATIONS, FINANCE_MANAGER, SUPPORT_AGENT, CONTENT_MANAGER | password | user `ACTIVE`, at least one platform role |

A correct password on the wrong portal is refused exactly like a wrong password. A seller applicant (not yet approved) and a
suspended seller **can** sign in, so they can finish or read their application, but they hold **no** seller permissions and
every business route answers `403 SELLER_NOT_ACTIVE` until an administrator approves. See [SELLER_ONBOARDING.md](SELLER_ONBOARDING.md).

## Tokens and sessions

- **Access token**: JWT (HS256), 15 minutes, claims `sub`, `sid`, `aud`, `iss`, `iat`, `exp` only. No roles or permissions
  inside it, so changing a role takes effect on the next request. The session row is the source of truth: a revoked,
  expired or suspended session is rejected immediately even though the JWT has not expired.
- **Refresh token**: random 256-bit opaque value, stored only as a SHA-256 hash, delivered in an `HttpOnly`,
  `SameSite=Strict` cookie `sc_rt_<portal>` scoped to `/api/v1/auth` (`Secure` in production). Never in a response body.
- **Rotation with reuse detection**: each refresh issues a new token and revokes the old one. Presenting an old token
  again (after a 10 s grace for double submits) revokes the whole family and writes an audit entry.
- **Lifetimes**: idle / absolute: customer 30 d / 90 d, seller 7 d / 30 d, admin 8 h / 12 h. Rotation cannot extend the
  absolute limit.
- **CSRF**: cookie endpoints (`/auth/refresh`, `/auth/logout`) require a trusted `Origin` (CORS allowlist) on top of
  `SameSite=Strict`. All other endpoints use the `Authorization` header, which a cross-site page cannot set.
- The storefront keeps the access token in memory only (never `localStorage`) and restores the session from the
  refresh cookie on page load.

## Passwords, codes and abuse protection

| Control | Rule |
|---|---|
| Password hashing | bcrypt, cost 12 |
| Password policy | customers 10+ characters, staff and admins 12+, max 72 bytes, no single repeated character, may not contain the user's own e-mail name / name |
| Login throttle | 5 failures per account identifier per 15 minutes, 30 per IP; unknown accounts are throttled identically; a dummy hash comparison hides account existence from timing |
| One-time codes | 6 digits, HMAC-SHA256 with a server secret (the code is never stored), 5 minutes, 5 wrong attempts then burned, single use, 60 s resend cooldown, 5 per destination per hour, 20 per IP per hour |
| Enumeration | register and code-send answer identically for known, unknown, pending and suspended contacts and send nothing to ineligible ones |
| Mass assignment | every body schema is `.strict()`; roles, status, owner and price fields cannot be sent by clients |
| Audit | sign-ins (staff), failed admin sign-ins, password changes, role changes, user and seller status changes, refresh-token reuse; secrets are scrubbed by key name; written in the same transaction as the action |

## Authorization model

1. `authenticate` verifies the token, loads the session and the user's current roles, then builds `req.auth`.
2. `requireAudience`, `requireRole`, `requirePermission(...codes)` (all required) and `requireSeller({ permission })`
   guard routes.
3. **Platform permissions** (admin portal) come from the user's platform roles. **Seller permissions** exist only inside
   a seller membership: an `OWNER` has every seller permission; `STAFF` have the permissions the owner granted, limited to
   what the SELLER_STAFF role allows. Platform and seller permissions never mix.
4. **Tenant isolation**: the seller id is derived on the server from the caller's own active membership. The optional
   `X-Seller-Id` header can only pick one of the caller's own sellers (otherwise 403). Every seller query includes
   `sellerId` in its `WHERE`. A resource that belongs to someone else is a **404**, never 403, so ids cannot be probed.
5. **Customer isolation**: `/me/orders` and `/me/addresses` queries always include the caller's `userId`. Sellers and
   admins are refused on customer-only routes. A seller sees only their own part of a multi-seller order, without the
   customer's e-mail or any payment detail.
6. **Admin guards**: no self-modification, the last SUPER_ADMIN cannot be removed or suspended, only a SUPER_ADMIN can
   grant SUPER_ADMIN, only platform roles can be assigned. Suspending a user or a seller revokes their sessions at once.

Role to endpoint summary (`403` for everything not listed):

| Role | Admin API access |
|---|---|
| SUPER_ADMIN | users, roles, sellers (view, approve, suspend), audit log |
| SELLER_VERIFIER | sellers: view, approve / reject |
| Other platform roles | none yet: their endpoints arrive with their modules (catalogue, orders, finance, support, CMS) |

## Verified by tests

`apps/api/tests`: `auth.unit`, `auth.flows`, `sessions`, `isolation`, `admin` (74 tests against real PostgreSQL),
including parallel OTP guessing, refresh-token reuse, expired / forged / `alg: none` tokens, cross-portal tokens,
seller A against seller B (read, write, mass assignment, forged `X-Seller-Id`, staff limits, suspension), customer A
against customer B (orders, addresses, sessions) and the role-by-endpoint matrix.

## Open items (not built, and why)

| Item | Status |
|---|---|
| **OTP delivery** | No SMS or e-mail provider has been chosen. `OTP_DELIVERY=log` (development and tests only; refused in production) keeps codes in an in-memory outbox; production defaults to `disabled`, so code sign-in and registration of mobile-only customers return 503 until a provider is added in `src/integrations/notifier.js`. E-mail and password registration also needs the code to verify the address. |
| **MFA** | The data model (`mfa_verified_at`) and `requireMfaWhenEnabled` are in place and tested. TOTP enrolment and verification are **not built**. `ADMIN_MFA_REQUIRED=true` therefore locks every admin out; leave it `false` until enrolment exists. TRD 7.2 wants MFA for SUPER_ADMIN before launch. |
| **IP rate limiting** | The API-wide and per-route limiters are in-memory (single instance). Use the Redis store before running more than one instance. Login and OTP throttles are database-backed and already multi-instance safe. |
| **Password reset** | Not built (needs OTP delivery). Users can change a known password; admins can create users but not reset passwords. |
| **First administrator** | `ADMIN_PASSWORD='...' npm run admin:create -w apps/api -- --email you@example.com --name "Your Name"`. The development seeder's admin exists only in `NODE_ENV=development`. |
| **Seller and admin portals** | Only the APIs exist. The storefront has customer sign-in, sign-up and a profile page. |
| **Social login, "remember this device", account deletion** | Not in scope. |
