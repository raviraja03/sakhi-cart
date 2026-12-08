import { z } from 'zod';
import { normalizePhone, parseIdentifier } from './normalize.js';
import { AUDIENCES } from './policy.js';

export const email = z.string().trim().toLowerCase().email('Enter a valid e-mail address.').max(254);

export const phone = z
  .string()
  .refine((v) => normalizePhone(v) !== null, 'Enter a valid mobile number, e.g. 9876543210 or +919876543210.')
  .transform((v) => normalizePhone(v));

/** An e-mail address or mobile number, parsed to { type, value }. */
export const identifier = z
  .string()
  .trim()
  .min(3)
  .max(254)
  .refine((v) => parseIdentifier(v) !== null, 'Enter a valid e-mail address or mobile number.')
  .transform((v) => parseIdentifier(v));

const fullName = z.string().trim().min(2, 'Enter your name.').max(120);
const password = z.string().min(1).max(200); // strength is checked in the service (needs the user's own details)
const verifyVia = z.enum(['email', 'phone']).optional();

export const registerBody = z
  .object({ fullName, email: email.optional(), phone: phone.optional(), password: password.optional(), verifyVia })
  .strict();

export const sellerRegisterBody = z
  .object({
    fullName,
    email: email.optional(),
    phone: phone.optional(),
    password,
    verifyVia,
    displayName: z.string().trim().min(2).max(120),
    sellerType: z.enum(['SHG', 'ARTISAN', 'HOME_ENTREPRENEUR', 'COOPERATIVE', 'OTHER']),
  })
  .strict();

export const loginBody = z.object({ identifier, password }).strict();

export const otpSendBody = z.object({ destination: identifier, audience: z.enum(['customer', 'seller']).default('customer') }).strict();

export const otpVerifyBody = z
  .object({
    purpose: z.enum(['REGISTER', 'LOGIN']),
    destination: identifier,
    code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code.'),
    audience: z.enum(['customer', 'seller']).default('customer'),
  })
  .strict();

export const sessionBody = z.object({ audience: z.enum(AUDIENCES).default('customer') }).strict();
