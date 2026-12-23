import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
const browser = await chromium.launch({ channel: 'chrome' });
try {
  const pages = await Promise.all(
    [0, 1].map(async (i) => {
      const p = await browser.newPage({ viewport: { width: 360, height: 760 } });
      const r = await p.request.post('http://localhost:5187/api/auth/register', {
        data: { nickname: 'שחקן' + Math.floor(Math.random() * 999999), avatarId: 'owl' },
      });
      assert(r.ok(), String(r.status()));
      await p.goto('http://localhost:5187');
      await p.getByTestId('online-mode').click();
      await p.locator('.liveBar .btn-primary:enabled').waitFor({ timeout: 8000 });
      await p.waitForTimeout(900);
      await p.locator('.liveBar .btn-primary').click({ timeout: 4000 });
      return p;
    }),
  );
  for (let j = 0; j < 10; j++) {
    await Promise.all(
      pages.map((p) => p.locator('.liveAnswer:enabled').first().waitFor({ timeout: 10000 })),
    );
    assert.equal(await pages[0].innerText('.livePanel h3'), await pages[1].innerText('.livePanel h3'));
    await Promise.all(pages.map((p, i) => p.locator('.liveAnswer').nth(i).click()));
    await Promise.all(pages.map((p) => p.locator('[data-state=right]').waitFor({ timeout: 4000 })));
  }
  await pages[0].locator('.livePanel').getByText('דירוג רשת', { exact: true }).last().click();
  await pages[0].locator('tbody tr').first().waitFor({ timeout: 4000 });
  console.log(await pages[0].innerText('.livePanel'));
} finally {
  await browser.close();
}
