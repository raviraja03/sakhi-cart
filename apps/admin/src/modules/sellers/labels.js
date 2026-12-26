export const SELLER_TYPES = { SHG: 'Self Help Group', ARTISAN: 'Artisan', HOME_ENTREPRENEUR: 'Home entrepreneur', COOPERATIVE: 'Cooperative', OTHER: 'Other' };
/** Since Phase 6 a draft may have no type yet (sign-up does not ask for it). */
export const sellerTypeLabel = (type) => (type ? SELLER_TYPES[type] ?? type : 'Type not chosen yet');
export const APPLICATION_STATUS = {
  DRAFT: 'Draft', SUBMITTED: 'Submitted', UNDER_REVIEW: 'Under review', MORE_INFO_REQUIRED: 'More information needed',
  APPROVED: 'Approved', REJECTED: 'Rejected', SUSPENDED: 'Suspended',
};
export const INDIAN_STATES = [
  'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jharkhand', 'Karnataka', 'Kerala',
  'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura',
  'Uttar Pradesh', 'Uttarakhand', 'West Bengal', 'Andaman and Nicobar Islands', 'Chandigarh', 'Dadra and Nagar Haveli and Daman and Diu', 'Delhi',
  'Jammu and Kashmir', 'Ladakh', 'Lakshadweep', 'Puducherry',
];
