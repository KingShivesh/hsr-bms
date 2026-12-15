import test from "node:test";
import assert from "node:assert/strict";
import { attentionRows, bookingTimestamp } from "../src/features/counter/attentionModel.js";
import { createFeedbackEngine } from "../src/features/counter/feedbackEngine.js";

const now=Date.parse("2026-12-15T12:00:00Z");
const sample=()=>({receivedAt:now,tables:{generated_at:now,active_sessions:[
  {session_key:"a",table_id:"t1",elapsed_seconds:177*60,paused:false},
  {session_key:"b",table_id:"t2",elapsed_seconds:60*60,paused:true,paused_at:now-20*60000}]},
  bookings:[{id:1,table_id:"t4",status:"booked",booking_time:"2026-12-15T17:38:00",customer_name:"QA Guest"}],
  menu:{Tea:{available:true,low_stock:true},Unavailable:{available:false,low_stock:true}}});
test("all four operational heads-up types use stable metadata, no money arithmetic",()=>{const rows=attentionRows(sample(),{overtimeThresholdMinutes:180},now);assert.deepEqual(rows.map(x=>x.kind),["pause","limit","booking","stock"]);assert.match(rows[1].title,/3m/);assert.match(rows[2].title,/8m/);assert.ok(rows.every(row=>!Object.hasOwn(row,"amount")));});
test("disabled/missing overtime setting never invents a time limit",()=>{for(const config of [null,{}, {overtimeThresholdMinutes:0}])assert.ok(!attentionRows(sample(),config,now).some(row=>row.kind==="limit"));});
test("near threshold becomes existing overtime reminder territory, not duplicated by tray",()=>{const data=sample();assert.ok(attentionRows(data,{overtimeThresholdMinutes:180},now+2*60000).some(row=>row.kind==="limit"));data.tables.active_sessions[0].elapsed_seconds=180*60;assert.ok(!attentionRows(data,{overtimeThresholdMinutes:180},now).some(row=>row.kind==="limit"));});
test("long pause requires a real paused timestamp, and stops on resume",()=>{const data=sample();data.tables.active_sessions[1].paused=false;assert.ok(!attentionRows(data,{},now).some(row=>row.kind==="pause"));data.tables.active_sessions[1].paused=true;data.tables.active_sessions[1].paused_at=now-14*60000;assert.ok(!attentionRows(data,{},now).some(row=>row.kind==="pause"));});
test("booking timestamps use IST for naive legacy strings; offsets honored",()=>{assert.equal(bookingTimestamp("2026-12-15T17:38:00"),Date.parse("2026-12-15T12:08:00Z"));assert.equal(bookingTimestamp("2026-12-15 17:38:00"),bookingTimestamp("2026-12-15T17:38:00+05:30"));assert.ok(Number.isNaN(bookingTimestamp("bad")));});
test("cancelled, old and far-future bookings do not raise arriving alerts",()=>{for(const patch of [{status:"cancelled"},{booking_time:"bad"},{booking_time:"2026-12-15T17:00:00"},{booking_time:"2026-12-15T18:00:00"}]){const data=sample();Object.assign(data.bookings[0],patch);assert.ok(!attentionRows(data,{},now).some(row=>row.kind==="booking"));}});
test("stock warnings reflect only the real manual flag on available items",()=>{const data=sample();data.menu.Tea.low_stock=false;assert.ok(!attentionRows(data,{},now).some(row=>row.kind==="stock"));});
test("stale timer lookahead is bounded at 90 seconds",()=>{assert.deepEqual(attentionRows(sample(),{},now+90000),attentionRows(sample(),{},now+3600000));});

function output({muted=false,reduced=false,unsupported=false}={}){
  const counts={audio:0,vibration:0,closed:0,disconnected:0};let allowed=!muted,time=0;
  class Audio {state="running";currentTime=0;destination={};createOscillator(){return{frequency:{},connect(){},disconnect(){counts.disconnected++;},start(){counts.audio++;},stop(){this.onended?.();}};}createGain(){return{gain:{setValueAtTime(){},exponentialRampToValueAtTime(){}},connect(){},disconnect(){counts.disconnected++;}};}close(){counts.closed++;return Promise.resolve();}}
  const engine=createFeedbackEngine({AudioContext:unsupported?undefined:Audio,vibrate:()=>counts.vibration++,allowed:()=>allowed,reducedMotion:()=>reduced,now:()=>time});
  return {engine,counts,mute:()=>allowed=false,advance:()=>time+=200};
}
test("muted output allocates no audio context or haptic",async()=>{const x=output({muted:true});await x.engine.play("payment","a");assert.equal(x.counts.audio+x.counts.vibration,0);});
test("opt-in plays once per saved receipt, disconnects nodes and closes context",async()=>{const x=output();await x.engine.play("payment","a");x.advance();await x.engine.play("payment","a");assert.equal(x.counts.audio,1);assert.equal(x.counts.vibration,1);assert.equal(x.counts.disconnected,2);x.engine.close();assert.equal(x.counts.closed,1);});
test("rapid add tones coalesce; confirmed payment is not lost behind a recent add",async()=>{const x=output();await x.engine.play("add");await x.engine.play("add");assert.equal(x.counts.audio,1);await x.engine.play("payment","b");assert.equal(x.counts.audio,2);});
test("reduced motion suppresses vibration; sound and unsupported APIs stay non-blocking",async()=>{const x=output({reduced:true});await x.engine.play();assert.equal(x.counts.audio,1);assert.equal(x.counts.vibration,0);const y=output({unsupported:true});await y.engine.play();assert.equal(y.counts.audio,0);y.engine.close();});
test("mute and unmount during asynchronous unlock suppress late output",async()=>{let resume;class Audio {state="suspended";resume(){return new Promise(r=>resume=r);}close(){return Promise.resolve();}}let vibration=0;const engine=createFeedbackEngine({AudioContext:Audio,vibrate:()=>vibration++,allowed:()=>true,reducedMotion:()=>false});const p=engine.play();engine.close();resume();await p;assert.equal(vibration,0);});
