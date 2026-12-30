import { test, expect } from '@playwright/test';
import { injectSession, setupMockApi } from './helpers/mock-api';

test.describe('Languages', () => {
  test('a message shows in my language, with the original one tap away', async ({ page }) => {
    await setupMockApi(page, 'caregiver');
    await page.route(/\/api\/messages/, (route) =>
      route.fulfill({
        json: {
          messages: [{
            id: 'm1', from_user_id: 'someone', from_role: 'care_receiver', from_name: 'Dada Ji',
            text: 'आज अच्छा लग रहा है', translation: 'I feel good today', created_at: new Date().toISOString(), is_read: true,
          }],
        },
      }),
    );
    await injectSession(page, 'caregiver');
    await page.goto('/caregiver/messages');
    await expect(page.getByText('I feel good today')).toBeVisible();
    await expect(page.getByText('आज अच्छा लग रहा है')).toBeHidden();
    await page.getByText('See original').click();
    await expect(page.getByText('आज अच्छा लग रहा है')).toBeVisible();
  });

  test('a caregiver can choose the language of messages', async ({ page }) => {
    await setupMockApi(page, 'caregiver');
    await injectSession(page, 'caregiver');
    await page.goto('/dashboard');
    await page.getByRole('button', { name: 'Settings' }).first().click();
    const sent = page.waitForRequest((r) => r.url().endsWith('/api/auth/me') && r.method() === 'PATCH');
    await page.getByLabel('Language for messages').selectOption('mr');
    expect((await sent).postDataJSON()).toEqual({ language: 'mr' });
    await expect(page.getByLabel('Language for messages')).toHaveValue('mr');
  });
});
