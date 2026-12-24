import { z } from 'zod';
import { indianStates } from '../../constants/india.js';

/**
 * Checkout validation, shared by the form (client-side, for usability) and the mock server (for correctness),
 * as TRD §5.2 requires. Note what is NOT here: there are no card, UPI or bank fields. This demo never collects
 * payment details.
 *
 * Messages are keys in src/i18n/messages/validation.js, translated where they are shown (FormField).
 */
export const PAYMENT_METHOD_IDS = ['cod', 'upi', 'card', 'netbanking'];

export const contactSchema = z.object({
  fullName: z.string().trim().min(2, 'validation.fullName').max(80, 'validation.nameTooLong'),
  email: z.string().trim().min(1, 'validation.emailRequired').email('validation.email'),
  phone: z.string().trim().regex(/^[6-9]\d{9}$/, 'validation.mobile'),
});

export const addressSchema = z.object({
  line1: z.string().trim().min(5, 'validation.line1').max(120, 'validation.lineTooLong'),
  line2: z.string().trim().max(120, 'validation.lineTooLong').optional().or(z.literal('')),
  landmark: z.string().trim().max(80, 'validation.tooLong').optional().or(z.literal('')),
  city: z.string().trim().min(2, 'validation.city').max(60, 'validation.tooLong'),
  state: z.string().refine((s) => indianStates.includes(s), 'validation.state'),
  pin: z.string().trim().regex(/^[1-9]\d{5}$/, 'validation.pin'),
});

export const checkoutSchema = contactSchema.extend(addressSchema.shape).extend({
  paymentMethod: z.string().refine((id) => PAYMENT_METHOD_IDS.includes(id), 'validation.paymentMethod'),
  consent: z.boolean().refine((v) => v === true, 'validation.demoConsent'),
});

export const checkoutDefaults = {
  fullName: '', email: '', phone: '', line1: '', line2: '', landmark: '', city: '', state: '', pin: '',
  paymentMethod: '', consent: false,
};
