// SPDX-License-Identifier: AGPL-3.0-only
// Generates public synthetic qualification cases only. No user input.
import {pathToFileURL} from 'node:url';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {prepareRoute} from './canonical.mjs';
import {isProfileControl} from './session.mjs';

const folder=new URL('../../docs/reviews/consolidated-enhancement/evidence/swmm-dynamic-control/',import.meta.url);
const base=await readFile(new URL('dynamic-control.inp',folder),'utf8');
const stage=await readFile(new URL('reversal.inp',folder),'utf8');
const two=stage
  .replace('TIMESERIES STAGE NO','FREE NO').replace(/^STAGE .*\n/gm,'')
  .replaceAll('J1','00127').replaceAll('C1','00127')
  .replaceAll('J2','B.02').replaceAll('C2','east-2');
function chain(count){
  const pipes=Array.from({length:count},(_,i)=>i+1);
  return base.slice(0,base.indexOf('[JUNCTIONS]')).replace('ROUTING_STEP          00:00:05','ROUTING_STEP          00:00:01')+
    ['[JUNCTIONS]',...pipes.map(i=>'J'+i+' '+(count-i+1)/10+' 3 0 0 0'),
      '[OUTFALLS]','OUT 0 FREE NO','[CONDUITS]',
      ...pipes.map(i=>'C'+i+' J'+i+' '+(i===count?'OUT':'J'+(i+1))+' 100 0.013 0 0 0 0'),
      '[XSECTIONS]',...pipes.map(i=>'C'+i+' CIRCULAR 0.5 0 0 0 1'),
      base.slice(base.indexOf('[INFLOWS]'))].join('\n');
}
const extended=base.replaceAll('01/01/2000','02/29/2024')
  .replace('END_TIME             01:00:00','END_TIME             06:00:00')
  .replace('REPORT_STEP          00:00:10','REPORT_STEP          00:00:15')
  .replace('ROUTING_STEP          00:00:05','ROUTING_STEP          00:00:01')
  .replace('0.013   0    0    0    0','0.013   0.15 0.18 0    0')
  .replace('INFLOW  01:00','INFLOW  06:00');
const rain=await readFile(new URL('rain.inp',folder),'utf8');
const pervious=await readFile(new URL('pervious.inp',folder),'utf8');
// Lateral inflow first, but the corresponding series is last. The upstream
// and lateral inputs have distinct clocks and non-coincident peaks.
const lateral=two.replace('[INFLOWS]','[INFLOWS]\nB.02 FLOW LATERAL FLOW 1 1 0')
  .replace('[REPORT]','LATERAL 00:00 0.002\nLATERAL 00:25 0.020\nLATERAL 01:00 0.002\n[REPORT]');
// 0.012 + 0.003 m³/s over one hour delivers 54 m³, in reverse row order.
const dry=two.slice(0,two.indexOf('[INFLOWS]'))+'[DWF]\nB.02 FLOW 0.003\n00127 FLOW 0.012\n'+two.slice(two.indexOf('[REPORT]'));
const hourly=dry.replace('01:00:00','06:00:00').replace('00127 FLOW 0.012',
  '00127 FLOW 0.012 Day_A\n[PATTERNS]\nDay_A HOURLY 0.5 1.5 1 0.75 1.25 1'+
  '\nDay_A 1 1 1 1 1 1'.repeat(3));
const shared=hourly.replace('B.02 FLOW 0.003','B.02 FLOW 0.003 Day_A');
const distinct=hourly.replace('B.02 FLOW 0.003','B.02 FLOW 0.003 Side_B')
  .replace('[REPORT]','Side_B HOURLY 1.5 0.5 1 1.25 0.75 1'+' 1'.repeat(18)+'\n[REPORT]');
const split=await readFile(new URL('../swmm-hourly/split.inp',folder),'utf8');
const merge=await readFile(new URL('../swmm-hourly/merge.inp',folder),'utf8');
const cases=[base,base.replace('100    0.013','175    0.014').replace('0.5    0','0.6    0'),
  base.replaceAll('0.080','0.065'),two,two.replace('80     0.013','120    0.014'),chain(12),
  extended.replace('0.15 0.18','0.00 0.18'),extended,
  await readFile(new URL('../swmm-route/free-reversal.inp',folder),'utf8'),rain,pervious,lateral,dry,hourly,shared,distinct,split,merge,stage];
