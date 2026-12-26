import { z } from 'zod';
import { INDIAN_STATES } from '../../utils/india.js';
import { paginationQuery } from '../../utils/pagination.js';
import { email, phone } from '../auth/auth.schemas.js';
import { APPLICATION_STATUSES, DOCUMENT_TYPES, SELLER_TYPES } from './rules.js';

const uuid = z.uuid('Invalid id.');
const text = (max, min = 0) => z.string().trim().min(min).max(max);
const nullableText = (max) => text(max).transform((v) => (v === '' ? null : v)).nullable();

const applicationFields = {
  displayName: text(120, 2),
  legalName: nullableText(160),
  sellerType: z.enum(SELLER_TYPES),
  contactPerson: text(120, 2),
  contactPhone: phone,
  contactEmail: email,
  addressLine1: text(200, 3),
  addressLine2: nullableText(200),
  city: text(80, 2),
  district: text(80, 2),
  state: z.enum(INDIAN_STATES, 'Choose a state or union territory.'),
  // Phase 6: a state and district from the masters, always together; the service checks that they belong together and
  // fills the state and district text from them.
  regionId: z.uuid('Choose your state from the list.'),
  districtId: z.uuid('Choose your district from the list.'),
  pincode: z.string().trim().regex(/^[1-9]\d{5}$/, 'Enter a 6-digit PIN code.'),
  categoryIds: z.array(uuid).min(1, 'Choose at least one category.').max(8, 'Choose up to 8 categories.'),
  shortBio: text(300),
  businessDescription: text(3000),
  story: text(5000),
  memberCount: z.number().int().min(1).max(100_000).nullable(),
  gstin: z.string().trim().toUpperCase().regex(/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/, 'Enter a valid 15-character GSTIN.').nullable(),
};

const partial = (keys) =>
  z
    .object(Object.fromEntries(keys.map((k) => [k, applicationFields[k].optional()])))
    .strict()
    .refine((v) => Object.keys(v).length > 0, 'Provide at least one field to change.');

export const updateApplicationBody = partial(Object.keys(applicationFields))
  .refine((v) => (v.regionId === undefined) === (v.districtId === undefined), { path: ['districtId'], message: 'Choose your state and district together.' });
/** Approved sellers: identity and legal fields are not in this list, so they are rejected as unknown. */
export const updateProfileBody = partial(['contactPerson', 'contactPhone', 'contactEmail', 'addressLine1', 'addressLine2', 'city', 'shortBio', 'businessDescription', 'story', 'memberCount', 'categoryIds']);

export const bankBody = z
  .object({
    accountHolderName: text(120, 2),
    bankName: text(120, 2),
    ifsc: z.string().trim().toUpperCase().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'Enter a valid 11-character IFSC code.'),
    accountNumber: z.string().trim().regex(/^\d{9,18}$/, 'Enter the account number (9 to 18 digits).'),
    confirmAccountNumber: z.string().trim(),
  })
  .strict()
  .refine((v) => v.accountNumber === v.confirmAccountNumber, { path: ['confirmAccountNumber'], message: 'The account numbers do not match.' });

export const documentUploadBody = z.object({ documentType: z.enum(Object.keys(DOCUMENT_TYPES)) }).strict();
export const idParams = { id: uuid };
export const documentParams = { id: uuid, documentId: uuid };
export const sellerDocumentParams = { documentId: uuid };

export const decisionBody = z.object({ note: text(1000).optional() }).strict();
export const reasonBody = z.object({ note: text(1000, 10) }).strict();
export const noteBody = z.object({ note: text(1000, 3) }).strict();
/** Links a seller to a district of the district master, or removes the link (null). */
export const districtLinkBody = z.object({ districtId: uuid.nullable() }).strict();
export const reviewDocumentBody = z
  .object({ decision: z.enum(['APPROVED', 'REJECTED']), note: text(500).optional() })
  .strict()
  .refine((v) => v.decision === 'APPROVED' || (v.note && v.note.length >= 5), { path: ['note'], message: 'Tell the applicant what is wrong with this document.' });

export const listApplicationsQuery = z
  .object({
    ...paginationQuery(20),
    q: text(100, 1).optional(),
    applicationStatus: z.enum(APPLICATION_STATUSES).optional(),
    sellerType: z.enum(SELLER_TYPES).optional(),
    state: z.enum(INDIAN_STATES).optional(),
  })
  .strict();
