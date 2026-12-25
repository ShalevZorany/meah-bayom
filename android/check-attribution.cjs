const {chromium, devices} = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
process.chdir(__dirname + '/..');
const js = require('esbuild').buildSync({stdin:{contents:`
import {createRoot} from 'react-dom/client';
import {HomeView} from './src/pages/HomeView';
import {LanguageProvider} from './src/lib/i18n';
import {initAnalytics,trackEvent,measurementHeaders} from './src/lib/analytics';
initAnalytics(null, location.search.includes('excluded') ? {id:'qa',measurementExcluded:true} : null);
trackEvent('screen_view',{screen_name:'home'});
window.headers=measurementHeaders;
createRoot(document.getElementById('root')).render(<LanguageProvider><HomeView progress={{answeredCount:0,gameDate:'2026-12-24'}} rolloverAt={Date.now()+500000} questions={[]} /></LanguageProvider>);
`,loader:'tsx',resolveDir:process.cwd()},define:{'import.meta.env.DEV':'true'},bundle:true,jsx:'automatic',write:false}).outputFiles[0].text;
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try {
  for(const [query,standalone,expected,links] of [['',false,'web',2],['&android=1',false,'web',0],['&android=1',true,'android',0],['&android=1&excluded',true,'android',0]]){
   const p=await browser.newPage({...devices['Pixel 7'],viewport:{width:320,height:710}});
   p.setDefaultTimeout(4000);
   if(standalone)await p.addInitScript(()=>{const original=window.matchMedia.bind(window);window.matchMedia=q=>q==='(display-mode: standalone)'?{matches:true}:original(q)});
   const hits=[];
   await p.route('**/*',r=>{
     const req=r.request(),u=new URL(req.url());
     if(u.hostname==='127.0.0.1'){
       if(req.isNavigationRequest())return r.fulfill({contentType:'text/html',body:fs.readFileSync('dist/client/index.html','utf8')});
       if(u.pathname.endsWith('.js'))return r.fulfill({contentType:'text/javascript',body:js});
       if(u.pathname.endsWith('.css'))return r.fulfill({contentType:'text/css',body:fs.readFileSync('dist/client'+u.pathname)});
       return r.fulfill({json:{}});
     }
     if(u.hostname==='www.googletagmanager.com'&&u.pathname==='/gtag/js'&&u.searchParams.get('id')==='G-TEC89YFMBY')return r.continue();
     if(u.hostname.endsWith('google-analytics.com')&&u.searchParams.get('tid')==='G-TEC89YFMBY'){
       hits.push(decodeURIComponent(u.search+'&'+(req.postData()||'')));
       return r.fulfill({status:204});
     }
     return r.abort();
   });
   await p.goto('http://127.0.0.1:5173/?qa_debug=1'+query);
   await p.locator(links ? '.app-downloads' : '.android-update').waitFor();
   assert.equal(await p.locator('.app-store-link').count(),links);
   assert.equal(await p.evaluate(()=>window.headers['X-MB-platform']),expected);
   assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),320);
   if(links===2)await p.locator('.app-downloads').screenshot({path:'/tmp/mb-apk-links.png'});
   if(query.includes('excluded'))assert.equal(await p.evaluate(()=>!!window.gtag),false);
   else {
     await p.waitForFunction(()=>!!window.google_tag_manager,{},{timeout:10000});
     await p.waitForTimeout(6000);
     const data=hits.join('&');
     console.log(query,expected,hits.length,data.match(/(?:en|ep.client_platform|ep.game_version)=[^&\n]+/g));
     assert.ok(data.includes('ep.client_platform='+expected));
     assert.equal(data.includes('en=android_apk_open'),expected==='android');
   }
   await p.close();
  }
 }finally{await browser.close()}
})();
