// OpenAPI fragments for the admin panel (Milestone 2, admin phase) and the public content, settings and form endpoints.
// Field rules live in the route files under src/modules/backoffice; docs/ADMIN_PANEL.md explains the workflows.

const json = (schema) => ({ 'application/json': { schema } });
const err = (d) => ({ description: d, content: json({ $ref: '#/components/schemas/ErrorResponse' }) });
const okBody = (d = 'OK') => ({ description: d, content: json({ type: 'object', properties: { success: { type: 'boolean' }, data: {}, meta: { $ref: '#/components/schemas/Meta' } } }) });
const params = (path) => [...path.matchAll(/\{(\w+)\}/g)].map(([, name]) => ({ name, in: 'path', required: true, schema: { type: 'string' } }));
const TAG = 'Admin panel';

const variantParam = { name: 'variant', in: 'query', required: false, schema: { type: 'string', enum: ['desktop', 'mobile'], default: 'desktop' } };
const op = (summary, path, { body = false, created = false, multipart = false, file = false } = {}) => ({
  tags: [TAG], summary, security: [{ bearerAuth: [] }], parameters: params(path),
  ...(body && { requestBody: { required: true, content: json({ type: 'object' }) } }),
  ...(multipart && { requestBody: { required: true, content: { 'multipart/form-data': { schema: { type: 'object', properties: { file: { type: 'string', format: 'binary' } } } } } } }),
  responses: {
    [created ? 201 : 200]: file ? { description: 'CSV or XLSX file (with format=csv|xlsx), otherwise JSON' } : okBody(),
    400: err('Validation error'), 401: err('Not signed in'), 403: err('Missing permission, or separation of duties'), 404: err('Not found'), 409: err('Not allowed in the current state'),
  },
});
const pub = (summary, path, method = 'get') => ({
  [method]: {
    tags: ['Content and forms'], summary, parameters: params(path),
    ...(method === 'post' && { requestBody: { required: true, content: json({ type: 'object' }) } }),
    responses: { [method === 'post' ? 201 : 200]: okBody(), 400: err('Validation error'), 404: err('Not found'), 429: err('Too many submissions') },
  },
});

export const backofficeTags = [
  { name: TAG, description: 'Dashboard, customers, orders, returns, refunds, finance, content, enquiries, support, reports and settings. Every route needs an admin session and a specific permission.' },
  { name: 'Content and forms', description: 'Public content for the storefront, public settings, and the corporate-enquiry and contact forms.' },
];

