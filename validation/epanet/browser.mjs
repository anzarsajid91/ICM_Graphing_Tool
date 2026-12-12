// SPDX-License-Identifier: AGPL-3.0-only
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {chromium,firefox} from 'playwright';
import {indexReply,identify,origin} from './contract.mjs';

const fixture=new URL('../../docs/reviews/consolidated-enhancement/evidence/epanet-eps/',import.meta.url);
const paths=['/contract.mjs','/worker.mjs','/artifacts/epanet.mjs','/artifacts/epanet.wasm'];
const resources=new Map(await Promise.all(paths.map(async path=>[path,await readFile(new URL('.'+path,import.meta.url))])));
const served=[],violations=[];
let hold;
const server=createServer((req,res)=>{
  const path=req.url;
  if(req.method!=='GET'||(path!=='/'&&!resources.has(path))) {
    violations.push('unexpected request');return res.writeHead(404).end();
  }
  served.push(path);
  res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self'; img-src data:");
  if(path==='/')return res.setHeader('Content-Type','text/html').end('<!doctype html><link rel="icon" href="data:,">');
  if(hold&&path.endsWith('.wasm')){hold(res);hold=null;return;}
  res.setHeader('Content-Type',path.endsWith('.wasm')?'application/wasm':'text/javascript').end(resources.get(path));
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base='http://127.0.0.1:'+server.address().port;
try{
for(const name of ['control','reverse']){
  const bytes=await readFile(new URL(name+'.inp',fixture));
  const model=await identify(bytes);
  const expected=(await readFile(new URL(name+'.csv',fixture),'utf8')).trim().split('\n').slice(1).map(row=>row.split(',').map(Number));
  assert.equal(expected.length,3);
  const reply={run:1,engine:20200,datum:model.datum,hash:model.hash,
    time:Float64Array.from(expected,r=>origin+r[0]*1000),
    columns:model.assets.map((a,i)=>({...a,values:Float64Array.from(expected,r=>r[i+1])}))};
  indexReply(reply,1,model);
  for(const corrupt of [r=>r.run++,r=>r.engine++,r=>r.hash='',r=>r.datum='other',r=>r.time[1]++,
      r=>r.columns[4].to='R',r=>r.columns[0].unit='ft',r=>r.columns.pop(),r=>r.columns[1].values[0]=NaN]){
    const bad=structuredClone(reply);corrupt(bad);assert.throws(()=>indexReply(bad,1,model));
  }
  for(const engine of [chromium,firefox]){
    served.length=0;
    const browser=await engine.launch();
    try{
      const context=await browser.newContext({serviceWorkers:'block'});
      await context.route('**/*',route=>{
        const req=route.request();
        if(req.method()!=='GET'||![base+'/',...paths.map(p=>base+p)].includes(req.url())){
          violations.push('unexpected browser request');return route.abort();
        }
        return route.continue();
      });
      const page=await context.newPage();
      await page.goto(base);
      const waiting=new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>reject(Error('Worker did not request engine')),8000);
        hold=res=>{clearTimeout(timer);resolve(res);};
      });
      await page.evaluate(async input=>{
        const {session}=await import('/contract.mjs');
        window.runner=session();
        window.bytes=Uint8Array.from(input);
        window.pending=runner.start(bytes).then(()=>false,e=>e.name==='AbortError');
      },[...bytes]);
      const paused=await waiting;
      assert(await page.evaluate(()=>{runner.cancel();return pending;}));
      paused.end();
      const actual=await page.evaluate(async()=>{
        const {origin}=await import('/contract.mjs');
        const bad=new TextEncoder().encode('[OPTIONS]\nHYDRAULICS USE private.hyd');
        if(await runner.start(bad).then(()=>true,()=>false))throw Error('Unexpected input accepted');
        const first=await runner.start(bytes);
        const rerun=runner.start(bytes);
        bytes.fill(0);
        const result=await rerun;
        if(first.run===result.run)throw Error('Stale run');
        return [0,3600,7200].map(seconds=>result.assets.map(({kind,id})=>{
          const stamp=origin+seconds*1000;
          const value=result.sample(kind,id,stamp);
          if(first.sample(kind,id,stamp)!==value||result.sample(kind,id,stamp+1)!==null)throw Error('Bad frame');
          return value;
        }));
      });
      const errors=[0,0];
      expected.forEach(([seconds,...row],i)=>{
        assert.equal(seconds,i*3600);
        assert.equal(actual[i].length,row.length);
        row.forEach((value,j)=>{
          const diff=Math.abs(actual[i][j]-value);
          assert(Number.isFinite(actual[i][j])&&diff<=1e-6);
          const group=j<3?0:1;
          errors[group]=Math.max(errors[group],diff);
        });
      });
      assert.deepEqual(violations,[]);
      assert.deepEqual(new Set(served),new Set(['/',...paths]));
      console.log(engine.name(),browser.version(),name,'max errors [m,L/s]',errors,'requests',served.length);
    }finally{await browser.close();}
  }
}
}finally{server.close();server.closeAllConnections();}
