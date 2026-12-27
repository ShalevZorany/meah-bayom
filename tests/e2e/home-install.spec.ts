import { expect, test } from '@playwright/test';

for (const [platform, ua, sizes] of [
  ['ios','iPhone Safari',[[320,568],[375,667],[390,844],[430,932]]],
  ['android','Android Chrome',[[360,640],[412,915]]],
  ['desktop','Desktop',[[1280,720],[1440,1080]]],
] as const) {
  test(platform+' home and installation', async ({ browser,baseURL })=>{
    const page = await browser.newPage({userAgent:ua,baseURL});
    await page.route('https://**/*', route=>route.abort());
    await page.goto('/');
    await expect(page.locator('.week-days span')).toHaveCount(7);
    await expect(page.locator('.week-days [aria-current=date]')).toHaveCount(1);
    for (const [width,height] of sizes) {
      await page.setViewportSize({width,height});
      const start = await page.getByTestId('start-game-cta').boundingBox();
      const nav = await page.locator('.bottom-nav').boundingBox();
      const end = await page.locator('.install-options').boundingBox();
      expect(start!.y+start!.height).toBeLessThan(nav!.y);
      expect(nav!.y-end!.y-end!.height).toBeLessThan(85);
      expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
      await page.screenshot({path:'test-results/'+platform+width+'.png',fullPage:true});
    }
    await expect(page.locator('.install-options a[href*="apps.apple"]')).toHaveCount(platform==='android'?0:1);
    await expect(page.locator('.install-options [download]')).toHaveCount(platform==='ios'?0:1);
    if(platform==='desktop') await expect(page.locator('img[src="/install.png"]')).toBeVisible();
    else {
      await page.getByTestId('home-install-'+platform).click();
      const dialog=page.getByRole('dialog');
      await expect(dialog.getByRole('tab')).toHaveCount(0);
      await expect(dialog.locator('ol li')).toHaveCount(3);
      await expect(dialog).toContainText(platform==='ios'?'Safari':'Chrome');
    }
    await page.close();
  });
}
