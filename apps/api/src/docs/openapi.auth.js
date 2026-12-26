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
  { name: 'Onboarding', description: 'Seller and SHG application: draft, documents, submission and status. Applicants can sign in before approval; seller-portal permissions switch on only after an administrator approves.' },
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
  '/auth/seller/register': { post: post('Auth', 'Start a seller application (Phase 6: four required fields)', body({ fullName: str, phone: str, regionId: { type: 'string', format: 'uuid' }, districtId: { type: 'string', format: 'uuid' }, email: str, password: str, displayName: str, sellerType: { type: 'string', enum: ['SHG', 'ARTISAN', 'HOME_ENTREPRENEUR', 'COOPERATIVE', 'OTHER'] } }, ['fullName', 'phone', 'regionId', 'districtId']), { 202: okBody('A code is sent to the mobile number (same answer whether or not it is registered). The account is a DRAFT application with no seller permissions until it is completed, submitted and approved'), 400: err('Validation error, including a district that is not in the chosen state') }, 'regionId and districtId come from GET /seller-onboarding/options (locations). E-mail, password, group or enterprise name and seller type are optional. The account is identified and verified by the mobile number only: an e-mail given here is never sent a code, so it is stored only as the application contact e-mail, never as a sign-in e-mail, and no existing account (verified or not) is matched or changed through it.') },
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
  '/me/notifications': { get: secured('Account', 'Own in-app notifications, newest first (unread, limit, before)') },
  '/me/notifications/{id}/read': { post: secured('Account', 'Mark one notification as read') },
  '/me/notifications/read-all': { post: secured('Account', 'Mark every notification as read') },
  '/me/communication-preferences': {
    get: secured('Account', 'Own e-mail, SMS and WhatsApp choices'),
    put: secured('Account', 'Change them (WhatsApp needs an explicit opt-in; essential messages are always sent)', { responses: { 400: err('Validation error') } }),
  },
  '/me/support/tickets': {
    get: secured('Account', 'Own support requests'),
    post: secured('Account', 'Open a support request, optionally about an own order; JSON, or multipart with up to three files in "files"', { responses: { 201: okBody('Created'), 400: err('Validation error') } }),
  },
  '/me/support/orders': { get: secured('Account', 'Own orders to choose from when opening a request') },
  '/me/support/tickets/{id}': { get: secured('Account', 'One own request with its conversation (no internal notes)') },
  '/me/support/tickets/{id}/messages': { post: secured('Account', 'Reply (re-opens a resolved request; refused once closed)', { responses: { 400: err('Validation error'), 409: err('Closed') } }) },
  '/me/support/tickets/{id}/resolve': { post: secured('Account', 'Mark own request as solved') },
  '/me/support/attachments/{id}': { get: secured('Account', 'Download an attachment on an own request') },
  '/me/orders': { get: secured('Account', 'Own orders (customers)') },
  '/me/orders/{id}': { get: secured('Account', 'One of own orders; another customer\'s order is a 404') },
  '/seller/me': { get: secured('Seller', 'Seller profile and the caller\'s effective permissions') },
  '/seller/staff': { get: secured('Seller', 'Staff of the caller\'s seller'), post: secured('Seller', 'Add a staff member', { responses: { 201: okBody('Created') } }) },
  '/seller/staff/{userId}': { patch: secured('Seller', 'Change a staff member\'s permissions or status') },
  '/seller/products': { get: secured('Seller', 'Own products only') },
  '/seller/products/{id}': { get: secured('Seller', 'One own product'), patch: secured('Seller', 'Edit descriptive fields of an own product') },
  '/admin/users': { get: secured('Admin', 'List users (users.manage)'), post: secured('Admin', 'Create a staff user (users.manage)', { responses: { 201: okBody('Created') } }) },
  '/admin/users/{id}': { get: secured('Admin', 'One user (users.manage)'), patch: secured('Admin', 'Rename or suspend/reactivate; suspension revokes sessions') },
  '/admin/users/{id}/roles': { put: secured('Admin', 'Replace platform roles (users.manage + roles.manage)') },
  '/admin/users/{id}/revoke-sessions': { post: secured('Admin', 'Revoke every session of a user') },
  '/admin/roles': { get: secured('Admin', 'Roles and permissions (roles.manage)') },
  '/seller-onboarding/options': {
    get: {
      tags: ['Onboarding'], summary: 'Form options for the seller application (public)',
      description: 'Seller types, states, product categories, the document catalogue and which documents each seller type must provide. `locations` (Phase 6): the states that have districts in the district master, each with its active districts (id, slug, name, nameHi), for sign-up and the application.',
      responses: { 200: okBody('Options') },
    },
  },
  '/seller/application': {
    get: secured('Onboarding', 'The signed-in owner application: status, profile, documents, bank summary, completion, visible history'),
    patch: secured('Onboarding', 'Edit the application while it is a DRAFT or MORE_INFO_REQUIRED (409 APPLICATION_LOCKED otherwise). Partial: send only what changed. regionId + districtId (Phase 6) are sent together and checked to belong together; they set the state and district.'),
  },
  '/seller/application/bank': { put: secured('Onboarding', 'Save payout details (the account number is encrypted; only the last four digits are ever returned)') },
  '/seller/application/documents': {
    post: {
      tags: ['Onboarding'], summary: 'Upload a verification document (multipart/form-data: documentType, file)', security: SECURED,
      description: 'PDF, JPG or PNG up to the configured size. The type is decided from the file bytes; PDFs with scripts or embedded files are refused. Stored in private storage.',
      requestBody: { required: true, content: { 'multipart/form-data': { schema: { type: 'object', required: ['documentType', 'file'], properties: { documentType: { type: 'string' }, file: { type: 'string', format: 'binary' } } } } } },
      responses: { 201: okBody('Stored'), 401: err('Not signed in'), 403: err('Not permitted'), 409: err('Application locked or document limit reached'), 413: err('File too large'), 415: err('Unsupported or mismatched file type'), 422: err('Unsafe file') },
    },
  },
  '/seller/application/documents/{id}/file': { get: secured('Onboarding', 'Download one of your own documents (attachment, never public)') },
  '/seller/application/documents/{id}': { delete: secured('Onboarding', 'Remove a document that is not yet approved') },
  '/seller/application/submit': { post: secured('Onboarding', 'Submit for review (422 APPLICATION_INCOMPLETE lists what is missing). Never approves automatically.') },
  '/seller/profile': { get: secured('Seller', 'Profile of an approved seller (seller_profile.manage)'), patch: secured('Seller', 'Edit unlocked profile fields after approval (identity and legal fields are locked)') },
  '/seller/profile/bank': { put: secured('Seller', 'Owner changes payout details; they return to PENDING verification') },
  '/admin/sellers': { get: secured('Admin', 'Applications and sellers; drafts hidden by default (sellers.view)') },
  '/admin/sellers/{id}': { get: secured('Admin', 'Full application with documents, history and internal notes (sellers.view)') },
  '/admin/sellers/{id}/start-review': { post: secured('Admin', 'SUBMITTED to UNDER_REVIEW (sellers.review)') },
  '/admin/sellers/{id}/request-info': { post: secured('Admin', 'Ask the applicant for more information; reason required (sellers.review)') },
  '/admin/sellers/{id}/notes': { post: secured('Admin', 'Internal note, hidden from the applicant (sellers.review)') },
  '/admin/sellers/{id}/district': { put: secured('Admin', 'Link the seller to a district of their state, or remove the link with null (sellers.review); audited') },
  '/admin/sellers/{id}/documents/{documentId}/review': { post: secured('Admin', 'Approve or reject one document (sellers.review); only while UNDER_REVIEW') },
  '/admin/sellers/{id}/documents/{documentId}/file': { get: secured('Admin', 'Open an uploaded document; audited (sellers.review)') },
  '/admin/sellers/{id}/approve': { post: secured('Admin', 'Approve and activate: only from UNDER_REVIEW with all required documents approved (sellers.approve)') },
  '/admin/sellers/{id}/reject': { post: secured('Admin', 'Reject with a recorded reason (sellers.approve)') },
  '/admin/sellers/{id}/suspend': { post: secured('Admin', 'Suspend an active seller and end its sessions (sellers.suspend)') },
  '/admin/sellers/{id}/reinstate': { post: secured('Admin', 'Reinstate a suspended seller (sellers.suspend)') },
  '/admin/audit-logs': { get: secured('Admin', 'Audit trail (audit.view)') },
};
