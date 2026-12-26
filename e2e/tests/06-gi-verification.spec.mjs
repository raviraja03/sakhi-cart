// Phase 5: GI tag authenticity verification on the real builds with the throwaway e2e database. A seller fills in and
// submits a GI application with a document; no badge shows while it waits; a catalogue reviewer approves it in the admin
// panel; only then does the storefront show the Verified GI badge and details. A role without products.verify_claims
// sees neither the menu item nor the page.
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { ACCOUNTS, ADMIN, API, ENGLISH_SHOP, signInAdmin, signInShop, sql, watchErrors } from './helpers.mjs';

test.use({ storageState: ENGLISH_SHOP });
test.describe.configure({ mode: 'serial', timeout: 120_000 });

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const GI_NAME = 'Sanganeri Hand Block Printing';
// A small, plain PDF (no scripts or embedded files), as the upload check requires.
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');

async function serious(page, label) {
  await page.waitForLoadState('networkidle');
  const result = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  return result.violations.filter((v) => ['serious', 'critical'].includes(v.impact))
    .map((v) => `${label}: ${v.id} (${v.impact}) x${v.nodes.length}: ${v.help}; e.g. ${v.nodes[0]?.target.join(' ')}`);
}

/** An on-sale product of the seeded seller account with no GI claim yet. */
async function target() {
  const [row] = await sql(`SELECT p.id, p.slug, p.title FROM products p
      JOIN seller_users su ON su.seller_id = p.seller_id AND su.role = 'OWNER' JOIN users u ON u.id = su.user_id AND u.email = $1
     WHERE p.status = 'ACTIVE' AND NOT EXISTS (SELECT 1 FROM product_provenance pp WHERE pp.product_id = p.id AND pp.provenance_type = 'GI')
     ORDER BY p.title LIMIT 1`, [ACCOUNTS.seller]);
  return row;
}
const giRow = (productId) => sql(`SELECT id, verification_status, gi_name, origin_place, submitted_at FROM product_provenance WHERE product_id = $1 AND provenance_type = 'GI'`, [productId]);

let product;

// Seeded GI claims approved before Phase 5 keep their badge (related products may show one), so the checks look at this product.
const publicGi = async (request) => (await (await request.get(`${API}/api/v1/products/${product.slug}`)).json()).data.verifiedProvenance.filter((v) => v.type === 'GI');

test('a seller submits a GI application; submitting shows no badge', async ({ page, request }) => {
  product = await target();
  expect(product, 'the seeded seller has an on-sale product without a GI claim').toBeTruthy();
  const errors = watchErrors(page);
  await signInShop(page, ACCOUNTS.seller, { path: '/seller/sign-in' });
  await page.goto('/seller/gi-verification');
  await expect(page.getByRole('heading', { level: 1, name: 'GI tag verification' })).toBeVisible();
  const problems = await serious(page, 'seller GI list');

  await page.getByRole('link', { name: `Start GI verification: ${product.title}` }).click();
  await expect(page).toHaveURL(new RegExp(`product=${product.id}`));
  await page.getByLabel('GI product name').fill(GI_NAME);
  await page.getByLabel('Place of origin').fill('Sanganer, Jaipur');
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(page.getByText('GI details saved.')).toBeVisible();
  await expect.poll(async () => (await giRow(product.id))[0]?.verification_status).toBe('UNVERIFIED');

  await page.getByLabel('Choose a file').setInputFiles({ name: 'gi-certificate.pdf', mimeType: 'application/pdf', buffer: PDF });
  await page.getByRole('button', { name: 'Upload' }).click();
  await expect(page.getByRole('button', { name: 'Download: gi-certificate.pdf' })).toBeVisible();
  problems.push(...await serious(page, 'seller GI application'));

  await page.getByRole('button', { name: 'Submit for verification' }).click();
  await expect(page.getByText('Submitted. We will update you after review.')).toBeVisible();
  await expect.poll(async () => (await giRow(product.id))[0]?.verification_status).toBe('PENDING');
  await expect(page.getByLabel('GI product name')).toHaveCount(0); // locked while with the reviewers
  errors.check();
  expect(problems).toEqual([]);

  await page.goto(`/products/${product.slug}`);
  await expect(page.getByRole('heading', { level: 1, name: product.title })).toBeVisible();
  await expect(page.getByTestId('gi-verified')).toHaveCount(0);
  expect(await publicGi(request)).toEqual([]);
  expect((await (await request.get(`${API}/api/v1/products?identity=gi&pageSize=100`)).json()).data.map((p) => p.slug)).not.toContain(product.slug);
});

