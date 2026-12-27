import { expect, test } from '@playwright/test';

test('four visible seats survive joining, readiness and leaving', async ({ browser, baseURL }) => {
  test.skip(!baseURL || !['localhost', '127.0.0.1'].includes(new URL(baseURL).hostname));
  const pages = [];
  const suffix = String(Date.now()).slice(-6);
  const names = ['שלו', 'אור', 'דני', 'גל'].map(n => n + suffix);
  for (const nickname of names) {
    const page = await browser.newPage({ baseURL, viewport: { width: 393, height: 852 } });
    pages.push(page);
    const res = await page.request.post('/api/auth/register', { data: { nickname }, headers: { Origin: baseURL! } });
    await expect(res).toBeOK();
    await page.route('https://**/*', route => route.abort());
    await page.goto('/');
    await page.locator('.online-options summary').click();
    await page.locator('.multiplayerAction').filter({ hasText: 'חדר פרטי' }).click();
    const host = pages[0];
    if (page === host) {
      await page.getByText('יצירת חדר והזמנת חברים').click();
    } else {
      await page.getByLabel('קוד חדר').fill(await host.getByTestId('private-room-code').innerText());
      await page.getByText('הצטרפות לחדר').click();
    }
    for (const p of pages) {
      await expect(p.locator('.liveLobbySlot.empty')).toHaveCount(4 - pages.length);
      await expect(p.locator('.liveLobbySlot:visible')).toHaveCount(4);
      await expect(p.locator('.liveLobbyName')).toContainText(names.slice(0, pages.length));
    }
    if (pages.length === 2) {
      await page.getByTestId('live-ready-btn').click();
      await expect(host.locator('.liveLobbySlot.ready')).toContainText(names[1]);
      await expect(host.locator('.liveLobbySlot.empty')).toHaveCount(2);
    }
  }
  await pages[1].getByText('יציאה מהחדר').click();
  await expect(pages[0].locator('.liveLobbySlot.empty')).toHaveCount(1);
  await expect(pages[0].locator('.liveLobbyName')).toContainText([names[0], names[2], names[3]]);
  for (const p of pages) await p.close();
});
