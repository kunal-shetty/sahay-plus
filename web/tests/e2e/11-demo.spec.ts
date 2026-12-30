import { expect, test } from '@playwright/test';

// The example needs no account, and nothing in it may leave the browser.

test('the example opens without an account and never talks to a server', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', (r) => {
    if (/\/api\/|supabase\.co|sarvam\.ai/.test(r.url())) asked.push(r.url());
  });
  // A real sign-in and a real pill photo in this browser must stay as they are
  await page.addInitScript(() => localStorage.setItem('sahay_med_meta_name_metformin', '{"color":"red"}'));

  await page.goto('/login');
  await page.getByRole('link', { name: 'See an example first' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole('note').filter({ hasText: 'These people are made up' })).toBeVisible();
  await expect(page.getByText('Metformin').first()).toBeVisible();

  await page.getByRole('button', { name: 'Messages' }).first().click();
  await expect(page.getByText('Yes, I slept well. Going for a walk now.')).toBeVisible();
  await page.getByPlaceholder(/message/i).fill('See you tonight');
  await page.keyboard.press('Enter');
  await expect(page.getByText('See you tonight')).toBeVisible();

  for (const [name, seen] of [['Care timeline', /Metformin/], ['Analytics', /Atorvastatin/], ['Doctor prep', /Shanta/], ['Roles & status', /Neha Joshi/], ['Emergency', /Rohan Kulkarni/], ['Care notes', /curd rice/]] as const) {
    await page.getByRole('button', { name, exact: true }).click();
    await expect(page.getByText(seen).first()).toBeVisible();
    await expect(page.getByRole('note').filter({ hasText: 'These people are made up' })).toBeVisible();
  }

  expect(await page.evaluate(() => localStorage.getItem('sahay_med_meta_name_metformin'))).toBe('{"color":"red"}');
  await page.getByRole('button', { name: 'Leave the example' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto('/dashboard');
  await expect(page).toHaveURL(/\/login$/);
  expect(asked).toEqual([]);
});
