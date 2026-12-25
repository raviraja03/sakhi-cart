// Districts for the offline demo build only (no API). The live store reads the district master from the API
// (GET /districts, migration 0022_districts.sql), which is the source of truth; this list mirrors its Rajasthan rows so
// the demo can show the same section. The API build never includes this file (see #catalogue-source in vite.config.js).
const RAJASTHAN = [
  ['ajmer', 'Ajmer', 'अजमेर'], ['alwar', 'Alwar', 'अलवर'], ['balotra', 'Balotra', 'बालोतरा'],
  ['banswara', 'Banswara', 'बांसवाड़ा'], ['baran', 'Baran', 'बारां'], ['barmer', 'Barmer', 'बाड़मेर'],
  ['beawar', 'Beawar', 'ब्यावर'], ['bharatpur', 'Bharatpur', 'भरतपुर'], ['bhilwara', 'Bhilwara', 'भीलवाड़ा'],
  ['bikaner', 'Bikaner', 'बीकानेर'], ['bundi', 'Bundi', 'बूंदी'], ['chittorgarh', 'Chittorgarh', 'चित्तौड़गढ़'],
  ['churu', 'Churu', 'चूरू'], ['dausa', 'Dausa', 'दौसा'], ['deeg', 'Deeg', 'डीग'], ['dholpur', 'Dholpur', 'धौलपुर'],
  ['didwana-kuchaman', 'Didwana-Kuchaman', 'डीडवाना-कुचामन'], ['dungarpur', 'Dungarpur', 'डूंगरपुर'],
  ['hanumangarh', 'Hanumangarh', 'हनुमानगढ़'], ['jaipur', 'Jaipur', 'जयपुर'], ['jaisalmer', 'Jaisalmer', 'जैसलमेर'],
  ['jalore', 'Jalore', 'जालोर'], ['jhalawar', 'Jhalawar', 'झालावाड़'], ['jhunjhunu', 'Jhunjhunu', 'झुंझुनूं'],
  ['jodhpur', 'Jodhpur', 'जोधपुर'], ['karauli', 'Karauli', 'करौली'], ['khairthal-tijara', 'Khairthal-Tijara', 'खैरथल-तिजारा'],
  ['kota', 'Kota', 'कोटा'], ['kotputli-behror', 'Kotputli-Behror', 'कोटपूतली-बहरोड़'], ['nagaur', 'Nagaur', 'नागौर'],
  ['pali', 'Pali', 'पाली'], ['phalodi', 'Phalodi', 'फलोदी'], ['pratapgarh', 'Pratapgarh', 'प्रतापगढ़'],
  ['rajsamand', 'Rajsamand', 'राजसमंद'], ['salumbar', 'Salumbar', 'सलूंबर'], ['sawai-madhopur', 'Sawai Madhopur', 'सवाई माधोपुर'],
  ['sikar', 'Sikar', 'सीकर'], ['sirohi', 'Sirohi', 'सिरोही'], ['sri-ganganagar', 'Sri Ganganagar', 'श्रीगंगानगर'],
  ['tonk', 'Tonk', 'टोंक'], ['udaipur', 'Udaipur', 'उदयपुर'],
];

export const districts = RAJASTHAN.map(([slug, name, nameHi]) => ({ id: `rajasthan-${slug}`, slug, name, nameHi, regionSlug: 'rajasthan' }));

// Same normalisation as sakhi_district_key() in the migration: NFC, nukta and chandrabindu folded, "ज़िला" and
// "district/dist./distt./zila" dropped, then only letters kept.
const key = (s) => String(s ?? '').normalize('NFC').toLowerCase()
  .replace(/[\u0901\u093C]/g, (c) => (c === '\u0901' ? '\u0902' : ''))
  .replace(/\u091C\u093F\u0932\u093E/g, '')
  .replace(/\b(district|distt|dist|zila|zilla|jila)\b/g, '')
  .replace(/[^a-z\p{Script=Devanagari}]/gu, '');

/** The district a demo seller is located in (same rule as the API: name within the seller's state), or null. */
export function districtIdFor(seller) {
  const k = key(seller.district);
  if (!k) return null;
  return districts.find((d) => d.regionSlug === seller.regionSlug && (key(d.name) === k || key(d.nameHi) === k))?.id ?? null;
}
