import { z } from 'zod';
import { paginationQuery } from '../../utils/pagination.js';
import { email, phone } from '../auth/auth.schemas.js';
import { CANCEL_REASONS, SELLER_SHIPMENT_STATUSES } from './fulfilment.service.js';

const uuid = z.uuid('Invalid id.');
export const idParams = { id: uuid };
export const userIdParams = { userId: uuid };
export const shipmentParams = { id: uuid, shipmentId: uuid };
export const imageParams = { kind: z.enum(['logo', 'cover']) };

// Staff can be granted operational permissions only. Profile and finance stay with the owner.
export const GRANTABLE_STAFF_PERMISSIONS = ['seller_products.manage', 'seller_inventory.manage', 'seller_orders.manage'];
const staffPermissions = z.array(z.enum(GRANTABLE_STAFF_PERMISSIONS)).max(GRANTABLE_STAFF_PERMISSIONS.length);

export const createStaffBody = z
  .object({ fullName: z.string().trim().min(2).max(120), email: email.optional(), phone: phone.optional(), permissions: staffPermissions })
  .strict()
  .refine((v) => v.email || v.phone, { message: 'Provide an e-mail address or a mobile number.', path: ['email'] });

export const updateStaffBody = z
  .object({ permissions: staffPermissions.optional(), isActive: z.boolean().optional() })
  .strict()
  .refine((v) => Object.keys(v).length > 0, 'Provide at least one field to change.');

const q = z.string().trim().min(1).max(60).optional();

// ---- Orders and shipping ---------------------------------------------------------------------------------------------
export const listOrdersQuery = z
  .object({ ...paginationQuery(20), status: z.enum(['OPEN', 'PENDING', 'ACCEPTED', 'PACKED', 'SHIPPED', 'DELIVERED', 'CANCELLED']).optional(), q })
  .strict();

const note = z.string().trim().min(1).max(300);
const carrier = z.string().trim().min(2, 'Enter the courier name.').max(60);
const trackingNumber = z.string().trim().min(3, 'Enter the full tracking number.').max(60).regex(/^[A-Za-z0-9][A-Za-z0-9 -]*$/, 'Use letters, numbers, spaces and hyphens only.');
// Shown to the customer as a link: https only, so it can never be a javascript: or plain-http link.
const trackingUrl = z.string().trim().max(500).url('Enter the full link, starting with https://').refine((v) => v.startsWith('https://'), 'The link must start with https://');

export const dispatchBody = z
  .object({ carrier, trackingNumber: trackingNumber.optional(), trackingUrl: trackingUrl.optional(), note: note.optional() })
  .strict();

export const shipmentUpdateBody = z
  .object({
    status: z.enum(SELLER_SHIPMENT_STATUSES).optional(),
    carrier: carrier.optional(),
    trackingNumber: trackingNumber.optional(),
    trackingUrl: trackingUrl.optional(),
    location: z.string().trim().min(1).max(100).optional(),
    note: note.optional(),
  })
  .strict()
  .refine((v) => v.status || v.carrier || v.trackingNumber || v.trackingUrl, 'Choose a new status or change the tracking details.');

export const cancelBody = z
  .object({
    reason: z.enum(Object.keys(CANCEL_REASONS)),
    note: note.optional(),
    itemIds: z.array(uuid).min(1).max(50).optional(),
    restock: z.boolean().default(false),
  })
  .strict()
  .refine((v) => v.reason !== 'OTHER' || (v.note && v.note.length >= 5), { message: 'Tell the customer why (at least 5 characters).', path: ['note'] });

// ---- Returns ---------------------------------------------------------------------------------------------------------
export const listReturnsQuery = z
  .object({ ...paginationQuery(20), status: z.enum(['OPEN', 'REQUESTED', 'APPROVED', 'REJECTED', 'RECEIVED', 'REFUNDED', 'CLOSED']).optional(), q })
  .strict();
export const returnActionParams = { id: uuid, action: z.enum(['approve', 'reject', 'receive']) };
export const returnActionBody = z
  .object({ note: z.string().trim().min(1).max(500).optional(), restock: z.boolean().optional() })
  .strict()
  .default({});

// ---- Earnings ---------------------------------------------------------------------------------------------------------
export const entriesQuery = z.object({
  ...paginationQuery(20), status: z.enum(['PENDING', 'ELIGIBLE', 'SETTLED', 'VOID']).optional(), type: z.enum(['EARNING', 'SHIPPING', 'REFUND', 'ADJUSTMENT']).optional(),
}).strict();
export const settlementsQuery = z.object({ ...paginationQuery(20), status: z.enum(['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'PROCESSING', 'PAID', 'FAILED']).optional() }).strict();
export const payoutsQuery = z.object({ ...paginationQuery(20), status: z.enum(['INITIATED', 'PROCESSING', 'COMPLETED', 'FAILED', 'REVERSED']).optional() }).strict();

// ---- Reports ----------------------------------------------------------------------------------------------------------
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD.');
export const reportParams = { key: z.enum(['sales', 'products', 'orders']) };
export const reportQuery = z
  .object({ from: date, to: date, format: z.enum(['json', 'csv']).default('json') })
  .strict()
  .refine((v) => v.from <= v.to, { message: 'The start must not be after the end.', path: ['from'] });
