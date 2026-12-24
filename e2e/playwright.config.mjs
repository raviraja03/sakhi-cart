// Playwright settings for the end-to-end tests. Start them with `npm run test:e2e` (e2e/run.mjs prepares the servers);
// running `playwright test` on its own fails because nothing is listening.
import { defineConfig } from '@playwright/test';

// The storefront opens in Hindi by default. These tests read the English wording, so the shop starts in English (the choice the
// language menu saves). Hindi itself is covered by the storefront's unit tests.
const shopOrigin = process.env.E2E_SHOP_URL ? new URL(process.env.E2E_SHOP_URL).origin : null;
const englishShop = shopOrigin ? { cookies: [], origins: [{ origin: shopOrigin, localStorage: [{ name: 'sakhi-cart-lang', value: 'en' }] }] } : undefined;

export default defineConfig({
  testDir: './tests',
  // The files build on each other (the buyer's order is then fulfilled by the seller and seen by the admin), so they
  // run one at a time, in file-name order.
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['html', { open: 'never', outputFolder: '../e2e-report' }]],
  outputDir: '../e2e-results',
  use: {
    // The installed browser; Playwright downloads nothing. E2E_BROWSER=chrome to use Google Chrome.
    channel: process.env.E2E_BROWSER === 'chrome' ? 'chrome' : 'msedge',
    headless: !process.env.E2E_HEADED,
    baseURL: process.env.E2E_SHOP_URL,
    locale: 'en-IN',
    storageState: englishShop,
    timezoneId: 'Asia/Kolkata',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
  },
});
