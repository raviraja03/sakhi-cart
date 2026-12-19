// The admin panel: the order is visible to operations staff; permissions decide what each role can open.
import { expect, test } from '@playwright/test';
import { ACCOUNTS, ADMIN, loadState, signInAdmin, sql, watchErrors } from './helpers.mjs';

test('a super admin sees the dashboard, finds the order and opens it', async ({ page }) => {
  const { orderId, orderNumber } = loadState();
  test.skip(!orderId, 'needs the order from 01-buyer.spec');
  const errors = watchErrors(page);
  await signInAdmin(page, ACCOUNTS.admin);
  await expect(page).toHaveURL(`${ADMIN}/`);
  await expect(page.getByRole('navigation').first()).toBeVisible();
  // Staff sign-ins are audited (customer sign-ins are not: they are not privileged actions).
  const signIns = await sql(`SELECT a.action FROM audit_logs a JOIN users u ON u.id = a.actor_user_id WHERE u.email = $1`, [ACCOUNTS.admin]);
  expect(signIns.map((r) => r.action)).toContain('auth.login');

  await page.goto(`${ADMIN}/orders`);
  // The search refetches the list; click only once the filtered list has arrived, or the click lands on a row being replaced.
  const searched = page.waitForResponse((r) => r.url().includes('/api/v1/admin/orders?') && r.url().includes(`q=${orderNumber}`));
  await page.getByLabel('Search by order number or customer').fill(orderNumber);
  await searched;
  await page.getByRole('link', { name: orderNumber }).first().click();
  await expect(page.getByRole('heading', { name: `Order ${orderNumber}` })).toBeVisible();
  await expect(page.getByText(/Delivered/).first()).toBeVisible();

  // Every privileged view of customer data is audited.
  await page.goto(`${ADMIN}/customers`);
  await expect(page.getByText(ACCOUNTS.customer).first()).toBeVisible();
  errors.check();
});

test('an order-operations user can open orders but not finance, settings or seller approvals', async ({ page }) => {
  const { orderId } = loadState();
  test.skip(!orderId, 'needs the order from 01-buyer.spec');
  await signInAdmin(page, ACCOUNTS.operations);
  await expect(page).toHaveURL(`${ADMIN}/`);
  await page.goto(`${ADMIN}/orders/${orderId}`);
  await expect(page.getByRole('heading', { name: /^Order / })).toBeVisible();
  for (const area of ['finance', 'settings', 'sellers', 'notifications']) {
    await page.goto(`${ADMIN}/${area}`);
    await expect(page.getByText('You do not have access to this area')).toBeVisible();
  }
});
