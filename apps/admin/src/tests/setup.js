import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { afterEach } from 'vitest';

// The full suite runs in one busy worker and routes are lazy-loaded, so the 1 s default is too tight and flaky.
configure({ asyncUtilTimeout: 10_000 });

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