const P = {
  '/admin/dashboard': { get: op('Dashboard figures (sections by permission; days=7|30|90|365)', '/admin/dashboard') },
  '/admin/customers': { get: op('Customers (q, status, hasOrders, sort)', '/admin/customers') },
  '/admin/customers/{id}': { get: op('Customer profile (audited view)', '/admin/customers/{id}') },
  '/admin/customers/{id}/orders': { get: op('Customer order history', '/admin/customers/{id}/orders') },
  '/admin/customers/{id}/status': { post: op('Suspend or reactivate a customer, with a reason', '/admin/customers/{id}/status', { body: true }) },
  '/admin/sellers/{id}/performance': { get: op('Seller performance (days=30|90|365)', '/admin/sellers/{id}/performance') },
  '/admin/categories/{id}/image': { post: op('Upload a category image', '/admin/categories/{id}/image', { multipart: true, created: true }), delete: op('Remove the category image', '/admin/categories/{id}/image') },
  '/admin/orders': { get: op('Orders (q, status, paymentStatus, paymentMethod, sellerId, from, to)', '/admin/orders') },
  '/admin/orders/{id}': { get: op('Order detail', '/admin/orders/{id}') },
  '/admin/orders/{id}/cancel': { post: op('Cancel before dispatch (restock, refund request)', '/admin/orders/{id}/cancel', { body: true }) },
  '/admin/orders/{id}/seller-orders/{sellerOrderId}/shipments': { post: op('Create a shipment', '/admin/orders/{id}/seller-orders/{sellerOrderId}/shipments', { body: true, created: true }) },
  '/admin/shipments/{id}': { patch: op('Update shipment status (rolls up to the order)', '/admin/shipments/{id}', { body: true }) },
  '/admin/orders/{id}/returns': { post: op('Open a return', '/admin/orders/{id}/returns', { body: true, created: true }) },
  '/admin/orders/{id}/refunds': { post: op('Request a refund (at most what was captured)', '/admin/orders/{id}/refunds', { body: true, created: true }) },
  '/admin/returns': { get: op('Returns (status, q, sellerId)', '/admin/returns') },
  ...Object.fromEntries(['approve', 'reject', 'receive', 'close', 'refund'].map((a) => [`/admin/returns/{id}/${a}`, { post: op(`Return: ${a}`, `/admin/returns/{id}/${a}`, { body: a !== 'refund' }) }])),
  '/admin/refunds': { get: op('Refunds (status, q)', '/admin/refunds') },
  ...Object.fromEntries(['approve', 'reject', 'complete', 'fail'].map((a) => [`/admin/refunds/{id}/${a}`, { post: op(`Refund: ${a}${a === 'approve' ? ' (not by the requester)' : ''}`, `/admin/refunds/{id}/${a}`, { body: true }) }])),
  '/admin/finance/payments': { get: op('Payment transactions', '/admin/finance/payments') },
  '/admin/finance/overview': { get: op('Finance terms in force, settlement calendar, balances by stage and what needs attention', '/admin/finance/overview') },
  '/admin/finance/commission-rules': { get: op('Commission rules (filter by status)', '/admin/finance/commission-rules'), post: op('Propose a commission rule (applies once someone else approves it)', '/admin/finance/commission-rules', { body: true, created: true }) },
  '/admin/finance/commission-rules/preview': { post: op('Which rule would price an item, and the seller/platform split', '/admin/finance/commission-rules/preview', { body: true }) },
  '/admin/finance/commission-rules/{id}': { patch: op('Edit a proposal, or propose a new version of an approved rule', '/admin/finance/commission-rules/{id}', { body: true }) },
  '/admin/finance/commission-rules/{id}/history': { get: op('Versions of a rule and every decision on it', '/admin/finance/commission-rules/{id}/history') },
  ...Object.fromEntries([['approve', 'Approve a proposed rule (not your own)'], ['reject', 'Reject a proposed rule (note)'], ['end', 'End an approved rule now or on a later date']]
    .map(([a, d]) => [`/admin/finance/commission-rules/{id}/${a}`, { post: op(d, `/admin/finance/commission-rules/{id}/${a}`, { body: true }) }])),
  '/admin/finance/ledger': { get: op('Seller ledger: sales, delivery charges, refunds, adjustments, reversals', '/admin/finance/ledger') },
  '/admin/finance/ledger/post': { post: op('Post delivered items and refunds to the ledger now (also runs hourly)', '/admin/finance/ledger/post') },
  '/admin/finance/commissions': { get: op('Ledger entries (older name of /admin/finance/ledger)', '/admin/finance/commissions') },
  '/admin/finance/commissions/compute': { post: op('Post the ledger (older name of /admin/finance/ledger/post)', '/admin/finance/commissions/compute') },
  '/admin/finance/balances': { get: op('What each seller is owed, by stage', '/admin/finance/balances') },
  '/admin/finance/refunds-not-charged': { get: op('Completed refunds on delivered orders not charged to any seller', '/admin/finance/refunds-not-charged') },
  '/admin/finance/adjustments': { post: op('Record a manual credit or debit on a seller ledger (reason required)', '/admin/finance/adjustments', { body: true, created: true }) },
  '/admin/finance/adjustments/{id}/reverse': { post: op('Reverse an adjustment with a new ledger line (reason required)', '/admin/finance/adjustments/{id}/reverse', { body: true, created: true }) },
  '/admin/finance/settlement-periods': { get: op('Settlement cycle, period due, recent periods and what is ready to settle', '/admin/finance/settlement-periods') },
  '/admin/finance/settlements': { get: op('Seller settlements (status OPEN = not finished)', '/admin/finance/settlements') },
  '/admin/finance/settlements/generate': { post: op('Generate settlements for the period due, or for given dates', '/admin/finance/settlements/generate', { body: true, created: true }) },
  '/admin/finance/settlements/{id}': { get: op('Settlement statement: lines by section, payouts, bank (masked), history', '/admin/finance/settlements/{id}') },
  '/admin/finance/settlements/{id}/statement': { get: op('Settlement statement as CSV', '/admin/finance/settlements/{id}/statement', { file: true }) },
  ...Object.fromEntries([['approve', 'Approve (not the generator; totals re-checked)'], ['reject', 'Reject (reason); lines released'], ['cancel', 'Cancel an approved or failed settlement (reason); lines released'],
    ['payout', 'Start the payout (Idempotency-Key header)'], ['pay', 'Record a transfer already made, with its UTR (Idempotency-Key header)']]
    .map(([a, d]) => [`/admin/finance/settlements/{id}/${a}`, { post: op(`Settlement: ${d}`, `/admin/finance/settlements/{id}/${a}`, { body: true, created: a === 'payout' }) }])),
  '/admin/finance/payouts': { get: op('Payout history (filter by status, reconciled yes/no)', '/admin/finance/payouts') },
  '/admin/finance/payouts/exceptions': { get: op('Payout problems: stuck, failed, unmatched, amount mismatch', '/admin/finance/payouts/exceptions') },
  '/admin/finance/payouts/reconcile': { post: op('Match bank statement lines to payouts', '/admin/finance/payouts/reconcile', { body: true }) },
  '/admin/finance/payouts/{id}/complete': { post: op('Confirm a payout with the bank reference (UTR)', '/admin/finance/payouts/{id}/complete', { body: true }) },
  '/admin/finance/payouts/{id}/fail': { post: op('Mark a payout as failed (reason)', '/admin/finance/payouts/{id}/fail', { body: true }) },
  '/admin/finance/reconciliation': { get: op('Reconciliation for a period (from, to)', '/admin/finance/reconciliation') },
  '/admin/cms/banners': { get: op('Banners', '/admin/cms/banners'), post: op('Create a banner', '/admin/cms/banners', { body: true, created: true }) },
  '/admin/cms/banners/{id}': { patch: op('Edit a banner', '/admin/cms/banners/{id}', { body: true }), delete: op('Delete a banner', '/admin/cms/banners/{id}') },
  // ?variant=desktop (default, the main image) or ?variant=mobile (the optional phone image).
  '/admin/banners/{id}/image': {
    post: { ...op('Upload a banner image (?variant=desktop|mobile)', '/admin/banners/{id}/image', { multipart: true, created: true }), parameters: [...params('/admin/banners/{id}/image'), variantParam] },
    delete: { ...op('Remove a banner image (?variant=desktop|mobile)', '/admin/banners/{id}/image'), parameters: [...params('/admin/banners/{id}/image'), variantParam] },
  },
  '/admin/cms/homepage-sections': { get: op('Homepage sections', '/admin/cms/homepage-sections') },
  '/admin/cms/homepage-sections/{id}': { patch: op('Show, hide or rename a section', '/admin/cms/homepage-sections/{id}', { body: true }) },
  '/admin/cms/homepage-sections/order': { put: op('Reorder sections', '/admin/cms/homepage-sections/order', { body: true }) },
  '/admin/cms/pages': { get: op('Pages, artisan stories and journal posts', '/admin/cms/pages'), post: op('Create a page', '/admin/cms/pages', { body: true, created: true }) },
  '/admin/cms/pages/{id}': { get: op('One page', '/admin/cms/pages/{id}'), patch: op('Edit a page', '/admin/cms/pages/{id}', { body: true }), delete: op('Delete an unpublished page', '/admin/cms/pages/{id}') },
  '/admin/cms/pages/{id}/status': { post: op('Publish, unpublish or archive', '/admin/cms/pages/{id}/status', { body: true }) },
  '/admin/cms/pages/{id}/image': { post: op('Upload a page image', '/admin/cms/pages/{id}/image', { multipart: true, created: true }) },
  '/admin/cms/faqs': { get: op('FAQs', '/admin/cms/faqs'), post: op('Create a question', '/admin/cms/faqs', { body: true, created: true }) },
  '/admin/cms/faqs/{id}': { patch: op('Edit a question', '/admin/cms/faqs/{id}', { body: true }), delete: op('Delete a question', '/admin/cms/faqs/{id}') },
  '/admin/cms/policies': { get: op('Policies', '/admin/cms/policies'), post: op('New draft version', '/admin/cms/policies', { body: true, created: true }) },
  '/admin/cms/policies/{key}': { get: op('Versions of a policy', '/admin/cms/policies/{key}') },
  '/admin/cms/policy-versions/{id}': { patch: op('Edit a draft', '/admin/cms/policy-versions/{id}', { body: true }) },
  '/admin/cms/policy-versions/{id}/publish': { post: op('Publish with legal approval', '/admin/cms/policy-versions/{id}/publish', { body: true }) },
  '/admin/assignees': { get: op('Staff who can take enquiries or tickets (for=enquiries|support)', '/admin/assignees') },
  '/admin/enquiries': { get: op('Corporate enquiries', '/admin/enquiries') },
  '/admin/enquiries/{id}': { get: op('One enquiry with its timeline', '/admin/enquiries/{id}'), patch: op('Status, owner, follow-up', '/admin/enquiries/{id}', { body: true }) },
  '/admin/enquiries/{id}/notes': { post: op('Note or contact record', '/admin/enquiries/{id}/notes', { body: true, created: true }) },
  '/admin/support/tickets': { get: op('Support tickets', '/admin/support/tickets') },
  '/admin/support/tickets/{id}': { get: op('One ticket with messages', '/admin/support/tickets/{id}'), patch: op('Status, priority, topic, owner', '/admin/support/tickets/{id}', { body: true }) },
  '/admin/support/tickets/{id}/messages': { post: op('Reply or internal note; JSON, or multipart with up to three files (PDF, JPEG, PNG, WebP) in "files"', '/admin/support/tickets/{id}/messages', { body: true, created: true }) },
  '/admin/support/attachments/{id}': { get: op('Download a ticket attachment', '/admin/support/attachments/{id}', { file: true }) },
  '/admin/enquiries/{id}/quotations': { post: op('Draft a quotation (one open quotation per enquiry)', '/admin/enquiries/{id}/quotations', { body: true, created: true }) },
  '/admin/quotations/{id}': { patch: op('Edit a draft quotation', '/admin/quotations/{id}', { body: true }) },
  '/admin/quotations/{id}/send': { post: op('Mark a draft quotation as sent (the enquiry becomes quoted)', '/admin/quotations/{id}/send', { body: true }) },
  '/admin/quotations/{id}/accept': { post: op('Record that the customer accepted (the enquiry is won)', '/admin/quotations/{id}/accept', { body: true }) },
  '/admin/quotations/{id}/decline': { post: op('Record that the customer declined, with their reason', '/admin/quotations/{id}/decline', { body: true }) },
  '/admin/quotations/{id}/withdraw': { post: op('Withdraw a quotation (before a revised one)', '/admin/quotations/{id}/withdraw', { body: true }) },

  '/admin/notifications/overview': { get: op('Messages in the last seven days, the queue, providers (names only) and pending approvals', '/admin/notifications/overview') },
  '/admin/notifications/events': { get: op('Notification events with their channels and wording', '/admin/notifications/events') },
  '/admin/notifications/events/{code}': { patch: op('Switch an event or its channels on or off', '/admin/notifications/events/{code}', { body: true }) },
  '/admin/notifications/templates': { get: op('Message templates and their versions', '/admin/notifications/templates'), post: op('Start a new version (a draft)', '/admin/notifications/templates', { body: true, created: true }) },
  '/admin/notifications/templates/{id}': {
    get: op('One template version with its history and a preview', '/admin/notifications/templates/{id}'),
    patch: op('Edit a draft', '/admin/notifications/templates/{id}', { body: true }), delete: op('Delete a draft or rejected version', '/admin/notifications/templates/{id}'),
  },
  '/admin/notifications/templates/{id}/submit': { post: op('Send a draft for approval', '/admin/notifications/templates/{id}/submit') },
  '/admin/notifications/templates/{id}/withdraw': { post: op('Take a version back from approval (its author)', '/admin/notifications/templates/{id}/withdraw') },
  '/admin/notifications/templates/{id}/approve': { post: op('Approve a version written by someone else; it replaces the current one', '/admin/notifications/templates/{id}/approve', { body: true }) },
  '/admin/notifications/templates/{id}/reject': { post: op('Send a version back with a note', '/admin/notifications/templates/{id}/reject', { body: true }) },
  '/admin/notifications/preview': { post: op('Render wording with sample values and check it', '/admin/notifications/preview', { body: true }) },
  '/admin/notifications/log': { get: op('Delivery log (e-mail, SMS, WhatsApp) with masked recipients', '/admin/notifications/log') },
  '/admin/notifications/log/{id}': { get: op('One message with every delivery attempt', '/admin/notifications/log/{id}') },
  '/admin/notifications/log/{id}/retry': { post: op('Send a failed or cancelled message again', '/admin/notifications/log/{id}/retry') },
  '/admin/notifications/log/{id}/cancel': { post: op('Cancel a message waiting to be sent', '/admin/notifications/log/{id}/cancel') },
  '/admin/customers/{id}/communication': { get: op('A customer\'s communication choices and their history', '/admin/customers/{id}/communication') },
  '/admin/reports': { get: op('Reports available to you', '/admin/reports') },
  '/admin/reports/{key}': { get: op('Run or export a report (from, to, format=json|csv|xlsx)', '/admin/reports/{key}', { file: true }) },
  '/admin/settings': { get: op('Marketplace settings', '/admin/settings') },
  '/admin/settings/{key}': { patch: op('Change a setting', '/admin/settings/{key}', { body: true }) },
  '/admin/permissions': { get: op('Staff permissions', '/admin/permissions') },
  '/admin/roles/{code}/permissions': { put: op('Set what a staff role allows (super admin only)', '/admin/roles/{code}/permissions', { body: true }) },

  '/cms/homepage': pub('Visible homepage sections and live banners', '/cms/homepage'),
  '/cms/pages/{slug}': pub('A published page', '/cms/pages/{slug}'),
  '/cms/stories': pub('Published artisan stories', '/cms/stories'),
  '/cms/brand-stories': pub('Published brand stories', '/cms/brand-stories'),
  '/cms/journal': pub('Published journal posts', '/cms/journal'),
  '/cms/faqs': pub('Published FAQs', '/cms/faqs'),
  '/cms/policies/{key}': pub('The published version of a policy', '/cms/policies/{key}'),
  '/settings/public': pub('Public settings (contact details, checkout options)', '/settings/public'),
  '/enquiries': pub('Submit a corporate or bulk enquiry', '/enquiries', 'post'),
  '/support/messages': pub('Send a message to support (creates a ticket)', '/support/messages', 'post'),
};
export const backofficePaths = P;
