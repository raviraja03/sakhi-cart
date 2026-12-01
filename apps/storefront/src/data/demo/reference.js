/**
 * DEMO DATA — Milestone 1 only. Everything here is sample content, not real catalogue data.
 * Reference tables: categories, regions (states), crafts.
 *
 * `art` selects the generated craft-pattern artwork (see components/art/CraftArt.jsx) used in
 * place of photography until real images are supplied.
 */

export const categories = [
  {
    id: 'c-apparel', slug: 'clothing-apparel', name: 'Clothing & Apparel', sortOrder: 1,
    art: { pattern: 'ikat', palette: 'pink' },
    description: 'Handwoven sarees, stoles, dupattas and block-printed fabrics from women-led weaving and printing groups.',
    subcategories: [
      { slug: 'sarees', name: 'Sarees' },
      { slug: 'stoles-dupattas', name: 'Stoles & Dupattas' },
      { slug: 'kurtas-fabrics', name: 'Kurtas & Fabrics' },
    ],
  },
  {
    id: 'c-jewellery', slug: 'jewellery-accessories', name: 'Jewellery & Accessories', sortOrder: 2,
    art: { pattern: 'dokra', palette: 'gold' },
    description: 'Brass, terracotta and lac jewellery, handmade in small batches.',
    subcategories: [
      { slug: 'jewellery', name: 'Jewellery' },
    ],
  },
  {
    id: 'c-home', slug: 'home-decor', name: 'Home Decor', sortOrder: 3,
    art: { pattern: 'blockprint', palette: 'saffron' },
    description: 'Cushions, throws, planters and wall pieces that bring regional craft into the home.',
    subcategories: [
      { slug: 'cushions-throws', name: 'Cushions & Throws' },
      { slug: 'wall-hangings', name: 'Wall Hangings' },
      { slug: 'planters-vases', name: 'Planters & Vases' },
    ],
  },
  {
    id: 'c-kitchen', slug: 'kitchen-dining', name: 'Kitchen & Dining', sortOrder: 4,
    art: { pattern: 'bluepottery', palette: 'green' },
    description: 'Serveware, storage jars, baskets and spice boxes for everyday meals and festive tables.',
    subcategories: [
      { slug: 'serveware', name: 'Serveware' },
      { slug: 'storage-baskets', name: 'Storage & Spice Boxes' },
    ],
  },
  {
    id: 'c-handicrafts', slug: 'handicrafts', name: 'Handicrafts', sortOrder: 5,
    art: { pattern: 'madhubani', palette: 'brown' },
    description: 'Folk paintings, metal casting, clay and fibre crafts: pieces made to be kept.',
    subcategories: [
      { slug: 'folk-art', name: 'Folk Art' },
      { slug: 'metal-craft', name: 'Metal Craft' },
      { slug: 'clay-crafts', name: 'Clay Crafts' },
      { slug: 'cane-fibre', name: 'Cane & Fibre' },
      { slug: 'wood-crafts', name: 'Wood Crafts' },
    ],
  },
  {
    id: 'c-beauty', slug: 'beauty-personal-care', name: 'Beauty & Personal Care', sortOrder: 6,
    art: { pattern: 'botanical', palette: 'green' },
    description: 'Small-batch handmade soaps made by women’s groups.',
    subcategories: [
      { slug: 'soaps-bath', name: 'Soaps & Bath' },
    ],
  },
  {
    id: 'c-bags', slug: 'bags-accessories', name: 'Bags & Accessories', sortOrder: 7,
    art: { pattern: 'kantha', palette: 'ivory' },
    description: 'Handbags and everyday accessories in cane, wood and natural materials.',
    subcategories: [
      { slug: 'handbags', name: 'Handbags' },
      { slug: 'accessories', name: 'Accessories' },
    ],
  },
  {
    id: 'c-gifts', slug: 'gifts-lifestyle', name: 'Gifts & Lifestyle', sortOrder: 8,
    art: { pattern: 'bandhani', palette: 'pink' },
    description: 'Festive gifts and gourmet pantry items from makers across India.',
    subcategories: [
      { slug: 'festive-gifts', name: 'Festive Gifts' },
      { slug: 'gourmet-pantry', name: 'Gourmet & Pantry' },
    ],
  },
];

export const regions = [
  { slug: 'rajasthan', name: 'Rajasthan' },
  { slug: 'gujarat', name: 'Gujarat' },
  { slug: 'west-bengal', name: 'West Bengal' },
  { slug: 'bihar', name: 'Bihar' },
  { slug: 'telangana', name: 'Telangana' },
  { slug: 'madhya-pradesh', name: 'Madhya Pradesh' },
  { slug: 'odisha', name: 'Odisha' },
  { slug: 'tamil-nadu', name: 'Tamil Nadu' },
  { slug: 'kerala', name: 'Kerala' },
  { slug: 'uttarakhand', name: 'Uttarakhand' },
  { slug: 'assam', name: 'Assam' },
  { slug: 'uttar-pradesh', name: 'Uttar Pradesh' },
];

