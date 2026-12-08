// OpenAPI fragments for authentication, account, seller and admin endpoints (Milestone 2, auth phase).

const json = (schema) => ({ 'application/json': { schema } });
const err = (description) => ({ description, content: json({ $ref: '#/components/schemas/ErrorResponse' }) });
const okBody = (description = 'OK') => ({ description, content: json({ type: 'object', properties: { success: { type: 'boolean' }, data: {}, meta: { $ref: '#/components/schemas/Meta' } } }) });
const body = (properties, required = []) => ({ required: true, content: json({ type: 'object', additionalProperties: false, required, properties }) });
const str = { type: 'string' };
const audience = { type: 'string', enum: ['customer', 'seller', 'admin'], default: 'customer' };

const SECURED = [{ bearerAuth: [] }];
const secured = (tag, summary, extra = {}) => ({
  tags: [tag], summary, security: SECURED,
  responses: { 200: okBody(), 401: err('Missing, invalid, expired or revoked access token'), 403: err('Authenticated but not permitted'), 404: err('Not found, or belongs to someone else'), ...extra.responses },
  ...extra.rest,
});
const post = (tag, summary, requestBody, responses, description) => ({
  tags: [tag], summary, description, requestBody,
  responses: { 400: err('Validation error'), 429: err('Rate limited'), ...responses },
});

export const authTags = [
  { name: 'Auth', description: 'Registration, sign-in, one-time codes, refresh and sign-out. Refresh tokens live only in HttpOnly cookies.' },
  { name: 'Account', description: 'The signed-in user: profile, password, sessions; customers also addresses and orders.' },
  { name: 'Seller', description: 'Seller workspace. The seller is derived from the token; one seller can never see another seller\'s data.' },
  { name: 'Admin', description: 'Platform administration. Every route needs a specific permission.' },
];

export const authSecuritySchemes = {
  bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT', description: 'Short-lived (15 min) access token from a sign-in or refresh response.' },
};

const credentials = body({ identifier: { ...str, description: 'E-mail or mobile number' }, password: str }, ['identifier', 'password']);
const session = { 200: okBody('Signed in. Access token in the body; refresh token in an HttpOnly, SameSite=Strict cookie scoped to /api/v1/auth.'), 401: err('Invalid credentials'), 403: err('Account not verified, suspended or seller not approved'), 429: err('Too many attempts') };

