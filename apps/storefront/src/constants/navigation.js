// Navigation data shared by Header, MobileNav and Footer. Single source of truth for site links.
// Categories come from the same reference data the (mock) API serves, so navigation can render
// instantly without a request. In Milestone 2 this becomes a cached API response.
import { categories as categoryData } from '../data/demo/reference.js';

export const categories = [...categoryData]
  .sort((a, b) => a.sortOrder - b.sortOrder)
  .map(({ name, slug }) => ({ name, slug, to: `/category/${slug}` }));

// First-class discovery dimensions from the Sakhi Cart logo (PRD §3.5).
export const identityLinks = [
  { name: 'Handmade', to: '/handmade', description: 'Made by hand, with care' },
  { name: 'ODOP', to: '/odop', description: 'One District One Product' },
  { name: 'GI Tag', to: '/gi-tag', description: 'Geographical Indication products' },
  { name: 'SHG Products', to: '/shg-products', description: 'From Self Help Groups' },
];

export const collectionLinks = [
  { name: 'Best Sellers', to: '/collections/best-sellers' },
  { name: 'New Arrivals', to: '/collections/new-arrivals' },
  { name: 'Regional Treasures', to: '/collections/regional-treasures' },
  { name: 'Festive & Gifting', to: '/collections/festive-gifting' },
  { name: 'Under ₹499', to: '/collections/under-499' },
  { name: 'Under ₹999', to: '/collections/under-999' },
];

// Primary (desktop) navigation. `mega: true` opens the Shop by Category mega-menu.
export const primaryNav = [
  { name: 'Shop by Category', to: '/shop', mega: true },
  ...identityLinks.map(({ name, to }) => ({ name, to })),
  { name: 'Meet Our Sakhis', to: '/meet-our-sakhis' },
  { name: 'Corporate Gifting', to: '/corporate-enquiry' },
];

export const footerGroups = [
  {
    title: 'Shop',
    links: [
      { name: 'Shop All', to: '/shop' },
      ...categories.map(({ name, to }) => ({ name, to })),
    ],
  },
  {
    title: 'Discover',
    links: [
      ...identityLinks.map(({ name, to }) => ({ name, to })),
      { name: 'Regional Treasures', to: '/collections/regional-treasures' },
      { name: 'Best Sellers', to: '/collections/best-sellers' },
      { name: 'New Arrivals', to: '/collections/new-arrivals' },
      { name: 'Festive & Gifting', to: '/collections/festive-gifting' },
      { name: 'All Collections', to: '/collections' },
    ],
  },
  {
    title: 'Company',
    links: [
      { name: 'About Sakhi Cart', to: '/about' },
      { name: 'Our Mission', to: '/our-mission' },
      { name: 'Meet Our Sakhis', to: '/meet-our-sakhis' },
      { name: 'Journal', to: '/journal' },
      { name: 'Corporate & Bulk Orders', to: '/corporate-enquiry' },
      { name: 'Contact Us', to: '/contact' },
    ],
  },
  {
    title: 'Sell with us',
    links: [
      { name: 'Become a Seller', to: '/become-a-seller' },
      { name: 'Seller Agreement', to: '/seller-agreement' },
    ],
  },
  {
    title: 'Support',
    links: [
      { name: 'FAQ', to: '/faq' },
      { name: 'Track Order', to: '/track-order' },
      { name: 'Shipping & Delivery', to: '/shipping-policy' },
      { name: 'Returns & Exchange', to: '/returns-and-exchange' },
      { name: 'Refund Policy', to: '/refund-policy' },
      { name: 'Cancellation Policy', to: '/cancellation-policy' },
    ],
  },
];

export const legalLinks = [
  { name: 'Privacy Policy', to: '/privacy-policy' },
  { name: 'Terms & Conditions', to: '/terms' },
  { name: 'Grievance Redressal', to: '/grievance-redressal' },
  { name: 'Image Credits', to: '/image-credits' },
];
