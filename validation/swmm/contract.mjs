// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {profileEligible,indexReply,inspect,session,qualify} from './session.mjs';

const input=await readFile(new URL('../../docs/reviews/consolidated-enhancement/evidence/swmm-dynamic-control/dynamic-control.inp',import.meta.url));
const datum='Synthetic local datum';
const model=await qualify(input,datum);
const frame=()=>({
  run:1,hash:model.hash,datum,engine:52004,steps:721,failedSteps:0,warnings:0,continuity:-0.35,
  time:Float64Array.from({length:359},(_,i)=>model.first+i*model.step),
  columns:model.assets.map(asset=>({...asset,values:new Float64Array(359).fill(asset.kind==='link'?-0.05:1.1)}))
});
const index=indexReply(frame(),1,model);
assert.equal(index.sample('link','C1',model.first),-0.05);
assert.equal(index.sample('node','C1',model.first),null);
assert.equal(index.sample('node','J1',model.first+1),null);
assert.equal(index.sample('node','J1',model.first-model.step),null);
assert.equal(index.sample('node','J1',model.first+359*model.step),null);
for(const change of [
  x=>x.steps=0,x=>x.failedSteps=-1,x=>x.failedSteps=722,x=>x.steps=model.maxSteps+1,
  x=>delete x.hash,x=>x.hash='0'.repeat(64),x=>x.run++,x=>x.engine--,x=>x.datum='other',x=>x.time[1]=x.time[0],x=>x.time[0]++,
  x=>x.columns.pop(),x=>x.columns[0].units='ft',x=>x.columns[2].from='OUT',
  x=>x.columns[0].values[0]=NaN,x=>x.columns[0].kind='link',x=>x.columns[1].id='J1',
  x=>x.columns[0].values=new Float64Array(1),x=>x.continuity=Infinity,
  x=>x.error=true,x=>delete x.columns[1],x=>x.columns=new Array(model.assets.length)
]){
  const reply=frame();change(reply);
  assert.throws(()=>indexReply(reply,1,model));
}
for(const edit of [s=>s+'\n[FILES]',s=>s.replace('CMS','GPM'),s=>s.replace('00:00:10','00:00:00'),
  s=>s.replace('[TIMESERIES]','[TIMESERIES]\nINFLOW FILE "external.dat"')])
  assert.throws(()=>inspect(new TextEncoder().encode(edit(input.toString())),datum));
const workers=[];
async function started(count){
  for(let i=0;i<100&&workers.length<count;i++)await new Promise(resolve=>setTimeout(resolve,2));
  assert.equal(workers.length,count);
}
const runner=session(()=>{
  const w={terminate(){this.closed=true;},postMessage(){}};
  workers.push(w);return w;
});
const first=runner.start(input,datum);
await started(1);
const second=runner.start(input,datum);
await assert.rejects(first,{name:'AbortError'});
await started(2);
workers[0].onmessage({data:frame()});
workers[1].onmessage({data:frame()});
await assert.rejects(second,/stale/);
const third=runner.start(input,datum);
await started(3);
workers[2].onmessage({data:{...frame(),run:3}});
assert.equal((await third).run,3);
assert(workers.every(w=>w.closed));
const interrupted=runner.start(input,datum);
runner.cancel();
await assert.rejects(interrupted,{name:'AbortError'});
const modified=Buffer.from(input.toString().replace('0.020','0.021'));
assert.doesNotThrow(()=>inspect(modified,datum));
await assert.rejects(runner.start(modified,datum),/Unqualified/);
assert.equal(workers.length,3);
console.log('PASS signed typed samples, time boundaries, malformed replies, supersession, stale run and recovery');
const reverse=await readFile(new URL('../../docs/reviews/consolidated-enhancement/evidence/swmm-dynamic-control/reversal.inp',import.meta.url));
const route=inspect(reverse,datum).routes[0].pipes;
assert.deepEqual(route.map(pipe=>pipe.id),['C1','C2']);
assert.deepEqual(route.map(pipe=>pipe.icm.conduit_length),[100,80]);
assert.deepEqual(route.map(pipe=>[pipe.icm.us_invert,pipe.icm.ds_invert]),[[0.4,0.25],[0.2,0]]);
for(const boundary of ['J1     OUT','J2     J1','J2     Missing'])
  assert.throws(()=>inspect(Buffer.from(reverse.toString().replace('J2     OUT',boundary)),datum));

