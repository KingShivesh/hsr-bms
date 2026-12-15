import { chromium } from '/private/tmp/hsr-pos-flow-audit/frontend/node_modules/playwright/index.mjs';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
const api='http://127.0.0.1:8021',out='/private/tmp/hsr-pos-flow-audit/docs/pos-feedback-phase-4';
const r=await fetch(api+'/auth/login',{method:'POST',headers:{'Content-Type':'application/json',Connection:'close'},body:JSON.stringify({username:'staff',password:'staff123'})});assert.ok(r.ok);const auth=await r.json();
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true}),report={scope:'Actual before/after builds, local read-only fixture; delayed GET only',cases:[]};
try{
 for(const theme of ['light','dark'])for(const stage of ['before','after']){
  const site=`http://127.0.0.1:${stage==='before'?5202:5201}`;
  const context=await browser.newContext({viewport:{width:414,height:896},reducedMotion:'reduce',isMobile:true,hasTouch:true});
  await context.addInitScript(({auth,theme})=>{for(const k of ['token','username','role'])localStorage.setItem(k,auth[k]);localStorage.setItem('theme',theme);},{auth,theme});
  await context.route('**/*',route=>{const r=route.request(),u=new URL(r.url());if(!['127.0.0.1','localhost'].includes(u.hostname)||!['GET','HEAD','OPTIONS'].includes(r.method()))return route.abort();if(u.pathname==='/events/stream')return route.fulfill({status:503,json:{detail:'Polling-only QA'}});return route.continue();});
  const page=await context.newPage();page.setDefaultTimeout(15000);
  await page.goto(site+'/cafe-pos');await page.getByRole('button',{name:'Tickets & holds',exact:true}).click();await page.getByText('No tickets here',{exact:true}).waitFor();
  await page.route('**/food/tickets?*',async route=>{await new Promise(r=>setTimeout(r,1000));await route.continue();});await page.getByRole('button',{name:'Held',exact:true}).click();await page.waitForTimeout(150);
  const loading=await page.getByRole('status',{name:'Loading tickets',exact:true}).count();await page.screenshot({path:`${out}/${stage}/ticket-delay-${theme}-414.png`,animations:'disabled'});
  assert.equal(loading,stage==='after'?1:0);
  await page.goto(site+'/live-floor?table=t2');await page.getByRole('dialog',{name:'Session details · T2',exact:true}).waitFor();await page.getByRole('button',{name:'Close panel',exact:true}).click();await page.getByRole('dialog',{name:'Session details · T2',exact:true}).waitFor({state:'hidden'});const url=page.url();
  await page.reload();await page.locator('.lf-table-card').first().waitFor();await page.waitForTimeout(300);const reopened=await page.getByRole('dialog',{name:'Session details · T2',exact:true}).count();assert.equal(reopened,stage==='before'?1:0);await page.screenshot({path:`${out}/${stage}/drawer-reload-${theme}-414.png`,animations:'disabled'});
  report.cases.push({stage,theme,width:414,ticketGetDelayMs:1000,observedAtMs:150,loadingSkeleton:loading===1,urlAfterClose:url,drawerReopenedAfterReload:reopened===1});await context.close();
 }
}finally{await browser.close();await fs.writeFile(out+'/extra-evidence.json',JSON.stringify(report,null,2)+'\n');}
console.log(JSON.stringify(report));
