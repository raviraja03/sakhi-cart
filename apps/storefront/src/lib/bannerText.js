/**
 * CMS banners carry their text in English (title, subtitle, ctaLabel, altText) and Hindi (titleHi, subtitleHi, ...).
 * These helpers pick the visitor's language and fall back to the other language when a field is empty, so a banner
 * written in one language still shows its text (marked with its own `lang`, so screen readers pronounce it correctly).
 */

const clean = (v) => (typeof v === 'string' ? v.trim() : '');

/** One field in `lang` ('hi' or 'en'), else in the other language. Returns { text, lang } or null when both are empty. */
export function bannerField(banner, base, lang) {
  const en = clean(banner?.[base]);
  const hi = clean(banner?.[`${base}Hi`]);
  const order = lang === 'hi' ? [[hi, 'hi'], [en, 'en']] : [[en, 'en'], [hi, 'hi']];
  const found = order.find(([text]) => text);
  return found ? { text: found[0], lang: found[1] } : null;
}

/** All of a banner's text in one language: { heading, description, ctaLabel, alt }, each { text, lang } or null. */
export function localizeBanner(banner, lang) {
  return {
    heading: bannerField(banner, 'title', lang),
    description: bannerField(banner, 'subtitle', lang),
    ctaLabel: bannerField(banner, 'ctaLabel', lang),
    alt: bannerField(banner, 'altText', lang),
  };
}

/** "small 600w, full 1600w" for an image stored in the two sizes the API makes; null without an image. */
export function bannerSrcSet(smallUrl, fullUrl) {
  if (!fullUrl) return null;
  return smallUrl && smallUrl !== fullUrl ? `${smallUrl} 600w, ${fullUrl} 1600w` : null;
}
