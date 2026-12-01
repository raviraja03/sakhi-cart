import { aboutContent, contactConfig, faqGroups, faqShortcutIds, journal, missionContent, missionPillars, policies, policyMeta } from '../demo/index.js';
import { notFound, respond } from './client.js';

/** Editorial and informational content. In Milestone 2 this comes from the CMS / admin settings. */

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

export const listJournal = () => respond(() => journal.map(journalSummary));

export const getJournalPost = (slug) =>
  respond(() => {
    const post = journal.find((p) => p.slug === slug);
    if (!post) throw notFound('Story');
    const more = journal.filter((p) => p !== post).map(journalSummary);
    return { ...post, more };
  });
