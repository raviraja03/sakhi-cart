import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { renderRoute, resetClientState } from '../tests/renderRoute.jsx';
import { formatDate, formatINR } from '../lib/format.js';
import { DEFAULT_LANG, LANG_STORAGE_KEY } from './config.js';
import { readSavedLang, useLangStore } from './langStore.js';
import { messages } from './messages/index.js';
import { hasMessage, translate } from './translate.js';
import { getT } from './useT.js';

/** Every leaf path of a message tree; a plural object ({ one, other }) counts as one leaf. */
function leaves(node, prefix = '') {
  return Object.entries(node).flatMap(([k, v]) => {
    const path = prefix ? `${prefix}.${k}` : k;
    if (typeof v === 'string') return [[path, v]];
    if (v && typeof v === 'object' && typeof v.other === 'string') return Object.entries(v).map(([c, s]) => [`${path}#${c}`, s]);
    return leaves(v, path);
  });
}
const placeholders = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
const tags = (s) => [...s.matchAll(/<\/?(\w+)\s*\/?>/g)].map((m) => m[0]).sort().join('');

describe('message catalogue', () => {
  const en = new Map(leaves(messages.en).map(([p, v]) => [p.replace(/#(one|few|many|two|zero)$/, '#plural'), v]));
  const hi = new Map(leaves(messages.hi).map(([p, v]) => [p.replace(/#(one|few|many|two|zero)$/, '#plural'), v]));

  it('has the same keys in Hindi and English', () => {
    expect([...hi.keys()].filter((k) => !en.has(k))).toEqual([]);
    expect([...en.keys()].filter((k) => !hi.has(k))).toEqual([]);
  });

  it('has no empty messages', () => {
    expect([...en, ...hi].filter(([, v]) => !v.trim()).map(([k]) => k)).toEqual([]);
  });

  it('uses only placeholders the English has, and the same <tags>', () => {
    // Hindi may leave a value out (it has no articles, so the English {article} is unused), but never invent one.
    const subset = (a, b) => a.split(',').filter(Boolean).every((p) => b.split(',').includes(p));
    const mismatched = [...en.keys()].filter((k) => hi.has(k) && (!subset(placeholders(hi.get(k)), placeholders(en.get(k))) || tags(en.get(k)) !== tags(hi.get(k))));
    expect(mismatched).toEqual([]);
  });

  it('really is Hindi: every Hindi message that differs from English contains Devanagari', () => {
    // Brand names, acronyms and prices may legitimately be identical; anything else must be written in Devanagari.
    const latinOnly = [...hi].filter(([k, v]) => v !== en.get(k) && !/[\u0900-\u097F]/.test(v)).map(([k]) => k);
    expect(latinOnly).toEqual([]);
  });
});

describe('translate', () => {
  it('fills placeholders and picks plural forms', () => {
    expect(translate('en', 'common.items', { count: 1 })).toBe('1 item');
    expect(translate('en', 'common.items', { count: 3 })).toBe('3 items');
    expect(translate('hi', 'common.items', { count: 3 })).toBe('3 वस्तुएँ');
    expect(translate('hi', 'common.pagination.page', { page: 4 })).toBe('पृष्ठ 4');
  });

  it('returns the key for an unknown message instead of throwing', () => {
    expect(translate('hi', 'nope.missing')).toBe('nope.missing');
    expect(hasMessage('nope.missing')).toBe(false);
    expect(hasMessage('Enter a valid mobile number')).toBe(false);
  });

  it('t.maybe translates keys and passes other text (API messages) through unchanged', () => {
    const t = getT('hi');
    expect(t.maybe('common.cancel')).toBe('रद्द करें');
    expect(t.maybe('That code has expired.')).toBe('That code has expired.');
  });

  it('t.taxonomy falls back to the name from the data for a slug it does not know', () => {
    const t = getT('hi');
    expect(t.taxonomy('category', 'home-decor', 'Home Decor')).toBe('घर की सजावट');
    expect(t.taxonomy('category', 'added-by-admin', 'Brand New')).toBe('Brand New');
    // Seller types (product page badge, Phase 7.2 D-05): known types translate, an unmapped one keeps its label.
    expect(t.taxonomy('groupType', 'shg', 'Self Help Group')).toBe('स्वयं सहायता समूह');
    expect(t.taxonomy('groupType', 'collective', 'Collective')).toBe('Collective');
    expect(t.taxonomy('groupType', undefined, 'Seller')).toBe('Seller');
  });

  it('t.rich keeps word order and wraps tagged parts', () => {
    const parts = getT('en').rich('common.countLabel', {}, { label: 'Cart', count: 2 });
    expect(parts.join('')).toBe('Cart, 2');
  });
});

describe('language preference', () => {
  afterEach(() => {
    resetClientState();
    useLangStore.getState().setLang('en');
  });

  it('defaults to Hindi when nothing is saved, and ignores unknown values', () => {
    expect(DEFAULT_LANG).toBe('hi');
    window.localStorage.removeItem(LANG_STORAGE_KEY);
    expect(readSavedLang()).toBe('hi');
    window.localStorage.setItem(LANG_STORAGE_KEY, 'fr');
    expect(readSavedLang()).toBe('hi');
    window.localStorage.setItem(LANG_STORAGE_KEY, 'en');
    expect(readSavedLang()).toBe('en');
  });

  it('saves the choice and sets <html lang>', () => {
    useLangStore.getState().setLang('hi');
    expect(window.localStorage.getItem(LANG_STORAGE_KEY)).toBe('hi');
    expect(document.documentElement.lang).toBe('hi');
    useLangStore.getState().setLang('en');
    expect(document.documentElement.lang).toBe('en');
  });

  it('formats dates in the visitor language', () => {
    useLangStore.getState().setLang('hi');
    expect(formatDate('2026-12-01')).toMatch(/दिसंबर/);
    expect(formatINR(129900)).toBe('₹1,299');
    useLangStore.getState().setLang('en');
    expect(formatDate('2026-12-01')).toBe('1 December 2026');
  });

  it('shows the site in Hindi and switches to English from the header dropdown, keeping it across navigation', async () => {
    useLangStore.getState().setLang('hi');
    const router = renderRoute('/');
    const banner = await screen.findByRole('banner');
    // Hindi chrome
    expect(within(banner).getByRole('link', { name: 'सखी कार्ट, मुखपृष्ठ' })).toBeInTheDocument();
    expect(within(banner).getByRole('button', { name: 'मेन्यू खोलें' })).toBeInTheDocument();

    await userEvent.click(within(banner).getByRole('button', { name: 'हि, भाषा: हिन्दी' }));
    await userEvent.click(within(banner).getByRole('button', { name: 'English' }));

    expect(within(banner).getByRole('button', { name: 'Open menu' })).toBeInTheDocument();
    expect(window.localStorage.getItem(LANG_STORAGE_KEY)).toBe('en');
    expect(document.documentElement.lang).toBe('en');

    await router.navigate('/shop');
    await waitFor(() => expect(router.state.location.pathname).toBe('/shop'));
    expect(within(screen.getByRole('banner')).getByRole('button', { name: 'EN, Language: English' })).toBeInTheDocument();
  });

  it('names the language button starting with its visible abbreviation, in both languages (WCAG 2.5.3)', async () => {
    useLangStore.getState().setLang('hi');
    renderRoute('/');
    const button = () => within(screen.getByRole('banner')).getByRole('button', { name: /भाषा|Language/ });
    await screen.findByRole('banner');
    for (const [lang, visible] of [['hi', 'हि'], ['en', 'EN']]) {
      act(() => useLangStore.getState().setLang(lang));
      expect(button()).toHaveTextContent(visible);
      expect(button().getAttribute('aria-label').startsWith(visible)).toBe(true);
    }
  });
});
