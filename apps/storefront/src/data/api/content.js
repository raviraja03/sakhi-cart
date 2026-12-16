import { aboutContent, missionContent } from '../demo/about.js';
import { journal, missionPillars } from '../demo/content.js';
import { faqGroups, faqShortcutIds } from '../demo/faq.js';
import { policies, policyMeta } from '../demo/policies.js';
import { contactConfig } from '../demo/siteConfig.js';
import { getCmsPost, listCmsPosts } from './cms.js';
import { notFound, respond } from './client.js';
import { liveData } from './source.js';

/**
 * Editorial and informational content. About, mission, FAQ, policy drafts and contact details are built-in copy.
 * The journal combines artisan stories and articles published in the admin panel (CMS, when the API is used) with the
 * built-in craft guides, CMS first.
 */

/** A journal entry without its article body, for lists and cards. */
export const journalSummary = ({ body: _body, ...summary }) => summary;

export const getAboutContent = () => respond(() => ({ ...aboutContent, pillars: missionPillars }));
export const getMissionContent = () => respond(() => ({ ...missionContent, pillars: missionPillars }));
export const getSiteConfig = () => respond(() => contactConfig);

export const getFaq = () =>
  respond(() => {
    const all = faqGroups.flatMap((g) => g.items);
    return { groups: faqGroups, shortcuts: faqShortcutIds.map((id) => all.find((i) => i.id === id)).filter(Boolean) };
  });

export const getPolicy = (slug) =>
  respond(() => {
    const policy = policies.find((p) => p.slug === slug);
    if (!policy) throw notFound('Policy');
    return { ...policy, meta: policyMeta, related: policies.filter((p) => p !== policy).map(({ slug: to, title }) => ({ to: `/${to}`, title })) };
  });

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
