import { useMemo } from 'react';
import { languageInfo } from './config.js';
import { useLangStore } from './langStore.js';
import { hasMessage, parseKeyed, translate, translateRich } from './translate.js';

function makeT(lang) {
  const t = (key, vars) => translate(lang, key, vars);
  /** Translates a value that may be a message key (validation schemas emit keys) or already-final text (API messages). */
  t.maybe = (value, vars) => {
    const keyed = parseKeyed(value);
    if (keyed) return translate(lang, keyed.key, { ...keyed.vars, ...vars });
    return hasMessage(value) ? translate(lang, value, vars) : value;
  };
  /** The message for key if there is one, otherwise fallback (for API-defined names such as a new category). */
  t.or = (key, fallback, vars) => (hasMessage(key) ? translate(lang, key, vars) : fallback);
  /** Name of a seeded category, subcategory, region or craft by slug, falling back to the name the data carries. */
  t.taxonomy = (kind, slug, fallback) => (slug && hasMessage(`taxonomy.${kind}.${slug}`) ? translate(lang, `taxonomy.${kind}.${slug}`) : fallback);
  t.rich = (key, components, vars) => translateRich(lang, key, vars, components);
  t.lang = lang;
  t.locale = languageInfo(lang).locale;
  return t;
}

const cache = new Map();
/** A stable t() for a language, usable outside React (for example in tests). */
export function getT(lang) {
  if (!cache.has(lang)) cache.set(lang, makeT(lang));
  return cache.get(lang);
}

/**
 * The translation function for the current language. Re-renders the caller when the visitor switches language.
 *   const t = useT();  t('cart.title');  t('cart.items', { count: 3 });  t.rich('auth.terms', { link: (s) => <Link …>{s}</Link> })
 */
export function useT() {
  const lang = useLangStore((s) => s.lang);
  return useMemo(() => getT(lang), [lang]);
}

export function useLanguage() {
  const lang = useLangStore((s) => s.lang);
  const setLang = useLangStore((s) => s.setLang);
  return { lang, setLang, info: languageInfo(lang) };
}
