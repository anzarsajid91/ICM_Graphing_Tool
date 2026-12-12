// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {indexReply,inspect,session} from './session.mjs';

const input=await readFile(new URL('../../docs/reviews/consolidated-enhancement/evidence/swmm-dynamic-control/dynamic-control.inp',import.meta.url));
const datum='Synthetic local datum';
const model=inspect(input,datum);
const frame=()=>({
  run:1,datum,engine:52004,converged:true,warnings:0,continuity:-0.35,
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
  x=>x.run++,x=>x.engine--,x=>x.datum='other',x=>x.time[1]=x.time[0],x=>x.time[0]++,
  x=>x.columns.pop(),x=>x.columns[0].units='ft',x=>x.columns[2].from='OUT',
  x=>x.columns[0].values[0]=NaN,x=>x.columns[0].kind='link',x=>x.columns[1].id='J1',
  x=>x.columns[0].values=new Float64Array(1),x=>x.continuity=Infinity
]){
  const reply=frame();change(reply);
  assert.throws(()=>indexReply(reply,1,model));
}
for(const edit of [s=>s+'\n[FILES]',s=>s.replace('CMS','GPM'),s=>s.replace('00:00:10','00:00:00'),
  s=>s.replace('[TIMESERIES]','[TIMESERIES]\nINFLOW FILE "external.dat"')])
  assert.throws(()=>inspect(new TextEncoder().encode(edit(input.toString())),datum));
const workers=[];
const runner=session(()=>{
  const w={terminate(){this.closed=true;},postMessage(){}};
  workers.push(w);return w;
});
const first=runner.start(input,datum);
const second=runner.start(input,datum);
await assert.rejects(first,{name:'AbortError'});
workers[0].onmessage({data:frame()});
workers[1].onmessage({data:frame()});
await assert.rejects(second,/stale/);
const third=runner.start(input,datum);
workers[2].onmessage({data:{...frame(),run:3}});
assert.equal((await third).run,3);
assert(workers.every(w=>w.closed));
console.log('PASS signed typed samples, time boundaries, malformed replies, supersession, stale run and recovery');
const reverse=await readFile(new URL('../../docs/reviews/consolidated-enhancement/evidence/swmm-dynamic-control/reversal.inp',import.meta.url));
const route=inspect(reverse,datum).pipes;
assert.deepEqual(route.map(pipe=>pipe.id),['C1','C2']);
assert.deepEqual(route.map(pipe=>pipe.icm.conduit_length),[100,80]);
assert.deepEqual(route.map(pipe=>[pipe.icm.us_invert,pipe.icm.ds_invert]),[[0.4,0.25],[0.2,0]]);
for(const boundary of ['J1     OUT','J2     J1','J2     Missing'])
  assert.throws(()=>inspect(Buffer.from(reverse.toString().replace('J2     OUT',boundary)),datum));
