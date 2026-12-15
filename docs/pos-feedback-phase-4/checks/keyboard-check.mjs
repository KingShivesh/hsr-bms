import { chromium } from '/private/tmp/hsr-pos-flow-audit/frontend/node_modules/playwright/index.mjs';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
const api='http://127.0.0.1:8021',site='http://127.0.0.1:5201';
const report={scope:'Local QA only, writes blocked; native Cmd+K and role-safe existing shortcuts',cases:[],writes:[],errors:[]};
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
try{
 for(const role of ['staff','admin'])for(const width of [1440,375,414])for(const theme of ['light','dark']){
  const response=await fetch(api+'/auth/login',{method:'POST',headers:{'Content-Type':'application/json',Connection:'close'},body:JSON.stringify({username:role,password:role==='admin'?'admin123':'staff123'})});assert.ok(response.ok);const auth=await response.json();
  const context=await browser.newContext({viewport:{width,height:width===1440?1000:896},reducedMotion:'reduce',isMobile:width<768,hasTouch:width<768});
  await context.addInitScript(({auth,theme})=>{for(const k of ['token','username','role'])localStorage.setItem(k,auth[k]);localStorage.setItem('theme',theme);},{auth,theme});
  await context.route('**/*',route=>{const r=route.request(),u=new URL(r.url());if(!['127.0.0.1','localhost'].includes(u.hostname))return route.abort();if(!['GET','HEAD','OPTIONS'].includes(r.method())){report.writes.push({method:r.method(),path:u.pathname});return route.abort();}if(u.pathname==='/events/stream')return route.fulfill({status:503,json:{detail:'Polling-only QA'}});return route.continue();});
  const page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',e=>report.errors.push(e.message));
  await page.goto(site+'/live-floor');await page.locator('.lf-table-card').first().waitFor();
  await page.keyboard.press('Meta+k');await page.getByRole('textbox',{name:'Search commands'}).waitFor();await page.getByRole('textbox',{name:'Search commands'}).fill('Settings');
  if(role==='staff')assert.equal(await page.getByRole('option',{name:/^Settings/}).count(),0);else await page.getByRole('option',{name:/^Settings/}).waitFor();
  await page.keyboard.press('Escape');await page.evaluate(()=>document.activeElement?.blur());await page.keyboard.press('g');await page.keyboard.press('b');await page.waitForURL(site+'/bookings');
  await page.evaluate(()=>document.activeElement?.blur());await page.keyboard.press('n');await page.getByRole('dialog',{name:'Choose a table',exact:true}).waitFor();await page.waitForFunction(()=>document.activeElement?.closest('[role="dialog"]')?.textContent.includes('Choose a table'));await page.keyboard.press('Escape');await page.getByRole('dialog',{name:'Choose a table',exact:true}).waitFor({state:'hidden'});
  await page.keyboard.press('Meta+k');await page.getByRole('textbox',{name:'Search commands'}).fill('Cafe POS');await page.keyboard.press('Enter');await page.waitForURL(site+'/cafe-pos');
  await page.getByRole('button',{name:'Add QA Tea',exact:true}).click();const input=page.getByRole('searchbox',{name:'Search menu'});await input.fill('Te');await page.keyboard.press('Control+z');await page.getByRole('button',{name:'Order (1)',exact:true}).waitFor();await input.fill('');
  await page.getByRole('button',{name:'Add QA Tea',exact:true}).focus();await page.keyboard.press('n');assert.equal(await page.getByRole('dialog',{name:'Choose a table',exact:true}).count(),0);
  report.cases.push({role,width,theme,cmdK:true,roleFiltering:true,gThenB:true,newSessionN:true,escape:true,typingUndoProtected:true,composerNProtected:true});await context.close();
 }
 assert.deepEqual(report.writes,[]);assert.deepEqual(report.errors,[]);
}finally{await browser.close();await fs.writeFile('/private/tmp/hsr-pos-flow-audit/docs/pos-feedback-phase-4/keyboard-extra.json',JSON.stringify(report,null,2)+'\n');}
console.log(JSON.stringify({cases:report.cases.length,writes:report.writes.length,errors:report.errors}));
