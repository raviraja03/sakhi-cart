import { aboutContent, missionContent } from '../demo/about.js';
import { journal, missionPillars } from '../demo/content.js';
import { faqGroups, faqShortcutIds } from '../demo/faq.js';
import { policies, policyMeta } from '../demo/policies.js';
import { contactConfig } from '../demo/siteConfig.js';
import { getCmsPost, listCmsPosts, toSections } from './cms.js';
import { apiGet } from './http.js';
import { notFound, respond } from './client.js';
import { liveData } from './source.js';

/**
 * Editorial and informational content. With the API (live data), what the admin panel publishes is used: the About page
 * (CMS page "about"), FAQs, and each policy once a legally approved version is published under the policy's page slug
 * (for example shipping-policy). Until then, and in the demo, the built-in copy is shown. The journal combines artisan
 * stories, brand stories and articles from the CMS with the built-in craft guides, CMS first.
 */

/** Published CMS content, or null when nothing is published under that address. */
async function published(path) {
  try {
    return await apiGet(path);
  } catch (error) {
    if (error.status === 404) return null;
    throw error;
  }
}
const paragraphs = (text) => String(text ?? '').split(/\n\s*\n/).map((p) => p.replace(/\s*\n\s*/g, ' ').trim()).filter(Boolean);
const anchor = (text, i) => `${String(text).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'section'}-${i + 1}`;
const longDate = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }) : '');

/** A journal entry without its article body, for lists and cards. */
export const journalSummary = ({ body: _body, ...summary }) => summary;

export async function getAboutContent() {
  const builtIn = await respond(() => ({ ...aboutContent, pillars: missionPillars }));
  const page = liveData ? await published('/cms/pages/about') : null;
  if (!page) return builtIn;
  const story = paragraphs(page.body);
  return { ...builtIn, intro: page.summary || builtIn.intro, story: story.length ? story : builtIn.story, fromCms: true };
}
export const getMissionContent = () => respond(() => ({ ...missionContent, pillars: missionPillars }));
export const getSiteConfig = () => respond(() => contactConfig);

const builtInFaq = () =>
  respond(() => {
    const all = faqGroups.flatMap((g) => g.items);
    return { groups: faqGroups, shortcuts: faqShortcutIds.map((id) => all.find((i) => i.id === id)).filter(Boolean) };
  });

/** Published FAQs grouped by their category, in the admin panel's order. */
export function faqFromCms(list) {
  const groups = [];
  for (const f of list) {
    let group = groups.find((g) => g.title === f.category);
    if (!group) groups.push((group = { id: anchor(f.category, groups.length), title: f.category, items: [] }));
    group.items.push({ id: `q-${f.id.slice(0, 8)}`, q: f.question, a: paragraphs(f.answer) });
  }
  return { groups, shortcuts: groups.flatMap((g) => g.items).slice(0, 4), fromCms: true };
}

export async function getFaq() {
  const list = liveData ? await apiGet('/cms/faqs') : [];
  return list.length ? faqFromCms(list) : builtInFaq();
}

/** A published policy's plain-text body as headed sections (a paragraph before the first heading opens the page). */
export function policySections(body) {
  const sections = [];
  for (const { h, p } of toSections(body)) {
    if (h || !sections.length) sections.push({ id: anchor(h || 'overview', sections.length), heading: h || 'Overview', paragraphs: p ? [p] : [] });
    else sections.at(-1).paragraphs.push(p);
  }
  return sections;
}

export async function getPolicy(slug) {
  const draft = await respond(() => {
    const policy = policies.find((p) => p.slug === slug);
    if (!policy) throw notFound('Policy');
    return { ...policy, meta: policyMeta, related: policies.filter((p) => p !== policy).map(({ slug: to, title }) => ({ to: `/${to}`, title })) };
  });
  const live = liveData ? await published(`/cms/policies/${slug}`) : null;
  if (!live) return draft;
  return {
    ...draft, title: live.title, summary: null, sections: policySections(live.body), decisions: [], published: true,
    meta: { status: `Version ${live.version}`, updated: longDate(live.effectiveFrom), notice: '' },
  };
}

const builtInJournal = () => respond(() => journal.map(journalSummary));

export async function listJournal() {
  const guides = await builtInJournal();
  if (!liveData) return guides;
  const posts = await listCmsPosts();
  const taken = new Set(posts.map((p) => p.slug));
  return [...posts, ...guides.filter((g) => !taken.has(g.slug))];
}

export async function getJournalPost(slug) {
  const fromCms = liveData ? await getCmsPost(slug) : null;
  const post = fromCms ?? (await respond(() => journal.find((p) => p.slug === slug) ?? null));
  if (!post) throw notFound('Story');
  const more = (await listJournal()).filter((p) => p.slug !== slug);
  return { ...post, more };
}
