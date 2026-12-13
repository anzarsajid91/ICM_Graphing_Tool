// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {prepareRoute,validateRoute} from './route.mjs';
const folder=new URL('../../docs/reviews/consolidated-enhancement/evidence/epanet-eps/',import.meta.url);
const original=await readFile(new URL('route-series.inp',folder),'utf8');
const prepare=(text,datum='Local')=>prepareRoute(new TextEncoder().encode(text),datum);
const {source:model,sourceHash}=await prepare(original);
assert.equal(sourceHash,'58ded58daf8d3d25c4aeb908cd5df1706d31227c080f55c188360526f0371926');
assert.deepEqual(model.seconds,[0,3600,7200,10800]);
assert.deepEqual(model.routes[0].pipes.map(p=>[p.id,p.from,p.to,p.sourceFrom,p.sourceTo]),[
  ['P-01','R-01','001','R-01','001'],['002','001','J-02','J-02','001'],['P-03','J-02','003','J-02','003']]);
const checks=[
  ['[END]','[END]\n[REPORT]\nFILE report.txt'],['[PIPES]','[CONTROLS]\n[PIPES]'],
  ['LPS','GPM'],['H-W','D-W'],['OPEN','CV'],['0 OPEN','1 OPEN'],
  ['100 200','0 200'],['100 200','1e6 200'],['200 120','0 120'],
  ['J-02 7','j-02 7'],['003 13','001 13'],['002 J-02','P-01 J-02'],
  ['J-02 001','J-02 R-01'],['J-02 001','J-02 003'],['J-02 001','001 001'],
  ['1 2 0.5','1 -2 0.5'],['1 2 0.5','1 2'],['DURATION 3:00','DURATION 3:15'],
  ['HYDRAULIC TIMESTEP 1:00','HYDRAULIC TIMESTEP 0:15'],['[TITLE]','[TITLE]\r[OPTIONS]'],
  ['J-02 7 0','J-02 7 1'],['R-01 100','R-01 100 P-main'],['10 P-main','10 P-new'],
  ['[END]','[OPTIONS]\n[END]'],['[END]','[END]\u0000']];
for(const [search,replacement] of checks){
  assert(original.includes(search));
  await assert.rejects(prepare(original.replace(search,replacement)));
}
await assert.rejects(prepare(original,' '));
await assert.rejects(prepare(original+' '.repeat(4096)));
const rows=(await readFile(new URL('route-series.csv',folder),'utf8')).trim().split('\n').slice(1).map(r=>r.split(',').map(Number));
const sample=(kind,id,stamp)=>rows.find(row=>row[0]*1000===stamp)?.[1+model.series.findIndex(a=>a.kind===kind&&a.id===id)];
validateRoute({sample},model);
for(const [bad,value] of [['002',20],['R-01',99],['003',12],['P-03',null],['001',NaN],['001',100],['001',102],['001',99.99]]){
  assert.throws(()=>validateRoute({sample:(k,id,t)=>id===bad?value:sample(k,id,t)},model));
}
console.log('EPS series route PASS',checks.length+2,'invalid inputs, 8 invalid hydraulic replies');
