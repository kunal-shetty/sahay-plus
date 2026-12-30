import { expect, test } from '@playwright/test';
import { fakeSession, injectSession, mockCaregiverUser, mockMe, setupMockApi } from './helpers/mock-api';

/** Consent, a forgotten password, your data, deleting the account, and the download page. */

const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });

test('nothing opens until the person agrees, in their own language', async ({ page }) => {
  await setupMockApi(page, 'caregiver');
  await injectSession(page, 'caregiver');
  const me = mockMe('caregiver');
  let agreed: any = null;
  const health: string[] = [];
  page.on('request', (r) => /\/api\/(medications|timeline|messages)/.test(r.url()) && !agreed && health.push(r.url()));
  await page.route(/\/api\/auth\/me/, async (route) => {
    if (route.request().method() === 'PATCH') agreed = route.request().postDataJSON();
    await route.fulfill(json({ ...me, user: { ...me.user, consent_version: agreed ? 1 : null } }));
  });
  await page.goto('/dashboard');
  await expect(page.getByRole('heading', { name: 'Your information' })).toBeVisible();
  await page.getByRole('button', { name: 'मराठी' }).click();
  await expect(page.getByRole('heading', { name: 'तुमची माहिती' })).toBeVisible();
  expect(health).toEqual([]);
  await page.getByRole('button', { name: 'मी सहमत आहे' }).click();
  await expect(page.getByText('Amlodipine').first()).toBeVisible();
  expect(agreed).toEqual({ consent: 1, language: 'mr' });
});

test('a forgotten password can be asked for', async ({ page }) => {
  let asked: any;
  await page.route(/\/api\/auth\/password/, async (route) => {
    asked = route.request().postDataJSON();
    await route.fulfill(json({ ok: true }));
  });
  await page.goto('/login');
  await page.getByRole('button', { name: 'Forgot your password?' }).click();
  await expect(page.getByLabel('Password')).toHaveCount(0);
  await page.getByLabel('Email').fill('anita@sahay.app');
  await page.getByRole('button', { name: 'Send the link' }).click();
  await expect(page.getByRole('status')).toContainText('a link is on its way');
  expect(asked).toEqual({ email: 'anita@sahay.app' });
});

test('the link in the email leads to a new password', async ({ page }) => {
  await setupMockApi(page, 'caregiver');
  const s = fakeSession(mockCaregiverUser);
  let saved: any;
  await page.route(/\/auth\/v1\/user/, async (route) => {
    if (route.request().method() === 'PUT') saved = route.request().postDataJSON();
    await route.fulfill(json(s.user));
  });
  await page.goto(`/reset-password#access_token=${s.access_token}&refresh_token=x&expires_in=3600&expires_at=${s.expires_at}&token_type=bearer&type=recovery`);
  await page.getByLabel('New password').fill('a-new-password');
  await page.getByRole('button', { name: 'Save password' }).click();
  await expect(page.getByRole('heading', { name: 'Your password is changed' })).toBeVisible();
  expect(saved.password).toBe('a-new-password');
});

test('an old link says so', async ({ page }) => {
  await page.goto('/reset-password#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired');
  await expect(page.getByRole('heading', { name: "This link doesn't work any more" })).toBeVisible();
  await page.getByRole('link', { name: 'Send a new link' }).click();
  await expect(page.getByRole('button', { name: 'Send the link' })).toBeVisible();
});

test('your data can be downloaded, and the account deleted with the password', async ({ page }) => {
  await setupMockApi(page, 'caregiver');
  await injectSession(page, 'caregiver');
  await page.route(/\/api\/auth\/export/, (route) => route.fulfill(json({ account: { name: 'Anita Patel' } })));
  await page.route(/\/api\/auth\/me/, async (route) => {
    if (route.request().method() !== 'DELETE') return route.fallback();
    const right = route.request().postDataJSON().password === 'right';
    await route.fulfill(right ? json({ ok: true }) : json({ error: "That password isn't right." }, 403));
  });
  await page.goto('/dashboard');
  await page.getByRole('button', { name: 'Settings' }).first().click();
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download' }).click()]);
  expect(file.suggestedFilename()).toBe('sahay-data.json');

  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByLabel('Your password').fill('wrong');
  await page.getByRole('button', { name: 'Delete my account' }).click();
  await expect(page.getByText("That password isn't right.")).toBeVisible();
  await page.getByLabel('Your password').fill('right');
  await page.getByRole('button', { name: 'Delete my account' }).click();
  await expect(page).toHaveURL(/\/login/);
});

test('the download page works without an account', async ({ page }) => {
  await page.goto('/get-app');
  await expect(page.getByText("The download isn't ready yet")).toBeVisible();
  await page.route('**/app.json', (route) => route.fulfill(json({ code: 3, version: '3.0', url: 'https://example.com/sahay-plus.apk', sha256: 'abc123' })));
  await page.reload();
  await expect(page.getByRole('link', { name: 'Download for Android' })).toHaveAttribute('href', 'https://example.com/sahay-plus.apk');
  await expect(page.getByText('Version 3.0')).toBeVisible();
});

test('a number for backup calls can be saved and taken back', async ({ page }) => {
  await setupMockApi(page, 'caregiver');
  await injectSession(page, 'caregiver');
  const me = mockMe('caregiver');
  let phone: string | null = null;
  await page.route(/\/api\/auth\/me/, async (route) => {
    if (route.request().method() === 'PATCH') {
      const { phone: typed, phone_again } = route.request().postDataJSON();
      if (typed) expect(phone_again.replace(/\D/g, '').slice(-10)).toBe(typed.slice(-10));
      phone = typed || null;
    }
    await route.fulfill(json({ ...me, user: { ...me.user, phone }, calls: true }));
  });
  await page.goto('/dashboard');
  await page.getByRole('button', { name: 'Settings' }).first().click();
  const field = page.getByLabel('Phone calls for SOS');
  const again = page.getByLabel('The same number again');
  await field.fill('123');
  await again.fill('123');
  await again.press('Enter');
  await expect(page.getByText('Please enter an Indian mobile number')).toBeVisible();
  await field.fill('+918888888888');
  await again.fill('8888888889');
  await again.press('Enter');
  await expect(page.getByText('The two numbers are not the same')).toBeVisible();
  await again.fill('88888 88888');
  await again.press('Enter');
  // Nothing is saved before they have seen the whole number once more
  await expect(page.getByText('+91 88888 88888')).toBeVisible();
  expect(phone).toBeNull();
  await page.getByRole('button', { name: 'Go back' }).last().click();
  expect(phone).toBeNull();
  await again.press('Enter');
  await page.getByRole('button', { name: 'Yes, it is mine' }).click();
  await page.getByRole('button', { name: 'Stop calls' }).click();
  await expect(page.getByRole('button', { name: 'Stop calls' })).toHaveCount(0);
  await expect(field).toHaveValue('');
});