export const authPaths = {
  '/auth/register': { post: post('Auth', 'Register a customer', body({ fullName: str, email: str, phone: str, password: str }, ['fullName']), { 202: okBody('Code sent (identical response whether or not the contact already exists)'), 503: err('OTP delivery not configured') }) },
  '/auth/seller/register': { post: post('Auth', 'Apply to sell', body({ fullName: str, email: str, phone: str, password: str, displayName: str, sellerType: { type: 'string', enum: ['SHG', 'ARTISAN', 'HOME_ENTREPRENEUR', 'COOPERATIVE', 'OTHER'] } }, ['fullName', 'password', 'displayName', 'sellerType']), { 202: okBody('Application submitted; sign-in stays blocked until an administrator approves') }) },
  '/auth/login': { post: post('Auth', 'Customer password sign-in', credentials, session) },
  '/auth/seller/login': { post: post('Auth', 'Seller portal sign-in', credentials, session) },
  '/auth/admin/login': { post: post('Auth', 'Admin portal sign-in', credentials, session) },
  '/auth/otp/send': { post: post('Auth', 'Send a sign-in code', body({ destination: str, audience }, ['destination']), { 202: okBody('Identical response for every case') }) },
  '/auth/otp/verify': { post: post('Auth', 'Verify a code (completes registration or signs in)', body({ purpose: { type: 'string', enum: ['REGISTER', 'LOGIN'] }, destination: str, code: str, audience }, ['purpose', 'destination', 'code']), { 200: okBody('Verified; signed in unless the account still needs approval'), 422: err('Invalid or expired code') }) },
  '/auth/refresh': { post: post('Auth', 'Rotate the refresh cookie and get a new access token', body({ audience }), { 200: okBody(), 401: err('Invalid, expired or reused refresh token'), 403: err('Untrusted origin or account no longer eligible') }, 'Reuse of an already-rotated token revokes the whole session family.') },
  '/auth/logout': { post: post('Auth', 'Sign out this session', body({ audience }), { 204: { description: 'Signed out (idempotent)' } }) },
  '/auth/logout-all': { post: { ...secured('Auth', 'Sign out everywhere') } },
  '/me': {
    get: secured('Account', 'Current user'),
    patch: secured('Account', 'Update own profile'),
  },
  '/me/password': { post: secured('Account', 'Change password (revokes the other sessions)', { responses: { 204: { description: 'Changed' } } }) },
  '/me/sessions': { get: secured('Account', 'Own active sessions') },
  '/me/sessions/{id}': { delete: secured('Account', 'Revoke one of own sessions', { responses: { 204: { description: 'Revoked' } } }) },
  '/me/addresses': { get: secured('Account', 'Own addresses (customers)'), post: secured('Account', 'Add an address (customers, max 10)', { responses: { 201: okBody('Created') } }) },
  '/me/addresses/{id}': { patch: secured('Account', 'Edit own address'), delete: secured('Account', 'Delete own address', { responses: { 204: { description: 'Deleted' } } }) },
  '/me/orders': { get: secured('Account', 'Own orders (customers)') },
  '/me/orders/{id}': { get: secured('Account', 'One of own orders; another customer\'s order is a 404') },
  '/seller/me': { get: secured('Seller', 'Seller profile and the caller\'s effective permissions') },
  '/seller/staff': { get: secured('Seller', 'Staff of the caller\'s seller'), post: secured('Seller', 'Add a staff member', { responses: { 201: okBody('Created') } }) },
  '/seller/staff/{userId}': { patch: secured('Seller', 'Change a staff member\'s permissions or status') },
  '/seller/products': { get: secured('Seller', 'Own products only') },
  '/seller/products/{id}': { get: secured('Seller', 'One own product'), patch: secured('Seller', 'Edit descriptive fields of an own product') },
  '/seller/orders': { get: secured('Seller', 'Own seller orders only') },
  '/seller/orders/{id}': { get: secured('Seller', 'One own seller order (no customer contact or payment details)') },
  '/admin/users': { get: secured('Admin', 'List users (users.manage)'), post: secured('Admin', 'Create a staff user (users.manage)', { responses: { 201: okBody('Created') } }) },
  '/admin/users/{id}': { get: secured('Admin', 'One user (users.manage)'), patch: secured('Admin', 'Rename or suspend/reactivate; suspension revokes sessions') },
  '/admin/users/{id}/roles': { put: secured('Admin', 'Replace platform roles (users.manage + roles.manage)') },
  '/admin/users/{id}/revoke-sessions': { post: secured('Admin', 'Revoke every session of a user') },
  '/admin/roles': { get: secured('Admin', 'Roles and permissions (roles.manage)') },
  '/admin/sellers': { get: secured('Admin', 'Seller applications and accounts (sellers.view)') },
  '/admin/sellers/{id}': { get: secured('Admin', 'One seller (sellers.view)') },
  '/admin/sellers/{id}/approve': { post: secured('Admin', 'Approve and activate (sellers.approve)') },
  '/admin/sellers/{id}/reject': { post: secured('Admin', 'Reject an application (sellers.approve)') },
  '/admin/sellers/{id}/suspend': { post: secured('Admin', 'Suspend; revokes the seller\'s sessions (sellers.suspend)') },
  '/admin/sellers/{id}/reinstate': { post: secured('Admin', 'Reinstate a suspended seller (sellers.suspend)') },
  '/admin/audit-logs': { get: secured('Admin', 'Audit trail (audit.view)') },
};
