import { test, expect } from '@playwright/test';
import { DAILY_QUESTION_COUNT, QUESTIONS_PER_ROUND } from '../../shared/types';

test('Daily play keeps the same choice on retry and returns to missed questions', async ({ page, baseURL }) => {
  if (!baseURL || !['127.0.0.1', 'localhost'].includes(new URL(baseURL).hostname)) {
    throw new Error('This test needs a local game database.');
  }
  const byId = (id: string) => page.getByTestId(id);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.route('https://**/*', route => route.abort());
  await page.goto('/');
  await expect(byId('round-tile-2')).toBeDisabled();  await byId('round-tile-1').click();
  await page.fill('#nickname-input', 'בדיקה_' + Date.now().toString().slice(-7));
  await page.getByRole('button', { name: 'שמור והתחל לשחק' }).click();
  await expect(byId('recovery-code')).toBeVisible();
  await page.getByRole('button', { name: 'התחל לשחק', exact: true }).click();
  const first = 1;
  const last = QUESTIONS_PER_ROUND;
  const at = (order: number) => expect(byId('play-question-counter')).toContainText(order + '/' + DAILY_QUESTION_COUNT);
  await at(first);
  await page.locator('.round-strip-seg').last().click();
  await at(last);
  const posted: number[] = [];
  await page.route('**/api/game/answer', async route => {
    posted.push(route.request().postDataJSON().selectedIndex);
    if (posted.length === 1) return route.abort('failed');
    await route.continue();
  });
  await byId('answer-option-0').click();
  await expect(byId('retry-answer')).toBeVisible();
  await expect(byId('answer-option-1')).toBeDisabled();
  await page.reload();
  await expect(byId('round-tile-2')).toBeDisabled();  await byId('round-tile-1').click();
  await page.locator('.round-strip-seg').last().click();
  await expect(byId('retry-answer')).toBeVisible();
  await byId('retry-answer').click();
  await expect(byId('answer-feedback')).toBeVisible();
  expect(posted).toEqual([0, 0]);
  await byId('next-question-btn').click();
  await at(first);
  await page.clock.install();
  await page.clock.fastForward(61000);
  await expect(byId('answer-feedback')).toContainText('נגמר הזמן');
  await byId('next-question-btn').click();
  await at(first + 1);
  await page.getByRole('button', { name: 'ללוח', exact: true }).click();
  await expect(byId('start-game-cta')).toContainText(/המשך משאלה 2(?: |$)/);
  await expect(byId('home-answered')).toHaveText('2/' + DAILY_QUESTION_COUNT);
  const before = await byId('home-score').innerText();
  await byId('review-mistakes').click();
  await expect(byId('review-chosen')).toContainText('הזמן נגמר');
  await expect(byId('review-correct')).toBeVisible();
  await expect(byId('mistake-sheet')).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.keyboard.press('Escape');
  await expect(byId('mistake-sheet')).toHaveCount(0);
  await expect(byId('home-score')).toHaveText(before);
  expect(posted.length).toBe(3);
  await expect(byId('round-tile-2')).toBeDisabled();  await byId('round-tile-1').click();
  await at(first + 1);
});

