import { expect, test } from '@playwright/test';
import { injectSession, setupMockApi } from './helpers/mock-api';

/** A scanned prescription: drafts only, and each medicine is saved by a person. */

const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const draft = { name: 'Dolo', dosage: '1 tablet, 650 mg', times: ['08:00', '20:00'], everyDay: true, perDose: 1, endDate: '2030-01-03', food: 'after_meal', written: 'Dolo · 650 mg · 1-0-1', check: [] };

test('every line is checked before it is saved', async ({ page }) => {
  await setupMockApi(page, 'caregiver');
  await injectSession(page, 'caregiver');
  const saved: any[] = [];
  page.on('request', (r) => { if (r.method() === 'POST' && /\/api\/medications$/.test(r.url())) saved.push(r.postDataJSON()); });
  await page.route(/\/api\/medications\/scan/, (route) =>
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify(route.request().method() === 'GET' ? { ready: true } : {
        medicines: [draft, { ...draft, name: 'Vitamin D3', times: [], everyDay: false, check: ['Not every day. Choose the days and the time.'] }],
      }),
    }));
  await page.goto('/dashboard');
  await page.getByRole('button', { name: 'Scan a prescription' }).click();
  await expect(page.getByText('up to 45 days')).toBeVisible();
  await page.locator('input[type=file]').setInputFiles({ name: 'rx.png', mimeType: 'image/png', buffer: PIXEL });
  await expect(page.getByText('2 to check.')).toBeVisible();
  expect(saved).toEqual([]);

  await page.getByRole('button', { name: 'Check Dolo' }).click();
  await expect(page.getByRole('note')).toContainText('Read from the photo: Dolo · 650 mg · 1-0-1');
  await expect(page.getByLabel('Medication name')).toHaveValue('Dolo');
  await expect(page.getByLabel('Time 2', { exact: true })).toHaveValue('20:00');
  await page.getByRole('button', { name: 'Go back' }).click(); // looking saves nothing
  expect(saved).toEqual([]);
  await page.getByRole('button', { name: 'Check Dolo' }).click();
  await page.getByRole('button', { name: 'Add medication' }).last().click();
  await expect(page.getByText('1 to check.')).toBeVisible();
  await expect.poll(() => saved.length).toBe(1);
  expect(saved[0]).toMatchObject({ name: 'Dolo', dosage: '1 tablet, 650 mg', times: ['08:00', '20:00'], end_date: '2030-01-03' });

  // What wasn't clear has to be filled in by hand
  await page.getByRole('button', { name: 'Check Vitamin D3' }).click();
  const add = page.getByRole('button', { name: 'Add medication' }).last();
  await expect(add).toBeDisabled();
  await page.getByLabel('Time 1', { exact: true }).fill('09:00');
  await expect(add).toBeDisabled();
  await page.getByRole('button', { name: 'Sunday' }).click();
  await add.click();
  await expect.poll(() => saved.length).toBe(2);
  expect(saved[1]).toMatchObject({ name: 'Vitamin D3', times: ['09:00'], weekdays: [7] });
  await expect(page.getByText('All done.')).toBeVisible();
});

test('the button is hidden where scanning is not set up', async ({ page }) => {
  await setupMockApi(page, 'caregiver');
  await injectSession(page, 'caregiver');
  await page.route(/\/api\/medications\/scan/, (route) => route.fulfill({ contentType: 'application/json', body: '{"ready":false}' }));
  await page.goto('/dashboard');
  await expect(page.getByText('Amlodipine').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Scan a prescription' })).toHaveCount(0);
});
