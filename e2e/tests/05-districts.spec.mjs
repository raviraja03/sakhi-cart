// Phase 4: explore products by district, on the real builds with the throwaway e2e database. Counts on screen are
// checked against the database using the storefront's visibility rule, so a district never shows invented products.
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { ACCOUNTS, ADMIN, API, ENGLISH_SHOP, signInAdmin, sql, watchErrors } from './helpers.mjs';

test.use({ storageState: ENGLISH_SHOP });

const VISIBLE = `FROM products p JOIN sellers s ON s.id = p.seller_id AND s.status = 'ACTIVE'
  JOIN categories c ON c.id = p.category_id AND c.is_active LEFT JOIN categories pc ON pc.id = c.parent_id
  WHERE p.status IN ('ACTIVE','OUT_OF_STOCK') AND (pc.id IS NULL OR pc.is_active)`;

async function busiestDistrict() {
  const [row] = await sql(`SELECT d.id, d.slug, d.name, r.slug AS state, count(DISTINCT p.id)::int AS n ${VISIBLE.replace('WHERE', 'JOIN districts d ON d.id = s.district_id JOIN regions r ON r.id = d.region_id WHERE')}
    AND r.slug = 'rajasthan' GROUP BY d.id, d.slug, d.name, r.slug ORDER BY n DESC, d.slug LIMIT 1`);
  return row;
}

const SECTION_TITLE = 'Explore products by district';

test('the district section ships hidden, and an admin turns it on from Homepage sections', async ({ page }) => {
  const [row] = await sql(`SELECT is_visible, config FROM homepage_sections WHERE section_key = 'districts'`);
  expect(row).toMatchObject({ is_visible: false, config: { state: 'rajasthan' } });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 2, name: 'Regional treasures' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: SECTION_TITLE })).toHaveCount(0);

  await signInAdmin(page, ACCOUNTS.admin);
  await expect(page).toHaveURL(`${ADMIN}/`);
  await page.goto(`${ADMIN}/cms?tab=sections`);
  const item = page.getByRole('listitem').filter({ hasText: SECTION_TITLE });
  await expect(item.getByText('Hidden')).toBeVisible();
  await item.getByRole('button', { name: 'Show' }).click();
  await expect(item.getByRole('button', { name: 'Hide' })).toBeVisible();
  await expect.poll(async () => (await sql(`SELECT is_visible FROM homepage_sections WHERE section_key = 'districts'`))[0].is_visible).toBe(true);
});

test('the homepage lists Rajasthan districts with real counts and opens a district listing', async ({ page }) => {
  const district = await busiestDistrict();
  expect(district, 'the seeded catalogue has a Rajasthan seller linked to a district').toBeTruthy();
  const [{ is_visible: shown }] = await sql(`SELECT is_visible FROM homepage_sections WHERE section_key = 'districts'`);
  test.skip(!shown, 'needs the section turned on by the previous test');
  const errors = watchErrors(page);
  await page.goto('/');
  const section = page.locator('section', { has: page.getByRole('heading', { level: 2, name: SECTION_TITLE }) });
  const list = section.getByRole('list', { name: 'Districts of Rajasthan' });
  await expect(list).toBeVisible();
  const tile = list.getByRole('link').first();
  await expect(tile).toHaveAttribute('href', `/districts/rajasthan/${district.slug}`);
  await expect(tile).toContainText(`${district.n} product`);

  await section.getByRole('searchbox', { name: 'Search districts' }).fill('udai');
  await expect(list.getByRole('link')).toHaveCount(1);
  await section.getByRole('searchbox', { name: 'Search districts' }).fill('');

  await tile.click();
  await expect(page).toHaveURL(new RegExp(`/districts/rajasthan/${district.slug}$`));
  await expect(page.getByRole('heading', { level: 1, name: new RegExp(district.name) })).toBeVisible();
  await expect(page.getByText(`${district.n} product${district.n === 1 ? '' : 's'}`, { exact: true })).toBeVisible();
  await expect(page.getByRole('article').first()).toBeVisible();
  await expect(page.getByRole('article')).toHaveCount(Math.min(district.n, 12));
  errors.check();
});

test('a district with no products says so, and unknown districts are not found', async ({ page }) => {
  const [empty] = await sql(`SELECT d.slug, d.name FROM districts d JOIN regions r ON r.id = d.region_id AND r.slug = 'rajasthan'
    WHERE NOT EXISTS (SELECT 1 ${VISIBLE} AND s.district_id = d.id) ORDER BY d.sort_order LIMIT 1`);
  await page.goto(`/districts/rajasthan/${empty.slug}`);
  await expect(page.getByRole('heading', { name: `No products from ${empty.name} yet` })).toBeVisible();
  await expect(page.getByRole('article')).toHaveCount(0);

  await page.goto('/districts/rajasthan/atlantis');
  await expect(page.getByRole('heading', { name: /couldn.t find that district/i })).toBeVisible();
});

test('the API validates districts and lists only storefront products', async ({ request }) => {
  const district = await busiestDistrict();
  const list = await (await request.get(`${API}/api/v1/districts?state=rajasthan`)).json();
  expect(list.data).toHaveLength(41);
  expect(list.data.find((d) => d.slug === district.slug).productCount).toBe(district.n);
  const search = await (await request.get(`${API}/api/v1/catalogue/search?district=${district.id}&pageSize=48&facets=false`)).json();
  expect(search.data.total).toBe(district.n);
  expect((await request.get(`${API}/api/v1/catalogue/search?district=00000000-0000-4000-8000-000000000000`)).status()).toBe(404);
  expect((await request.get(`${API}/api/v1/catalogue/search?district=jaipur`)).status()).toBe(400);
  expect((await request.get(`${API}/api/v1/districts/rajasthan/atlantis`)).status()).toBe(404);
});

test('district pages have no serious or critical axe violations', async ({ page }) => {
  test.setTimeout(120_000);
  const district = await busiestDistrict();
  const problems = [];
  for (const [label, url] of [['districts', '/districts'], ['district', `/districts/rajasthan/${district.slug}`]]) {
    await page.goto(url);
    await page.waitForLoadState('networkidle');
    const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    problems.push(...result.violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => `${label}: ${v.id} x${v.nodes.length}: ${v.help}; e.g. ${v.nodes[0]?.target.join(' ')}`));
  }
  expect(problems).toEqual([]);
});
