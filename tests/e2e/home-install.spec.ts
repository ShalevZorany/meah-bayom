import { expect, test } from '@playwright/test';

test('each website download opens its own home screen guide', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1'
    ? route.continue() : route.abort());
  await page.goto('/');
  for (const platform of ['android', 'ios']) {
    const button = page.getByTestId('home-install-' + platform);
    await expect(button).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight)).toBe(true);
    await button.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByTestId('install-tab-' + platform)).toHaveAttribute('aria-selected', 'true');
    await expect(dialog.locator('ol li')).toHaveCount(3);
    await dialog.locator('[data-modal-close]').click();
    await expect(dialog).toBeHidden();
  }
  await page.goto('/?android=1');
  await expect(page.locator('.android-update')).toBeVisible();
  await expect(page.locator('.home-install-guide')).toHaveCount(0);
});
