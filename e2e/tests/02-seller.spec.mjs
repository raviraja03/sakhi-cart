// The seller fulfils the order the customer just paid for: confirm, pack, hand over to the courier, mark delivered.
import { expect, test } from '@playwright/test';
import { ACCOUNTS, ENGLISH_SHOP, loadState, signInShop, sql, watchErrors } from './helpers.mjs';

test('the seller confirms, packs, dispatches and delivers the paid order; the customer sees the progress', async ({ page, browser }) => {
  const { orderId, orderNumber } = loadState();
  test.skip(!orderId, 'needs the order from 01-buyer.spec');
  const errors = watchErrors(page);

  await signInShop(page, ACCOUNTS.seller, { path: '/seller/sign-in' });
  await expect(page).not.toHaveURL(/sign-in/); // signed in and moved on, not just on a sign-in URL that mentions it
  await expect(page).toHaveURL(/\/seller/);
  await page.goto('/seller/orders');
  await page.getByRole('link', { name: orderNumber }).first().click();
  await expect(page.getByText(orderNumber).first()).toBeVisible();

  await page.getByRole('button', { name: 'Confirm order' }).click();
  await expect(page.getByRole('button', { name: 'Mark ready to ship' })).toBeVisible();
  await page.getByRole('button', { name: 'Mark ready to ship' }).click();
  await page.getByRole('button', { name: 'Hand over to courier' }).click();
  const dispatch = page.getByRole('dialog');
  await dispatch.getByLabel('Tracking number').fill('E2E123456789');
  await dispatch.getByRole('button', { name: 'Mark as dispatched' }).click();
  await expect(dispatch).toBeHidden();

  await page.getByRole('button', { name: 'Update delivery' }).click();
  const update = page.getByRole('dialog');
  await update.getByLabel('Where is the parcel now?').selectOption('DELIVERED');
  await update.getByRole('button', { name: 'Save' }).click();
  await expect(update).toBeHidden();
  await expect(page.getByText('Delivered').first()).toBeVisible();

  const [so] = await sql('SELECT so.status FROM seller_orders so WHERE so.order_id = $1', [orderId]);
  expect(so.status).toBe('DELIVERED');
  const [shipment] = await sql('SELECT status, tracking_number FROM shipments WHERE order_id = $1', [orderId]);
  expect(shipment).toMatchObject({ status: 'DELIVERED', tracking_number: 'E2E123456789' });
  errors.check();

  // The seller cannot see another seller's orders: the API answers 404 for an order that is not theirs.
  const [foreign] = await sql(`SELECT so.id FROM seller_orders so WHERE so.seller_id NOT IN (
                                 SELECT su.seller_id FROM seller_users su JOIN users u ON u.id = su.user_id WHERE u.email = $1) LIMIT 1`, [ACCOUNTS.seller]);
  if (foreign) {
    await page.goto(`/seller/orders/${foreign.id}`);
    await expect(page.getByText(/not found|could not find|does not exist/i).first()).toBeVisible();
  }

  // The customer's order page shows the delivery.
  const customer = await browser.newContext({ storageState: ENGLISH_SHOP });
  const customerPage = await customer.newPage();
  await signInShop(customerPage, ACCOUNTS.customer);
  await customerPage.goto(`/account/orders/${orderId}`);
  await expect(customerPage.getByText(/Delivered/).first()).toBeVisible();
  await customer.close();
});
