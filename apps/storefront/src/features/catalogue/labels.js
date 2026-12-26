/** Plain-language labels for catalogue codes used by the API. */

export const PRODUCT_STATUS = {
  DRAFT: { label: 'Draft', tone: 'neutral', text: 'Not submitted yet. Complete the checklist, then submit it for review.' },
  PENDING_REVIEW: { label: 'In review', tone: 'gold', text: 'Our team is reviewing this product. You can withdraw it to make changes.' },
  APPROVED: { label: 'Approved', tone: 'green', text: 'Approved. Put it on sale when you are ready.' },
  ACTIVE: { label: 'On sale', tone: 'green', text: 'Customers can find and buy this product.' },
  OUT_OF_STOCK: { label: 'Out of stock', tone: 'orange', text: 'On the storefront as sold out. Add stock to sell it again.' },
  INACTIVE: { label: 'Off sale', tone: 'neutral', text: 'Approved but hidden from customers. Put it on sale again at any time.' },
  REJECTED: { label: 'Changes needed', tone: 'pink', text: 'The reviewer asked for changes. Read the reason, edit the product and submit it again.' },
  ARCHIVED: { label: 'Archived', tone: 'neutral', text: 'Archived products are kept for order records and cannot be changed.' },
};

export const CLAIM_STATUS = {
  UNVERIFIED: { label: 'No evidence yet', tone: 'neutral', text: 'Upload evidence so our team can verify this claim. It is not shown to customers.' },
  PENDING: { label: 'Waiting for verification', tone: 'gold', text: 'Our team will check the evidence. The badge appears once it is verified.' },
  VERIFIED: { label: 'Verified', tone: 'green', text: 'Verified by Sakhi Cart. Customers see this badge.' },
  REJECTED: { label: 'Not verified', tone: 'pink', text: 'The reviewer could not verify this claim. Read the reason, then update the evidence.' },
  // GI review flow (Phase 5); the GI page itself shows these in Hindi or English.
  UNDER_REVIEW: { label: 'Under review', tone: 'gold', text: 'A reviewer is checking the evidence.' },
  CORRECTION_REQUIRED: { label: 'Corrections needed', tone: 'orange', text: 'Read the remarks, correct the claim and submit it again.' },
  WITHDRAWN: { label: 'Withdrawn', tone: 'neutral', text: 'Withdrawn by the seller.' },
};

export const CLAIM_HELP = {
  GI: 'Geographical Indication: the product is made in the registered area by a registered producer. Attach the GI registration or authorised-user certificate.',
  ODOP: 'One District One Product: the product is the recognised product of your district. Attach the district ODOP recognition or letter.',
  SHG: 'Made by a Self Help Group. Attach the SHG registration, or use the SHG certificate approved during onboarding.',
  HANDMADE: 'Made by hand. Attach photographs or a short video still of the making, or an artisan card.',
};

export const MOVEMENT_LABELS = {
  RECEIPT: 'Stock added', RETURN: 'Returned to stock', DAMAGE: 'Damaged or lost', ADJUSTMENT: 'Stock count',
  RESERVE: 'Held for a buyer', RELEASE: 'Hold released', SALE: 'Sold',
};

/** Rupees as typed by a person (e.g. "799" or "799.50") to integer paise; null when empty or invalid. */
export function rupeesToPaise(value) {
  if (value === '' || value === null || value === undefined) return null;
  const n = Number(String(value).replace(/[,\s₹]/g, ''));
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
}
export const paiseToRupees = (paise) => (paise === null || paise === undefined ? '' : String(paise / 100));
