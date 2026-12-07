import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

const publicDir = path.resolve(process.cwd(), 'public');
const iconSvg = fs.readFileSync(path.join(publicDir, 'icon.svg'), 'utf8');

async function main() {
  const browser = await chromium.launch();
  try {
    // 1. Generate square PNG icons (180, 192, 512) with solid non-transparent background (required for iOS apple-touch-icon)
    const iconHtml = `<!doctype html>
<html>
<head>
<meta charset="utf-8"/>
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body { width: 100%; height: 100%; background: #0E6BA8; display: flex; align-items: center; justify-content: center; overflow: hidden; }
  svg { width: 100%; height: 100%; display: block; }
</style>
</head>
<body>${iconSvg.replace('rx="112"', 'rx="0"')}</body>
</html>`;

    for (const [filename, size] of [
      ['apple-touch-icon.png', 180],
      ['icon-192.png', 192],
      ['icon-512.png', 512],
    ]) {
      const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
      await page.setContent(iconHtml, { waitUntil: 'load' });
      await page.screenshot({ path: path.join(publicDir, filename), type: 'png' });
      await page.close();
      console.log(`Generated public/${filename} (${size}x${size})`);
    }

    // 2. Generate 1200x630 Open Graph / WhatsApp Link Preview PNG
    const ogHtml = `<!doctype html>
<html lang="he" dir="rtl">
<head>
<meta charset="utf-8"/>
<link href="https://fonts.googleapis.com/css2?family=Heebo:wght@500;700;800&family=Rubik:wght@700;800;900&display=swap" rel="stylesheet"/>
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body {
    width: 1200px;
    height: 630px;
    background-color: #FAF8F3;
    background-image: radial-gradient(rgba(22, 33, 51, 0.08) 1.5px, transparent 1.5px);
    background-size: 26px 26px;
    font-family: 'Heebo', system-ui, sans-serif;
    color: #162133;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 46px;
  }
  .card {
    width: 100%;
    height: 100%;
    background: #FFFFFF;
    border: 4px solid #1E2C40;
    border-bottom-width: 10px;
    border-radius: 34px;
    padding: 52px 60px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 48px;
  }
  .text-col {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 20px;
  }
  .title {
    font-family: 'Rubik', sans-serif;
    font-size: 92px;
    font-weight: 900;
    line-height: 1.02;
    letter-spacing: -2px;
    color: #162133;
  }
  .subtitle {
    font-size: 34px;
    font-weight: 700;
    color: #4B586B;
    line-height: 1.35;
  }
  .pills {
    display: flex;
    gap: 14px;
    margin-top: 8px;
  }
  .pill {
    background: #E5F1F9;
    border: 2px solid #0E6BA8;
    color: #094E7D;
    font-family: 'Rubik', sans-serif;
    font-size: 24px;
    font-weight: 800;
    padding: 10px 22px;
    border-radius: 999px;
  }
  .pill.warm {
    background: #FDF2DF;
    border-color: #D98212;
    color: #A86008;
  }
  .emblem {
    width: 310px;
    height: 310px;
    flex-shrink: 0;
  }
  .emblem svg {
    width: 100%;
    height: 100%;
    display: block;
    filter: drop-shadow(0 8px 0 rgba(22, 33, 51, 0.14));
  }
</style>
</head>
<body>
  <div class="card">
    <div class="text-col">
      <div class="title">מאה ביום</div>
      <div class="subtitle">100 שאלות טריוויה חדשות בכל יום בחצות שעון ישראל</div>
      <div class="pills">
        <span class="pill">10 סבבים ביום</span>
        <span class="pill warm">חינמי וללא פרסומות</span>
      </div>
    </div>
    <div class="emblem">${iconSvg}</div>
  </div>
</body>
</html>`;

    const ogPage = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
    await ogPage.setContent(ogHtml, { waitUntil: 'networkidle' });
    await ogPage.screenshot({ path: path.join(publicDir, 'og-preview.png'), type: 'png' });
    await ogPage.close();
    console.log('Generated public/og-preview.png (1200x630)');
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
