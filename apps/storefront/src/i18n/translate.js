import { Fragment, createElement } from 'react';
import { languageInfo } from './config.js';
import { messages } from './messages/index.js';

const pluralRules = new Map();
function pluralCategory(lang, count) {
  if (!pluralRules.has(lang)) pluralRules.set(lang, new Intl.PluralRules(languageInfo(lang).locale));
  return pluralRules.get(lang).select(count);
}

function lookup(lang, key) {
  let node = messages[lang];
  for (const part of key.split('.')) {
    if (node == null || typeof node !== 'object') return undefined;
    node = node[part];
  }
  return node;
}

const isPlural = (value) => value != null && typeof value === 'object' && typeof value.other === 'string';

/** True when `key` names a message (in English, which is the complete set). */
export function hasMessage(key) {
  if (typeof key !== 'string' || !key.includes('.')) return false;
  const value = lookup('en', key);
  return typeof value === 'string' || isPlural(value);
}

/** Reads a keyed() string back into { key, vars }, or null when the value is not one (see keyed.js). */
export function parseKeyed(value) {
  if (typeof value !== 'string') return null;
  const at = value.indexOf('::{');
  if (at < 0) return null;
  const key = value.slice(0, at);
  if (!hasMessage(key)) return null;
  try {
    return { key, vars: JSON.parse(value.slice(at + 2)) };
  } catch {
    return null;
  }
}

const warned = new Set();

/**
 * The message for `key` in `lang`, with {placeholders} filled from `vars`.
 *  - Plural messages are objects ({ one, other }) chosen by `vars.count` with the language's plural rules.
 *  - A message missing in Hindi falls back to English; a key missing everywhere is returned as is (and warned about
 *    in development) so a gap shows up as text instead of a crash.
 */
export function translate(lang, key, vars) {
  let value = lookup(lang, key);
  if (value === undefined && lang !== 'en') value = lookup('en', key);
  if (isPlural(value)) value = value[pluralCategory(lang, Number(vars?.count ?? 0))] ?? value.other;
  if (typeof value !== 'string') {
    if (import.meta.env?.DEV && !warned.has(key)) {
      warned.add(key);
      console.warn(`[i18n] missing message: ${key}`);
    }
    return key;
  }
  if (!vars) return value;
  return value.replace(/\{(\w+)\}/g, (match, name) => (vars[name] == null ? match : String(vars[name])));
}

/**
 * Like translate, but `<tag>text</tag>` and `<tag/>` in the message are replaced by components[tag](text).
 * Lets a sentence keep its own word order in each language while a part of it is a link or bold.
 */
export function translateRich(lang, key, vars, components = {}) {
  // Tags are found in the message itself, before values are filled in, so a value (a product title, say) that happens
  // to contain "<b>" stays plain text.
  const text = translate(lang, key);
  const fill = (s) => (vars ? s.replace(/\{(\w+)\}/g, (m, name) => (vars[name] == null ? m : String(vars[name]))) : s);
  const parts = [];
  const pattern = /<(\w+)\s*\/>|<(\w+)>(.*?)<\/\2>/g;
  let last = 0;
  let match;
  let index = 0;
  while ((match = pattern.exec(text))) {
    if (match.index > last) parts.push(fill(text.slice(last, match.index)));
    const tag = match[1] ?? match[2];
    const render = components[tag];
    const inner = fill(match[3] ?? '');
    const node = render ? render(inner) : inner;
    parts.push(createElement(Fragment, { key: `rich-${index++}` }, node));
    last = pattern.lastIndex;
  }
  if (last < text.length) parts.push(fill(text.slice(last)));
  return parts;
}
