// SPDX-License-Identifier: AGPL-3.0-only
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {chromium,firefox} from 'playwright';

const paths=['/input-contract.mjs','/session.mjs','/worker.mjs','/artifacts/swmm-5.2.4.mjs','/artifacts/swmm-5.2.4.wasm'];
const resources=new Map(await Promise.all([...paths,'/canonical.mjs'].map(async path=>[path,await readFile(new URL('.'+path,import.meta.url))])));
const served=[];
const server=createServer((req,res)=>{
  served.push(req.url);
  res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self'; img-src data:");
  if(req.url==='/')return res.setHeader('Content-Type','text/html').end('<!doctype html><link rel="icon" href="data:,">');
  if(!resources.has(req.url))return res.writeHead(404).end();
  res.setHeader('Content-Type',req.url.endsWith('.wasm')?'application/wasm':'text/javascript').end(resources.get(req.url));
});
const fixture=new URL('../../docs/reviews/consolidated-enhancement/evidence/swmm-dynamic-control/dynamic-control.inp',import.meta.url);
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base='http://127.0.0.1:'+server.address().port;
try{
for(const [name,csv,nodes,links,steps] of [
  ['dynamic-control','native-samples',['J1'],['C1'],721],
  ['reversal','reversal',['J1','J2','OUT'],['C1','C2'],3600],
  ['pervious','pervious',['J1','OUT'],['C1'],3600],
  ['rain','rain',['J1','OUT'],['C1'],3600],
  ['branched','branched',['J1','J2','OUT','EAST'],['C1','C2','C3'],3600]
]){
const input=await readFile(new URL(name+'.inp',fixture),'utf8');
const reference=(await readFile(new URL(csv+'.csv',fixture),'utf8')).trim().split(/\r?\n/).slice(1).map(row=>{
  const [seconds,clock,...values]=row.split(',');
  const time=Date.parse(clock.replace(' ','T')+'Z'); // neutral encoding of model-clock components
  assert.equal(time,Date.UTC(2000,0,1)+Number(seconds)*1000);
  return [time,...values.map(Number)];
});
assert.equal(reference.length,359);
for(const engine of [chromium,firefox]){
  const expectedPaths=name==='dynamic-control'?[...paths,'/canonical.mjs']:paths;
  served.length=0;
  const browser=await engine.launch();
  try{
    const context=await browser.newContext();
    const requests=[],violations=[];
    await context.route('**/*',route=>{
      const req=route.request();
      if(req.method()!=='GET'||![base+'/',...expectedPaths.map(p=>base+p)].includes(req.url())){
        violations.push('unexpected request');return route.abort();
      }
      requests.push(req.url());return route.continue();
    });
    const page=await context.newPage();
    await page.goto(base);
    if(name==='dynamic-control'){
      const {prepared}=await import('./canonical-check.mjs');
      const actual=await page.evaluate(async texts=>{
        const {prepareRoute}=await import('/canonical.mjs');
        const {qualify}=await import('/session.mjs');
        return Promise.all(texts.map(async text=>{
          const {solverBytes,sourceHash,solverHash,mapping}=await prepareRoute(new TextEncoder().encode(text),'Synthetic');
          if(await qualify(solverBytes,'Synthetic').then(()=>true,()=>false))throw Error('Unexpected runtime approval');
          return {sourceHash,solverHash,mapping,normalized:new TextDecoder().decode(solverBytes)};
        }));
      },prepared.map(row=>row.text));
      assert.deepEqual(actual,prepared.map(({text,...expected})=>expected));
      assert.deepEqual(new Set(served),new Set(['/','/canonical.mjs','/session.mjs','/input-contract.mjs']));
      console.log(engine.name(),'canonical preparation only',actual.length,'pairs PASS');
      // Exercise the worker directly with a syntactically valid, unqualified
      // model. Rejection must happen before acquiring the WASM resource.
      const rejected=await page.evaluate(text=>new Promise((resolve,reject)=>{
        const worker=new Worker('/worker.mjs',{type:'module'});
        const timer=setTimeout(()=>{worker.terminate();reject(Error('Worker timeout'));},5000);
        worker.onmessage=({data})=>{
          clearTimeout(timer);worker.terminate();resolve(data);
        };
        worker.onerror=()=>{clearTimeout(timer);worker.terminate();reject(Error('Worker failure'));};
        worker.postMessage({run:7,bytes:new TextEncoder().encode(text),datum:'Synthetic local datum'});
      }),input.replace('0.020','0.021'));
      assert.deepEqual(rejected,{run:7,error:true});
      assert(!served.includes('/artifacts/swmm-5.2.4.wasm'));
    }
    const results=await page.evaluate(async ({input,nodes,links})=>{
      const {session,inspect}=await import('/session.mjs');
      const runner=session(()=>new Worker('/worker.mjs',{type:'module'}));
      const bytes=new TextEncoder().encode(input),datum='Synthetic local datum';
      const model=inspect(bytes,datum);
      let acknowledge;
      const launched=new Promise(resolve=>{acknowledge=resolve;});
      const active=session(()=>{
        const worker=new Worker('/worker.mjs',{type:'module'});
        acknowledge();
        return worker;
      });
      const during=active.start(bytes,datum);
      await launched;
      active.cancel();
      if(await during.then(()=>false,e=>e.name!=='AbortError'))throw Error('Active cancellation failed');
      const pending=runner.start(bytes,datum);
      runner.cancel();
      if(await pending.then(()=>false,e=>e.name!=='AbortError'))throw Error('Cancel failed');
      const bad=new TextEncoder().encode(input+'\n[FILES]\nUSE HOTSTART suspicious.dat');
      if(await runner.start(bad,datum).then(()=>true,()=>false))throw Error('External reference accepted');
      const first=await runner.start(bytes,datum);
      const again=runner.start(bytes,datum);
      bytes.fill(0);
      const second=await again;
      if(first.count!==second.count||first.run===second.run)throw Error('Run identity mismatch');
      const rows=[];
      for(let i=0;i<second.count;i++){
        const stamp=model.first+i*model.step;
        for(const asset of model.assets){
          if(first.sample(asset.kind,asset.id,stamp)!==second.sample(asset.kind,asset.id,stamp)||
             second.sample(asset.kind,asset.id,stamp+1)!==null)throw Error('Incorrect time or stale run');
        }
        rows.push([stamp,...nodes.map(id=>second.sample('node',id,stamp)),
          ...links.map(id=>second.sample('link',id,stamp)),
          ...(model.rain?['rainfall','runoff'].map(kind=>second.sample(kind,'S',stamp)):[]),
          ...(model.mixed?[second.sample('infiltration','S',stamp)]:[])]);
      }
      return {rows,runoffError:second.runoffError,steps:second.steps,failedSteps:second.failedSteps,converged:second.converged,engine:second.engine,warnings:second.warnings,continuity:second.continuity};
    },{input,nodes,links});
    if(name==='reversal'){
      const negative=await readFile(new URL('nonconvergent.inp',fixture),'utf8');
      const counters=await page.evaluate(async text=>{
        const {session}=await import('/session.mjs');
        const runner=session(()=>new Worker('/worker.mjs',{type:'module'}));
        const result=await runner.start(new TextEncoder().encode(text),'Synthetic local datum');
        return [result.steps,result.failedSteps,result.converged];
      },negative);
      assert.deepEqual(counters,[721,13,false]);
    }
    assert.deepEqual(violations,[]);
    // Firefox may not expose worker module loads to Playwright routing.
    // Verify the full set of requests received by the isolated origin as well.
    assert.deepEqual(new Set(served),new Set(['/',...expectedPaths]));
    assert.equal(results.rows.length,reference.length);
    const mixed=name==='pervious',rain=mixed||name==='rain';
    const maxError=rain?[0,0,0]:[0,0];
    if(rain){
      assert(Math.abs(results.continuity)<1&&Math.abs(results.runoffError)<0.5);
      assert.equal(results.rows[119][4],0);
      if(mixed){
        assert.equal(results.rows[59][6],6);
        assert.equal(results.rows[119][6],0);
        assert(results.rows[119][5]>0.015);
      }else assert(results.rows[119][5]>0.024);
    }
    assert.equal(results.warnings,0);
    assert.equal(results.steps,steps);
    assert.equal(results.failedSteps,0);
    assert.equal(results.converged,true);
    reference.forEach(([stamp,...expected],i)=>{
      const [time,...actual]=results.rows[i];
      assert.equal(time,stamp);
      assert.equal(actual.length,expected.length);
      actual.forEach((value,j)=>{
        assert(Number.isFinite(value));
        const group=j<nodes.length?0:rain&&(j===3||j===5)?2:1;
        maxError[group]=Math.max(maxError[group],Math.abs(value-expected[j]));
      });
    });
    if(name==='reversal'){
      assert.equal(results.rows.filter(row=>row[4]<0).length,38);
      assert.equal(results.rows.filter(row=>row[5]<0).length,65);
      assert(results.rows[119][4]>0&&results.rows[119][5]<0);
    }
    assert(maxError[0]<=1e-5&&maxError[1]<=1e-6);
    if(rain)assert(maxError[2]<=1e-5);
    console.log(rain?'Maximum errors [m, m³/s, mm/h]':'Maximum errors [m, m³/s]',maxError,'served',served.length);
    console.log(engine.name(),results.engine,results.rows.length,results.rows[239],results.warnings,results.continuity,requests.length);
  }finally{await browser.close();}
}
}
}finally{server.close();}
