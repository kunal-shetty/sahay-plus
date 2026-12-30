import { test, expect } from '@playwright/test';
import { injectSession, setupMockApi } from './helpers/mock-api';

test.describe('Schedules', () => {
  test.beforeEach(async ({ page }) => {
    await setupMockApi(page, 'caregiver');
    await injectSession(page, 'caregiver');
    await page.goto('/dashboard');
    await page.waitForLoadState('networkidle');
  });

  test('a medicine can have several times, chosen days, dates and a supply', async ({ page }) => {
    await page.getByRole('button', { name: /Add medication/i }).first().click();
    await page.locator('#medName').fill('Telmisartan');
    await page.locator('#medDosage').fill('1 tablet');
    await page.getByRole('button', { name: 'Add a time' }).click();
    await page.getByLabel('Time 2', { exact: true }).fill('22:30');
    await page.getByRole('button', { name: 'Sunday' }).click();
    await page.locator('#medStart').fill('2026-12-01');
    await page.locator('#medEnd').fill('2026-11-01');
    const save = page.locator('footer button');
    await expect(page.getByText('The last day is before the first day')).toBeVisible();
    await expect(save).toBeDisabled();
    await page.locator('#medEnd').fill('');
    await page.locator('#medStock').fill('12');
    await expect(page.getByText(/Enough for \d+ days/)).toBeVisible();
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/form.png`, fullPage: true });

    const sent = page.waitForRequest((r) => r.url().endsWith('/api/medications') && r.method() === 'POST');
    await save.click();
    expect((await sent).postDataJSON()).toMatchObject({
      times: ['08:00', '22:30'],
      weekdays: [1, 2, 3, 4, 5, 6],
      start_date: '2026-12-01',
      end_date: null,
      stock: 12,
      per_dose: 1,
    });
  });

  test('marking one dose leaves the other one open', async ({ page }) => {
    const afternoon = page.getByRole('button', { name: 'Mark Metformin at 1:00 PM as taken' });
    const night = page.getByRole('button', { name: 'Mark Metformin at 9:30 PM as taken' });
    await expect(night).toBeVisible();
    const sent = page.waitForRequest(/\/api\/medications\/med-2\/take/);
    await afternoon.click();
    expect((await sent).postDataJSON()).toMatchObject({ time: '13:00' });
    await expect(afternoon).toBeHidden();
    await expect(night).toBeVisible();
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/dashboard.png`, fullPage: true });
  });
});
