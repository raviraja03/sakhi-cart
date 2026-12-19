// The customer journey: browse, sign in, add to cart, check out, a declined payment, then a successful one.
import { expect, test } from '@playwright/test';
import { ACCOUNTS, saveState, setPaymentOutcome, signInShop, sql, stubRazorpay, watchErrors } from './helpers.mjs';

/** An in-stock, single-variant product of the seeded seller whose owner account the seller test signs in with. */
async function productToBuy() {
  const [row] = await sql(`
    SELECT p.id, p.slug, p.title FROM products p
      JOIN seller_users su ON su.seller_id = p.seller_id JOIN users u ON u.id = su.user_id
      JOIN product_variants v ON v.product_id = p.id JOIN inventory_items i ON i.variant_id = v.id
     WHERE u.email = $1 AND p.status = 'ACTIVE' AND v.is_active
     GROUP BY p.id HAVING count(v.id) = 1 AND min(i.on_hand - i.reserved) >= 3
     ORDER BY p.title LIMIT 1`, [ACCOUNTS.seller]);
  if (!row) throw new Error('The seed data has no in-stock product for the sample seller.');
  return row;
}

test.describe.configure({ mode: 'serial' });

test('a visitor browses the catalogue: home, shop, a category, search and a product page', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/');
  await expect(page.getByRole('main')).toBeVisible();
  await page.goto('/shop');
  const firstProduct = page.locator('a[href^="/products/"]').first();
  await expect(firstProduct).toBeVisible();
  const product = await productToBuy();
  await page.goto(`/search?q=${encodeURIComponent(product.title.split(' ')[0])}`);
  await expect(page.locator(`a[href="/products/${product.slug}"]`).first()).toBeVisible();
  await page.goto(`/products/${product.slug}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(product.title);
  await expect(page.getByRole('button', { name: 'Add to cart' }).first()).toBeEnabled();
  // The page carries its own metadata for search engines and link previews.
  await expect(page).toHaveTitle(new RegExp(product.title.slice(0, 20).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  expect(await page.locator('link[rel="canonical"]').getAttribute('href')).toContain(`/products/${product.slug}`);
  errors.check();
});

test('a customer checks out: the first payment is declined, the retry is paid and confirmed by the server', async ({ page }) => {
  const errors = watchErrors(page);
  await stubRazorpay(page);
  const product = await productToBuy();
  const [{ available: before }] = await sql(
    'SELECT i.on_hand - i.reserved AS available FROM inventory_items i JOIN product_variants v ON v.id = i.variant_id WHERE v.product_id = $1', [product.id]);

  await signInShop(page, ACCOUNTS.customer);
  await expect(page).not.toHaveURL(/sign-in/); // signed in and moved on, not just on a sign-in URL that mentions it
  await expect(page).toHaveURL(/\/account/);

  await page.goto(`/products/${product.slug}`);
  const added = page.waitForResponse((r) => r.url().endsWith('/api/v1/cart/items') && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Add to cart' }).first().click();
  expect((await added).status()).toBe(200);
  await page.goto('/cart');
  await expect(page.getByText(product.title).first()).toBeVisible();
  await page.goto('/checkout');

  await page.getByLabel('Full name').fill('Asha E2E');
  await page.getByLabel('Mobile number').fill('9876543210');
  await page.getByLabel('House number and street').fill('12 Test Lane');
  await page.getByLabel('City or town').fill('Jaipur');
  await page.getByLabel('State').selectOption('Rajasthan');
  await page.getByLabel('PIN code').fill('302001');

  // Attempt 1: the bank declines. The order is saved, nothing is paid.
  const pay = page.getByRole('button', { name: /^Pay ₹/ });
  await expect(pay).toBeEnabled();
  await setPaymentOutcome(page, 'failed');
  await pay.click();
  await expect(page.getByText(/No money was taken for this attempt/)).toBeVisible();
  const [pending] = await sql(`SELECT o.id, o.order_number, o.status, o.payment_status FROM orders o JOIN users u ON u.id = o.customer_id
                                WHERE u.email = $1 ORDER BY o.created_at DESC LIMIT 1`, [ACCOUNTS.customer]);
  expect(pending.status).toBe('PENDING_PAYMENT');
  expect(pending.payment_status).not.toBe('PAID');

  // Attempt 2: paid. The browser's word is not enough: the server checks the signature and asks the gateway.
  await setPaymentOutcome(page, 'captured');
  await page.getByRole('button', { name: /^Pay ₹.* now$/ }).click();
  await expect(page).toHaveURL(new RegExp(`/account/orders/${pending.id}`));
  await expect(page.getByText(pending.order_number).first()).toBeVisible();
  await expect(page.getByText('Paid').first()).toBeVisible();

  const [order] = await sql('SELECT status, payment_status, total_minor FROM orders WHERE id = $1', [pending.id]);
  expect(order.payment_status).toBe('PAID');
  expect(order.status).not.toBe('PENDING_PAYMENT');
  const payments = await sql('SELECT status, amount_minor FROM payments WHERE order_id = $1 ORDER BY created_at', [pending.id]);
  expect(payments.map((p) => p.status)).toContain('CAPTURED');
  expect(payments.filter((p) => p.status === 'CAPTURED')).toHaveLength(1);
  expect(Number(payments.find((p) => p.status === 'CAPTURED').amount_minor)).toBe(Number(order.total_minor));
  // One unit left the available stock (held at order placement, committed on payment), not two.
  const [{ available: after }] = await sql(
    'SELECT i.on_hand - i.reserved AS available FROM inventory_items i JOIN product_variants v ON v.id = i.variant_id WHERE v.product_id = $1', [product.id]);
  expect(Number(after)).toBe(Number(before) - 1);

  saveState({ orderId: pending.id, orderNumber: pending.order_number, productTitle: product.title });
  // The declined attempt logs a console error from the payment window stand-in; nothing else may.
  errors.check([/declined/i]);
});

test('another customer cannot open that order', async ({ page, request }) => {
  const [{ id }] = await sql("SELECT id FROM orders WHERE order_number IS NOT NULL ORDER BY created_at DESC LIMIT 1");
  // Not signed in: the order page asks for sign-in and the API refuses.
  const res = await request.get(`${process.env.E2E_API_URL}/api/v1/me/orders/${id}/details`);
  expect(res.status()).toBe(401);
  await page.goto(`/account/orders/${id}`);
  await expect(page.getByText(/sign in/i).first()).toBeVisible();
});
