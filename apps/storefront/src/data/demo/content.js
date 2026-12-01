/**
 * DEMO DATA — editorial content for the Milestone 1 homepage and collections.
 * Testimonials, stories and the process are SAMPLE content. Nothing here is a real customer, a real
 * seller story or a real metric.
 */

// Collections are rule-based. `filters` use the same parameters as listProducts().
export const collections = [
  { slug: 'best-sellers', title: 'Best Sellers', description: 'The most-loved pieces in the demo catalogue.', filters: { flags: ['bestSeller'] }, sort: 'popularity', art: { pattern: 'blockprint', palette: 'pink' } },
  { slug: 'new-arrivals', title: 'New Arrivals', description: 'Fresh from the makers.', filters: { flags: ['new'] }, sort: 'newest', art: { pattern: 'kantha', palette: 'green' } },
  { slug: 'regional-treasures', title: 'Regional Treasures', description: 'Craft traditions from across India, with verified GI or ODOP classification where shown.', filters: { identity: ['gi', 'odop'] }, sort: 'popularity', art: { pattern: 'ikat', palette: 'saffron' } },
  { slug: 'gifts', title: 'Gifts', description: 'Thoughtful gifts made by hand.', filters: { tag: 'gifts' }, sort: 'popularity', art: { pattern: 'bandhani', palette: 'pink' } },
  { slug: 'festive-gifting', title: 'Festive & Gifting Edit', description: 'Handmade pieces for celebrations, weddings and gifting.', filters: { tag: 'festive' }, sort: 'popularity', art: { pattern: 'dokra', palette: 'gold' } },
  { slug: 'wedding-favours', title: 'Wedding Favours', description: 'Small keepsakes for wedding guests.', filters: { tag: 'wedding' }, sort: 'popularity', art: { pattern: 'bandhani', palette: 'saffron' } },
  { slug: 'under-499', title: 'Under ₹499', description: 'Handmade for less.', filters: { maxPrice: 49900 }, sort: 'popularity', art: { pattern: 'terracotta', palette: 'saffron' } },
  { slug: 'under-999', title: 'Under ₹999', description: 'Handmade at friendly prices.', filters: { maxPrice: 99900 }, sort: 'popularity', art: { pattern: 'cane', palette: 'gold' } },
];

// Promotional strip. Admin-controlled in Milestone 2; configurable here for the demo.
export const announcements = [
  { id: 'a1', text: 'Festive edit: handmade gifts for every celebration.', cta: 'Explore gifts', to: '/collections/festive-gifting' },
  { id: 'a2', text: 'Planning corporate or wedding gifting? Send us a bulk enquiry.', cta: 'Enquire', to: '/corporate-enquiry' },
  { id: 'a3', text: 'Meet the sample Sakhis behind the demo catalogue.', cta: 'Meet them', to: '/meet-our-sakhis' },
];

export const missionPillars = [
  { icon: 'hand', title: 'Made by women', text: 'Every product on Sakhi Cart is made by women entrepreneurs, Self Help Groups or artisan collectives.' },
  { icon: 'map', title: 'Rooted in place', text: 'Each piece carries its craft, its region and its maker, so you know where it comes from.' },
  { icon: 'badge', title: 'Provenance you can trust', text: 'ODOP, GI Tag and SHG labels appear only when the claim has been verified, never on a seller’s say-so.' },
  { icon: 'sprout', title: 'Visibility that lasts', text: 'A storefront, a story and a direct route to customers across India, not just a listing.' },
];

// Illustrative process. Fulfilment and payout models are still to be confirmed (PRD §17).
export const howItWorks = [
  { icon: 'hand', title: 'Women create', text: 'Self Help Groups and artisans craft products by hand, in their own communities.' },
  { icon: 'shield', title: 'We verify', text: 'Sellers apply, documents are reviewed, and products pass moderation before going live.' },
  { icon: 'store', title: 'Stories go live', text: 'Each product is listed with its craft, region and the story of its makers.' },
  { icon: 'bag', title: 'You choose', text: 'Browse by category, craft or region, and order with clear charges and delivery details.' },
  { icon: 'truck', title: 'It reaches you', text: 'Orders are packed and shipped, and you can follow their progress.' },
];

