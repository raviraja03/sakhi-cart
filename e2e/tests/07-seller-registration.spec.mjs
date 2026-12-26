// Client feedback, Phase 6: simplified seller registration on the real builds with the throwaway e2e database.
// A new seller signs up with only the seller name, mobile number, state and district, verifies the mobile number with
// the code the API stored (read from the throwaway database, see latestCode), lands on the application page as a DRAFT
// without a type, linked to the chosen Rajasthan district; submission and approval stay blocked until the application
// is complete. An older unverified e-mail-only account is never refreshed or merged, and no e-mail is attached to the
// new account. The form is checked in Hindi (the default) and English.
import { expect, test } from '@playwright/test';
import { ACCOUNTS, ADMIN, API, ENGLISH_SHOP, PASSWORD, latestCode, signInAdmin, sql, watchErrors } from './helpers.mjs';

test.use({ storageState: ENGLISH_SHOP });
test.describe.configure({ mode: 'serial', timeout: 120_000 });

let counter = 0;
/** A fresh 10-digit Indian mobile number for this run. */
const newMobile = () => `9${String(Date.now()).slice(-7)}${String(counter += 1).padStart(2, '0')}`;

async function signUp(page, { name, mobile, district = 'Jodhpur', email = '' }) {
  await page.goto('/seller/sign-up');
  await page.getByLabel(/^Seller name/).fill(name);
  await page.getByLabel(/^Mobile number/).fill(mobile);
  const district$ = page.getByLabel(/^District/);
  await expect(district$).toBeDisabled(); // the district list follows the state
  await page.getByLabel(/^State/).selectOption({ label: 'Rajasthan' });
  await district$.selectOption({ label: district });
  if (email) await page.getByLabel(/^E-mail/).fill(email);
  await page.getByRole('button', { name: 'Send verification code' }).click();
  await expect(page.getByLabel(/6-digit code/)).toBeVisible();
}

