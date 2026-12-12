// SPDX-License-Identifier: AGPL-3.0-only
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {chromium,firefox} from 'playwright';

const paths=['/session.mjs','/worker.mjs','/artifacts/swmm-5.2.4.mjs','/artifacts/swmm-5.2.4.wasm'];
const resources=new Map(await Promise.all(paths.map(async path=>[path,await readFile(new URL('.'+path,import.meta.url))])));
const served=[];
const server=createServer((req,res)=>{
  served.push(req.url);
  res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self'; img-src data:");
  if(req.url==='/')return res.setHeader('Content-Type','text/html').end('<!doctype html><link rel="icon" href="data:,">');
  if(!resources.has(req.url))return res.writeHead(404).end();
  res.setHeader('Content-Type',req.url.endsWith('.wasm')?'application/wasm':'text/javascript').end(resources.get(req.url));
});
const fixture=new URL('../../docs/reviews/consolidated-enhancement/evidence/swmm-dynamic-control/dynamic-control.inp',import.meta.url);
const input=await readFile(fixture,'utf8');
const reference=(await readFile(new URL('native-samples.csv',fixture),'utf8')).trim().split(/\r?\n/).slice(1).map(row=>{
  const [seconds,clock,head,flow]=row.split(',');
  const time=Date.parse(clock.replace(' ','T')+'Z'); // neutral encoding of model-clock components
  assert.equal(time,Date.UTC(2000,0,1)+Number(seconds)*1000);
  return [time,Number(head),Number(flow)];
});
assert.equal(reference.length,359);
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base='http://127.0.0.1:'+server.address().port;
try{
for(const engine of [chromium,firefox]){
  served.length=0;
  const browser=await engine.launch();
  try{
    const context=await browser.newContext();
    const requests=[],violations=[];
    await context.route('**/*',route=>{
      const req=route.request();
      if(req.method()!=='GET'||![base+'/',...paths.map(p=>base+p)].includes(req.url())){
        violations.push('unexpected request');return route.abort();
      }
      requests.push(req.url());return route.continue();
    });
    const page=await context.newPage();
    await page.goto(base);
    const results=await page.evaluate(async input=>{
      const {session,inspect}=await import('/session.mjs');
      const runner=session(()=>new Worker('/worker.mjs',{type:'module'}));
      const bytes=new TextEncoder().encode(input),datum='Synthetic local datum';
      const model=inspect(bytes,datum);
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
        rows.push([stamp,second.sample('node','J1',stamp),second.sample('link','C1',stamp)]);
      }
      return {rows,engine:second.engine,warnings:second.warnings,continuity:second.continuity};
    },input);
    assert.deepEqual(violations,[]);
    // Firefox may not expose worker module loads to Playwright routing.
    // Verify the full set of requests received by the isolated origin as well.
    assert.deepEqual(new Set(served),new Set(['/',...paths]));
    assert.equal(results.rows.length,reference.length);
    const maxError=[0,0];
    reference.forEach(([stamp,head,flow],i)=>{
      const [time,h,q]=results.rows[i];
      assert.equal(time,stamp);
      assert(Number.isFinite(h)&&Number.isFinite(q));
      maxError[0]=Math.max(maxError[0],Math.abs(h-head));
      maxError[1]=Math.max(maxError[1],Math.abs(q-flow));
    });
    assert(maxError[0]<=1e-5&&maxError[1]<=1e-6);
    console.log('Maximum errors [m, m³/s]',maxError,'served',served.length);
    console.log(engine.name(),results.engine,results.rows.length,results.rows[239],results.warnings,results.continuity,requests.length);
  }finally{await browser.close();}
}
}finally{server.close();}