const datum='Synthetic local datum';
const digest=value=>createHash('sha256').update(value).digest('hex');
const prepared=[];
for(const text of cases){
  const input=Buffer.from(text);
  const pending=prepareRoute(input,datum);
  input.fill(0);
  const {source,mapping,solverBytes,solverHash,sourceHash}=await pending;
  assert.equal(sourceHash,digest(text));
  assert.equal(solverHash,digest(solverBytes));
  assert(!isProfileControl(solverHash));
  const normalized=new TextDecoder().decode(solverBytes);
  assert(!/00127|B\.02|east-2|Day_A|Side_B|Synthetic|INFLOW  /.test(normalized));
  const decorated=Buffer.from(text.replaceAll('\n','\r\n')+'; synthetic comment\r\n');
  const variant=await prepareRoute(decorated,datum);
  assert.notEqual(variant.sourceHash,sourceHash);
  assert.equal(variant.solverHash,solverHash);
  assert.equal((await prepareRoute(solverBytes,datum)).solverHash,solverHash);
  if(text===stage){
    assert(!normalized.includes('STAGE'));
    assert.match(normalized,/TIMESERIES S1 NO/);
    assert.match(normalized,/S1 00:25 0.65/);
    assert.match(normalized,/Q1 00:00 0.020/);
  }
  if(text===merge){
    assert.deepEqual(source.routes.map(r=>[r.merge,r.destination,...r.pipes.map(p=>p.id)]),
      [['B.02','OUT','00127','east-2'],['B.02','OUT','north-3','east-2']]);
    assert(!/NORTH|north-3/.test(normalized));
  }
  if(text===split){
    assert.deepEqual(source.routes.map(r=>[r.destination,...r.pipes.map(p=>p.id)]),
      [['WEST','00127','west-3'],['OUT','00127','east-2']]);
    assert(!/WEST|west-3/.test(normalized));
  }
  if(text===hourly){
    assert(!normalized.includes('Day_A'));
    assert.match(normalized,/N2 FLOW 0.012 H1\n\[PATTERNS\]\nH1 HOURLY 0.5 1.5/);
  }
  if(text===lateral){
    assert.match(normalized,/N1 FLOW Q1 FLOW 1 1 0\nN2 FLOW Q2 FLOW 1 1 0/);
    assert.match(normalized,/Q2 00:10 0.012/);
    assert.match(normalized,/Q1 00:25 0.020/);
    assert(!normalized.includes('LATERAL'));
  }
  if(text===two){
    assert.deepEqual(mapping.filter(m=>m.id==='00127').map(m=>m.kind),['node','link']);
    assert.deepEqual(source.routes[0].pipes.map(p=>p.id),['00127','east-2']);
  }
  prepared.push({text,normalized,mapping,solverHash,sourceHash});
}
assert.equal(new Set(prepared.map(p=>p.solverHash)).size,cases.length);
for(const text of [
  stage.replace('STAGE 01:00','STAGE 00:59'),stage.replace('STAGE 01:00','STAGE 01:01'),
  stage.replace('STAGE 00:00 0.1','STAGE FILE external.dat'),
  stage.replace('STAGE 00:25','STAGE 00:15'),stage.replaceAll('STAGE','INFLOW'),
  stage.replace('0.65','-0.01'),stage.replace('0.65','50.01'),stage.replace('STAGE NO','STAGE YES'),
  merge.replace('NORTH FLOW 0.003','B.02 FLOW 0.003'),
  merge.replace('NORTH B.02','NORTH OUT'),
  merge.replace('NORTH B.02','00127 B.02'),
  merge.replace('[JUNCTIONS]','[JUNCTIONS]\nZ 1 3 0 0 0'),
  merge.replace('[CONDUITS]','[CONDUITS]\nC4 NORTH OUT 100 0.013 0 0 0 0')
    .replace('[XSECTIONS]','[XSECTIONS]\nC4 CIRCULAR 0.5 0 0 0 1'),
  split.replace('west-3 B.02','west-3 00127'),
  split.replace('WEST 0.05 FREE NO','WEST 0.05 TIMESERIES STAGE NO')+'\n[TIMESERIES]\nSTAGE 00:00 0.1\nSTAGE 06:00 0.2',
  split.replace('west-3 B.02','west-3 AUX').replace('[JUNCTIONS]','[JUNCTIONS]\nAUX 0.12 3 0 0 0')
    .replace('[CONDUITS]','[CONDUITS]\naux-4 B.02 AUX 30 0.013 0 0 0 0')
    .replace('[XSECTIONS]','[XSECTIONS]\naux-4 CIRCULAR 0.45 0 0 0 1')
    .replace('[DWF]','[DWF]\nAUX FLOW 0.002'),
  hourly.replace('HOURLY','DAILY'),hourly.replace('HOURLY','WEEKEND'),
  hourly.replace('0.5 1.5','1.5'),hourly.replace('0.5 1.5','1 0.5 1.5'),
  hourly.replace('0.5 1.5','-1 1.5'),hourly.replace('0.5 1.5','0 1.5'),
  hourly.replace('0.5 1.5','1e2 1.5'),hourly.replace('0.5 1.5','NaN 1.5'),
  hourly.replace('0.012 Day_A','9 Day_A'),hourly.replace('0.012 Day_A','0.000001 Day_A'),
  hourly.replace('0.012 Day_A','0.012 Day_A Day_A'),hourly.replace('0.012 Day_A','0.012 day_a'),
  hourly.replace('0.012 Day_A','0.012'),hourly.replace('Day_A 1','DAY_A 1'),
  hourly.replace('Day_A 1','Day_A HOURLY 1'),hourly.replace('Day_A 1','Day_A FILE'),
  base+'\n[PATTERNS]\nA HOURLY 1',dry+'\n[PATTERNS]',
  dry.replace('0.003','0.003 PATTERN'),dry.replace('0.003','0.0000001'),
  dry.replace('0.003','0'),dry.replace('0.003','-0.003'),dry.replace('0.003','11'),
  dry.replace('B.02 FLOW','00127 FLOW'),dry.replace('00127 FLOW 0.012',''),
  dry.replace('B.02 FLOW','OUT FLOW'),dry.replace('B.02 FLOW','B.02 TSS'),
  dry+'\n[TIMESERIES]',rain+'\n[DWF]\nJ1 FLOW 0.01',base+'\n[DWF]\nJ1 FLOW 0.01',
  lateral.replace('LATERAL FLOW','INFLOW FLOW'),lateral.replace('B.02 FLOW','00127 FLOW'),
  lateral.replace('INFLOW  01:00','INFLOW  00:59'),lateral.replace('INFLOW  01:00','INFLOW  01:01'),
  lateral.replace('LATERAL 01:00','LATERAL 01:01'),lateral.replace('0.002','-0.002'),
  extended.replaceAll('06:00','07:00'),chain(13),base.replace('0.020','-0.01'),base.replace('0.080','11'),base.replace('0.013','0.001'),
  base.replace('100    0.013','0.5    0.013'),base.replace('0.5    0','6    0'),
  base.replace('01:00  ','01:02  '),base.replace('CMS','CFS'),base.replace('DEPTH','ELEVATION'),
  base.replace('00:00:10','00:00:01'),base.replace('00:00:05','00:00:04'),
  base.replace('FREE','FIXED'),base.replace('CIRCULAR','EGG'),base.replace('J1','../X'),
  base.replace('00:00  0.020','FILE arbitrary.dat'),base+'\n[FILES]\nUSE HOTSTART external.dat',
  base+'\n[CONTROLS]\nRULE ABC',base+'\n[OPTIONS]',base+';'.repeat(65536),
  two.replace('00127    FLOW','B.02    FLOW'),two.replace('east-2','00127'),
  await readFile(new URL('branched.inp',folder),'utf8'),
  rain.replace('00:05 12','00:05 13'),rain.replace('RAIN 00:15 12',''),
  rain.replace('G INTENSITY','G VOLUME'),rain.replace('TIMESERIES RAIN','FILE external.dat'),
  rain.replace('S G J1','S G OUT'),rain.replace('1 100 100','1 60 100'),
  pervious.replace('15 15 4','15 5 4'),pervious.replace('CONSTANT 0','CONSTANT 1'),
  rain+'\n[INFLOWS]\nJ1 FLOW RAIN FLOW 1 1 0'
]){
  assert(!cases.includes(text));
  await assert.rejects(prepareRoute(Buffer.from(text),datum));
}
export {prepared};
if(import.meta.url===pathToFileURL(process.argv[1]).href)console.log(JSON.stringify(prepared));
