import { expect, test } from '@playwright/test';

test('opens a page in the installed Chrome', async ({ page }) => {
  await page.goto('data:text/html,<title>QUI7 harness</title><p>ready</p>');
  await expect(page).toHaveTitle('QUI7 harness');
});
