import { describe, expect, it } from 'vitest';
import { aboutContent, contactConfig, faqGroups, faqShortcutIds, journal, missionContent, policies, policyMeta, sellers } from './index.js';

const allText = (value) => JSON.stringify(value);

describe('policies (draft content rules)', () => {
  it('has the eight expected policies with unique slugs', () => {
    expect(policies.map((p) => p.slug).sort()).toEqual([
      'cancellation-policy', 'grievance-redressal', 'privacy-policy', 'refund-policy',
      'returns-and-exchange', 'seller-agreement', 'shipping-policy', 'terms',
    ]);
  });

  it('is labelled as a draft and says it is not legal advice', () => {
    expect(policyMeta.status).toMatch(/draft/i);
    expect(policyMeta.notice).toMatch(/not legal advice/i);
  });

  it.each(policies.map((p) => [p.slug, p]))('%s: has sections, lists its open decisions and states what the demo does', (_slug, p) => {
    expect(p.sections.length).toBeGreaterThanOrEqual(3);
    expect(p.decisions.length).toBeGreaterThan(0);
    expect(p.sections.some((s) => /demo/i.test(s.heading))).toBe(true);
    expect(new Set(p.sections.map((s) => s.id)).size).toBe(p.sections.length);
  });

  it('invents no delivery timelines, return windows, refund periods, percentages or amounts', () => {
    const text = allText(policies);
    expect(text).not.toMatch(/\b\d+\s*(?:-|to)?\s*\d*\s*(?:business\s+|working\s+|calendar\s+)?(?:days?|hours?|weeks?|months?)\b/i);
    expect(text).not.toMatch(/\d\s*%/);
    expect(text).not.toMatch(/₹\s*\d/);
    expect(text).not.toMatch(/\bwithin\s+\d/i);
    expect(text).not.toMatch(/\b(?:guarantee[ds]?|100% )/i);
  });
});

describe('FAQ', () => {
  const items = faqGroups.flatMap((g) => g.items);
  it('has unique ids and non-empty answers', () => {
    expect(new Set(items.map((i) => i.id)).size).toBe(items.length);
    for (const i of items) expect(i.a.join('').length, i.id).toBeGreaterThan(20);
  });
  it('every Contact page shortcut points at a real question', () => {
    for (const id of faqShortcutIds) expect(items.some((i) => i.id === id), id).toBe(true);
  });
  it('makes no promise about delivery times, charges or refund periods', () => {
    expect(allText(faqGroups)).not.toMatch(/\b\d+\s*(?:business\s+)?(?:days?|hours?)\b/i);
  });
});

describe('contact details', () => {
  it('are clearly demo values on reserved example domains', () => {
    expect(contactConfig.isDemo).toBe(true);
    expect(contactConfig.email).toMatch(/@sakhicart\.example$/);
    expect(contactConfig.corporateEmail).toMatch(/\.example$/);
    expect(contactConfig.phoneNote).toMatch(/demo/i);
  });
});

describe('editorial content', () => {
  it('About and Mission copy invent no statistics', () => {
    for (const text of [allText(aboutContent), allText(missionContent)]) {
      expect(text).not.toMatch(/\d[\d,]*\s*(?:\+|women|artisans|villages|families|lakh|crore|years)/i);
      expect(text).not.toMatch(/\d\s*%/);
    }
  });
  it('the Mission page says plainly that it is a demo', () => expect(missionContent.honestNote).toMatch(/demonstration/i));

  it('every journal story has a body of sections', () => {
    for (const post of journal) {
      expect(post.body.length, post.slug).toBeGreaterThanOrEqual(3);
      for (const s of post.body) { expect(s.h).toBeTruthy(); expect(s.p.length).toBeGreaterThan(40); }
    }
  });

  it('every sample seller has a story that says it is fictional and invents no numbers', () => {
    for (const s of sellers) {
      expect(s.story.length, s.slug).toBeGreaterThan(80);
      expect(s.story, s.slug).toMatch(/fictional|sample|demo/i);
      expect(s.story, s.slug).not.toMatch(/\d/);
    }
  });
});
