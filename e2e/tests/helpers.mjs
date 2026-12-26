import { expect } from '@playwright/test';
import { createHmac } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

export const SHOP = process.env.E2E_SHOP_URL;
/** Browser storage that opens the storefront in English (it defaults to Hindi); for contexts made with browser.newContext(). */
export const ENGLISH_SHOP = SHOP ? { cookies: [], origins: [{ origin: new URL(SHOP).origin, localStorage: [{ name: 'sakhi-cart-lang', value: 'en' }] }] } : undefined;
export const ADMIN = process.env.E2E_ADMIN_URL;
export const API = process.env.E2E_API_URL;
export const GATEWAY = process.env.E2E_GATEWAY_URL;
export const PASSWORD = process.env.E2E_PASSWORD;
export const ACCOUNTS = {
  customer: 'e2e.customer@example.test',
  seller: 'seller@sakhicart.example',
  admin: 'admin@sakhicart.example',
  operations: 'e2e.operations@example.test',
};

/** Read-only checks against the e2e database (to confirm what the screens claim). */
export async function sql(text, params = []) {
  const client = new pg.Client({ connectionString: process.env.E2E_DATABASE_URL });
  await client.connect();
  try {
    return (await client.query(text, params)).rows;
  } finally {
    await client.end();
  }
}

/**
 * The newest unused one-time code the throwaway API stored for a destination (normalised: +91XXXXXXXXXX or a lower-case
 * e-mail). The API keeps only an HMAC of each code, keyed with this run's OTP_HMAC_SECRET (shared by run.mjs as
 * E2E_OTP_SECRET); the six digits are found by trying all 10^6 codes against it, as the API would verify them. This reads
 * the test database only: there is no test-only route or bypass in the API.
 */
export async function latestCode(destination, purpose = 'REGISTER') {
  const secret = process.env.E2E_OTP_SECRET;
  if (!secret) throw new Error('E2E_OTP_SECRET is not set (start the tests with node e2e/run.mjs)');
  const [row] = await sql(
    'SELECT code_hmac FROM otp_codes WHERE destination = $1 AND purpose = $2 AND consumed_at IS NULL AND expires_at > now() ORDER BY created_at DESC LIMIT 1',
    [destination, purpose],
  );
  if (!row) return null;
  for (let n = 0; n < 1_000_000; n += 1) {
    const code = String(n).padStart(6, '0');
    if (createHmac('sha256', secret).update(`${purpose}|${destination}|${code}`).digest('hex') === row.code_hmac) return code;
  }
  throw new Error('no six-digit code matches the stored HMAC');
}

// State handed from one spec file to the next (the buyer's order is fulfilled by the seller, then seen by the admin).
const STATE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'e2e-results', 'state.json');
export const saveState = (patch) => {
  mkdirSync(path.dirname(STATE), { recursive: true });
  writeFileSync(STATE, JSON.stringify({ ...loadState(), ...patch }, null, 2));
};
export const loadState = () => { try { return JSON.parse(readFileSync(STATE, 'utf8')); } catch { return {}; } };

/**
 * Replaces Razorpay's checkout.js with a stand-in that plays the Razorpay window against the local fake gateway: it
 * "pays" (or fails) the gateway order and hands the page the ids and signature, as the real window does. What it
 * does next is set with setPaymentOutcome(page, 'captured' | 'failed' | 'dismissed').
 */
export async function stubRazorpay(page) {
  const script = `
    window.__e2eOutcome = window.__e2eOutcome || 'captured';
    window.Razorpay = function (options) { this.options = options; this.handlers = {}; };
    window.Razorpay.prototype.on = function (event, fn) { this.handlers[event] = fn; };
    window.Razorpay.prototype.open = async function () {
      const outcome = window.__e2eOutcome;
      if (outcome === 'dismissed') { this.options.modal.ondismiss(); return; }
      const res = await fetch(${JSON.stringify(GATEWAY)} + '/__e2e/pay', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId: this.options.order_id, outcome }),
      });
      const data = await res.json();
      if (outcome === 'failed') {
        if (this.handlers['payment.failed']) this.handlers['payment.failed']({ error: data.error });
        this.options.modal.ondismiss();
        return;
      }
      this.options.handler(data);
    };`;
  await page.route('https://checkout.razorpay.com/**', (route) => route.fulfill({ contentType: 'application/javascript', body: script }));
}
export const setPaymentOutcome = (page, outcome) => page.evaluate((o) => { window.__e2eOutcome = o; }, outcome);

/**
 * Collects JavaScript errors and failed requests; call .check() at the end of a test. The browser also logs every
 * non-2xx response as a console error ("Failed to load resource"); those are judged by their response instead, so the
 * one expected refusal (an anonymous visitor's session check: POST /auth/refresh answers 401) does not count.
 */
export function watchErrors(page) {
  const problems = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error' && !msg.text().startsWith('Failed to load resource')) problems.push(`console: ${msg.text()}`);
  });
  page.on('pageerror', (err) => problems.push(`page error: ${err.message}`));
  page.on('response', (res) => {
    const url = res.url();
    if (!url.startsWith(SHOP) && !url.startsWith(ADMIN)) return;
    const expected = res.status() === 401 && /\/api\/v1\/auth\/refresh$/.test(new URL(url).pathname);
    if (res.status() >= 400 && !expected) problems.push(`HTTP ${res.status()} ${res.request().method()} ${new URL(url).pathname}`);
  });
  return { problems, check: (allow = []) => expect(problems.filter((p) => !allow.some((a) => a.test(p)))).toEqual([]) };
}

export async function signInShop(page, email, { path: signInPath = '/sign-in' } = {}) {
  await page.goto(signInPath);
  await page.getByLabel('Email or mobile number').first().fill(email);
  await page.locator('input[type="password"]').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  // Signed in once the app has left the sign-in page; navigating earlier would abandon the sign-in.
  await expect(page).not.toHaveURL(/sign-in/);
}

export async function signInAdmin(page, email) {
  await page.goto(`${ADMIN}/sign-in`);
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
}