// Reject before creating a worker or requesting runtime assets.
let launches=0;
const guarded=session(()=>{launches++;throw Error('Unexpected worker launch');});
const mutations=[
  ['[TITLE]','\ufeff[TITLE]'],['J1    1.0','J1    -1.0'],['J1    1.0','J1    0.0003'],
  ['J1    1.0','J1    100.0'],
  ['FLOW_UNITS','FLOW_UN'],['FLOW_UNITS','FLOW_UNITS CMS\nFLOW_UNITS'],
  ['[OPTIONS]','[OPTIONS]\nVARIABLE_STEP 0.8'],['THREADS               1','THREADS 8'],
  ['ROUTING_STEP          00:00:05','ROUTING_STEP 00:00:00'],
  ['ROUTING_STEP          00:00:05','ROUTING_STEP 00:00:11'],
  ['END_DATE             01/01/2000','END_DATE 12/31/2099'],
  ['END_DATE             01/01/2000','END_DATE 02/30/2000'],
  ['NODES  ALL','NODES  NONE'],['LINKS  ALL','LINKS ALL\nLINKS ALL'],
  ['[REPORT]','[REPORT]\nLID x y file.txt'],['[REPORT]','[FILES]\nUSE HOTSTART a\n[REPORT]'],
  ['[TITLE]','[TIT]'],['[TITLE]','[Title]\n[TITLE]'],
  ['[JUNCTIONS]','[JUNCTIONS]\nj1 1 3 0 0 0'],
  ['J1    1.0','J1    0x10'],['J1    1.0','J1    Infinity'],
  ['0.013','-0.013'],['0.013','0.013 0'],['CIRCULAR','CIRC'],
  ['0.5    0    0    0    1','0.5 0 0 0 2'],
  ['FREE        NO','FIXED 0 NO'],['FREE        NO','TIMESERIES STAGE NO'],
  ['INFLOW  00:10','INFLOW  00:00'],['INFLOW  00:10','INFLOW  00:45'],
  ['INFLOW  00:10','INFLOW  FILE'],['INFLOW  00:10','INFLOW  FI'],
  ['INFLOW  00:10','inflow  00:10'],['INFLOW  00:10','UNKNOWN 00:10'],
  ['INFLOW  01:00','INFLOW  00:59'],['INFLOW  00:00','INFLOW  00:01'],
  ['FLOW   INFLOW','FLOW   missing'],['FLOW   INFLOW','FLOW   INFLOW FILE'],
  ['[INFLOWS]','[COORDINATES]\nOTHER 1 2\n[INFLOWS]'],
  ['[INFLOWS]','[COORDINATES]\nJ1 1 2\nJ1 2 3\n[INFLOWS]']
];
for(const [original,replacement] of mutations){
  const modified=input.toString().replace(original,replacement);
  assert.notEqual(modified,input.toString());
  await assert.rejects(guarded.start(Buffer.from(modified),datum),replacement);
}
assert.equal(launches,0);
console.log('PASS',mutations.length,'invalid INP controls rejected before launch');

// The maximum configured step alone would allow this 72 h, two-link case.
// At the 0.5 s adaptive floor it exceeds one million link-steps.
const longCase=reverse.toString().replace('END_DATE             01/01/2000','END_DATE             01/04/2000')
  .replaceAll('01:00  ','72:00  ').replace('STAGE 01:00 ','STAGE 72:00 ');
await assert.rejects(guarded.start(Buffer.from(longCase),datum),/routing work limit/);
assert.equal(launches,0);

const branch=await readFile(new URL('../../docs/reviews/consolidated-enhancement/evidence/swmm-dynamic-control/branched.inp',import.meta.url),'utf8');
const {routes}=inspect(Buffer.from(branch),datum);
assert.deepEqual(routes.map(r=>[r.destination,...r.pipes.map(p=>p.id)]),[['EAST','C1','C3'],['OUT','C1','C2']]);
for(const [before,after] of [
  ['J2 EAST','J2 OUT'],['J2 EAST','J2 J1'],['J2 EAST','EAST J2'],
  ['EAST  0.05','OUT 0.05'],['EAST  0.05 FREE','EAST  0.05 FIXED'],
  ['[JUNCTIONS]','[JUNCTIONS]\nJ3 0.05 3 0 0 0']
]){
  const changed=branch.replace(before,after);
  assert.notEqual(changed,branch);
  await assert.rejects(guarded.start(Buffer.from(changed),datum));
}
assert.equal(launches,0);
console.log('PASS branched paths and six invalid branch controls');