// Craft names are real traditions; descriptions are deliberately general.
// `art` = pattern + palette used for generated artwork.
export const crafts = [
  { slug: 'block-printing', name: 'Block Printing', regionSlug: 'rajasthan', art: { pattern: 'blockprint', palette: 'saffron' }, description: 'Hand-carved wooden blocks are dipped in dye and pressed onto cloth, one repeat at a time.' },
  { slug: 'maheshwari-weaving', name: 'Maheshwari Handloom', regionSlug: 'madhya-pradesh', art: { pattern: 'chanderi', palette: 'gold' }, description: 'Light cotton-silk handloom sarees with woven borders, made in the Narmada valley town of Maheshwar.' },
  { slug: 'madhubani-painting', name: 'Madhubani Painting', regionSlug: 'bihar', art: { pattern: 'madhubani', palette: 'brown' }, description: 'A folk painting tradition with bold outlines, geometric fills and nature and mythology motifs.' },
  { slug: 'kantha-embroidery', name: 'Kantha Embroidery', regionSlug: 'west-bengal', art: { pattern: 'kantha', palette: 'ivory' }, description: 'Running-stitch embroidery that layers soft cloth into quilted, textured fabric.' },
  { slug: 'pochampally-ikat', name: 'Pochampally Ikat', regionSlug: 'telangana', art: { pattern: 'ikat', palette: 'pink' }, description: 'Yarn is tie-dyed before weaving so that geometric patterns emerge on the loom.' },
  { slug: 'blue-pottery', name: 'Blue Pottery', regionSlug: 'rajasthan', art: { pattern: 'bluepottery', palette: 'green' }, description: 'Quartz-based glazed ceramics painted in bold floral and figurative designs.' },
  { slug: 'dokra-casting', name: 'Dokra Metal Casting', regionSlug: 'odisha', art: { pattern: 'dokra', palette: 'gold' }, description: 'Lost-wax brass casting that produces one-of-a-kind figurines.' },
  { slug: 'brass-metalwork', name: 'Brass Metalwork', regionSlug: 'odisha', art: { pattern: 'dokra', palette: 'saffron' }, description: 'Lamps, diyas and ritual objects shaped from brass.' },
  { slug: 'handcrafted-jewellery', name: 'Handcrafted Jewellery', regionSlug: 'odisha', art: { pattern: 'dokra', palette: 'gold' }, description: 'Jhumkas and statement pieces finished by hand in small batches.' },
  { slug: 'bandhani', name: 'Bandhani', regionSlug: 'gujarat', art: { pattern: 'bandhani', palette: 'pink' }, description: 'Tie-and-dye textile craft in which tiny knots resist dye to form dot patterns.' },
  { slug: 'thread-craft', name: 'Thread & Rakhi Craft', regionSlug: 'gujarat', art: { pattern: 'bandhani', palette: 'saffron' }, description: 'Rakhis and festive accessories made from thread, pearls and beads.' },
  { slug: 'terracotta', name: 'Terracotta', regionSlug: 'west-bengal', art: { pattern: 'terracotta', palette: 'saffron' }, description: 'Hand-shaped and fired clay used for planters, tableware, jewellery and decorative pieces.' },
  { slug: 'cane-bamboo', name: 'Cane & Bamboo', regionSlug: 'assam', art: { pattern: 'cane', palette: 'gold' }, description: 'Bags, baskets and storage woven from split cane and bamboo.' },
  { slug: 'coir-craft', name: 'Coir Craft', regionSlug: 'kerala', art: { pattern: 'cane', palette: 'saffron' }, description: 'Mats and baskets braided and woven from coconut fibre.' },
  { slug: 'wood-carving', name: 'Wood Carving & Painting', regionSlug: 'odisha', art: { pattern: 'madhubani', palette: 'saffron' }, description: 'Carved and hand-painted wooden toys, magnets and accessories.' },
  { slug: 'lac-bangles', name: 'Lac Bangles', regionSlug: 'rajasthan', art: { pattern: 'bandhani', palette: 'gold' }, description: 'Bangles shaped from lac over a flame and decorated by hand.' },
  { slug: 'natural-soapmaking', name: 'Natural Soapmaking', regionSlug: 'uttarakhand', art: { pattern: 'botanical', palette: 'green' }, description: 'Small-batch cold-process soaps made with plant oils and botanicals.' },
  { slug: 'traditional-foods', name: 'Traditional Foods', regionSlug: 'tamil-nadu', art: { pattern: 'botanical', palette: 'saffron' }, description: 'Millet-based and home-style foods prepared in small batches by local groups.' },
];
