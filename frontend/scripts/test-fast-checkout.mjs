import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { spawnSync, execFileSync } from "node:child_process";
import { chromium } from "playwright";
import { scanRenderedContrast } from "./rendered-contrast.mjs";
import { PNG } from "pngjs";

const suite=process.env.POS_CHECKOUT_SUITE||"phase3";
assert.ok(["phase3","phase6"].includes(suite));
const phase6=suite==="phase6";
const base=`http://127.0.0.1:${phase6?5206:5199}`,api=`http://127.0.0.1:${phase6?8026:8019}`,out=phase6?"../docs/pos-staff-phase-6/checkout":"../docs/pos-fast-checkout-phase-3/browser";
const database=phase6?"/private/tmp/hsr-pos6-qa.db":"/private/tmp/hsr-pos3-qa.db";
const python=process.env.POS_QA_PYTHON||"/private/tmp/hsr-pos-audit-venv/bin/python";
await fs.mkdir(out,{recursive:true});
const report={scope:"Disposable local QA only; production blocked",flows:[],captures:[],feedback:[],errors:[],checks:[]};
const contexts=[];let browser,page;
function seed(mode="standard"){const r=spawnSync(python,["-B","scripts/seed-fast-checkout-qa.py",mode],{encoding:"utf8",env:{...process.env,DATABASE_URL:`sqlite:///${database}`,PYTHONDONTWRITEBYTECODE:"1"}});assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout);}
function counts(){return JSON.parse(execFileSync("sqlite3",["-json",database,"SELECT (SELECT count(*) FROM transactions) AS transactions,(SELECT count(*) FROM payments) AS payments,(SELECT count(*) FROM credit_ledger) AS credits,(SELECT coalesce(sum(amount),0) FROM payments) AS collected,(SELECT coalesce(sum(current_balance),0) FROM members) AS debt;"],{encoding:"utf8"}))[0];}
async function session({width=1440,theme="light",role="staff",video=false}={}){
  const r=await fetch(api+"/auth/login",{method:"POST",headers:{"Content-Type":"application/json",Connection:"close"},body:JSON.stringify({username:role,password:role==="admin"?"admin123":"staff123"})});assert.ok(r.ok);const auth=await r.json();
  const context=await browser.newContext({viewport:{width,height:width===1440?1000:width===375?812:896},isMobile:width<768,hasTouch:width<768,reducedMotion:"reduce",timezoneId:"Asia/Kolkata",...(video?{recordVideo:{dir:out+"/recordings"}}:{})});contexts.push(context);
  await context.addInitScript(({auth,theme})=>{for(const key of ["token","role","username"])localStorage.setItem(key,auth[key]);localStorage.setItem("theme",theme);},{auth,theme});
  await context.route("**/*",route=>{const u=new URL(route.request().url());if(!["127.0.0.1","localhost"].includes(u.hostname))return route.abort();if(u.pathname==="/events/stream")return route.fulfill({status:503,json:{detail:"Local polling-only QA"}});return route.continue();});
  const p=await context.newPage();p.setDefaultTimeout(15000);p.on("pageerror",e=>report.errors.push(e.message));
  const call=async(method,path,body)=>{const response=await fetch(api+path,{method,headers:{Authorization:`Bearer ${auth.token}`,"Content-Type":"application/json",Connection:"close","Idempotency-Key":crypto.randomUUID()},...(body?{body:JSON.stringify(body)}:{})});const data=await response.json();assert.ok(response.ok,JSON.stringify({path,status:response.status,data}));return data;};
  return {page:p,context,call};
}
const primary=()=>page.locator(".fc-footer button").last();
async function open(s){page=s.page;await page.goto(base+"/live-floor");await page.locator(".lf-table-card").filter({has:page.locator(".lf-table-card-head strong",{hasText:/^T1$/})}).getByRole("button",{name:"End",exact:true}).click();await page.locator(".fc-total strong").filter({hasText:"₹300"}).waitFor();await primary().waitFor();await page.waitForFunction(()=>!document.querySelector(".fc-footer button:last-child")?.disabled);}
async function capture(name,theme,width){
  await page.evaluate(()=>document.fonts.ready);await page.locator(".fast-checkout .ui-overlay-body").evaluate(n=>n.scrollTop=0);
  await page.screenshot({path:`${out}/${name}-${theme}-${width}.png`,animations:"disabled"});
  const geometry=await page.evaluate(()=>({overflow:document.documentElement.scrollWidth-innerWidth,footer:[...document.querySelectorAll(".fc-footer button")].map(n=>{const r=n.getBoundingClientRect();return{text:n.textContent,...r.toJSON(),unobscured:n.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))};}),targets:[...document.querySelectorAll(".fast-checkout button,.fast-checkout input")].filter(n=>n.getClientRects().length).map(n=>({text:n.getAttribute("aria-label")||n.textContent,...n.getBoundingClientRect().toJSON()}))}));
  assert.equal(geometry.overflow,0);for(const b of geometry.footer){assert.ok(b.unobscured);assert.ok(b.bottom<=(width===1440?1000:width===375?812:896));}assert.ok(geometry.targets.every(b=>b.width>=44&&b.height>=44),JSON.stringify(geometry.targets.filter(b=>b.width<44||b.height<44)));
  const contrast=await scanRenderedContrast(page,{theme,route:"/live-floor",state:name,minimumContrast:4.5,includeDisabled:true,viewportOnly:true});assert.deepEqual(contrast,[]);
  report.captures.push({name,theme,width,...geometry,contrast});
}
async function choose(method){await page.locator(".fc-methods").getByRole("button",{name:method,exact:true}).click();if(method==="Credit"){await page.waitForFunction(()=>document.activeElement?.getAttribute("role")==="combobox");await page.getByRole("combobox").fill("QA Checkout");await page.getByRole("option",{name:/QA Checkout Member/}).click();}await page.waitForFunction(()=>!document.querySelector(".fc-footer button:last-child")?.disabled);}
async function measuredDoubleClick(){
  await primary().evaluate(button=>{window.__checkoutFeedback=null;button.addEventListener("pointerdown",()=>{const start=performance.now();const observer=new MutationObserver(()=>{if(button.disabled||button.getAttribute("aria-busy")==="true"){observer.disconnect();requestAnimationFrame(()=>{window.__checkoutFeedback=performance.now()-start;});}});observer.observe(button,{attributes:true,subtree:true});},{once:true});});
  await primary().dblclick({delay:25});await page.waitForFunction(()=>window.__checkoutFeedback!=null);report.feedback.push(+((await page.evaluate(()=>window.__checkoutFeedback)).toFixed(1)));
}
try{
  browser=await chromium.launch({executablePath:"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",headless:true});
  for(const width of [1440,375,414])for(const theme of ["light","dark"])for(const method of ["Cash","UPI","Credit","Split"]){
    seed();const s=await session({width,theme,video:width===1440&&theme==="light"&&method==="Split"});await open(s);let posts=0;
    await page.route("**/sessions/checkout/t1?*",async route=>{posts++;await new Promise(r=>setTimeout(r,250));await route.continue();});
    const trace=["End"],changeExample=width===375&&theme==="dark";
    if(method!=="Cash"){await choose(method);trace.push(method);if(method==="Credit")trace.push("Member match");}
    if(method==="Cash"&&changeExample){await page.getByRole("textbox",{name:"Cash tendered",exact:true}).fill("500");trace.push("Cash tendered field");}
    if(method==="UPI"&&width===1440&&theme==="light"){await page.getByRole("textbox",{name:"UPI reference",exact:true}).fill("QA-UPI-3");trace.push("Optional UPI reference field");}
    if(method==="Split"){await page.getByRole("textbox",{name:"Cash portion",exact:true}).fill("100");trace.push("Cash portion field");if(changeExample){await page.getByRole("textbox",{name:"Cash tendered",exact:true}).fill("200");trace.push("Cash tendered field");}}
    await capture(`checkout-${method.toLowerCase()}`,theme,width);
    const response=page.waitForResponse(r=>new URL(r.url()).pathname==="/sessions/checkout/t1"&&r.request().method()==="POST");
    await measuredDoubleClick();const receipt=await(await response).json();assert.equal(receipt.tot,300);assert.equal(receipt.payment_method,method);assert.equal(receipt.payment_status,method==="Credit"?"credit":"paid");assert.equal(posts,1);
    await page.getByRole("article",{name:"Receipt preview"}).waitFor();await capture(`receipt-${method.toLowerCase()}`,theme,width);
    const saved=counts();assert.equal(saved.transactions,1);assert.equal(saved.payments,method==="Credit"?0:1);assert.equal(saved.credits,method==="Credit"?1:0);assert.equal(saved.debt,method==="Credit"?300:0);assert.equal(saved.collected,method==="Credit"?0:300);
    if(method==="Cash")assert.equal(receipt.payment_details[0].change,changeExample?200:0);
    if(method==="Split")assert.deepEqual(receipt.payment_split,[{method:"Cash",amount:100},{method:"UPI",amount:200}]);
    trace.push("Confirm payment","Next");
    report.flows.push({width,theme,method,posts,receiptTotal:receipt.tot,ledger:saved,taps:trace.length,trace,basis:"Successful control activations plus explicit field-focus equivalents; text entry separate. Deliberate disabled second confirm click is recorded as duplicate-submission test, not a normal task step."});
    if(width===1440&&theme==="light"&&method==="Split"){
      report.recording=await page.video().path();
      await page.evaluate(()=>{window.__receiptActions={};window.print=()=>window.__receiptActions.print=true;window.open=url=>{window.__receiptActions.whatsapp=url;return null;};Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:async text=>{window.__receiptActions.copy=text;}}});Object.defineProperty(navigator,"share",{configurable:true,value:async data=>{window.__receiptActions.share=data.text;}});});
      for(const label of ["Print receipt","Copy receipt text","Share receipt","WhatsApp receipt text"])await page.getByRole("button",{name:label,exact:true}).click();
      const actions=await page.evaluate(()=>window.__receiptActions);assert.ok(actions.print);assert.match(actions.copy,/Cash: Rs 100/);assert.match(actions.share,/UPI: Rs 200/);assert.ok(decodeURIComponent(actions.whatsapp).includes("change: Rs 0"));report.receiptActions={printCallback:true,copyPayload:true,sharePayload:true,whatsappText:true,scope:"Browser API calls stubbed; no actual printing or external message"};
      await page.emulateMedia({media:"print"});await page.screenshot({path:out+"/print-preview.png",animations:"disabled"});assert.equal(await page.locator(".fc-receipt").evaluate(n=>getComputedStyle(n).visibility),"visible");
      const printed=PNG.sync.read(await fs.readFile(out+"/print-preview.png"));let ink=0,white=0;for(let i=0;i<printed.data.length;i+=4){if(Math.max(printed.data[i],printed.data[i+1],printed.data[i+2])<120)ink++;if(Math.min(printed.data[i],printed.data[i+1],printed.data[i+2])>240)white++;}assert.ok(ink>1000,`Blank receipt print: ${ink} ink pixels`);assert.ok(white/(printed.width*printed.height)>.8);report.printPixels={ink,white,pixels:printed.width*printed.height};await page.emulateMedia({media:"screen"});
    }
    await page.getByRole("button",{name:"Next",exact:true}).click();await page.locator(".fast-checkout").waitFor({state:"hidden"});await s.context.close();
  }
  report.checks.push("Cash/UPI/Credit/Split in both themes at 1440/375/414; 24 deliberate double clicks produced one request each; all ledger totals matched");
  seed();let s=await session({width:375,theme:"dark"});await open(s);let attempt=0,keys=[];
  await page.route("**/sessions/checkout/t1?*",async route=>{keys.push(route.request().headers()["idempotency-key"]);if(attempt++===0){const r=await route.fetch();assert.equal(r.status(),200);await route.abort();}else await route.continue();});
  await primary().click();await page.getByRole("button",{name:"Retry same checkout",exact:true}).waitFor();assert.equal(counts().transactions,1);assert.ok(await page.locator(".fc-methods button").first().isDisabled());await capture("uncertain-payment","dark",375);await primary().click();await page.getByRole("article",{name:"Receipt preview"}).waitFor();assert.equal(keys[0],keys[1]);assert.equal(counts().transactions,1);assert.equal(counts().payments,1);report.lostResponse={requests:keys.length,sameKey:keys[0]===keys[1],ledger:counts()};await s.context.close();

  seed();s=await session({width:414,theme:"light"});await open(s);await page.route("**/sessions/checkout/t1?*",route=>route.fulfill({status:404,json:{detail:"Local old-backend simulation"}}));await primary().click();await page.getByText("Checkout update is not ready. Nothing was charged.",{exact:true}).waitFor();assert.equal(counts().transactions,0);report.checks.push("Unsupported backend 404: no legacy fallback, no charge, explicit feedback");await s.context.close();

  seed();s=await session({width:375,theme:"light",role:"admin"});await open(s);await page.getByRole("button",{name:"10%",exact:true}).click();await page.waitForFunction(()=>document.activeElement?.getAttribute("aria-label")==="Discount reason");await page.getByRole("textbox",{name:"Discount reason",exact:true}).fill("QA approved service discount");await page.waitForFunction(()=>document.querySelector(".fc-total strong")?.textContent.includes("270"));await primary().click();await page.getByRole("article",{name:"Receipt preview"}).waitFor();assert.equal(counts().collected,270);report.checks.push("Owner 10% discount reprices before payment, auto-focuses required reason, collected 270");await s.context.close();

  seed("rate");s=await session({width:414,theme:"dark"});await open(s);await choose("Credit");await page.waitForFunction(()=>document.querySelector(".fc-total strong")?.textContent.includes("240"));assert.ok(await page.getByText(/Member rate/).isVisible());await primary().click();await page.getByRole("article",{name:"Receipt preview"}).waitFor();assert.equal(counts().debt,240);report.checks.push("Member-rate recalculation explicitly shown before Credit; debt uses revised 240 total");await s.context.close();

  seed();s=await session({width:375,theme:"dark"});await open(s);assert.ok(await page.getByRole("button",{name:"10%",exact:true}).isDisabled());await page.getByRole("textbox",{name:"Cash tendered",exact:true}).fill("299");assert.ok(await primary().isDisabled());await page.getByRole("textbox",{name:"Cash tendered",exact:true}).fill("500");await page.getByRole("button",{name:/Adjust Time/}).click();await page.getByRole("spinbutton",{name:"Total paused minutes",exact:true}).fill("2");await page.getByRole("combobox",{name:"Time adjustment reason",exact:true}).selectOption("pause_not_logged");assert.ok(await primary().isDisabled());await page.getByRole("button",{name:"Apply Change",exact:true}).click();await page.waitForFunction(()=>document.querySelector(".fc-total strong")?.textContent.includes("296"));await page.waitForFunction(()=>!document.querySelector(".fc-footer button:last-child").disabled);await primary().click();await page.getByRole("article",{name:"Receipt preview"}).waitFor();assert.equal(counts().collected,296);report.checks.push("Staff discount denied; short cash disabled; trusted Staff time edit applies, clears dirty guard and saves 296");await s.context.close();

  seed();s=await session({width:414,theme:"light",role:"admin"});await open(s);await choose("Split");await page.getByRole("textbox",{name:"Cash portion",exact:true}).fill("100");await primary().click();await page.getByRole("button",{name:"Next",exact:true}).click();await page.goto(base+"/sales");await page.getByRole("button",{name:/Open receipt/}).first().waitFor();assert.equal(await page.getByText("Some payment methods are unspecified",{exact:true}).count(),0);await page.getByRole("textbox",{name:"Search sales",exact:true}).fill("UPI");await page.getByRole("button",{name:/Open receipt/}).first().click();await page.getByRole("article",{name:"Receipt preview"}).waitFor();assert.match(await page.locator(".fc-receipt").innerText(),/Cash.*100/s);assert.match(await page.locator(".fc-receipt").innerText(),/UPI.*200/s);report.checks.push("Owner Sales reprint preserves split details; UPI search finds split receipt and no unspecified-payment warning");await s.context.close();

  seed("hold");s=await session({width:414,theme:"dark"});page=s.page;await page.goto(base+"/live-floor");await page.locator(".lf-table-card").filter({has:page.locator(".lf-table-card-head strong",{hasText:/^T1$/})}).getByRole("button",{name:"End",exact:true}).click();await page.getByRole("button",{name:"Review held orders",exact:true}).waitFor();assert.ok(await primary().isDisabled());await capture("held-order-blocked","dark",414);await page.getByRole("button",{name:"Review held orders",exact:true}).click();await page.locator(".lf-food-modal").waitFor();assert.equal(counts().transactions,0);report.checks.push("Unsent hold blocks close and returns directly to ordering without charging held food");await s.context.close();
  assert.deepEqual(report.errors,[]);
  for(const theme of ["light","dark"]){seed("sharing");s=await session({width:414,theme});await open(s);const allocation=page.getByRole("region",{name:"Player allocation",exact:true});await allocation.waitFor();assert.ok((await allocation.innerText()).includes("QA Player A"));assert.ok((await allocation.innerText()).includes("QA Player B"));await capture("sharing-allocation",theme,414);await s.context.close();}
  report.checks.push("Existing Sharing player allocation remains visible in both themes without changing billing math");
  seed();s=await session({width:375,theme:"light"});await open(s);await page.getByRole("combobox").fill("9876509999");assert.ok(await primary().isDisabled());await page.getByRole("button",{name:"Clear customer",exact:true}).click();await page.getByRole("combobox").fill("QA Walk In");await page.getByRole("button",{name:"Use guest name · QA Walk In",exact:true}).click();await page.waitForFunction(()=>!document.querySelector(".fc-footer button:last-child").disabled);await primary().click();await page.getByRole("article",{name:"Receipt preview"}).waitFor();assert.match(await page.locator(".fc-receipt").innerText(),/QA Walk In/);report.checks.push("Unselected member-search text cannot silently become a guest name; guest naming remains explicit and optional");await s.context.close();
}catch(error){report.error=error.stack;if(page&&!page.isClosed())await page.screenshot({path:out+"/failure.png"}).catch(()=>{});throw error;}
finally{for(const c of contexts)await c.close().catch(()=>{});if(browser)await browser.close();report.cleanup=seed("cleanup");await fs.writeFile(out+"/results.json",JSON.stringify(report,null,2)+"\n");console.log(JSON.stringify({flows:report.flows.length,captures:report.captures.length,feedback:report.feedback,checks:report.checks,error:report.error,cleanup:report.cleanup.totalRows}));}
