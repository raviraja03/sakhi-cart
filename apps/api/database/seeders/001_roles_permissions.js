// Reference data, safe for every environment, idempotent. Roles follow TRD 7.2.
import { models } from '../../src/db/models/index.js';

const PERMISSIONS = {
  sellers: ['view', 'review', 'approve', 'suspend'],
  // verify_claims: verify or reject GI / ODOP / SHG / Handmade claims. Never held by any seller role.
  products: ['view', 'moderate', 'approve', 'verify_claims'],
  categories: ['manage'],
  collections: ['manage'],
  orders: ['view', 'manage', 'cancel'],
  shipments: ['manage'],
  payments: ['view', 'reconcile'],
  refunds: ['approve'],
  // commissions.approve: approve or reject a proposed commission rule (never one you proposed yourself).
  commissions: ['view', 'manage', 'approve'],
  // settlements.adjust: record manual credits and debits on a seller's ledger, with a reason.
  settlements: ['view', 'approve', 'mark_paid', 'adjust'],
  coupons: ['manage'],
  reviews: ['moderate'],
  enquiries: ['manage'],
  support: ['handle'],
  cms: ['manage'],
  // notifications.manage: switch channels per event and draft template wording; notifications.approve: approve wording
  // (never your own draft). notifications.view: the delivery log, to answer "did the customer get it?".
  notifications: ['view', 'manage', 'approve'],
  customers: ['view', 'manage'],
  reports: ['view', 'export'],
  settings: ['manage'],
  audit: ['view'],
  users: ['manage'],
  roles: ['manage'],
  // Seller-portal permissions: always evaluated inside the authenticated seller's own tenant.
  seller_products: ['manage'],
  seller_inventory: ['manage'],
  seller_orders: ['manage'],
  seller_finance: ['view'],
  seller_profile: ['manage'],
};

const ALL = Object.entries(PERMISSIONS).flatMap(([module, actions]) => actions.map((a) => `${module}.${a}`));
const pick = (...prefixes) => ALL.filter((code) => prefixes.some((p) => code === p || code.startsWith(`${p}.`)));

const ROLES = [
  { code: 'CUSTOMER', name: 'Customer', scope: 'CUSTOMER', description: 'Own profile, addresses, cart, orders, reviews and support tickets.', permissions: [] },
  { code: 'SELLER_OWNER', name: 'Seller owner', scope: 'SELLER', description: 'Full access to their own seller account.', permissions: pick('seller_products', 'seller_inventory', 'seller_orders', 'seller_finance', 'seller_profile') },
  { code: 'SELLER_STAFF', name: 'Seller staff', scope: 'SELLER', description: 'Operational access granted by the seller owner; no finance or owner-only changes.', permissions: pick('seller_products', 'seller_inventory', 'seller_orders') },
  { code: 'SUPER_ADMIN', name: 'Super admin', scope: 'PLATFORM', description: 'All platform configuration and access. MFA is required.', permissions: ALL.filter((c) => !c.startsWith('seller_')) },
  { code: 'SELLER_VERIFIER', name: 'Seller verifier', scope: 'PLATFORM', description: 'Seller applications and verification documents only.', permissions: pick('sellers.view', 'sellers.review', 'sellers.approve') },
  { code: 'CATALOGUE_MANAGER', name: 'Catalogue manager', scope: 'PLATFORM', description: 'Category, product moderation and collections.', permissions: pick('categories', 'collections', 'products', 'reports.view') },
  { code: 'ORDER_OPERATIONS', name: 'Order operations', scope: 'PLATFORM', description: 'Orders, shipments and returns.', permissions: pick('orders', 'shipments', 'customers.view', 'reports.view') },
  { code: 'FINANCE_MANAGER', name: 'Finance manager', scope: 'PLATFORM', description: 'Payment reconciliation, commissions, settlements and refunds.', permissions: pick('payments', 'refunds', 'commissions', 'settlements', 'orders.view', 'reports') },
  { code: 'SUPPORT_AGENT', name: 'Support agent', scope: 'PLATFORM', description: 'Support tickets, enquiries and limited order visibility.', permissions: pick('support', 'enquiries', 'orders.view', 'customers.view', 'notifications.view') },
  { code: 'CONTENT_MANAGER', name: 'Content manager', scope: 'PLATFORM', description: 'CMS pages, banners, stories and homepage content.', permissions: pick('cms', 'notifications.view', 'notifications.manage') },
];

export async function up({ transaction }) {
  const { Role, Permission, RolePermission } = models;

  await Permission.bulkCreate(
    ALL.map((code) => ({ code, module: code.split('.')[0] })),
    { transaction, ignoreDuplicates: true },
  );
  await Role.bulkCreate(
    ROLES.map(({ code, name, scope, description }) => ({ code, name, scope, description, isSystem: true })),
    { transaction, ignoreDuplicates: true },
  );

  const roles = new Map((await Role.findAll({ transaction })).map((r) => [r.code, r.id]));
  const perms = new Map((await Permission.findAll({ transaction })).map((p) => [p.code, p.id]));
  const links = ROLES.flatMap((r) => r.permissions.map((code) => ({ roleId: roles.get(r.code), permissionId: perms.get(code) })));
  await RolePermission.bulkCreate(links, { transaction, ignoreDuplicates: true });
}

export async function down({ transaction }) {
  const { Role, Permission } = models;
  await Role.destroy({ where: { code: ROLES.map((r) => r.code), isSystem: true }, transaction });
  await Permission.destroy({ where: { code: ALL }, transaction });
}
