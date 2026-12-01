/** Option lists for the enquiry forms: the selects render them and the Zod schemas validate against them. */
export const PRODUCT_INTERESTS = [
  'Clothing & Apparel', 'Home & Living', 'Handicrafts & Decor', 'Bags & Accessories', 'Food & Pantry',
  'Wellness & Personal Care', 'Festive and wedding gift boxes', 'A mix of categories', 'Not sure yet',
];

export const BUDGET_RANGES = [
  { value: 'under-25k', label: 'Under ₹25,000' },
  { value: '25k-1l', label: '₹25,000 to ₹1,00,000' },
  { value: '1l-5l', label: '₹1,00,000 to ₹5,00,000' },
  { value: 'above-5l', label: 'Above ₹5,00,000' },
  { value: 'undecided', label: 'Not decided yet' },
];

export const CONTACT_TOPICS = [
  'An order I placed', 'A product question', 'Shipping and delivery', 'Returns, refunds or cancellation',
  'Selling on Sakhi Cart', 'Corporate or bulk gifting', 'Press or partnerships', 'Something else',
];

export const SELLER_GROUP_TYPES = [
  { value: 'shg', label: 'Self Help Group' },
  { value: 'artisan-group', label: 'Artisan group' },
  { value: 'cooperative', label: 'Cooperative' },
  { value: 'individual', label: 'Individual woman entrepreneur' },
];
