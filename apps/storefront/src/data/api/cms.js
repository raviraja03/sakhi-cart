import { apiGet } from './http.js';

/**
 * Content managed in the admin panel (CMS): homepage banners and sections, artisan stories and journal articles.
 * Bodies are plain text (the CMS accepts no HTML): paragraphs are separated by blank lines, and a short line that ends
 * with a colon or has no closing punctuation, followed by more lines, is treated as that paragraph's heading.
 */

const STORY_ART = { pattern: 'kantha', palette: 'pink' };
const JOURNAL_ART = { pattern: 'blockprint', palette: 'saffron' };
const WORDS_PER_MINUTE = 200;

const readMinutes = (text) => Math.max(1, Math.round((text ?? '').split(/\s+/).filter(Boolean).length / WORDS_PER_MINUTE));

/** Plain-text body to the journal's [{ h, p }] sections. */
export function toSections(body) {
  const blocks = String(body ?? '').split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
  const sections = [];
  for (const block of blocks) {
    const lines = block.split('\n');
    const first = lines[0].trim();
    const isHeading = lines.length > 1 && first.length <= 80 && !/[.!?]$/.test(first);
    if (isHeading) sections.push({ h: first.replace(/:$/, ''), p: lines.slice(1).join(' ').trim() });
    else sections.push({ h: '', p: lines.join(' ').trim() });
  }
  return sections.filter((s) => s.h || s.p);
}

const CATEGORY = { STORY: 'Artisan story', BRAND_STORY: 'Brand story', JOURNAL: 'Journal' };

function toPost(page) {
  const story = page.type !== 'JOURNAL';
  return {
    slug: page.slug,
    title: page.title,
    excerpt: page.summary ?? '',
    category: CATEGORY[page.type] ?? 'Journal',
    readMinutes: readMinutes(page.body ?? page.summary),
    art: story ? STORY_ART : JOURNAL_ART,
    image: page.imageUrl ? { src: page.imageUrl, srcSet: page.imageSmallUrl ? `${page.imageSmallUrl} 600w, ${page.imageUrl} 1600w` : undefined, alt: '' } : null,
    seller: page.seller ?? null,
    publishedAt: page.publishedAt,
    seoTitle: page.seoTitle ?? null,
    seoDescription: page.seoDescription ?? null,
    fromCms: true,
  };
}

/** Published artisan stories, brand stories and journal articles, newest first. */
export async function listCmsPosts() {
  const [stories, brand, journal] = await Promise.all([apiGet('/cms/stories'), apiGet('/cms/brand-stories'), apiGet('/cms/journal')]);
  return [...stories, ...brand, ...journal].map(toPost).sort((a, b) => String(b.publishedAt).localeCompare(String(a.publishedAt)));
}

/** One published page as a journal post, or null when the CMS has no page with that slug. */
export async function getCmsPost(slug) {
  try {
    const page = await apiGet(`/cms/pages/${encodeURIComponent(slug)}`);
    if (!CATEGORY[page.type]) return null;
    return { ...toPost(page), body: toSections(page.body) };
  } catch (error) {
    if (error.status === 404) return null;
    throw error;
  }
}

/** Visible homepage sections (in order) and the banners that are live now. */
export async function getHomepage() {
  const data = await apiGet('/cms/homepage');
  return {
    sections: data.sections.map((s) => s.key),
    config: Object.fromEntries(data.sections.map((s) => [s.key, s.config ?? {}])),
    banners: data.banners.map((b) => ({
      id: b.id, placement: b.placement, title: b.title ?? '', subtitle: b.subtitle ?? '', altText: b.altText ?? '', linkUrl: b.linkUrl ?? null,
      imageUrl: b.imageUrl ?? null, imageSmallUrl: b.imageSmallUrl ?? null,
      // Phase 3: Hindi text, button labels and the optional phone image (absent from APIs older than migration 0021).
      titleHi: b.titleHi ?? '', subtitleHi: b.subtitleHi ?? '', altTextHi: b.altTextHi ?? '', ctaLabel: b.ctaLabel ?? '', ctaLabelHi: b.ctaLabelHi ?? '',
      mobileImageUrl: b.mobileImageUrl ?? null, mobileImageSmallUrl: b.mobileImageSmallUrl ?? null,
    })),
  };
}
