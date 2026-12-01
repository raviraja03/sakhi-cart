import { z } from 'zod';
import { indianStates } from '../../constants/india.js';
import { contactSchema } from '../checkout/schema.js';
import { BUDGET_RANGES, CONTACT_TOPICS, PRODUCT_INTERESTS, SELLER_GROUP_TYPES } from './options.js';

/**
 * Validation for the Corporate / Bulk enquiry, Contact and Become a Seller demo forms. The same schemas run in
 * the browser (for usability) and in the mock API (for correctness), as TRD section 5.2 requires.
 * None of these forms is sent anywhere in Milestone 1.
 */
const budgetValues = BUDGET_RANGES.map((b) => b.value);
const groupTypeValues = SELLER_GROUP_TYPES.map((g) => g.value);

const consent = z.boolean().refine((v) => v === true, 'Please confirm that you understand this is a demo.');
const optionalText = (max) => z.string().trim().max(max, `Please keep this under ${max} characters.`).optional().or(z.literal(''));
const oneOf = (list, message) => z.string().refine((v) => list.includes(v), message);

/** Today as YYYY-MM-DD in the visitor's own time zone (not UTC, which can be a day off in India). */
export function localToday(now = new Date(), addYears = 0) {
  const p = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear() + addYears}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

function isRealDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d;
}

export const corporateSchema = z.object({
  companyName: z.string().trim().min(2, 'Enter your company or organisation name.').max(100, 'That name is too long.'),
  contactPerson: z.string().trim().min(2, 'Enter the contact person’s name.').max(80, 'That name is too long.'),
  email: contactSchema.shape.email,
  phone: contactSchema.shape.phone,
  productInterest: oneOf(PRODUCT_INTERESTS, 'Choose a product or category.'),
  quantity: z.string().trim().regex(/^[1-9]\d{0,6}$/, 'Enter the quantity as a whole number, 1 or more.'),
  budgetRange: oneOf(budgetValues, 'Choose a budget range.'),
  deliveryDate: z.string()
    .refine((v) => v !== '', 'Choose the date you need the order by.')
    .refine((v) => v === '' || isRealDate(v), 'Enter a valid date.')
    .refine((v) => !isRealDate(v) || v >= localToday(), 'Choose today or a later date.')
    .refine((v) => !isRealDate(v) || v <= localToday(new Date(), 2),'Choose a date within the next two years.'),
  deliveryLocation: z.string().trim().min(2, 'Enter the city or town to deliver to.').max(100, 'That is too long.'),
  customisation: optionalText(1000),
  consent,
});
export const corporateDefaults = {
  companyName: '', contactPerson: '', email: '', phone: '', productInterest: '', quantity: '', budgetRange: '',
  deliveryDate: '', deliveryLocation: '', customisation: '', consent: false,
};

export const contactMessageSchema = z.object({
  fullName: contactSchema.shape.fullName,
  email: contactSchema.shape.email,
  phone: z.string().trim().regex(/^([6-9]\d{9})?$/, 'Enter a valid 10-digit mobile number, or leave this empty.'),
  topic: oneOf(CONTACT_TOPICS, 'Choose what your message is about.'),
  orderNumber: optionalText(40),
  message: z.string().trim().min(10, 'Please write at least a few words (10 characters).').max(1000, 'Please keep your message under 1000 characters.'),
  consent,
});
export const contactDefaults = { fullName: '', email: '', phone: '', topic: '', orderNumber: '', message: '', consent: false };

export const sellerInterestSchema = z.object({
  fullName: contactSchema.shape.fullName,
  email: contactSchema.shape.email,
  phone: contactSchema.shape.phone,
  groupName: z.string().trim().min(2, 'Enter your group or business name.').max(100, 'That name is too long.'),
  groupType: oneOf(groupTypeValues, 'Choose the type that fits best.'),
  state: z.string().refine((s) => indianStates.includes(s), 'Choose your state.'),
  craft: z.string().trim().min(2, 'Tell us what you make.').max(100, 'That is too long.'),
  about: optionalText(600),
  consent,
});
export const sellerInterestDefaults = { fullName: '', email: '', phone: '', groupName: '', groupType: '', state: '', craft: '', about: '', consent: false };

export const trackOrderSchema = z.object({
  orderNumber: z.string().trim().min(1, 'Enter your demo order number.').regex(/^DEMO-[A-Z0-9]{4,12}$/i, 'Demo order numbers look like DEMO-ABC12XYZ.'),
});
