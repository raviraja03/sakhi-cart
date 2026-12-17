import { z } from 'zod';
import { paginationQuery } from '../../utils/pagination.js';
import { phone } from '../auth/auth.schemas.js';

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD.')
  .refine((v) => !Number.isNaN(Date.parse(v)) && new Date(v) <= new Date() && new Date(v).getFullYear() > 1900, 'Enter a valid past date.');

export const updateProfileBody = z
  .object({
    fullName: z.string().trim().min(2).max(120).optional(),
    preferredLocale: z.enum(['en', 'hi']).optional(),
    dateOfBirth: isoDate.nullable().optional(),
    gender: z.enum(['FEMALE', 'MALE', 'OTHER', 'UNDISCLOSED']).nullable().optional(),
    marketingConsent: z.boolean().optional(),
    whatsappConsent: z.boolean().optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, 'Provide at least one field to change.');

export const changePasswordBody = z
  .object({ currentPassword: z.string().min(1).max(200), newPassword: z.string().min(1).max(200) })
  .strict();

const uuid = z.uuid('Invalid id.');
export const idParams = { id: uuid };

export const addressFields = {
  label: z.string().trim().max(40).nullable().optional(),
  fullName: z.string().trim().min(2).max(120),
  phone,
  line1: z.string().trim().min(3).max(200),
  line2: z.string().trim().max(200).nullable().optional(),
  landmark: z.string().trim().max(120).nullable().optional(),
  city: z.string().trim().min(2).max(80),
  state: z.string().trim().min(2).max(80),
  pincode: z.string().regex(/^[1-9]\d{5}$/, 'Enter a 6-digit PIN code.'),
  isDefault: z.boolean().optional(),
};
export const createAddressBody = z.object(addressFields).strict();
export const updateAddressBody = z
  .object(Object.fromEntries(Object.entries(addressFields).map(([k, v]) => [k, v.optional()])))
  .strict()
  .refine((v) => Object.keys(v).length > 0, 'Provide at least one field to change.');

export const listOrdersQuery = z.object({ ...paginationQuery(10) }).strict();
