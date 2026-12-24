import { chromium, webkit, expect } from '@playwright/test';
import assert from 'node:assert/strict';
const url = 'http://localhost:5187';
const browsers = await Promise.all([chromium.launch({ channel: 'chrome' }), webkit.launch()]);
const suffix = String(Date.now()).slice(-6);
const names = ['שחקן', 'יריב'].map(n => n + suffix);
const tables = [];
try {
  const pages = await Promise.all(browsers.map(async (browser, i) => {
    const page = await browser.newPage({ viewport: { width: i ? 393 : 360, height: 760 } });
    const res = await page.request.post(url + '/api/auth/register', {
      data: { nickname: names[i], avatarId: 'owl' }, headers: { Origin: url },
    });
    assert(res.ok(), String(res.status()));
    await page.route('https://**/*', route => route.abort());
    if (i === 0) page.on('websocket', socket => {
      if (!socket.url().includes('/api/live')) return;
      socket.on('framereceived', ({ payload }) => {
        const message = JSON.parse(payload.toString());
        if (message.ranks) tables.push(message);
      });
    });
    await page.goto(url);
    await page.locator('.multiplayerAction.primary:enabled').click({ timeout: 10000 });
    return page;
  }));
  const totals = [0, 0];
  for (let round = 1; round <= 10; round++) {
    await Promise.all(pages.map(p => p.locator('.liveAnswer:enabled').first().waitFor({ timeout: 10000 })));
    assert.equal(await pages[0].innerText('.livePromptText'), await pages[1].innerText('.livePromptText'));
    // One real timeout, then two different choices to guarantee at least one wrong answer.
    if (round === 2) await pages[0].waitForTimeout(7100);
    await Promise.all(pages.map((p, i) =>
      round === 1 && i === 1 ? undefined : p.locator('.liveAnswer').nth(i).click()));
    await Promise.all(pages.map(p => p.locator('[data-state=right]').waitFor({ timeout: 35000 })));
    await Promise.all(pages.map(async (p, i) => {
      const result = await p.innerText('.q-timer-pill');
      const correct = await p.locator('.liveAnswer').nth(i).getAttribute('data-state') === 'right';
      const timedOut = i === 1 && round === 1;
      if (timedOut || !correct) {
        assert.equal(result, timedOut ? 'נגמר הזמן · 0 נק׳' : 'תשובה שגויה · 0 נק׳');
        await expect(p.locator('.liveScoreDetail')).toHaveCount(0);
      } else {
        const gain = Number(result.match(/\d+/)?.[0]);
        assert(gain >= 10 && gain <= (round === 2 ? 33 : 40));
        await expect(p.locator('.liveScoreDetail')).toHaveText(`תשובה נכונה 10 · בונוס מהירות ${gain - 10}`);
        totals[i] += gain;
      }
      await expect(p.locator('.self .livePlayerScore')).toHaveText(`${totals[i]} נק׳`);
      const earned = Number(result.match(/\d+/)?.[0]);
      await expect(p.locator('.self .livePlayerMeta')).toHaveText(`בשאלה זו ${earned} נק׳`);
      if (process.env.LIVE_CAPTURE) {
        const kind = timedOut ? 'timeout' : correct ? 'correct' : 'wrong';
        await p.screenshot({ path: process.env.LIVE_CAPTURE + '/' + i + kind + '.png' });
      }
      console.log(round, i, result, totals[i]);
    }));
  }
  const host = pages[0];
  await expect(host.locator('.livePanel')).toContainText(`לדירוג נוספו ${totals[0]} נקודות`);
  await host.locator('.livePanel').getByText('דירוג רשת', { exact: true }).click();
  for (const [i, tab] of ['כללי', 'היום', 'השבוע', 'החודש'].entries()) {
    if (i > 0) {
      await host.waitForTimeout(150); // Arena accepts one table request per 100 ms.
      await host.getByRole('tab', { name: tab }).click();
    }
    await expect.poll(() => tables.length).toBe(i + 1);
    assert.deepEqual(tables[i].history, []);
    for (const [i, name] of names.entries()) {
      const row = host.locator('.liveRankList .lb-row').filter({ hasText: name });
      await expect(row.locator('.lb-score')).toHaveText(`${totals[i]} נק׳`);
    }
    await expect(host.locator('.livePanel')).not.toContainText('המשחקים האחרונים');
  }
  console.log('Complete ranked match and all four rankings passed', totals);
} finally {
  await Promise.all(browsers.map(b => b.close()));
}
