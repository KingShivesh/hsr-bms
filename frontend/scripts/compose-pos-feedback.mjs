import fs from "node:fs/promises";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { PNG } from "pngjs";

const out="../docs/pos-feedback-phase-4";
await fs.mkdir(`${out}/comparison`,{recursive:true});
async function tile(paths,columns,destination){
  const images=await Promise.all(paths.map(async p=>PNG.sync.read(await fs.readFile(p))));
  const {width,height}=images[0];assert.ok(images.every(x=>x.width===width&&x.height===height));
  const sheet=new PNG({width:width*columns,height:height*Math.ceil(images.length/columns)});
  images.forEach((image,index)=>PNG.bitblt(image,sheet,0,0,width,height,index%columns*width,Math.floor(index/columns)*height));
  await fs.writeFile(destination,PNG.sync.write(sheet));
}
for(const width of [1440,375,414])await tile(["light","dark"].flatMap(theme=>["before","after"].map(stage=>`${out}/${stage}/floor-${theme}-${width}.png`)),2,`${out}/comparison/floor-${width}.png`);
for(const name of ["attention-expanded","feedback-enabled","ticket-loading"])await tile(["light","dark"].map(theme=>`${out}/after/${name}-${theme}-414.png`),2,`${out}/comparison/${name}-414.png`);
const baseline="a601668aab49106b0cea5be3c73b167befe1c05e",hash=b=>createHash("sha256").update(b).digest("hex");
const preservation={baseline,sources:[],fonts:[],backendUnchanged:true};
for(const source of ["src/main.jsx","src/index.css","src/style.css","src/design-tokens.css","src/table-states.css","src/presentation.css"]){
  const current=await fs.readFile(source),before=execFileSync("git",["show",`${baseline}:frontend/${source}`]);assert.ok(current.equals(before),source);preservation.sources.push({source,unchanged:true,sha256:hash(current)});
}
execFileSync("git",["diff","--exit-code",baseline,"--","backend"]);
const approved=JSON.parse(await fs.readFile("../docs/pos-fast-checkout-phase-3/comparison/preservation.json"));
for(const font of approved.fonts){const sha256=hash(await fs.readFile("/private/tmp/hsr-pos4-dist"+font.path));assert.equal(sha256,font.sha256);preservation.fonts.push({path:font.path,sha256,unchanged:true});}
await fs.writeFile(`${out}/comparison/preservation.json`,JSON.stringify(preservation,null,2)+"\n");
const results={};
for(const stage of ["before","after"]){const report=JSON.parse(await fs.readFile(`${out}/${stage}-results.json`));results[stage]={captures:report.captures.length,feedback:{},geometry:report.captures.filter(c=>c.name==="floor").map(c=>({width:c.width,theme:c.theme,topbarHeight:c.topbar.height,attentionHeight:c.attention?.height||0}))};for(const name of new Set(report.feedback.map(r=>r.name))){const values=report.feedback.filter(r=>r.name===name).map(r=>r.ms).sort((a,b)=>a-b);results[stage].feedback[name]={count:values.length,min:values[0],max:values.at(-1),median:values[Math.floor(values.length/2)]};}}
await fs.writeFile(`${out}/comparison/measurements.json`,JSON.stringify(results,null,2)+"\n");
console.log(JSON.stringify({unalteredScreenshotTiles:true,fontHashes:preservation.fonts.length,sharedSources:preservation.sources.length,backendUnchanged:true,results}));
