import fs from "node:fs/promises";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { scanRenderedContrast } from "./rendered-contrast.mjs";
const stage = process.argv[2] || "before", port = stage === "before" ? 5200 : 5199;
assert.ok(["before", "after"].includes(stage));
const out = "../docs/pos-fast-checkout-phase-3/comparison";
await fs.mkdir(out, { recursive: true });
const r = await fetch("http://127.0.0.1:8019/auth/login", { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({username:"admin",password:"admin123"}) });
assert.ok(r.ok); const auth = await r.json(), rows=[];
const browser=await chromium.launch({executablePath:"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",headless:true});
try {
  for(const width of [1440,375,414]) for(const theme of ["light","dark"]){
    const context=await browser.newContext({viewport:{width,height:width===1440?1000:width===375?812:896},reducedMotion:"reduce",hasTouch:width<768,isMobile:width<768});
    await context.addInitScript(({auth,theme})=>{for(const k of ["token","role","username"]) localStorage.setItem(k,auth[k]);localStorage.setItem("theme",theme);},{auth,theme});
    await context.route("**/*",route=>{const q=route.request(),u=new URL(q.url());if(!["127.0.0.1","localhost"].includes(u.hostname))return route.abort();if(u.pathname==="/events/stream")return route.fulfill({status:503,json:{detail:"Local polling-only QA"}});return ["GET","HEAD","OPTIONS"].includes(q.method())||u.pathname.includes("/checkout-preview/")?route.continue():route.abort();});
    const p=await context.newPage();p.setDefaultTimeout(15000);
    await p.goto(`http://127.0.0.1:${port}/live-floor`);
    const card=p.locator(".lf-table-card").filter({has:p.locator(".lf-table-card-head strong",{hasText:/^T1$/})});
    await card.getByRole("button",{name:"End",exact:true}).click();
    await p.locator(stage==="before"?".checkout-total-card":".fc-total").waitFor();
    await p.evaluate(()=>document.fonts.ready);
    await p.screenshot({path:`${out}/${stage}-checkout-${theme}-${width}.png`,animations:"disabled"});
    const geometry=await p.evaluate(()=>({overflow:document.documentElement.scrollWidth-innerWidth,body:document.querySelector(".checkout-panel .ui-overlay-body").getBoundingClientRect().toJSON(),payment:[...document.querySelectorAll(".checkout-payment-grid,.fc-methods")].map(x=>x.getBoundingClientRect().toJSON()),primary:[...document.querySelectorAll(".checkout-actions-sticky button,.fc-footer button")].map(x=>({text:x.textContent,...x.getBoundingClientRect().toJSON()}))}));
    const contrast=stage==="after"?await scanRenderedContrast(p,{theme,route:"/live-floor",state:"checkout",minimumContrast:4.5,includeDisabled:true,viewportOnly:true}):[];
    rows.push({stage,width,theme,...geometry,contrast});
    if(stage==="after"){assert.equal(geometry.overflow,0);assert.deepEqual(contrast,[]);}
    await context.close();
  }
}finally{await browser.close();await fs.writeFile(`${out}/${stage}-measurements.json`,JSON.stringify(rows,null,2)+"\n");}
console.log(JSON.stringify(rows));