test('a role without products.verify_claims cannot open GI verification', async ({ page }) => {
  await signInAdmin(page, ACCOUNTS.operations);
  await expect(page).toHaveURL(`${ADMIN}/`);
  await expect(page.getByRole('link', { name: 'GI verification' })).toHaveCount(0);
  await page.goto(`${ADMIN}/gi-verifications`);
  await expect(page.getByText('You do not have access to this area')).toBeVisible();
});

test('a reviewer approves it in the admin panel, and only then the storefront shows the badge', async ({ page, request }) => {
  test.skip(!product, 'needs the submission from the first test');
  const [{ id: claimId }] = await giRow(product.id);
  const errors = watchErrors(page);
  await signInAdmin(page, ACCOUNTS.admin);
  await expect(page).toHaveURL(`${ADMIN}/`);
  await page.getByRole('link', { name: 'GI verification' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'GI verification' })).toBeVisible();
  await page.getByRole('searchbox', { name: /Search by product, seller or GI name/ }).fill('Sanganeri');
  const row = page.getByRole('row').filter({ hasText: GI_NAME });
  await expect(row).toHaveCount(1);
  const problems = await serious(page, 'admin GI queue');

  await row.getByRole('link', { name: product.title }).click();
  await expect(page).toHaveURL(`${ADMIN}/gi-verifications/${claimId}`);
  await expect(page.getByRole('heading', { level: 1, name: GI_NAME })).toBeVisible();
  await expect(page.getByRole('button', { name: 'gi-certificate.pdf' })).toBeVisible();
  const checklist = page.getByRole('region', { name: 'Checklist' }).getByRole('listitem');
  await expect(checklist).toHaveCount(4);
  for (const item of await checklist.all()) await expect(item).toContainText('done');
  problems.push(...await serious(page, 'admin GI application'));

  await page.getByRole('button', { name: 'Start review' }).click();
  await expect.poll(async () => (await giRow(product.id))[0].verification_status).toBe('UNDER_REVIEW');
  await page.getByRole('button', { name: 'Approve' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Approve' }).click();
  await expect(page.getByText('Badge shown on the storefront')).toBeVisible();
  await expect.poll(async () => (await giRow(product.id))[0].verification_status).toBe('VERIFIED');
  const audits = await sql(`SELECT action FROM audit_logs WHERE entity_id = $1 ORDER BY created_at`, [claimId]);
  expect(audits.map((a) => a.action)).toEqual(expect.arrayContaining(['product.claim_submit', 'product.claim_start_review', 'product.claim_verify']));
  errors.check();
  expect(problems).toEqual([]);

  await page.goto(`/products/${product.slug}`);
  const gi = page.getByTestId('gi-verified');
  await expect(gi).toBeVisible();
  await expect(gi).toContainText(GI_NAME);
  await expect(gi).toContainText('Sanganer, Jaipur');
  await expect(gi).toContainText('not a certificate issued by the government');
  expect(await publicGi(request)).toEqual([expect.objectContaining({ gi: expect.objectContaining({ name: GI_NAME, originPlace: 'Sanganer, Jaipur' }) })]);
  expect(JSON.stringify(await publicGi(request))).not.toMatch(/gi-certificate|proprietor|authorised/i);
  expect(await serious(page, 'product page with verified GI')).toEqual([]);
});
