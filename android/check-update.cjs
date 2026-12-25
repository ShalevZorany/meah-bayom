const { chromium } = require('@playwright/test');
const { buildSync } = require('esbuild');
const { readFileSync } = require('node:fs');
const assert = require('node:assert/strict');
process.chdir(__dirname + '/..');
const html = readFileSync('dist/client/index.html','utf8');
const release = JSON.parse(readFileSync('dist/client/game-version.json','utf8'));
assert.ok(html.includes(release.build));
const js = buildSync({stdin:{contents:`import {createRoot} from 'react-dom/client';
import {AndroidUpdate} from './src/components/AndroidUpdate';
createRoot(document.getElementById('root')).render(<AndroidUpdate isEn={false}/>);`,resolveDir:process.cwd(),loader:'tsx'},jsx:'automatic',bundle:true,write:false}).outputFiles[0].text;
(async()=>{
  const browser = await chromium.launch({channel:'chrome'});
  try {
    const p = await browser.newPage({viewport:{width:390,height:820}});
    p.setDefaultTimeout(4000);
    let latest=release, loads=0;
    await p.route('**/*',r=>{
      const url=new URL(r.request().url());
      if(url.pathname==='/game-version.json') {
        if (process.env.LIVE_CHECK && latest === release) return r.continue();
        return latest ? r.fulfill({json:latest}) : r.abort();
      }
      if(r.request().isNavigationRequest()){ loads++; return r.fulfill({contentType:'text/html',body:html}); }
      if(url.pathname.startsWith('/assets/index-') && url.pathname.endsWith('.css'))return r.fulfill({path:'dist/client'+url.pathname});
      if(url.pathname.startsWith('/assets/index-') && url.pathname.endsWith('.js'))return r.fulfill({contentType:'text/javascript',body:js});
      return r.abort();
    });
    await p.goto('https://meah-bayom.connection-lab-il.workers.dev/?android=1');
    const version = p.getByText(release.version, {exact:true}); await version.waitFor(); assert.ok((await version.boundingBox()).x < 120);
    const check = () => p.getByText('בדיקת עדכונים למשחק').click();
    await check();
    await p.getByText('המשחק מעודכן').waitFor();
    latest=null;
    await check();
    await p.getByText('טעינה מחדש של המשחק').waitFor();
    latest={};
    await p.getByText('נסו שוב').click();
    await p.getByText(/לא ניתן לבדוק עדכונים/).waitFor();
    latest={...release,build:'/assets/index-new.js'};
    await p.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
    await p.getByText('מאוחר יותר').click();
    assert.equal(loads,1);
    latest={...release,version:"9.9.9"};
    await check();
    await Promise.all([p.waitForEvent('load'),p.getByText('עדכון עכשיו').click()]);
    assert.equal(loads,2);
    console.log('PASS current, offline, resume, defer, update');
  } finally { await browser.close(); }
})();
