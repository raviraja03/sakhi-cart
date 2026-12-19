// Automated accessibility check (TRD 13: WCAG 2.2 AA for core journeys) with axe-core on the key pages, as rendered by
// the real builds with live data. axe finds roughly a third to a half of WCAG problems (contrast, names, roles, labels,
// structure); keyboard, screen-reader and real-device checks remain manual (OPERATIONS_CHECKLIST P6).
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { ACCOUNTS, ADMIN, signInAdmin, signInShop, sql } from './helpers.mjs';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

// Each test checks a dozen pages, one full axe run each.
test.describe.configure({ timeout: 240_000 });

async function audit(page, label) {
  // Let lazy content and fonts settle, so the check sees the finished page.
  await page.waitForLoadState('networkidle');
  const result = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  const serious = result.violations.filter((v) => ['serious', 'critical'].includes(v.impact));
  const summary = serious.map((v) => `${label}: ${v.id} (${v.impact}) x${v.nodes.length}: ${v.help}; e.g. ${v.nodes[0]?.target.join(' ')}`);
  test.info().annotations.push({ type: 'axe', description: `${label}: ${result.violations.length} violations (${serious.length} serious/critical), ${result.passes.length} rules passed` });
  return summary;
}

test('storefront pages have no serious or critical axe violations', async ({ page }) => {
  const [product] = await sql("SELECT slug FROM products WHERE status = 'ACTIVE' ORDER BY title LIMIT 1");
  const [category] = await sql('SELECT slug FROM categories WHERE parent_id IS NULL ORDER BY sort_order, name LIMIT 1');
  const problems = [];
  for (const [label, url] of [
    ['home', '/'], ['shop', '/shop'], ['category', `/category/${category.slug}`], ['product', `/products/${product.slug}`],
    ['search', '/search?q=cotton'], ['cart (empty)', '/cart'], ['sign in', '/sign-in'], ['sign up', '/sign-up'],
    ['become a seller', '/become-a-seller'], ['corporate enquiry', '/corporate-enquiry'], ['FAQ', '/faq'],
  ]) {
    await page.goto(url);
    problems.push(...await audit(page, label));
  }
  await signInShop(page, ACCOUNTS.customer);
  await page.waitForURL(/\/account/);
  for (const [label, url] of [['account', '/account'], ['profile', '/account/profile'], ['checkout', '/checkout']]) {
    await page.goto(url);
    problems.push(...await audit(page, label));
  }
  expect(problems).toEqual([]);
});

test('seller dashboard and admin panel have no serious or critical axe violations', async ({ page, browser }) => {
  const problems = [];
  await signInShop(page, ACCOUNTS.seller, { path: '/seller/sign-in' });
  await page.waitForURL(/\/seller/);
  for (const [label, url] of [['seller home', '/seller'], ['seller orders', '/seller/orders'], ['seller products', '/seller/products']]) {
    await page.goto(url);
    problems.push(...await audit(page, label));
  }
  const context = await browser.newContext();
  const adminPage = await context.newPage();
  await adminPage.goto(`${ADMIN}/sign-in`);
  problems.push(...await audit(adminPage, 'admin sign in'));
  await signInAdmin(adminPage, ACCOUNTS.admin);
  await adminPage.waitForURL(`${ADMIN}/`);
  for (const [label, url] of [['admin dashboard', '/'], ['admin orders', '/orders'], ['admin products', '/products'], ['admin sellers', '/sellers']]) {
    await adminPage.goto(`${ADMIN}${url}`);
    problems.push(...await audit(adminPage, label));
  }
  await context.close();
  expect(problems).toEqual([]);
});
