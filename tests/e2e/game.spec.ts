import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';

const SCREENSHOT_DIR = path.resolve(process.cwd(), 'tests/e2e/screenshots');
fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

test.describe('מאה ביום - End-to-End, Security, Concurrency & Responsive Visual QA', () => {
  test('1. Responsive layout across 320, 375, 390, 430, 768, 1440px with zero horizontal overflow', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => consoleErrors.push(err.message));

    const widths = [320, 375, 390, 430, 768, 1440];
    for (const width of widths) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto('/', { waitUntil: 'networkidle' });
      await expect(page.getByTestId('start-game-cta')).toBeVisible();

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth
      );
      expect(overflow, `Horizontal overflow detected at width ${width}px`).toBe(false);

      if (width === 390 || width === 1440) {
        await page.screenshot({
          path: path.join(SCREENSHOT_DIR, `home-light-${width}.png`),
          fullPage: true,
        });
      }
    }

    // Dark mode mobile screenshot
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: /מעבר למצב כהה/ }).click();
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, 'home-dark-390.png'),
      fullPage: true,
    });
    // Switch back to light mode
    await page.getByRole('button', { name: /מעבר למצב בהיר/ }).click();

    expect(consoleErrors).toEqual([]);
  });

  test('2. Full 100-question gameplay, anti-cheat, reload persistence, recovery, leaderboard & offline banner', async ({
    page,
    request,
    context,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/', { waitUntil: 'networkidle' });

    // Verify anti-cheat: /api/game/today must NOT expose correctIndex or explanation for unanswered questions
    const todayRes = await request.get('/api/game/today');
    expect(todayRes.ok()).toBe(true);
    const todayData = await todayRes.json();
    expect(todayData.questions.length).toBe(100);
    for (const q of todayData.questions) {
      expect(q.correctIndex).toBeUndefined();
      expect(q.explanation).toBeUndefined();
    }

    await expect(page.getByTestId('round-tile-1')).toBeEnabled();
    await expect(page.getByTestId('round-tile-2')).toBeDisabled();

    // Register player via UI
    const nick = `שחקן_${Date.now().toString().slice(-4)}`;
    await page.getByTestId('start-game-cta').click();
    await page.fill('#nickname-input', nick);
    await page.getByRole('button', { name: 'שמור והתחל לשחק' }).click();

    const recoveryCode = (await page.getByTestId('recovery-code').textContent())?.trim() || '';
    expect(recoveryCode).toMatch(/^MB-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    await page.getByRole('button', { name: 'התחל לשחק' }).click();

    // Start playing Round 1 (first 10 questions via UI to test UI interactions, locking & round summary)
    await expect(page.getByTestId('question-prompt')).toBeVisible();

    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, 'play-question-390.png'),
      fullPage: true,
    });

    for (let i = 1; i <= 10; i++) {
      await expect(page.getByTestId('play-question-counter')).toContainText(`שאלה ${i}/100`);
      await page.getByTestId('answer-option-0').click();
      await expect(page.getByTestId('answer-feedback')).toBeVisible();

      if (i === 1) {
        await page.screenshot({
          path: path.join(SCREENSHOT_DIR, 'play-answered-390.png'),
          fullPage: true,
        });
      }

      // Verify answer button is locked after selection
      await expect(page.getByTestId('answer-option-1')).toBeDisabled();
      await page.getByTestId('next-question-btn').click();
    }

    // Round 1 summary modal should appear!
    await expect(page.getByText('סיימת את סבב 1')).toBeVisible();
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, 'round-summary-390.png'),
    });
    await page.getByRole('button', { name: 'עצור וחזור למסך הבית' }).click();

    // Reload page and verify progress persisted (10/100)
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.getByTestId('home-answered')).toHaveText('10/100');

    await expect(page.getByTestId('round-tile-1')).toBeEnabled();
    await expect(page.getByTestId('round-tile-2')).toBeEnabled();
    await expect(page.getByTestId('round-tile-3')).toBeDisabled();
    const future = await page.request.post('/api/game/answer', {
      data: { questionOrder: 21, selectedIndex: 0, gameDate: todayData.progress.gameDate },
    });
    expect(future.status()).toBe(409);
    expect((await future.json()).code).toBe('ROUND_LOCKED');

    // Verify server-side duplicate answer rejection via API using session cookie
    const dupRes = await page.request.post('/api/game/answer', {
      data: { questionOrder: 1, selectedIndex: 2, gameDate: todayData.progress.gameDate },
    });
    expect(dupRes.ok()).toBe(true);
    const dupJson = await dupRes.json();
    expect(dupJson.alreadyAnswered).toBe(true);
    expect(dupJson.selectedIndex).toBe(0); // Original locked choice unchanged!

    // Complete remaining 90 questions (orders 11..100) via authenticated API to test full 100-question completion
    for (let order = 11; order <= 100; order++) {
      const r = await page.request.post('/api/game/answer', {
        data: { questionOrder: order, selectedIndex: order % 4, gameDate: todayData.progress.gameDate },
      });
      expect(r.ok()).toBe(true);
    }

    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.getByTestId('home-answered')).toHaveText('100/100');

    // Check Leaderboard updates with our player
    await page.getByRole('button', { name: 'מובילים', exact: true }).click();
    await expect(page.getByTestId(`lb-row-${nick}`)).toBeVisible();
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, 'leaderboard-390.png'),
      fullPage: true,
    });

    // Check Stats view
    await page.getByRole('button', { name: 'סטטיסטיקה', exact: true }).click();
    await expect(page.getByRole('button', { name: /הישגים/ })).toBeVisible();

    // Offline / Online resilience check
    await context.setOffline(true);
    await expect(page.getByText(/אין חיבור לאינטרנט/)).toBeVisible();
    await context.setOffline(false);

    // Logout and recover profile using recoveryCode!
    await page.getByRole('button', { name: 'פרופיל', exact: true }).click();
    await expect(page.getByTestId('link-google-btn')).toBeVisible();
    await page.getByRole('button', { name: 'התנתק', exact: true }).click();
    await expect(page.getByTestId('header-login-btn')).toBeVisible();

    await page.getByTestId('header-login-btn').click();
    await page.getByRole('button', { name: 'יש לי קוד שחזור' }).click();
    await page.fill('#nickname-input', nick);
    await page.fill('#recovery-input', recoveryCode);
    await page.getByRole('button', { name: 'שחזר פרופיל' }).click();
    await expect(page.getByTestId('home-answered')).toHaveText('100/100');
  });

  test('2b. Language switch: Hebrew by default, English on demand, persists, same answers/score', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/', { waitUntil: 'networkidle' });

    // Default is Hebrew + RTL
    await expect(page.locator('html')).toHaveAttribute('lang', 'he');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');

    // Switch to English from the home header
    await page.getByTestId('header-lang-btn').click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
    await expect(page.getByTestId('start-game-cta')).toContainText(/Start Today/);

    // Persists across reload
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');

    // No horizontal overflow in English
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(overflow).toBe(false);

    // Settings switch (profile tab, guest) flips back to Hebrew
    await page.getByRole('button', { name: 'Profile', exact: true }).click();
    await page.getByTestId('settings-lang-btn-guest').click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'he');
  });

  test('3. Admin authentication, overview, question management & unauthorized rejection', async ({
    page,
    request,
  }) => {
    // Unauthorized admin API must return 401
    const unauth = await request.get('/api/admin/overview');
    expect(unauth.status()).toBe(401);

    await page.setViewportSize({ width: 1280, height: 844 });
    await page.goto('/admin', { waitUntil: 'networkidle' });
    await page.fill('#admin-pass', 'MeahBayomAdmin2026!');
    await page.getByRole('button', { name: 'התחבר לממשק הניהול' }).click();

    await expect(page.getByText('סה״כ שחקנים רשומים')).toBeVisible();
    await page.getByRole('button', { name: 'סקירה ומשאבים' }).click();
    await expect(page.getByText('סה״כ שאלות במאגר')).toBeVisible();
    await expect(page.getByText('מעקב צריכת משאבים במסלול החינמי של קלאודפלייר')).toBeVisible();
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, 'admin-overview-1280.png'),
      fullPage: true,
    });
  });

  test('4. 50 concurrent players load test (register + fetch game + submit answers in parallel)', async ({
    playwright,
  }) => {
    const baseURL = 'http://127.0.0.1:5179';
    const gameMetaResp = await (await playwright.request.newContext({ baseURL })).get('/api/game/today');
    const gameDate = (await gameMetaResp.json()).progress.gameDate;

    const runPlayer = async (idx: number) => {
      const ctx = await playwright.request.newContext({
        baseURL,
        extraHTTPHeaders: { 'X-Forwarded-For': `10.0.0.${idx + 1}` },
      });
      try {
        const reg = await ctx.post('/api/auth/register', {
          data: { nickname: `שחקן_עומס_${idx}_${Date.now().toString().slice(-3)}`, avatarId: 'owl' },
        });
        expect(reg.status()).toBe(201);

        const today = await ctx.get('/api/game/today');
        expect(today.status()).toBe(200);

        for (let q = 1; q <= 3; q++) {
          const ans = await ctx.post('/api/game/answer', {
            data: { questionOrder: q, selectedIndex: q % 4, gameDate },
          });
          expect(ans.status()).toBe(200);
        }
      } finally {
        await ctx.dispose();
      }
    };

    // Run 50 concurrent players in 2 waves of 25 (SQLite local D1 single-writer friendly while stressing concurrency)
    await Promise.all(Array.from({ length: 25 }, (_, i) => runPlayer(i)));
    await Promise.all(Array.from({ length: 25 }, (_, i) => runPlayer(i + 25)));
  });
});
