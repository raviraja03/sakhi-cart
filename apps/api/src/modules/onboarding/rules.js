/**
 * Business rules for seller onboarding. Pure functions, no database access, so they are easy to test.
 *
 * Application status (what people see) combines two stored columns:
 *   sellers.verification_status  DRAFT | SUBMITTED | UNDER_REVIEW | MORE_INFO_REQUIRED | APPROVED | REJECTED
 *   sellers.status               PENDING | ACTIVE | SUSPENDED | CLOSED
 * A suspended seller shows as SUSPENDED; everything else shows its verification status.
 */
export const APPLICATION_STATUSES = ['DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'MORE_INFO_REQUIRED', 'APPROVED', 'REJECTED', 'SUSPENDED'];
export const SELLER_TYPES = ['SHG', 'ARTISAN', 'HOME_ENTREPRENEUR', 'COOPERATIVE', 'OTHER'];

export const applicationStatus = (seller) => (seller.status === 'SUSPENDED' ? 'SUSPENDED' : seller.verificationStatus);

/** The applicant may change the application only while it is a draft or an administrator has asked for more information. */
export const isEditableByApplicant = (seller) =>
  seller.status === 'PENDING' && ['DRAFT', 'MORE_INFO_REQUIRED'].includes(seller.verificationStatus);

/**
 * Document catalogue. WHICH documents are required is a business decision the client has not made (PRD 11), so the
 * proposed set below is configuration, not scattered logic. Change it here and in docs/SELLER_ONBOARDING.md.
 */
export const DOCUMENT_TYPES = {
  IDENTITY_PROOF: { label: 'Identity proof of the contact person', help: 'Aadhaar (masked), voter ID, passport or driving licence.' },
  ADDRESS_PROOF: { label: 'Address proof of the group or enterprise', help: 'Utility bill, bank statement or rent agreement.' },
  SHG_CERTIFICATE: { label: 'SHG registration or NRLM / state mission certificate', help: 'Certificate or letter that shows the group is an SHG.' },
  GROUP_REGISTRATION: { label: 'Registration certificate of the group, society or cooperative', help: 'Registration under the relevant Act.' },
  BANK_PROOF: { label: 'Bank proof', help: 'Cancelled cheque or the first page of the passbook, showing the account holder name.' },
  GST_CERTIFICATE: { label: 'GST certificate', help: 'Needed only if you quote a GSTIN.' },
  PAN: { label: 'PAN card', help: 'Optional.' },
  ODOP_CERTIFICATE: { label: 'ODOP recognition', help: 'Optional. Supports an ODOP badge on your products after review.' },
  GI_CERTIFICATE: { label: 'GI authorised-user certificate', help: 'Optional. Supports a GI badge on your products after review.' },
  OTHER: { label: 'Other supporting document', help: 'Optional, up to 5.' },
};
export const MAX_LIVE_DOCUMENTS = 25;
export const MAX_OTHER_DOCUMENTS = 5;

export function requiredDocuments(sellerType, { hasBank = false, hasGstin = false } = {}) {
  const required = ['IDENTITY_PROOF', 'ADDRESS_PROOF'];
  if (sellerType === 'SHG') required.push('SHG_CERTIFICATE');
  if (sellerType === 'COOPERATIVE') required.push('GROUP_REGISTRATION');
  if (hasBank) required.push('BANK_PROOF');
  if (hasGstin) required.push('GST_CERTIFICATE');
  return required;
}

const len = (v, min) => typeof v === 'string' && v.trim().length >= min;

/**
 * Profile completion for an application. `required` items block submission; the bank item is flagged as needed for
 * payouts but does not block it ("bank / payout information when required").
 */
export function completion(seller, { categoryCount, documents, hasBank }) {
  const live = documents.filter((d) => !d.deletedAt);
  const needed = requiredDocuments(seller.sellerType, { hasBank, hasGstin: Boolean(seller.gstin) });
  const missingDocuments = needed.filter((type) => !live.some((d) => d.documentType === type));
  // A rejected document must be replaced before the application can go back to the reviewer.
  const rejected = live.filter((d) => d.reviewStatus === 'REJECTED').map((d) => d.documentType);
  const items = [
    { key: 'details', label: 'Group or enterprise name and type', done: len(seller.displayName, 2) && SELLER_TYPES.includes(seller.sellerType), required: true },
    { key: 'contact', label: 'Contact person, mobile number and e-mail', done: len(seller.contactPerson, 2) && Boolean(seller.contactPhone) && Boolean(seller.contactEmail), required: true },
    { key: 'address', label: 'Address, district, state and PIN code', done: len(seller.addressLine1, 3) && len(seller.city, 2) && len(seller.district, 2) && len(seller.state, 2) && Boolean(seller.pincode), required: true },
    { key: 'categories', label: 'Product categories', done: categoryCount > 0, required: true },
    { key: 'description', label: 'About your group or business (at least 50 characters)', done: len(seller.businessDescription, 50), required: true },
    { key: 'story', label: 'Your artisan story (at least 50 characters)', done: len(seller.story, 50), required: true },
    { key: 'documents', label: 'Verification documents', done: missingDocuments.length === 0 && rejected.length === 0, required: true, detail: [...missingDocuments, ...rejected] },
    { key: 'bank', label: 'Bank details for payouts', done: hasBank, required: false },
  ];
  const required = items.filter((i) => i.required);
  const percent = Math.round(((items.filter((i) => i.done).length) / items.length) * 100);
  return { percent, items, canSubmit: required.every((i) => i.done), missing: required.filter((i) => !i.done).map((i) => i.key) };
}

/** Allowed administrator transitions: action -> verification statuses it may start from. */
export const REVIEW_TRANSITIONS = {
  startReview: { from: ['SUBMITTED'], to: 'UNDER_REVIEW' },
  requestInfo: { from: ['SUBMITTED', 'UNDER_REVIEW'], to: 'MORE_INFO_REQUIRED' },
  approve: { from: ['UNDER_REVIEW'], to: 'APPROVED' }, // never straight from SUBMITTED: a person must open the review first
  reject: { from: ['SUBMITTED', 'UNDER_REVIEW', 'MORE_INFO_REQUIRED'], to: 'REJECTED' },
};

/** Fields an APPROVED seller may change themselves. Identity and legal fields need re-verification, so they are locked. */
export const PROFILE_EDITABLE_AFTER_APPROVAL = [
  'contactPerson', 'contactPhone', 'contactEmail', 'addressLine1', 'addressLine2', 'city',
  'shortBio', 'businessDescription', 'story', 'memberCount', 'categoryIds',
];
