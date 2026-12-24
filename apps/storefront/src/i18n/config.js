// Languages the storefront speaks. Hindi is the default (client requirement); English is the alternative.
// `locale` drives Intl number, currency and date formatting; `ogLocale` the Open Graph tag.
export const LANGUAGES = [
  { code: 'hi', label: 'हिन्दी', short: 'हि', locale: 'hi-IN', ogLocale: 'hi_IN' },
  { code: 'en', label: 'English', short: 'EN', locale: 'en-IN', ogLocale: 'en_IN' },
];

export const DEFAULT_LANG = 'hi';

// Plain string ('hi' or 'en') in localStorage, so tests and tooling can set it without knowing a store format.
export const LANG_STORAGE_KEY = 'sakhi-cart-lang';

export const isSupportedLang = (code) => LANGUAGES.some((l) => l.code === code);

export const languageInfo = (code) => LANGUAGES.find((l) => l.code === code) ?? LANGUAGES[0];