const rain=await readFile(new URL('../../docs/reviews/consolidated-enhancement/evidence/swmm-dynamic-control/rain.inp',import.meta.url),'utf8');
assert.equal(inspect(Buffer.from(rain),datum).rain,true);
for(const [before,after] of [
  ['RAIN 00:10 12',''],['RAIN 00:25 0',''],['RAIN 00:10 12','RAIN 00:10 -1'],
  ['TIMESERIES RAIN','FILE private.dat'],['INTENSITY','VOLUME'],['G J1','G J2'],
  ['0:05 1.0','0:15 1.0'],['S G J1 1 100','S G J1 1 99'],
  ['[INFILTRATION]','[INFLOWS]'],['[SUBAREAS]','[SUBAREAS]\nS 0.012 0.10 0 0 100 OUTLET']
]){
  const changed=rain.replace(before,after);
  assert.notEqual(changed,rain);
  await assert.rejects(guarded.start(Buffer.from(changed),datum));
}
assert.equal(launches,0);
console.log('PASS ten malformed or unsupported rainfall controls rejected before launch');

const pervious=await readFile(new URL('../../docs/reviews/consolidated-enhancement/evidence/swmm-dynamic-control/pervious.inp',import.meta.url),'utf8');
const surfaceModel=await qualify(Buffer.from(pervious),datum);
assert.equal(surfaceModel.mixed,true);
const surfaceReply=frame();
surfaceReply.runoffError=0;surfaceReply.hash=surfaceModel.hash;
surfaceReply.columns=surfaceModel.assets.map(asset=>({...asset,values:new Float64Array(359)}));
surfaceReply.columns.find(asset=>asset.kind==='infiltration').values[0]=6;
assert.throws(()=>indexReply(surfaceReply,1,surfaceModel),/infiltration balance/);
for(const [before,after] of [
  ['INFILTRATION         HORTON',''],['HORTON','GREEN_AMPT'],['CONSTANT 0','CONSTANT 1'],
  ['[EVAPORATION]\nCONSTANT 0',''],['S 15 15','S 15 5'],['S G J1 1 50','S G J1 1 100'],
  ['100 OUTLET','100 PERVIOUS'],['RAIN 00:05 12','RAIN 00:05 16']
]){
  const changed=pervious.replace(before,after);
  assert.notEqual(changed,pervious);
  await assert.rejects(guarded.start(Buffer.from(changed),datum));
}
assert.equal(launches,0);
console.log('PASS invalid surface controls and inconsistent infiltration reply rejected');

const replyForProfile=frame();
const indexed=indexReply(replyForProfile,1,model);
const original=indexed.sample('node','J1',model.first);
replyForProfile.columns[0].values[0]=12345;
assert.equal(indexed.sample('node','J1',model.first),original);
for(const continuity of [-1,1,-1.01,1.01,NaN])assert(!profileEligible({...indexed,continuity}));
for(const continuity of [-0.999,0,0.999])assert(profileEligible({...indexed,continuity}));
assert(!profileEligible({...indexed,warnings:1}));
assert(!profileEligible({...indexed,converged:false}));
console.log('PASS dense owned columns and strict continuity, warning and convergence gates');

for(const runoffError of [-0.5,0.5,NaN,undefined])assert(!profileEligible({...indexed,rain:true,runoffError}));
for(const runoffError of [-0.499,0,0.499])assert(profileEligible({...indexed,rain:true,runoffError}));

for(const [kind,value] of [['rainfall',-1],['rainfall',13],['runoff',-1]]){
  const altered=structuredClone(surfaceReply);
  altered.columns.find(c=>c.kind===kind).values[0]=value;
  assert.throws(()=>indexReply(altered,1,surfaceModel),/Invalid saved surface/);
}
