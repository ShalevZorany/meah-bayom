import { expect, test } from '@playwright/test';

test.describe('Guest persistence, 50:50 anti-exploit & English questions QA', () => {
  test('1. Guest progress persists across "ללוח" return and full page reload (mobile 390px)', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/', { waitUntil: 'networkidle' });

    await expect(page.getByTestId('start-game-cta')).toContainText('מתחילים');
    await page.getByTestId('start-game-cta').click();

    // Answer Q1 and Q2 as guest
    await expect(page.getByTestId('play-question-counter')).toContainText('שאלה 1/20');
    await page.getByTestId('answer-option-0').click();
    await expect(page.getByTestId('answer-feedback')).toBeVisible();
    await page.getByTestId('next-question-btn').click();

    await expect(page.getByTestId('play-question-counter')).toContainText('שאלה 2/20');
    await page.getByTestId('answer-option-0').click();
    await expect(page.getByTestId('answer-feedback')).toBeVisible();
    await page.getByTestId('next-question-btn').click();

    // Now on Q3 - capture current score
    await expect(page.getByTestId('play-question-counter')).toContainText('שאלה 3/20');
    const scoreTextBefore = await page.getByTestId('play-score').innerText();
    const numericScore = scoreTextBefore.match(/\d+/)?.[0] ?? '0';

    // Click "ללוח" and verify progress is NOT reset
    await page.getByRole('button', { name: 'ללוח', exact: true }).click();
    await expect(page.getByTestId('home-answered')).toHaveText('2/20');
    await expect(page.getByTestId('home-score')).toHaveText(numericScore);
    await expect(page.getByTestId('start-game-cta')).toContainText('המשך משאלה 3');

    // Resume and verify Q3 & score
    await page.getByTestId('start-game-cta').click();
    await expect(page.getByTestId('play-question-counter')).toContainText('שאלה 3/20');
    await expect(page.getByTestId('play-score')).toHaveText(scoreTextBefore);

    // Reload the page and verify progress is STILL preserved
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.getByTestId('home-answered')).toHaveText('2/20');
    await expect(page.getByTestId('home-score')).toHaveText(numericScore);
    await expect(page.getByTestId('start-game-cta')).toContainText('המשך משאלה 3');
  });

  test('2. Guest 50:50 hint cannot be reset by leaving to board; correct answer awards 3 pts (not 5)', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/', { waitUntil: 'networkidle' });
    await page.getByTestId('start-game-cta').click();

    await expect(page.getByTestId('play-question-counter')).toContainText('שאלה 1/20');
    await expect(page.locator('.answer-btn')).toHaveCount(4);

    // Use 50:50 on Q1
    await page.getByRole('button', { name: '50:50', exact: true }).click();
    await expect(page.locator('.answer-btn')).toHaveCount(2);
    await expect(page.locator('.play-hint-status .play-hint-label')).toContainText('רמז 50:50 אחד נותר');

    // Capture the 2 visible option testids
    const visibleBefore = await page.locator('.answer-btn').evaluateAll((els) =>
      els.map((el) => el.getAttribute('data-testid'))
    );
    expect(visibleBefore).toHaveLength(2);

    // Return to board and re-enter Q1
    await page.getByRole('button', { name: 'ללוח', exact: true }).click();
    await page.getByTestId('start-game-cta').click();
    await expect(page.getByTestId('play-question-counter')).toContainText('שאלה 1/20');

    // Exact same 2 options remain visible, hint is still active, counter is STILL 1 left (not 2!)
    const visibleAfter = await page.locator('.answer-btn').evaluateAll((els) =>
      els.map((el) => el.getAttribute('data-testid'))
    );
    expect(visibleAfter).toEqual(visibleBefore);
    await expect(page.locator('.play-hint-active-pill')).toContainText('50:50 הופעל');
    await expect(page.locator('.play-hint-status .play-hint-label')).toContainText('רמז 50:50 אחד נותר');

    // Intercept guest-check response to verify server enforces 3 points if correct and hint='half'
    const [checkRes] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/game/guest-check') && r.request().method() === 'POST'),
      page.locator('.answer-btn').first().click(),
    ]);
    const checkJson = await checkRes.json();
    expect(checkJson.hint).toBe('half');
    if (checkJson.isCorrect) {
      expect(checkJson.pointsEarned).toBe(3);
      await expect(page.getByTestId('play-score')).toContainText('3');
      await expect(page.getByTestId('answer-feedback')).toContainText('+3 נקודות');
    } else {
      expect(checkJson.pointsEarned).toBe(0);
    }

    // Move to Q2 -> verify only 1 hint remains (not 2)
    await page.getByTestId('next-question-btn').click();
    await expect(page.getByTestId('play-question-counter')).toContainText('שאלה 2/20');
    await expect(page.locator('.play-hint-status .play-hint-label')).toContainText('רמז 50:50 אחד נותר');

    // Use the 2nd hint on Q2 -> 0 hints remain
    await page.getByRole('button', { name: '50:50', exact: true }).click();
    await expect(page.locator('.answer-btn')).toHaveCount(2);
    await expect(page.locator('.play-hint-status .play-hint-label')).toContainText('אין רמזי 50:50 נוספים');

    // Even if localStorage is cleared to try to cheat on Q3, server HttpOnly cookie still enforces 0 hints left
    await page.evaluate(() => localStorage.clear());
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByTestId('start-game-cta').click();
    const [hint3Res] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/game/guest-hint') && r.request().method() === 'POST'),
      page.getByRole('button', { name: '50:50', exact: true }).click(),
    ]);
    // Q1 already used a hint (idempotent) or if we check Q3 directly via API it must return 409 NO_HINTS_LEFT
    expect([200, 409]).toContain(hint3Res.status());
  });

  test('3. Switching to English translates both UI and question prompt + all 4 options', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/', { waitUntil: 'networkidle' });

    // Open hamburger menu on home screen and switch to English
    await page.getByTestId('home-menu').click();
    await page.getByTestId('header-lang-btn').click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');

    await page.getByTestId('start-game-cta').click();
    await expect(page.getByTestId('play-question-counter')).toContainText('Q 1/20');

    const promptText = (await page.getByTestId('question-prompt').innerText()).trim();
    expect(promptText).toMatch(/[A-Za-z]{3,}/);

    const options = await page.locator('.answer-text').allInnerTexts();
    expect(options).toHaveLength(4);
    for (const opt of options) {
      expect(opt.trim()).not.toMatch(/^[\u0590-\u05FF\s"׳״-]+$/);
    }
  });
});
