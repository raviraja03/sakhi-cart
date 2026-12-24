import { z } from 'zod';
import { indianStates } from '../../constants/india.js';
import { contactSchema } from '../checkout/schema.js';
import { keyed } from '../../i18n/keyed.js';
import { BUDGET_RANGES, CONTACT_TOPICS, PRODUCT_INTERESTS, SELLER_GROUP_TYPES } from './options.js';

/**
 * Validation for the Corporate / Bulk enquiry, Contact and Become a Seller demo forms. The same schemas run in
 * the browser (for usability) and in the mock API (for correctness), as TRD section 5.2 requires.
 * None of these forms is sent anywhere in Milestone 1.
 */
const budgetValues = BUDGET_RANGES.map((b) => b.value);
const groupTypeValues = SELLER_GROUP_TYPES.map((g) => g.value);

const consent = z.boolean().refine((v) => v === true, 'validation.demoConsent');
const optionalText = (max) => z.string().trim().max(max, keyed('validation.keepUnder', { max })).optional().or(z.literal(''));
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
  companyName: z.string().trim().min(2, 'validation.companyName').max(100, 'validation.nameTooLong'),
  contactPerson: z.string().trim().min(2, 'validation.contactPerson').max(80, 'validation.nameTooLong'),
  email: contactSchema.shape.email,
  phone: contactSchema.shape.phone,
  productInterest: oneOf(PRODUCT_INTERESTS, 'validation.productInterest'),
  quantity: z.string().trim().regex(/^[1-9]\d{0,6}$/, 'validation.quantity'),
  budgetRange: oneOf(budgetValues, 'validation.budgetRange'),
  deliveryDate: z.string()
    .refine((v) => v !== '', 'validation.deliveryDateRequired')
    .refine((v) => v === '' || isRealDate(v), 'validation.date')
    .refine((v) => !isRealDate(v) || v >= localToday(), 'validation.dateNotPast')
    .refine((v) => !isRealDate(v) || v <= localToday(new Date(), 2),'validation.dateWithinTwoYears'),
  deliveryLocation: z.string().trim().min(2, 'validation.deliveryLocation').max(100, 'validation.tooLong'),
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
  phone: z.string().trim().regex(/^([6-9]\d{9})?$/, 'validation.mobileOptional'),
  topic: oneOf(CONTACT_TOPICS, 'validation.topic'),
  orderNumber: optionalText(40),
  message: z.string().trim().min(10, 'validation.messageMin').max(1000, 'validation.messageMax'),
  consent,
});
export const contactDefaults = { fullName: '', email: '', phone: '', topic: '', orderNumber: '', message: '', consent: false };

export const sellerInterestSchema = z.object({
  fullName: contactSchema.shape.fullName,
  email: contactSchema.shape.email,
  phone: contactSchema.shape.phone,
  groupName: z.string().trim().min(2, 'validation.groupName').max(100, 'validation.nameTooLong'),
  groupType: oneOf(groupTypeValues, 'validation.groupType'),
  state: z.string().refine((s) => indianStates.includes(s), 'validation.state'),
  craft: z.string().trim().min(2, 'validation.craft').max(100, 'validation.tooLong'),
  about: optionalText(600),
  consent,
});
export const sellerInterestDefaults = { fullName: '', email: '', phone: '', groupName: '', groupType: '', state: '', craft: '', about: '', consent: false };

export const trackOrderSchema = z.object({
  orderNumber: z.string().trim().min(1, 'validation.orderNumberRequired').regex(/^DEMO-[A-Z0-9]{4,12}$/i, 'validation.orderNumberFormat'),
});
