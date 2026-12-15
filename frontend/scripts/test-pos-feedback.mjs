import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { execFileSync, spawnSync } from "node:child_process";
import { chromium } from "playwright";
import { scanRenderedContrast } from "./rendered-contrast.mjs";

const stage=process.argv[2]||"before";
assert.ok(["before","after"].includes(stage));
const base=`http://127.0.0.1:${stage==="before"?5202:5201}`,api="http://127.0.0.1:8021",out="../docs/pos-feedback-phase-4";
const python="/private/tmp/hsr-pos-audit-venv/bin/python";
const report={stage,scope:"Disposable local Phase 4 only; external requests blocked",captures:[],feedback:[],checks:[],errors:[]};
await fs.mkdir(`${out}/${stage}`,{recursive:true});
function seed(mode="attention") {const r=spawnSync(python,["-B","scripts/seed-pos-feedback-qa.py",mode],{encoding:"utf8",env:{...process.env,DATABASE_URL:"sqlite:////private/tmp/hsr-pos4-qa.db",PYTHONDONTWRITEBYTECODE:"1"}});assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout);}
let browser,page;
const contexts=[];
async function session(width,theme,motion="reduce",role="staff"){
  const r=await fetch(api+"/auth/login",{method:"POST",headers:{"Content-Type":"application/json",Connection:"close"},body:JSON.stringify({username:role,password:role==="admin"?"admin123":"staff123"})});assert.ok(r.ok);const auth=await r.json();
  const context=await browser.newContext({viewport:{width,height:width===1440?1000:width===375?812:896},hasTouch:width<768,isMobile:width<768,reducedMotion:motion,timezoneId:"Asia/Kolkata",...(stage==="after"&&width===1440&&theme==="light"?{recordVideo:{dir:`${out}/recordings`}}:{})});contexts.push(context);
  await context.addInitScript(({auth,theme})=>{for(const key of ["token","username","role"])localStorage.setItem(key,auth[key]);localStorage.setItem("theme",theme);},{auth,theme});
  await context.addInitScript(()=>{window.__outputs={tones:[],haptics:[]};const Audio=window.AudioContext||window.webkitAudioContext;if(Audio){const original=Audio.prototype.createOscillator;Audio.prototype.createOscillator=function(){const node=original.call(this),start=node.start;node.start=function(...args){window.__outputs.tones.push(node.frequency.value);return start.apply(node,args);};return node;};}Object.defineProperty(navigator,"vibrate",{configurable:true,value:pattern=>{window.__outputs.haptics.push(pattern);return true;}});});
  await context.route("**/*",route=>{const url=new URL(route.request().url());if(!["localhost","127.0.0.1"].includes(url.hostname))return route.abort();if(url.pathname==="/events/stream")return route.fulfill({status:503,json:{detail:"Polling-only Phase 4 QA"}});return route.continue();});
  page=await context.newPage();page.setDefaultTimeout(15000);page.on("pageerror",err=>report.errors.push(err.message));return context;
}
const card=id=>page.locator(".lf-table-card").filter({has:page.locator(".lf-table-card-head strong",{hasText:new RegExp(`^${id}$`,"i")})});
async function floor(){await page.goto(base+"/live-floor");await card("t1").waitFor();await page.evaluate(()=>document.fonts.ready);}
async function capture(name,width,theme){
  await page.screenshot({path:`${out}/${stage}/${name}-${theme}-${width}.png`,animations:"disabled"});
  const layout=await page.evaluate(()=>{const overlay=[...document.querySelectorAll('.ui-overlay:not([inert]) [aria-modal="true"]')].at(-1),menu=document.querySelector('[role="menu"]');const controls=overlay?overlay.querySelectorAll('button'):menu?menu.querySelectorAll('button'):document.querySelectorAll('.topbar-right button,.counter-attention button');return{overflow:document.documentElement.scrollWidth-innerWidth,topbar:document.querySelector(".topbar")?.getBoundingClientRect().toJSON(),attention:document.querySelector(".counter-attention")?.getBoundingClientRect().toJSON(),font:getComputedStyle(document.body).fontFamily,animation:getComputedStyle(document.querySelector(".route-page")).animationName,
    controlScope:overlay?'foreground dialog':menu?'foreground menu':'counter toolbar and attention',controls:[...controls].filter(n=>{const r=n.getBoundingClientRect();if(n.closest('details:not([open])')&&!n.closest('summary'))return false;if(!(r.width>0&&r.height>0&&r.top>=0&&r.bottom<=innerHeight&&getComputedStyle(n).visibility!=="hidden"))return false;for(let p=n.parentElement;p;p=p.parentElement){const css=getComputedStyle(p),box=p.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;if(/auto|scroll|hidden|clip/.test(css.overflowY)&&(y<box.top||y>box.bottom))return false;if(/auto|scroll|hidden|clip/.test(css.overflowX)&&(x<box.left||x>box.right))return false;}return true;}).map(n=>{const r=n.getBoundingClientRect();return {name:n.getAttribute('aria-label')||n.textContent,...r.toJSON(),unobscured:n.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))};})};});assert.equal(layout.overflow,0);
  if(stage==="after")for(const control of layout.controls){assert.ok(control.unobscured,JSON.stringify(control));assert.ok(control.width>=44&&control.height>=44,JSON.stringify(control));}
  if(stage==="after"&&name==="floor")assert.ok(layout.attention.height<=88,`Default attention strip too tall: ${layout.attention.height}`);
  const contrast=await scanRenderedContrast(page,{theme,route:new URL(page.url()).pathname,state:name,minimumContrast:4.5,includeDisabled:true,viewportOnly:true});assert.deepEqual(contrast,[]);
  report.captures.push({name,width,theme,...layout,contrast});
}
async function toggleFeedback(width,expected){
  if(width<761){await page.getByRole("button",{name:"User menu",exact:true}).click();const item=page.getByRole("menuitemcheckbox",{name:"Counter sounds and haptics",exact:true});assert.equal(await item.getAttribute("aria-checked"),String(!expected));await item.click();}
  else await page.getByRole("button",{name:expected?"Enable counter sounds and haptics":"Mute counter sounds and haptics",exact:true}).click();
}
async function measure(button,name,ready,double=false){
  await button.evaluate((node,source)=>{window.__feedbackMs=null;node.addEventListener("pointerdown",()=>{const at=performance.now(),check=new Function(`return (${source})`);const observer=new MutationObserver(()=>{if(check()){observer.disconnect();requestAnimationFrame(()=>{window.__feedbackMs=performance.now()-at;});}});observer.observe(document.body,{attributes:true,childList:true,subtree:true,characterData:true});},{once:true});},ready);
  if(double)await button.dblclick({delay:25});else await button.click();await page.waitForFunction(()=>window.__feedbackMs!==null);const ms=await page.evaluate(()=>window.__feedbackMs);report.feedback.push({name,ms:+ms.toFixed(1),url:page.url()});if(stage==="after")assert.ok(ms<=200,`Silent feedback delay ${name}: ${ms}ms`);
}
try{
  browser=await chromium.launch({executablePath:"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",headless:true});
  for(const width of [1440,375,414])for(const theme of ["light","dark"]){
    seed();const c=await session(width,theme);await floor();if(stage==="after")await page.getByRole("button",{name:"Show 3 more alerts",exact:true}).waitFor();await capture("floor",width,theme);
    await page.keyboard.press("Control+k");await page.getByRole("textbox",{name:"Search commands"}).waitFor();await capture("commands",width,theme);await page.keyboard.press("Escape");
    let starts=0;await page.route("**/sessions/start",async route=>{starts++;await new Promise(r=>setTimeout(r,300));await route.continue();});
    await measure(card("t3").getByRole("button",{name:"Start Session",exact:true}),"Start pending",`!!document.querySelector('.lf-table-card[aria-busy="true"]')`);
    await page.waitForResponse(r=>new URL(r.url()).pathname==="/sessions/start"&&r.request().method()==="POST");
    await card("t3").getByRole("button",{name:"Pause",exact:true}).waitFor();assert.equal(starts,1);
    await page.route("**/sessions/pause/t3",async route=>{await new Promise(r=>setTimeout(r,300));await route.continue();});
    await measure(card("t3").getByRole("button",{name:"Pause",exact:true}),"Pause pending",`!!document.querySelector('.lf-table-card[aria-busy="true"]')`);
    await card("t3").getByRole("button",{name:"Resume",exact:true}).waitFor();
    await card("t1").getByRole("button",{name:"Food",exact:true}).click();await page.getByRole("button",{name:"Add QA Tea",exact:true}).waitFor();
    await measure(page.getByRole("button",{name:"Add QA Tea",exact:true}),"Cart add",`document.querySelector('.fast-announcement')?.textContent.includes('QA Tea added')`);
    await capture("order",width,theme);await page.getByRole("button",{name:"Undo last cart change",exact:true}).click();await page.getByText("Cart change undone",{exact:true}).waitFor();
    if(stage==="after"){
      assert.equal((await page.evaluate(()=>window.__outputs.tones)).length,0);
      await page.getByRole("button",{name:"Add QA Tea",exact:true}).focus();await page.keyboard.press("/");assert.equal(await page.getByRole("searchbox",{name:"Search menu",exact:true}).evaluate(n=>n===document.activeElement),true);assert.equal(await page.getByRole("dialog",{name:"Command palette"}).count(),0);
      await page.getByRole("searchbox",{name:"Search menu",exact:true}).fill("Tea");await page.getByRole("button",{name:"Add QA Tea",exact:true}).click();await page.keyboard.press("Control+z");await page.getByRole("button",{name:"Order (0)",exact:true}).waitFor();
      await page.keyboard.press("Escape");await page.locator('.lf-food-modal').waitFor({state:"hidden"});
      await page.getByRole("button",{name:"Show 3 more alerts",exact:true}).click();assert.equal(await page.locator('.counter-attention-row').count(),4);await capture("attention-expanded",width,theme);
      await page.getByRole("button",{name:/^Dismiss T2 paused/}).click();assert.equal(await page.locator('.counter-attention-row').count(),3);
      await page.reload();await page.getByRole("button",{name:"Restore dismissed alerts (1)",exact:true}).waitFor();assert.equal(await page.getByRole("button",{name:/^Review T2 paused/}).count(),0);await page.getByRole("button",{name:"Restore dismissed alerts (1)",exact:true}).click();
      for(let i=0;i<2;i++){await page.getByRole("button",{name:/^Review T2 paused/}).click();await page.getByRole("dialog",{name:"Session details · T2",exact:true}).waitFor();await page.keyboard.press("Escape");await page.getByRole("dialog",{name:"Session details · T2",exact:true}).waitFor({state:"hidden"});}
      report.checks.push(`${width}/${theme}: all four attention types; dismiss survives reload; restore; repeated same-route Review opens correct table`);
      await toggleFeedback(width,true);await page.getByRole("button",{name:"User menu",exact:true}).click();assert.equal(await page.getByRole("menuitemcheckbox",{name:"Counter sounds and haptics"}).getAttribute("aria-checked"),"true");await capture("feedback-enabled",width,theme);await page.keyboard.press("Escape");
      await card("t1").getByRole("button",{name:"Food",exact:true}).click();await page.getByRole("button",{name:"Add QA Tea",exact:true}).click();await page.waitForFunction(()=>window.__outputs.tones.length>0);assert.equal((await page.evaluate(()=>window.__outputs.haptics)).length,0);await page.getByRole("button",{name:"Undo last cart change",exact:true}).click();await page.keyboard.press("Escape");
      await toggleFeedback(width,false);const tones=(await page.evaluate(()=>window.__outputs.tones)).length;
      await card("t1").getByRole("button",{name:"Food",exact:true}).click();await page.getByRole("button",{name:"Add QA Tea",exact:true}).click();await page.getByRole("button",{name:"Undo last cart change",exact:true}).click();await page.keyboard.press("Escape");assert.equal((await page.evaluate(()=>window.__outputs.tones)).length,tones);
      await page.reload();await card("t3").waitFor();await page.getByRole("button",{name:"User menu",exact:true}).click();assert.equal(await page.getByRole("menuitemcheckbox",{name:"Counter sounds and haptics"}).getAttribute("aria-checked"),"false");await page.keyboard.press("Escape");
      await card("t3").focus();await page.keyboard.press("ArrowLeft");assert.equal(await page.evaluate(()=>document.activeElement?.querySelector('.lf-table-card-head strong')?.textContent),"T2");await card("t3").focus();await page.keyboard.press("r");await card("t3").getByRole("button",{name:"Pause",exact:true}).waitFor();
      let payments=0;page.on("request",r=>{if(r.method()==="POST"&&new URL(r.url()).pathname.includes('/sessions/checkout/'))payments++;});
      await card("t3").focus();await page.keyboard.press("e");await page.locator('.fc-methods').waitFor();assert.equal(payments,0);await page.keyboard.press("Escape");await page.locator('.fast-checkout').waitFor({state:"hidden"});
      await page.route("**/sessions/pause/t3",async route=>{await new Promise(r=>setTimeout(r,600));await route.fulfill({status:500,json:{detail:"QA pause failure"}});});
      await card("t3").getByRole("button",{name:"Pause",exact:true}).click();assert.equal(await card("t3").getAttribute("data-table-state"),"paused");await page.waitForFunction(()=>[...document.querySelectorAll('.lf-table-card')].find(n=>n.querySelector('.lf-table-card-head strong')?.textContent==='T3')?.dataset.tableState==='running');await page.locator('.app-toast-error').first().waitFor();await capture("rollback",width,theme);
      await page.keyboard.press("Control+k");await page.getByRole("textbox",{name:"Search commands"}).fill("Cafe POS");await page.keyboard.press("ArrowDown");await page.keyboard.press("ArrowUp");await page.keyboard.press("Enter");await page.waitForURL(base+"/cafe-pos");await page.getByRole("button",{name:"Tickets & holds",exact:true}).click();await page.getByRole("region",{name:"Order tickets"}).waitFor();await page.getByText("No tickets here",{exact:true}).waitFor();
      await page.route("**/food/tickets?*",async route=>{await new Promise(r=>setTimeout(r,500));await route.continue();});
      await measure(page.getByRole("button",{name:"Held",exact:true}),"Ticket filter skeleton",`!!document.querySelector('[aria-label="Loading tickets"]')`);await capture("ticket-loading",width,theme);await page.getByText("No tickets here",{exact:true}).waitFor();
      report.checks.push(`${width}/${theme}: scoped search/Undo; mute persistence; real WebAudio node on opt-in only; reduced-motion no vibration; floor arrows/R/E; failed pause rolls back; palette Enter navigates; ticket skeleton immediate`);
      if(width===1440&&theme==="light")report.recording=await page.video().path();
    }
    report.checks.push(`${width}/${theme}: palette opens/Escape; Start one request; optimistic pause; cart add/Undo`);
    await c.close();
  }
  if(stage==="after"){
    report.payments=[];
    for(const width of [1440,375,414])for(const theme of ["light","dark"])for(const method of ["Cash","UPI","Credit","Split"]){
      seed("checkout");const c=await session(width,theme);await floor();await toggleFeedback(width,true);let posts=0;
      await page.route("**/sessions/checkout/t1?*",async route=>{posts++;await new Promise(r=>setTimeout(r,250));await route.continue();});
      await card("t1").getByRole("button",{name:"End",exact:true}).click();await page.locator('.fc-total strong',{hasText:'₹240'}).waitFor();await page.waitForFunction(()=>!document.querySelector('.fc-footer button:last-child')?.disabled);
      if(method!=="Cash")await page.locator('.fc-methods').getByRole('button',{name:method,exact:true}).click();
      if(method==="Credit"){await page.getByRole('combobox').fill('QA Feedback');await page.getByRole('option',{name:/QA Feedback Member/}).click();}
      await page.waitForFunction(()=>!document.querySelector('.fc-footer button:last-child')?.disabled);
      assert.equal((await page.evaluate(()=>window.__outputs.tones)).length,0);
      await capture(`checkout-${method.toLowerCase()}`,width,theme);
      await measure(page.locator('.fc-footer button').last(),`${method} payment pending`,`!!document.querySelector('.fc-footer button:last-child:disabled')`,true);
      await page.getByRole('article',{name:'Receipt preview'}).waitFor();await page.waitForFunction(()=>window.__outputs.tones.includes(780));assert.equal((await page.evaluate(()=>window.__outputs.tones.filter(x=>x===780))).length,1);assert.equal(posts,1);
      const ledger=JSON.parse(execFileSync('sqlite3',['-json','/private/tmp/hsr-pos4-qa.db','SELECT (SELECT count(*) FROM transactions) AS receipts,(SELECT count(*) FROM payments) AS payments,(SELECT count(*) FROM credit_ledger) AS debts;'],{encoding:'utf8'}))[0];assert.equal(ledger.receipts,1);assert.equal(ledger.payments,method==='Credit'?0:1);assert.equal(ledger.debts,method==='Credit'?1:0);
      await capture(`receipt-${method.toLowerCase()}`,width,theme);report.payments.push({width,theme,method,posts,paymentTones:1,ledger});await c.close();
    }
    seed();let c=await session(1440,'dark','no-preference');await floor();const animation=await page.locator('.route-page').evaluate(n=>({name:getComputedStyle(n).animationName,duration:getComputedStyle(n).animationDuration,transform:getComputedStyle(n).transform}));assert.equal(animation.name,'counter-route-in');assert.equal(animation.duration,'0.08s');assert.equal(animation.transform,'none');report.motion=animation;
    await toggleFeedback(1440,true);await card('t1').getByRole('button',{name:'Food',exact:true}).click();await page.getByRole('button',{name:'Add QA Tea',exact:true}).click();await page.waitForFunction(()=>window.__outputs.haptics.length>0);report.hapticProbe={attempted:true,pattern:await page.evaluate(()=>window.__outputs.haptics[0]),scope:'navigator.vibrate instrumented; no physical hardware claim'};await page.getByRole('button',{name:'Undo last cart change',exact:true}).click();await page.keyboard.press('Escape');
    const requests=[];const listener=r=>{if(r.method()==='GET'&&new URL(r.url()).origin===api)requests.push(new URL(r.url()).pathname);};page.on('request',listener);await page.evaluate(()=>{for(let i=0;i<10;i++)window.dispatchEvent(new CustomEvent('hsr:data-changed',{detail:{path:'/sessions/t1/notes'}}));});await page.waitForTimeout(1100);page.off('request',listener);report.burst={invalidations:10,requests,attentionReads:requests.filter(x=>['/sessions/tables','/bookings','/settings/menu'].includes(x)).length};assert.ok(report.burst.attentionReads<=3,JSON.stringify(report.burst));
    await page.route('**/bookings',route=>route.fulfill({status:503,json:{detail:'QA attention unavailable'}}));await page.evaluate(()=>window.dispatchEvent(new CustomEvent('hsr:data-changed',{detail:{path:'/bookings'}})));await page.getByRole('button',{name:'Retry attention',exact:true}).waitFor();assert.ok(await page.locator('.counter-attention-row').count()>0);await capture('attention-error',1440,'dark');await page.unroute('**/bookings');await page.getByRole('button',{name:'Retry attention',exact:true}).click();await page.getByRole('button',{name:'Retry attention',exact:true}).waitFor({state:'hidden'});report.checks.push('Attention read failure preserves last checked alerts, exposes Retry, and recovers with REST; 10 invalidations coalesce');await c.close();
    seed('checkout');c=await session(375,'dark');await floor();await toggleFeedback(375,true);await card('t1').getByRole('button',{name:'End',exact:true}).click();await page.waitForFunction(()=>document.querySelector('.fc-total strong')?.textContent.includes('240')&&!document.querySelector('.fc-footer button:last-child')?.disabled);let attempt=0;const keys=[];await page.route('**/sessions/checkout/t1?*',async route=>{keys.push(route.request().headers()['idempotency-key']);if(attempt++===0){const result=await route.fetch();assert.equal(result.status(),200);await route.abort();}else await route.continue();});await page.locator('.fc-footer button').last().click();await page.getByRole('button',{name:'Retry same checkout',exact:true}).waitFor();assert.equal((await page.evaluate(()=>window.__outputs.tones)).length,0);await page.locator('.fc-footer button').last().click();await page.getByRole('article',{name:'Receipt preview'}).waitFor();await page.waitForFunction(()=>window.__outputs.tones.includes(780));assert.equal(keys[0],keys[1]);assert.equal((await page.evaluate(()=>window.__outputs.tones.filter(x=>x===780))).length,1);report.checks.push('Accepted payment/lost reply: silent until receipt confirmation; same-key retry, one completion tone');await c.close();
    seed();c=await session(414,'light');await floor();await page.clock.install();let menuReads=0;page.on('request',r=>{if(new URL(r.url()).pathname==='/settings/menu')menuReads++;});await page.evaluate(()=>Object.defineProperty(document,'hidden',{configurable:true,get:()=>true}));await page.clock.fastForward(31000);await page.waitForTimeout(200);assert.equal(menuReads,0);report.hiddenPolling={simulatedHidden:true,clockAdvancedMs:31000,menuReads};await c.close();
    seed();c=await session(1440,'light');await floor();const first=page,second=await c.newPage();await second.goto(base+'/live-floor');await second.getByRole('button',{name:'Enable counter sounds and haptics',exact:true}).waitFor();await first.getByRole('button',{name:'Enable counter sounds and haptics',exact:true}).click();await second.getByRole('button',{name:'Mute counter sounds and haptics',exact:true}).waitFor();await second.getByRole('button',{name:'Mute counter sounds and haptics',exact:true}).click();await first.getByRole('button',{name:'Enable counter sounds and haptics',exact:true}).waitFor();report.checks.push('Mute preference propagates both ways between two actual same-origin tabs');await c.close();
    assert.deepEqual(report.errors,[]);
  }
}catch(error){report.error=error.stack;if(page&&!page.isClosed())await page.screenshot({path:`${out}/${stage}/failure.png`}).catch(()=>{});throw error;}
finally{for(const c of contexts)await c.close().catch(()=>{});await browser?.close();report.cleanup=seed("cleanup");await fs.writeFile(`${out}/${stage}-results.json`,JSON.stringify(report,null,2)+"\n");console.log(JSON.stringify({stage,captures:report.captures.length,feedback:report.feedback,checks:report.checks,error:report.error,cleanup:report.cleanup.totalRows}));}
