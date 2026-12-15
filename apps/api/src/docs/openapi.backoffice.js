// OpenAPI fragments for the admin panel (Milestone 2, admin phase) and the public content, settings and form endpoints.
// Field rules live in the route files under src/modules/backoffice; docs/ADMIN_PANEL.md explains the workflows.

const json = (schema) => ({ 'application/json': { schema } });
const err = (d) => ({ description: d, content: json({ $ref: '#/components/schemas/ErrorResponse' }) });
const okBody = (d = 'OK') => ({ description: d, content: json({ type: 'object', properties: { success: { type: 'boolean' }, data: {}, meta: { $ref: '#/components/schemas/Meta' } } }) });
const params = (path) => [...path.matchAll(/\{(\w+)\}/g)].map(([, name]) => ({ name, in: 'path', required: true, schema: { type: 'string' } }));
const TAG = 'Admin panel';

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
  '/admin/finance/commission-rules': { get: op('Commission rules', '/admin/finance/commission-rules'), post: op('Create a commission rule', '/admin/finance/commission-rules', { body: true, created: true }) },
  '/admin/finance/commission-rules/{id}': { patch: op('Edit a commission rule', '/admin/finance/commission-rules/{id}', { body: true }) },
  '/admin/finance/commissions': { get: op('Commission entries', '/admin/finance/commissions') },
  '/admin/finance/commissions/compute': { post: op('Calculate commissions for delivered items', '/admin/finance/commissions/compute') },
  '/admin/finance/settlements': { get: op('Seller settlements', '/admin/finance/settlements') },
  '/admin/finance/settlements/generate': { post: op('Generate draft settlements for a period', '/admin/finance/settlements/generate', { body: true, created: true }) },
  '/admin/finance/settlements/{id}': { get: op('Settlement detail', '/admin/finance/settlements/{id}') },
  ...Object.fromEntries(['approve', 'pay', 'cancel'].map((a) => [`/admin/finance/settlements/{id}/${a}`, { post: op(`Settlement: ${a}`, `/admin/finance/settlements/{id}/${a}`, { body: true }) }])),
  '/admin/finance/payouts': { get: op('Payout history', '/admin/finance/payouts') },
  '/admin/finance/reconciliation': { get: op('Reconciliation for a period (from, to)', '/admin/finance/reconciliation') },
  '/admin/cms/banners': { get: op('Banners', '/admin/cms/banners'), post: op('Create a banner', '/admin/cms/banners', { body: true, created: true }) },
  '/admin/cms/banners/{id}': { patch: op('Edit a banner', '/admin/cms/banners/{id}', { body: true }), delete: op('Delete a banner', '/admin/cms/banners/{id}') },
  '/admin/banners/{id}/image': { post: op('Upload a banner image', '/admin/banners/{id}/image', { multipart: true, created: true }) },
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
  '/admin/support/tickets/{id}/messages': { post: op('Reply or internal note', '/admin/support/tickets/{id}/messages', { body: true, created: true }) },
  '/admin/reports': { get: op('Reports available to you', '/admin/reports') },
  '/admin/reports/{key}': { get: op('Run or export a report (from, to, format=json|csv|xlsx)', '/admin/reports/{key}', { file: true }) },
  '/admin/settings': { get: op('Marketplace settings', '/admin/settings') },
  '/admin/settings/{key}': { patch: op('Change a setting', '/admin/settings/{key}', { body: true }) },
  '/admin/permissions': { get: op('Staff permissions', '/admin/permissions') },
  '/admin/roles/{code}/permissions': { put: op('Set what a staff role allows (super admin only)', '/admin/roles/{code}/permissions', { body: true }) },

  '/cms/homepage': pub('Visible homepage sections and live banners', '/cms/homepage'),
  '/cms/pages/{slug}': pub('A published page', '/cms/pages/{slug}'),
  '/cms/stories': pub('Published artisan stories', '/cms/stories'),
  '/cms/journal': pub('Published journal posts', '/cms/journal'),
  '/cms/faqs': pub('Published FAQs', '/cms/faqs'),
  '/cms/policies/{key}': pub('The published version of a policy', '/cms/policies/{key}'),
  '/settings/public': pub('Public settings (contact details, checkout options)', '/settings/public'),
  '/enquiries': pub('Submit a corporate or bulk enquiry', '/enquiries', 'post'),
  '/support/messages': pub('Send a message to support (creates a ticket)', '/support/messages', 'post'),
};
export const backofficePaths = P;
