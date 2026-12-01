/**
 * DEMO DATA — ratings and reviews. Every rating and review here is SAMPLE content generated
 * deterministically from the product id. None of it comes from real customers, and the UI labels it as demo.
 */

const hash = (text) => {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
};

/** Returns { average, count, isDemo: true }. New products get fewer reviews. */
export function demoRating(id, { isNew = false } = {}) {
  const h = hash(id);
  const average = Math.round((4.0 + (h % 10) / 11) * 10) / 10; // 4.0 to 4.9
  const count = isNew ? 3 + (h % 6) : 8 + (h % 54);
  return { average, count, isDemo: true };
}

const people = [
  ['Aarti', 'Pune'], ['Meera', 'Bengaluru'], ['Kavita', 'Delhi'], ['Sunita', 'Jaipur'], ['Ritu', 'Mumbai'],
  ['Deepa', 'Chennai'], ['Anjali', 'Kolkata'], ['Pooja', 'Hyderabad'], ['Neha', 'Lucknow'], ['Shalini', 'Ahmedabad'],
];

const templates = [
  { rating: 5, title: 'Exactly what I hoped for', body: (p) => `The ${p.craftName.toLowerCase()} work on this is lovely and looks even better in person. Packed carefully and it arrived without a mark.` },
  { rating: 5, title: 'A gift people noticed', body: () => `I bought this as a gift and the story of the makers made it feel special. The finish and detailing are very good for the price.` },
  { rating: 4, title: 'Beautiful, with natural variation', body: () => `As the listing says, handmade pieces vary a little. Mine differs slightly from the photo, but in a way that makes it feel one of a kind.` },
  { rating: 4, title: 'Good quality, took a while', body: () => `Good quality and honest description. Delivery took a little longer than I expected, but it was worth the wait.` },
  { rating: 5, title: 'Worth supporting', body: (p) => `Lovely to know it comes from ${p.sellerName}. I will be ordering more from this group.` },
];

/** Three sample reviews, stable for a given product. */
export function sampleReviews(product) {
  const h = hash(product.id);
  return [0, 1, 2].map((i) => {
    const [name, city] = people[(h + i * 3) % people.length];
    const tpl = templates[(h + i * 2) % templates.length];
    const day = 3 + ((h >> (i + 2)) % 24);
    return {
      id: `${product.id}-r${i + 1}`,
      author: `${name} (sample)`,
      place: city,
      rating: tpl.rating,
      title: tpl.title,
      body: tpl.body(product),
      date: `2026-10-${String(day).padStart(2, '0')}`,
      isDemo: true,
    };
  });
}