export const testimonials = [
  { id: 't1', name: 'Sample customer A', place: 'Bengaluru', text: 'I liked being able to see which group made my saree and where. It felt personal in a way most shopping sites don’t.', product: 'Maheshwari handloom saree' },
  { id: 't2', name: 'Sample customer B', place: 'Pune', text: 'The cookie box arrived well packed, and the card told the story of the makers. Our team loved it.', product: 'Nankhatai cookie box' },
  { id: 't3', name: 'Sample customer C', place: 'Delhi', text: 'Filtering by craft and region helped me find a Madhubani painting I would never have found otherwise.', product: 'Madhubani fish mandala painting' },
];

export const journal = [
  { slug: 'how-block-printing-works', title: 'How a block print is made, one stamp at a time', excerpt: 'From carving the wooden block to the final wash: a look at the steps behind every printed repeat.', category: 'Craft guide', readMinutes: 5, art: { pattern: 'blockprint', palette: 'saffron' },
    body: [
      { h: 'Start with the block', p: 'A block print begins with a piece of seasoned wood. A carver cuts the design into its face so that only the raised parts will carry colour. Intricate patterns can need several blocks, one for each colour or each part of the motif.' },
      { h: 'Stamp, press, repeat', p: 'The printer dips the block in dye or paste, presses it down on stretched cloth and taps it firmly so the colour transfers evenly. Each stamp is lined up by eye and by small guide marks, so the pattern repeats across the fabric. Tiny differences between repeats are part of the character of hand work.' },
      { h: 'Fixing the colour', p: 'After printing, the cloth is dried and then treated so the colour sets. Washing removes extra dye and paste. Depending on the dyes used, the finished cloth may soften and change slightly with its first washes.' },
      { h: 'What to look for', p: 'Look for small variations in alignment and colour, which show a print was made by hand. Follow the care instructions on the product page, and wash block-printed pieces separately at first.' },
    ] },
  { slug: 'caring-for-handloom-sarees', title: 'Caring for a handloom saree so it lasts', excerpt: 'Washing, drying and storing woven cotton and cotton-silk, explained simply.', category: 'Product care', readMinutes: 4, art: { pattern: 'ikat', palette: 'pink' },
    body: [
      { h: 'Read the label first', p: 'Care depends on the fibre and the dye. Always begin with the care instructions on the product page or the tag, and follow them over any general advice.' },
      { h: 'Washing', p: 'Many handloom sarees do best with gentle hand washing in cool water and a mild detergent, kept away from harsh scrubbing. Wash richly coloured pieces separately the first few times, because some natural dyes can release colour.' },
      { h: 'Drying', p: 'Dry in the shade rather than in strong sunlight, which can fade colour. Avoid wringing the cloth hard, and lay it flat or hang it so it is not under tension.' },
      { h: 'Storing', p: 'Fold the saree along different lines from time to time so the creases do not wear into the threads. Store it in a breathable cotton or muslin cover rather than plastic, in a dry place.' },
    ] },
  { slug: 'a-guide-to-gi-and-odop', title: 'GI Tag and ODOP: what the labels mean', excerpt: 'Why provenance labels matter, and why Sakhi Cart shows them only when they are verified.', category: 'Explainer', readMinutes: 6, art: { pattern: 'madhubani', palette: 'brown' },
    body: [
      { h: 'Why labels matter', p: 'Two products can look alike and come from very different places. Provenance labels help a customer tell them apart, and help makers who follow a regional technique to be recognised for it.' },
      { h: 'GI Tag', p: 'A Geographical Indication identifies a product as coming from a particular place, where its quality or reputation is linked to that origin. In India, GI protection is granted under the Geographical Indications of Goods (Registration and Protection) Act, 1999, and registered products are listed in the official GI register.' },
      { h: 'ODOP', p: 'One District One Product is a Government of India initiative that identifies a signature product for each district and supports the people who make it. A product being an ODOP product is a classification of the district’s focus, and it is separate from a GI registration.' },
      { h: 'How Sakhi Cart treats them', p: 'Sakhi Cart shows a GI or ODOP label on a product only when the claim has been verified. We never add a badge because a seller asks for one. In this demo, the flags on sample products are examples and not statements about real products.' },
    ] },
];

export const impactCopy = {
  label: 'Illustrative figures from this demo catalogue. Not real platform data.',
};
