import { expect, test } from '@playwright/test';
import { ADMIN, API, watchErrors } from './helpers.mjs';

test('the API, the storefront and the admin panel are up', async ({ page, request }) => {
  const ready = await request.get(`${API}/health/ready`);
  expect(ready.status()).toBe(200);
  const errors = watchErrors(page);
  await page.goto('/');
  await expect(page).toHaveTitle(/Sakhi Cart/);
  await expect(page.getByRole('banner')).toBeVisible();
  await page.goto(`${ADMIN}/sign-in`);
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
  errors.check();
});
