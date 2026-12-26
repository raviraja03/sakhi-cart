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

/** An optional text field: blank counts as not given. */
const optionalText = (schema) => z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? undefined : v), schema.optional());

/**
 * Seller sign-up (client feedback, Phase 6). Only four things are required: the seller name, a mobile number (verified
 * with a one-time code), the state and the district (ids from the district master). The group or enterprise name, the
 * seller type, an e-mail address and a password are optional and checked as before when given; the rest of the
 * application is filled in after sign-in. The service checks that the district belongs to the state.
 */
export const sellerRegisterBody = z
  .object({
    fullName,
    phone: z.string({ error: 'Enter your mobile number.' }).pipe(phone),
    regionId: z.uuid({ error: 'Choose your state.' }),
    districtId: z.uuid({ error: 'Choose your district.' }),
    email: optionalText(email),
    password: optionalText(password),
    displayName: optionalText(z.string().trim().min(2, 'Enter at least 2 characters.').max(120)),
    sellerType: optionalText(z.enum(['SHG', 'ARTISAN', 'HOME_ENTREPRENEUR', 'COOPERATIVE', 'OTHER'], 'Choose a type from the list.')),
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
