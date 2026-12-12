const assert = require('node:assert/strict');
const {createServer} = require('node:http');
const {readFileSync,createReadStream,statSync} = require('node:fs');
const {join} = require('node:path');
const {chromium,firefox} = require('playwright');
const [candidate, prior, retirementSource] = process.argv.slice(2);
assert.ok(candidate && prior && retirementSource, 'Pass both staged release roots and the reviewed retirement template');

const scope = '/ICM_Graphing_Tool/';
const namespace = 'hydra-bench-assets-v1:' + scope + ':';
const inventoryFor = root => JSON.parse(readFileSync(join(root,'release-integrity.json'))).files;
const paths = new Set([...Object.keys(inventoryFor(candidate)), ...Object.keys(inventoryFor(prior)),
  'release-integrity.json','offline-worker.js','index.html']);
const missing = 'vendor/inter-4.1/LICENSE.txt';
const stagingWorker = readFileSync(join(candidate,'offline-worker.js'),'utf8');
const stagedInventory = JSON.parse(stagingWorker.match(/^const release = (.*);$/m)[1]);
assert.ok(stagedInventory.files[missing]);

const retirement = readFileSync(retirementSource);

function type(path) {
  if (/\.js$/.test(path)) return 'application/javascript';
  if (/\.html$/.test(path)) return 'text/html';
  if (/\.css$/.test(path)) return 'text/css';
  if (/\.json$/.test(path)) return 'application/json';
  return 'application/octet-stream';
}

async function run(engine) {
  let stage='failed',served=candidate;
  const log=[],violations=[];
  const server=createServer((req,res)=>{
    const url=new URL(req.url,'http://127.0.0.1');
    const file=url.pathname.slice(scope.length)||'index.html';
    const release=stage==='retire'?JSON.parse(readFileSync(join(prior,'build.json'))).commit:'local';
    if(req.method==='GET'&&url.pathname==='/favicon.ico'&&!url.search){res.writeHead(404).end();return;}
    if(req.method==='GET'&&url.pathname==='/offline-test-observer'&&!url.search){
      res.writeHead(200,{'Content-Type':'text/html','Cache-Control':'no-store'}).end('<!doctype html><title>Local offline cache observer</title>');
      return;
    }
    if(req.method!=='GET'||req.headers['content-length']||!url.pathname.startsWith(scope)||!paths.has(file)||
        url.search&&url.search!=='?v='+release||url.hash){
      violations.push('Disallowed method, path, query or body');
      res.writeHead(400).end();
      return;
    }
    log.push({stage,file,query:Boolean(url.search),cookie:Boolean(req.headers.cookie),referrer:Boolean(req.headers.referer)});
    if(stage==='failed'&&file===missing){res.writeHead(404).end();return;}
    if(stage==='retire'&&file==='offline-worker.js'){
      res.writeHead(200,{'Content-Type':'application/javascript','Cache-Control':'no-store'}).end(retirement);
      return;
    }
    const path=join(served,file);
    try{
      if(!statSync(path).isFile())throw Error('Missing resource');
      res.writeHead(200,{'Content-Type':type(file),'Cache-Control':'no-store'});
      createReadStream(path).pipe(res);
    }catch{res.writeHead(404).end();}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port+scope;
  const browser=await engine.launch();
  try {
    const ctx=await browser.newContext();
    const p=await ctx.newPage();
    await p.goto(base);
    await p.locator('#hbOfflineAccess > summary').click();
    await p.locator('#hbOfflinePrepare').click();
    await p.locator('#hbOfflineStatus').getByText(/did not finish/).waitFor();
    assert.equal(await p.evaluate(async prefix=>(await caches.keys()).filter(key=>key.startsWith(prefix)).length,namespace),0);
    await p.evaluate(()=>caches.open('SYNTH-UNRELATED-CACHE'));
    stage='retry';
    await p.locator('#hbOfflinePrepare').click();
    await p.locator('#hbOfflineStatus').getByText(/Offline copy prepared/).waitFor();
    await p.reload();
    await p.waitForFunction(()=>Boolean(navigator.serviceWorker.controller));
    assert.equal(await p.locator('meta[name="icm-build-sha"]').getAttribute('content'),'local');
    const install=log.filter(row=>row.stage==='retry'&&!row.query&&!row.referrer&&!row.cookie&&Object.hasOwn(stagedInventory.files,row.file));
    assert.equal(new Set(install.map(row=>row.file)).size,Object.keys(stagedInventory.files).length);

    stage='retire';
    served=prior;
    await p.evaluate(async()=>{const registration=await navigator.serviceWorker.getRegistration();await registration.update();});
    await p.waitForFunction(async()=>Boolean((await navigator.serviceWorker.getRegistration())?.waiting));
    assert.equal(await p.evaluate(async()=> (await (await fetch('build.json')).json()).commit),'local','Open tab remains on its coherent incumbent build');
    const inspector=await ctx.newPage();
    await inspector.goto(new URL('/offline-test-observer',base).href);
    assert.equal(await inspector.evaluate(()=>navigator.serviceWorker.controller===null),true);
    await p.close();
    await inspector.waitForFunction(async ({base,prefix})=>!(await navigator.serviceWorker.getRegistration(base))&&
      !(await caches.keys()).some(key=>key.startsWith(prefix)),{base,prefix:namespace});
    await inspector.close();
    const reopened=await ctx.newPage();
    const response=await reopened.goto(base);
    const expected=JSON.parse(readFileSync(join(prior,'build.json'))).commit;
    assert.equal(await reopened.locator('meta[name="icm-build-sha"]').getAttribute('content'),expected,
      engine.name()+' reopened response from service worker: '+response.fromServiceWorker());
    assert.equal(await reopened.evaluate(async()=> (await caches.keys()).includes('SYNTH-UNRELATED-CACHE')),true);
    assert.deepEqual(violations,[]);
    return {engine:engine.name(),browser:browser.version(),failedCacheRemoved:true,
      installResources:Object.keys(stagedInventory.files).length,installResourcesObserved:new Set(install.map(row=>row.file)).size,
      requestViolations:violations.length,oldTabStayedCoherent:true,retiredWorker:true,reopenedBuild:expected,unrelatedCachePreserved:true};
  }finally{
    await browser.close();
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
  }
}
(async()=>console.log(JSON.stringify([await run(chromium),await run(firefox)],null,2)))()
  .catch(error=>{console.error(error);process.exitCode=1;});
