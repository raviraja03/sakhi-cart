/**
 * DEMO DATA — every seller below is FICTIONAL. Names, places and stories are invented
 * for the Milestone 1 demo and do not describe real groups, people or impact.
 * Counts of members, years and any statistics are intentionally omitted.
 */
export const sellers = [
  { id: 's01', slug: 'sunehri-dhaaga-collective', displayName: 'Sunehri Dhaaga Collective', groupType: 'shg', regionSlug: 'rajasthan', district: 'Jaipur', craftSlugs: ['block-printing', 'blue-pottery', 'lac-bangles'], verificationStatus: 'verified',
    tagline: 'Block prints, blue pottery and lac bangles', story: 'Sunehri Dhaaga is a fictional group created for this demo. Imagine a workshop where cloth is block printed in the morning, blue-glazed pottery dries in the courtyard and lac bangles are set with colour by afternoon. This profile shows how a real group’s story would appear.' },
  { id: 's02', slug: 'maheshwar-looms-sakhi-group', displayName: 'Maheshwar Looms Sakhi Group', groupType: 'shg', regionSlug: 'madhya-pradesh', district: 'Khargone', craftSlugs: ['maheshwari-weaving'], verificationStatus: 'verified',
    tagline: 'Handloom cotton-silk sarees', story: 'A fictional weavers’ group in Maheshwar, used for the demo. Its sample products show how a handloom story is told: the loom, the yarn, the border and the hands behind each saree.' },
  { id: 's03', slug: 'mithila-rang-artists', displayName: 'Mithila Rang Artists', groupType: 'artisan-group', regionSlug: 'bihar', district: 'Madhubani', craftSlugs: ['madhubani-painting'], verificationStatus: 'verified',
    tagline: 'Folk paintings and painted home accents', story: 'A fictional collective of painters from Madhubani, created for this demo. Madhubani painting is known for fine linework and bold motifs, and the sample products here show how folk art is presented with its maker and region.' },
  { id: 's04', slug: 'nakshi-kantha-sakhis', displayName: 'Nakshi Kantha Sakhis', groupType: 'shg', regionSlug: 'west-bengal', district: 'Birbhum', craftSlugs: ['kantha-embroidery', 'terracotta'], verificationStatus: 'verified',
    tagline: 'Kantha stitch textiles and terracotta', story: 'A fictional group in Birbhum, written for the demo. Kantha is a running-stitch tradition that gives layered cloth its rippled texture, and the sample pieces here show how stitch work and terracotta can share one storefront.' },
  { id: 's05', slug: 'ikat-ankur-women-weavers', displayName: 'Ikat Ankur Women Weavers', groupType: 'cooperative', regionSlug: 'telangana', district: 'Nalgonda', craftSlugs: ['pochampally-ikat'], verificationStatus: 'verified',
    tagline: 'Ikat sarees, dupattas and home textiles', story: 'A fictional cooperative in Nalgonda, used to show how a cooperative appears on Sakhi Cart. Ikat means the threads are tied and dyed before weaving, which is why the pattern has its soft, feathered edge.' },
  { id: 's06', slug: 'kutch-bandhani-mahila-mandal', displayName: 'Kutch Bandhani Mahila Mandal', groupType: 'shg', regionSlug: 'gujarat', district: 'Kutch', craftSlugs: ['bandhani', 'thread-craft'], verificationStatus: 'verified',
    tagline: 'Bandhani textiles and rakhis', story: 'A fictional women’s group from Kutch, created for the demo. Bandhani is tie-dye made by binding tiny points of cloth before dyeing, and the sample products show how a textile and a festive thread craft sit together.' },
  { id: 's07', slug: 'dhokra-darpan-crafts', displayName: 'Dhokra Darpan Crafts', groupType: 'artisan-group', regionSlug: 'odisha', district: 'Dhenkanal', craftSlugs: ['dokra-casting', 'brass-metalwork', 'handcrafted-jewellery'], verificationStatus: 'verified',
    tagline: 'Dokra and brass crafts, and jewellery', story: 'A fictional metalcraft group in Dhenkanal, written for the demo. Dokra is cast by the lost-wax method, so each piece is made once and its mould is broken. These sample products show how metal craft and jewellery are presented.' },
  { id: 's08', slug: 'brahmaputra-bamboo-sakhis', displayName: 'Brahmaputra Bamboo Sakhis', groupType: 'shg', regionSlug: 'assam', district: 'Majuli', craftSlugs: ['cane-bamboo'], verificationStatus: 'verified',
    tagline: 'Woven cane and bamboo bags and storage', story: 'A fictional basket-weaving group in Majuli, used to demonstrate the SHG seller type. Cane and bamboo are split, soaked and woven by hand, and the sample bags and storage show the craft on a storefront.' },
  { id: 's09', slug: 'himalayan-herbal-sakhis', displayName: 'Himalayan Herbal Sakhis', groupType: 'shg', regionSlug: 'uttarakhand', district: 'Almora', craftSlugs: ['natural-soapmaking'], verificationStatus: 'verified',
    tagline: 'Small-batch handmade soaps', story: 'A fictional wellness group in Almora, written for the demo. Its sample soaps show how small-batch products are listed with ingredients and care. No health claims are made for any product.' },
  { id: 's10', slug: 'millet-mane-women-farmers', displayName: 'Millet Mane Women Farmers', groupType: 'shg', regionSlug: 'tamil-nadu', district: 'Dindigul', craftSlugs: ['traditional-foods'], verificationStatus: 'verified',
    tagline: 'Millet snacks, flours and pickles', story: 'A fictional farmers’ group in Dindigul, created for the demo to show how pantry products appear: ingredients, flavours and the place they come from.' },
  { id: 's11', slug: 'kerala-coir-weavers-circle', displayName: 'Kerala Coir Weavers Circle', groupType: 'cooperative', regionSlug: 'kerala', district: 'Alappuzha', craftSlugs: ['coir-craft'], verificationStatus: 'verified',
    tagline: 'Natural-fibre mats and baskets', story: 'A fictional fibre-craft cooperative in Alappuzha, used for the demo. Coir is spun from coconut husk fibre and woven into mats and baskets, and the sample listings show how natural-fibre products are described.' },
  { id: 's12', slug: 'raghurajpur-wood-studio', displayName: 'Raghurajpur Wood Studio', groupType: 'individual', regionSlug: 'odisha', district: 'Puri', craftSlugs: ['wood-carving'], verificationStatus: 'verified',
    tagline: 'Hand-painted wooden toys and accessories', story: 'A fictional individual women entrepreneur in Raghurajpur, written for the demo to show that a single maker can also sell on Sakhi Cart. The sample wooden toys show how hand-painted pieces are presented.' },
];

export const groupTypeLabels = {
  shg: 'Self Help Group',
  'artisan-group': 'Artisan group',
  cooperative: 'Cooperative',
  individual: 'Individual entrepreneur',
};
