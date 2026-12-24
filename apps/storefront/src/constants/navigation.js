// Navigation data shared by Header, MobileNav and Footer. Single source of truth for site links.
// Categories come from the same reference data the (mock) API serves, so navigation can render
// instantly without a request. In Milestone 2 this becomes a cached API response.
//
// `labelKey` / `titleKey` / `hintKey` are message keys (src/i18n/messages/nav.js); components render t(labelKey).
// `name` is the English label, kept for tests and for code that has no translation function.
import { categories as categoryData } from '../data/demo/reference.js';

export const categories = [...categoryData]
  .sort((a, b) => a.sortOrder - b.sortOrder)
  .map(({ name, slug }) => ({ name, slug, labelKey: `taxonomy.category.${slug}`, to: `/category/${slug}` }));

// First-class discovery dimensions from the Sakhi Cart logo (PRD §3.5).
export const identityLinks = [
  { name: 'Handmade', labelKey: 'nav.links.handmade', hintKey: 'nav.links.handmadeHint', to: '/handmade', description: 'Made by hand, with care' },
  { name: 'ODOP', labelKey: 'nav.links.odop', hintKey: 'nav.links.odopHint', to: '/odop', description: 'One District One Product' },
  { name: 'GI Tag', labelKey: 'nav.links.giTag', hintKey: 'nav.links.giTagHint', to: '/gi-tag', description: 'Geographical Indication products' },
  { name: 'SHG Products', labelKey: 'nav.links.shgProducts', hintKey: 'nav.links.shgProductsHint', to: '/shg-products', description: 'From Self Help Groups' },
];

export const collectionLinks = [
  { name: 'Best Sellers', labelKey: 'nav.links.bestSellers', to: '/collections/best-sellers' },
  { name: 'New Arrivals', labelKey: 'nav.links.newArrivals', to: '/collections/new-arrivals' },
  { name: 'Regional Treasures', labelKey: 'nav.links.regionalTreasures', to: '/collections/regional-treasures' },
  { name: 'Festive & Gifting', labelKey: 'nav.links.festiveGifting', to: '/collections/festive-gifting' },
  { name: 'Under ₹499', labelKey: 'nav.links.under499', to: '/collections/under-499' },
  { name: 'Under ₹999', labelKey: 'nav.links.under999', to: '/collections/under-999' },
];

const pick = ({ name, labelKey, to }) => ({ name, labelKey, to });

// Primary (desktop) navigation. `mega: true` opens the Shop by Category mega-menu.
export const primaryNav = [
  { name: 'Shop by Category', labelKey: 'nav.links.shopByCategory', to: '/shop', mega: true },
  ...identityLinks.map(pick),
  { name: 'Meet Our Sakhis', labelKey: 'nav.links.meetOurSakhis', to: '/meet-our-sakhis' },
  { name: 'Corporate Gifting', labelKey: 'nav.links.corporateGifting', to: '/corporate-enquiry' },
];

export const footerGroups = [
  {
    title: 'Shop',
    titleKey: 'nav.groups.shop',
    links: [{ name: 'Shop All', labelKey: 'nav.links.shopAll', to: '/shop' }, ...categories.map(pick)],
  },
  {
    title: 'Discover',
    titleKey: 'nav.groups.discover',
    links: [
      ...identityLinks.map(pick),
      { name: 'Regional Treasures', labelKey: 'nav.links.regionalTreasures', to: '/collections/regional-treasures' },
      { name: 'Best Sellers', labelKey: 'nav.links.bestSellers', to: '/collections/best-sellers' },
      { name: 'New Arrivals', labelKey: 'nav.links.newArrivals', to: '/collections/new-arrivals' },
      { name: 'Festive & Gifting', labelKey: 'nav.links.festiveGifting', to: '/collections/festive-gifting' },
      { name: 'All Collections', labelKey: 'nav.links.allCollections', to: '/collections' },
    ],
  },
  {
    title: 'Company',
    titleKey: 'nav.groups.company',
    links: [
      { name: 'About Sakhi Cart', labelKey: 'nav.links.aboutSakhiCart', to: '/about' },
      { name: 'Our Mission', labelKey: 'nav.links.ourMission', to: '/our-mission' },
      { name: 'Meet Our Sakhis', labelKey: 'nav.links.meetOurSakhis', to: '/meet-our-sakhis' },
      { name: 'Journal', labelKey: 'nav.links.journal', to: '/journal' },
      { name: 'Corporate & Bulk Orders', labelKey: 'nav.links.corporateBulk', to: '/corporate-enquiry' },
      { name: 'Contact Us', labelKey: 'nav.links.contactUs', to: '/contact' },
    ],
  },
  {
    title: 'Sell with us',
    titleKey: 'nav.groups.sell',
    links: [
      { name: 'Become a Seller', labelKey: 'nav.becomeSeller', to: '/become-a-seller' },
      { name: 'Seller Agreement', labelKey: 'nav.links.sellerAgreement', to: '/seller-agreement' },
    ],
  },
  {
    title: 'Support',
    titleKey: 'nav.groups.support',
    links: [
      { name: 'FAQ', labelKey: 'nav.links.faq', to: '/faq' },
      { name: 'Track Order', labelKey: 'nav.links.trackOrder', to: '/track-order' },
      { name: 'Shipping & Delivery', labelKey: 'nav.links.shippingDelivery', to: '/shipping-policy' },
      { name: 'Returns & Exchange', labelKey: 'nav.links.returnsExchange', to: '/returns-and-exchange' },
      { name: 'Refund Policy', labelKey: 'nav.links.refundPolicy', to: '/refund-policy' },
      { name: 'Cancellation Policy', labelKey: 'nav.links.cancellationPolicy', to: '/cancellation-policy' },
    ],
  },
];

export const legalLinks = [
  { name: 'Privacy Policy', labelKey: 'nav.links.privacyPolicy', to: '/privacy-policy' },
  { name: 'Terms & Conditions', labelKey: 'nav.links.terms', to: '/terms' },
  { name: 'Grievance Redressal', labelKey: 'nav.links.grievance', to: '/grievance-redressal' },
  { name: 'Image Credits', labelKey: 'nav.links.imageCredits', to: '/image-credits' },
];
