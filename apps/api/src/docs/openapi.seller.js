// OpenAPI fragments for the seller dashboard: home, orders and shipping, returns, earnings and payouts, reports, store
// images. docs/SELLER_DASHBOARD.md explains the rules. Every route takes the seller from the signed-in membership;
// another seller's record is a 404, a missing permission a 403.

const json = (schema) => ({ 'application/json': { schema } });
const err = (d) => ({ description: d, content: json({ $ref: '#/components/schemas/ErrorResponse' }) });
const okBody = (d = 'OK') => ({ description: d, content: json({ type: 'object', properties: { success: { type: 'boolean' }, data: {}, meta: { $ref: '#/components/schemas/Meta' } } }) });
const params = (path) => [...path.matchAll(/\{(\w+)\}/g)].map(([, name]) => ({ name, in: 'path', required: true, schema: { type: 'string', ...(name === 'kind' ? { enum: ['logo', 'cover'] } : name === 'key' ? { enum: ['sales', 'products', 'orders'] } : name === 'action' ? { enum: ['approve', 'reject', 'receive'] } : { format: 'uuid' }) } }));
const query = (...names) => names.map(([name, schema]) => ({ name, in: 'query', required: false, schema }));
const paging = query(['page', { type: 'integer', minimum: 1 }], ['pageSize', { type: 'integer', minimum: 1, maximum: 100 }]);

const op = (summary, path, { permission, body = null, created = false, conflict = null, extraParams = [], description } = {}) => ({
  tags: ['Seller dashboard'], summary, security: [{ bearerAuth: [] }],
  description: [description, permission ? `Needs ${permission}.` : 'Any active member of the seller.'].filter(Boolean).join(' '),
  parameters: [...params(path), ...extraParams],
  ...(body && { requestBody: { required: true, content: json(body) } }),
  responses: {
    [created ? 201 : 200]: okBody(created ? 'Created' : 'OK'), 400: err('Validation error'), 401: err('Sign in as a seller'),
    403: err('Not a seller, seller not active, or missing permission'), 404: err('Not found, or belongs to another seller'),
    ...(conflict && { 409: err(conflict) }),
  },
});

const ORDERS = 'seller_orders.manage';
const FINANCE = 'seller_finance.view';
const str = (max) => ({ type: 'string', maxLength: max });

export const sellerTags = [
  { name: 'Seller dashboard', description: 'The seller portal: home figures, fulfilment, shipping, returns, earnings, payouts, reports and store images. Data is limited to the signed-in seller.' },
];

