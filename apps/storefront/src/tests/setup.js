import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { afterEach, beforeEach } from 'vitest';
import { useLangStore } from '../i18n/langStore.js';

// The full suite runs in one busy worker and routes are lazy-loaded, so the 1 s default is too tight and flaky.
configure({ asyncUtilTimeout: 10_000 });

// The site defaults to Hindi. The existing tests were written against the English text, so they run in English;
// the Hindi default and switching are covered by src/i18n/i18n.test.jsx, which sets the language itself.
beforeEach(() => {
  useLangStore.getState().setLang('en');
});

afterEach(() => {
  cleanup();
  // Tests share one worker (jsdom start-up is slow here), so the URL must not leak between tests.
  // A leaked "?demoError=1" would make the mock API fail everywhere.
  window.history.replaceState({}, '', '/');
});

// jsdom gaps used by the app.
window.scrollTo = () => {};
window.HTMLElement.prototype.scrollBy = function scrollBy() {};
window.HTMLElement.prototype.scrollIntoView = function scrollIntoView() {};

if (typeof HTMLDialogElement !== 'undefined' && !HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close() {
    if (!this.hasAttribute('open')) return;
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
}
