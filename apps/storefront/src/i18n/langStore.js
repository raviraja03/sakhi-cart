import { create } from 'zustand';
import { safeStorage } from '../lib/safeStorage.js';
import { DEFAULT_LANG, LANG_STORAGE_KEY, isSupportedLang, languageInfo } from './config.js';

export function readSavedLang() {
  const saved = safeStorage.getItem(LANG_STORAGE_KEY);
  return isSupportedLang(saved) ? saved : DEFAULT_LANG;
}

/** Keeps <html lang> in step, so screen readers pronounce correctly and the Hindi typography rules apply. */
function applyToDocument(lang) {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = lang;
}

/**
 * The visitor's language. Saved in this browser so it survives navigation and refresh. Every component that
 * translates subscribes through useT(), so switching re-renders them without remounting the router or losing form input.
 */
export const useLangStore = create((set) => ({
  lang: readSavedLang(),
  setLang(next) {
    if (!isSupportedLang(next)) return;
    safeStorage.setItem(LANG_STORAGE_KEY, next);
    applyToDocument(next);
    set({ lang: next });
  },
}));

applyToDocument(useLangStore.getState().lang);

/** For non-React code (formatters, schemas run outside render). */
export const getLang = () => useLangStore.getState().lang;
export const getLocale = () => languageInfo(getLang()).locale;