async function enterCode(page, mobile) {
  let code = null;
  await expect.poll(async () => (code = await latestCode(`+91${mobile}`)), { message: 'a code was stored for the mobile number' }).not.toBeNull();
  await page.getByLabel(/6-digit code/).fill(code);
  await page.getByRole('button', { name: 'Verify and continue' }).click();
  await expect(page).toHaveURL(/\/seller\/application$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Your seller application' })).toBeVisible();
}

const sellerOf = async (mobile) => (await sql(
  `SELECT u.id AS user_id, u.email, u.status AS user_status, u.phone_verified_at, s.id, s.verification_status, s.status, s.seller_type,
          s.state, s.district, s.district_source, s.contact_email, d.slug AS district_slug, r.slug AS district_region
     FROM users u JOIN seller_users su ON su.user_id = u.id AND su.role = 'OWNER' JOIN sellers s ON s.id = su.seller_id
     LEFT JOIN districts d ON d.id = s.district_id LEFT JOIN regions r ON r.id = d.region_id
    WHERE u.phone = $1`, [`+91${mobile}`]))[0];

test('the seller sign-up form is in Hindi by default and in English', async ({ browser, page }) => {
  const hindi = await browser.newContext({ storageState: { cookies: [], origins: [] } }); // no saved language: Hindi
  const hi = await hindi.newPage();
  await hi.goto('/seller/sign-up');
  await expect(hi.locator('html')).toHaveAttribute('lang', 'hi');
  await expect(hi.getByRole('heading', { level: 1, name: 'विक्रेता आवेदन शुरू करें' })).toBeVisible();
  for (const label of [/^विक्रेता का नाम/, /^मोबाइल नंबर/, /^राज्य/, /^ज़िला/]) await expect(hi.getByLabel(label)).toBeVisible();
  await expect(hi.getByText('आपके बारे में और (वैकल्पिक)')).toBeVisible();
  await hi.getByLabel(/^राज्य/).selectOption({ label: 'राजस्थान' });
  await expect(hi.getByLabel(/^ज़िला/).locator('option', { hasText: 'जोधपुर' })).toHaveCount(1);
  await hindi.close();

  await page.goto('/seller/sign-up');
  await expect(page.getByRole('heading', { level: 1, name: 'Start a seller application' })).toBeVisible();
  for (const label of [/^Seller name/, /^Mobile number/, /^State/, /^District/]) await expect(page.getByLabel(label)).toBeVisible();
  await expect(page.getByText('More about you (optional)')).toBeVisible();
  await expect(page.getByLabel(/^E-mail \(optional\)/)).toBeVisible();
});

test('a seller signs up with only the four fields, verifies the mobile number and finishes later; approval stays blocked', async ({ page, browser }) => {
  const errors = watchErrors(page);
  const mobile = newMobile();
  await signUp(page, { name: 'Kamla Devi', mobile });
  await expect(page.getByRole('note')).toHaveCount(0); // no e-mail given, so no e-mail note
  await enterCode(page, mobile);

  const row = await sellerOf(mobile);
  expect(row).toMatchObject({
    user_status: 'ACTIVE', email: null, verification_status: 'DRAFT', status: 'PENDING', seller_type: null,
    state: 'Rajasthan', district: 'Jodhpur', district_slug: 'jodhpur', district_region: 'rajasthan', district_source: 'SELLER', contact_email: null,
  });
  expect(row.phone_verified_at).not.toBeNull();

  // The application cannot be submitted yet: the checklist says what is missing.
  await expect(page.getByText(/Complete every required item in the checklist to submit/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Submit application' })).toBeDisabled();
  await expect(page.getByLabel(/^District/)).toHaveValue(await sql(
    "SELECT d.id FROM districts d JOIN regions r ON r.id = d.region_id WHERE r.slug = 'rajasthan' AND d.slug = 'jodhpur'",
  ).then(([d]) => d.id));
  errors.check();

  // An administrator sees the registration details and what is missing, and has no approval action for a draft.
  const adminContext = await browser.newContext();
  const admin = await adminContext.newPage();
  await signInAdmin(admin, ACCOUNTS.admin);
  await expect(admin).toHaveURL(`${ADMIN}/`);
  await admin.goto(`${ADMIN}/sellers/${row.id}`);
  const section = admin.locator('section', { has: admin.getByRole('heading', { name: 'Registration and profile completion' }) });
  await expect(section).toContainText('Kamla Devi');
  await expect(section).toContainText('Jodhpur');
  await expect(section).toContainText('(from the district list)');
  await expect(admin.getByRole('list', { name: 'Still missing' })).toContainText('needed to submit and approve');
  await expect(admin.getByRole('button', { name: 'Approve seller' })).toHaveCount(0);
  await adminContext.close();
  expect((await sql('SELECT verification_status, status FROM sellers WHERE id = $1', [row.id]))[0]).toEqual({ verification_status: 'DRAFT', status: 'PENDING' });
});

test("an older unverified e-mail account is left alone, and nobody's e-mail is attached to a new account", async ({ page, request }) => {
  // Setup in the throwaway database: an account from before Phase 6, e-mail only, never verified, no mobile number.
  const legacyEmail = `legacy-${Date.now()}@example.test`;
  const [legacy] = await sql(
    `WITH u AS (INSERT INTO users (full_name, email, phone, status) VALUES ('Old Applicant', $1, NULL, 'PENDING') RETURNING id),
          r AS (INSERT INTO user_roles (user_id, role_id) SELECT u.id, roles.id FROM u, roles WHERE roles.code = 'SELLER_OWNER' RETURNING user_id),
          s AS (INSERT INTO sellers (display_name, slug, seller_type, contact_email, verification_status, status)
                VALUES ('Old Weavers', $2, 'SHG', $1, 'DRAFT', 'PENDING') RETURNING id),
          l AS (INSERT INTO seller_users (seller_id, user_id, role) SELECT s.id, u.id, 'OWNER' FROM s, u RETURNING seller_id)
     SELECT u.id AS user_id, s.id AS seller_id FROM u, s, r, l`,
    [legacyEmail, `old-weavers-${Date.now()}`],
  );
  const legacyBefore = (await sql('SELECT * FROM users WHERE id = $1', [legacy.user_id]))[0];

  const mobile = newMobile();
  await signUp(page, { name: 'Sunita Devi', mobile, district: 'Udaipur', email: legacyEmail });
  await expect(page.getByRole('note')).toContainText(`We saved ${legacyEmail} as the contact e-mail for your application. It is not used to sign in`);
  await enterCode(page, mobile);

  const row = await sellerOf(mobile);
  expect(row).toMatchObject({ user_status: 'ACTIVE', email: null, contact_email: legacyEmail, verification_status: 'DRAFT', district: 'Udaipur', district_source: 'SELLER' });
  expect(row.user_id).not.toBe(legacy.user_id);
  expect((await sql('SELECT * FROM users WHERE id = $1', [legacy.user_id]))[0]).toEqual(legacyBefore); // untouched: still PENDING, no phone
  expect((await sql('SELECT count(*)::int AS n FROM users WHERE email = $1', [legacyEmail]))[0].n).toBe(1);
  expect((await sql('SELECT display_name, verification_status FROM sellers WHERE id = $1', [legacy.seller_id]))[0]).toEqual({ display_name: 'Old Weavers', verification_status: 'DRAFT' });

  // A verified seller's e-mail stays theirs: signing up with it attaches nothing, and it still signs in its owner.
  const owner = (await sql('SELECT id, email, phone, status FROM users WHERE email = $1', [ACCOUNTS.seller]))[0];
  const other = newMobile();
  const register = (body) => request.post(`${API}/api/v1/auth/seller/register`, { data: body });
  const { regionId, districtId } = (await sql(
    "SELECT r.id AS \"regionId\", d.id AS \"districtId\" FROM districts d JOIN regions r ON r.id = d.region_id WHERE r.slug = 'rajasthan' AND d.slug = 'jaipur'",
  ))[0];
  const fresh = await register({ fullName: 'Asha', phone: other, regionId, districtId, email: ACCOUNTS.seller });
  expect(fresh.status()).toBe(202);
  expect((await sql('SELECT id, email, phone, status FROM users WHERE email = $1', [ACCOUNTS.seller]))[0]).toEqual(owner);
  expect((await sql('SELECT email FROM users WHERE phone = $1', [`+91${other}`]))[0].email).toBeNull();
  const login = await request.post(`${API}/api/v1/auth/seller/login`, { data: { identifier: ACCOUNTS.seller, password: PASSWORD } });
  expect(login.status()).toBe(200);
  expect((await login.json()).data.user.id).toBe(owner.id);

  // Enumeration-resistant: an already-registered mobile number gets the same answer as a new one, and nothing changes.
  // (Its code was sent seconds ago; age it past the existing resend cooldown, as the API tests do.)
  await sql("UPDATE otp_codes SET created_at = now() - interval '2 minutes' WHERE destination = $1", [`+91${mobile}`]);
  const existing = await register({ fullName: 'Someone', phone: mobile, regionId, districtId });
  expect(existing.status()).toBe(202);
  const shape = async (res) => { const { data } = await res.json(); return { channel: data.channel, destination: data.destination.replace(/\d/g, '#') }; };
  expect(await shape(existing)).toEqual(await shape(fresh));
  expect((await sellerOf(mobile)).district).toBe('Udaipur');
});