export const sellerPaths = {
  '/seller/dashboard': { get: op('Home: orders, products, stock and (owners) sales and payouts, with a to-do list', '/seller/dashboard', { description: 'Sections the role cannot see are null.' }) },

  '/seller/orders': {
    get: op('Own orders (paid or cash on delivery only), with counts per status', '/seller/orders', {
      permission: ORDERS, extraParams: [...paging, ...query(['status', { type: 'string', enum: ['OPEN', 'PENDING', 'ACCEPTED', 'PACKED', 'SHIPPED', 'DELIVERED', 'CANCELLED'] }], ['q', str(60)])],
    }),
  },
  '/seller/orders/{id}': {
    get: op('One own order: items, delivery address (while open), shipments, own history, returns and the actions allowed now', '/seller/orders/{id}', {
      permission: ORDERS, description: 'Never the customer\'s account, e-mail, other sellers\' items or payment details.',
    }),
  },
  '/seller/orders/{id}/accept': { post: op('Confirm a new order (PENDING to ACCEPTED)', '/seller/orders/{id}/accept', { permission: ORDERS, conflict: 'INVALID_TRANSITION' }) },
  '/seller/orders/{id}/pack': { post: op('Packed, ready to ship (ACCEPTED to PACKED)', '/seller/orders/{id}/pack', { permission: ORDERS, conflict: 'INVALID_TRANSITION' }) },
  '/seller/orders/{id}/dispatch': {
    post: op('Handed to the courier: courier, tracking number and https tracking link; the order becomes SHIPPED', '/seller/orders/{id}/dispatch', {
      permission: ORDERS, conflict: 'INVALID_TRANSITION',
      body: { type: 'object', required: ['carrier'], properties: { carrier: str(60), trackingNumber: str(60), trackingUrl: { type: 'string', format: 'uri', pattern: '^https://' }, note: str(300) } },
    }),
  },
  '/seller/orders/{id}/shipments/{shipmentId}': {
    patch: op('Delivery update (in transit, out for delivery, delivered, delivery failed) or a tracking correction', '/seller/orders/{id}/shipments/{shipmentId}', {
      permission: ORDERS, conflict: 'The shipment is already delivered, cancelled or cannot move backwards',
      body: { type: 'object', properties: { status: { type: 'string', enum: ['IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED', 'DELIVERY_FAILED'] }, carrier: str(60), trackingNumber: str(60), trackingUrl: { type: 'string', pattern: '^https://' }, location: str(100), note: str(300) } },
    }),
  },
  '/seller/orders/{id}/cancel': {
    post: op('Cancel items not yet handed to a courier; the customer is refunded for them automatically', '/seller/orders/{id}/cancel', {
      permission: ORDERS, conflict: 'INVALID_TRANSITION or NOT_CANCELLABLE (already shipped)',
      body: { type: 'object', required: ['reason'], properties: { reason: { type: 'string', enum: ['OUT_OF_STOCK', 'CANNOT_MAKE_IN_TIME', 'CANNOT_DELIVER', 'OTHER'] }, note: str(300), itemIds: { type: 'array', items: { type: 'string', format: 'uuid' } }, restock: { type: 'boolean', default: false } } },
    }),
  },

  '/seller/returns': {
    get: op('Return requests for own items, with counts per status (no customer contact details)', '/seller/returns', {
      permission: ORDERS, extraParams: [...paging, ...query(['status', { type: 'string', enum: ['OPEN', 'REQUESTED', 'APPROVED', 'REJECTED', 'RECEIVED', 'REFUNDED', 'CLOSED'] }], ['q', str(60)])],
    }),
  },
  '/seller/returns/{id}': { get: op('One own return, with its refund status', '/seller/returns/{id}', { permission: ORDERS }) },
  '/seller/returns/{id}/{action}': {
    post: op('approve, reject (note required, shown to the customer) or receive (restock: true puts the item back in stock)', '/seller/returns/{id}/{action}', {
      permission: ORDERS, conflict: 'INVALID_TRANSITION', body: { type: 'object', properties: { note: str(500), restock: { type: 'boolean' } } },
    }),
  },

  '/seller/earnings': { get: op('Gross sales, refund adjustments, commission, net earnings, pending settlement and payouts', '/seller/earnings', { permission: FINANCE }) },
  '/seller/earnings/entries': { get: op('The seller ledger: sales, delivery charges, refunds and adjustments with their reason', '/seller/earnings/entries', { permission: FINANCE, extraParams: [...paging, ...query(['status', { type: 'string', enum: ['PENDING', 'ELIGIBLE', 'SETTLED', 'VOID'] }], ['type', { type: 'string', enum: ['EARNING', 'SHIPPING', 'REFUND', 'ADJUSTMENT'] }])] }) },
  '/seller/earnings/commissions': { get: op('Commission charged, by rule and rate', '/seller/earnings/commissions', { permission: FINANCE }) },
  '/seller/settlements': { get: op('Settlement statements being prepared and paid', '/seller/settlements', { permission: FINANCE, extraParams: paging }) },
  '/seller/settlements/{id}': { get: op('One statement: lines by section, amounts, payouts and bank reference (UTR)', '/seller/settlements/{id}', { permission: FINANCE }) },
  '/seller/settlements/{id}/statement': { get: op('One statement as CSV', '/seller/settlements/{id}/statement', { permission: FINANCE }) },
  '/seller/payouts': { get: op('Bank transfers to the seller', '/seller/payouts', { permission: FINANCE, extraParams: paging }) },

  '/seller/reports': { get: op('Reports this member can open', '/seller/reports') },
  '/seller/reports/{key}': {
    get: op('Sales by day, product performance or orders for a period (India time); format=csv downloads it', '/seller/reports/{key}', {
      description: 'sales and products need seller_finance.view; orders needs seller_orders.manage. Exports are audited. No customer names or contact details.',
      extraParams: query(['from', { type: 'string', format: 'date' }], ['to', { type: 'string', format: 'date' }], ['format', { type: 'string', enum: ['json', 'csv'] }]),
    }),
  },

  '/seller/profile/images/{kind}': {
    post: {
      ...op('Upload the profile picture (logo) or cover picture; re-encoded to WebP, metadata removed', '/seller/profile/images/{kind}', { permission: 'seller_profile.manage', created: true }),
      requestBody: { required: true, content: { 'multipart/form-data': { schema: { type: 'object', required: ['file'], properties: { file: { type: 'string', format: 'binary' } } } } } },
    },
    delete: op('Remove the profile or cover picture', '/seller/profile/images/{kind}', { permission: 'seller_profile.manage' }),
  },
};
