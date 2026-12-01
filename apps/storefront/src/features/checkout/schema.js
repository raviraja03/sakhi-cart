import { z } from 'zod';
import { indianStates } from '../../constants/india.js';

/**
 * Checkout validation, shared by the form (client-side, for usability) and the mock server (for correctness),
 * as TRD §5.2 requires. Note what is NOT here: there are no card, UPI or bank fields. This demo never collects
 * payment details.
 */
export const PAYMENT_METHOD_IDS = ['cod', 'upi', 'card', 'netbanking'];

export const contactSchema = z.object({
  fullName: z.string().trim().min(2, 'Enter your full name.').max(80, 'That name is too long.'),
  email: z.string().trim().min(1, 'Enter your email address.').email('Enter a valid email address.'),
  phone: z.string().trim().regex(/^[6-9]\d{9}$/, 'Enter a valid 10-digit mobile number.'),
});

export const addressSchema = z.object({
  line1: z.string().trim().min(5, 'Enter your house number and street.').max(120, 'That line is too long.'),
  line2: z.string().trim().max(120, 'That line is too long.').optional().or(z.literal('')),
  landmark: z.string().trim().max(80, 'That is too long.').optional().or(z.literal('')),
  city: z.string().trim().min(2, 'Enter your city or town.').max(60, 'That is too long.'),
  state: z.string().refine((s) => indianStates.includes(s), 'Choose your state.'),
  pin: z.string().trim().regex(/^[1-9]\d{5}$/, 'Enter a valid 6-digit PIN code.'),
});

export const checkoutSchema = contactSchema.extend(addressSchema.shape).extend({
  paymentMethod: z.string().refine((id) => PAYMENT_METHOD_IDS.includes(id), 'Choose a payment method.'),
  consent: z.boolean().refine((v) => v === true, 'Please confirm that you understand this is a demo.'),
});

export const checkoutDefaults = {
  fullName: '', email: '', phone: '', line1: '', line2: '', landmark: '', city: '', state: '', pin: '',
  paymentMethod: '', consent: false,
};
