import { expect, test } from '@playwright/test';

test('discloses how trivia questions were written in Hebrew and English before play', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 710 });
  await page.route('**/*', (route) => {
    if (new URL(route.request().url()).hostname === '127.0.0.1') return route.continue();
    return route.abort();
  });
  await page.goto('/');
  await expect(page.getByTestId('start-game-cta')).toBeVisible();
  const disclosure = page.getByTestId('question-ai-disclosure');
  await expect(disclosure).toBeVisible();
  await expect(disclosure).toHaveText('השאלות נכתבו בעזרת בינה מלאכותית ועשויות לכלול טעויות.');

  await page.evaluate(() => localStorage.setItem('mb_lang', 'en'));
  await page.reload();
  await expect(disclosure).toBeVisible();
  await expect(disclosure).toHaveText('The questions were written with the help of AI and may contain errors.');
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});
