import { z } from 'zod';
import { paginationQuery } from '../../utils/pagination.js';
import { email, phone } from '../auth/auth.schemas.js';

const uuid = z.uuid('Invalid id.');
export const idParams = { id: uuid };
export const userIdParams = { userId: uuid };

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

export const listProductsQuery = z
  .object({ ...paginationQuery(20), status: z.enum(['DRAFT', 'PENDING_REVIEW', 'ACTIVE', 'REJECTED', 'SUSPENDED', 'ARCHIVED']).optional() })
  .strict();

// Only descriptive fields. Price, status, category and provenance go through moderation and have their own workflows.
export const updateProductBody = z
  .object({
    shortDescription: z.string().trim().max(300).nullable().optional(),
    description: z.string().trim().max(10_000).nullable().optional(),
    careInstructions: z.string().trim().max(2000).nullable().optional(),
    tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, 'Provide at least one field to change.');

export const listOrdersQuery = z
  .object({ ...paginationQuery(20), status: z.enum(['PENDING', 'ACCEPTED', 'PACKED', 'SHIPPED', 'DELIVERED', 'CANCELLED']).optional() })
  .strict();
