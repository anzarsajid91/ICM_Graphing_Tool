const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {chromium, firefox} = require('playwright');
const {createServer} = require('node:http');
const gridName = 'OSTN15_NTv2_OSGBtoETRS';
const plain = readFileSync(gridName + '.gsb');
const bundle = readFileSync('package/dist/proj4.js');
const inputs = readFileSync('OSTN15_TestInput_OSGBtoETRS.txt','utf8').trim().split(/\r?\n/).slice(1).map(row=>row.split(',').slice(1).map(Number));
const expected = readFileSync('OSTN15_TestOutput_OSGBtoETRS.txt','utf8').trim().split(/\r?\n/).slice(1).map(row=>row.split(',').slice(1).map(Number));
const workerScript = `
  importScripts('/proj4.js');
  const gridName = '${gridName}';
  const definitions = ['+proj=tmerc +lat_0=49 +lon_0=-2 +k=0.9996012717 +x_0=400000 +y_0=-100000 +ellps=airy +nadgrids='+gridName+' +units=m +no_defs +type=crs','+proj=longlat +ellps=GRS80 +no_defs +type=crs'];
  let operation;
  addEventListener('message',async ({data}) => {
    const start = performance.now();
    if (data.grid) {
      const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data.grid)), n=>n.toString(16).padStart(2,'0')).join('');
      if (digest!=='bcb9c6b3b2760e2740fd80e2182fd2eec4e79038165bac703a9415ed1813dee2') {
        postMessage({error:'Unrecognized grid'});
        return;
      }
      const parseStart = performance.now();
      proj4.nadgrid(gridName,data.grid);
      operation = proj4(...definitions);
      postMessage({initMs:performance.now()-start,parseMs:performance.now()-parseStart});
      return;
    }
    if (!operation || !Array.isArray(data.points) || data.points.length>6000) {
      postMessage({error:'Preparation or batch limit'});
      return;
    }
    const points = data.points.map(point=>operation.forward(point));
    postMessage({points,conversionMs:performance.now()-start});
  });
  postMessage({loaded:true});
`;
async function run(engine) {
  const requests = [];
  const unexpected = [];
  const files = new Map([
    ['/', ['text/html','<!doctype html><title>Offline worker test</title>']],
    ['/worker.js', ['text/javascript',workerScript]],
    ['/proj4.js', ['text/javascript', bundle]],
  ]);
  const server=createServer((request,response)=>{
    const file=files.get(request.url);
    if (!file || request.method!=='GET' || request.headers['content-length']) {
      unexpected.push(request.url);
      response.writeHead(404).end();
      return;
    }
    requests.push(request.url);
    response.writeHead(200,{'content-type':file[0]}).end(file[1]);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  const browser = await engine.launch({headless:true});
  try {
    const context = await browser.newContext({serviceWorkers:'block'});
    await context.route('**/*',async route => {
      if (new URL(route.request().url()).origin===origin) await route.continue();
      else {
        unexpected.push(route.request().url());
        await route.abort();
      }
    });
    const page = await context.newPage();
    await page.goto(origin+'/');
    await page.evaluate(async () => {
      const worker = new Worker('/worker.js');
      globalThis.testWorker=worker;
      await new Promise((resolve,reject)=>{worker.onmessage=resolve;worker.onerror=reject;});
    });
    await context.setOffline(true);
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
    const result = await page.evaluate(async ({encoded,inputs,expected}) => {
      const worker = globalThis.testWorker;
      function send(payload,transfer=[]) {
        return new Promise((resolve,reject)=>{
          worker.onmessage=event=>resolve(event.data);
          worker.onerror=event=>reject(new Error(event.message));
          worker.postMessage(payload,transfer);
        });
      }
      const buffer = Uint8Array.from(atob(encoded), text=>text.charCodeAt(0)).buffer;
      const mutated = buffer.slice(0);
      new Uint8Array(mutated)[64] ^= 1;
      const integrityFailure = await send({grid:mutated},[mutated]);
      let frames = 0;
      let running = true;
      function countFrame(){if(running){frames++;requestAnimationFrame(countFrame);}}
      requestAnimationFrame(countFrame);
      const initializing = send({grid:buffer},[buffer]);
      const transferred = buffer.byteLength===0;
      const init=await initializing;
      running=false;
      const fixture=await send({points:inputs});
      const maxError=Math.max(...fixture.points.map(([lon,lat],index)=>Math.max(Math.abs(lat-expected[index][0]),Math.abs(lon-expected[index][1]))));
      const points=Array.from({length:6000},(_,index)=>inputs[index%inputs.length]);
      const batch=await send({points});
      const secondBatch=await send({points});
      const oversized=await send({points:[...points,points[0]]});
      worker.terminate();
      return {init,frames,transferred,integrityRejected:integrityFailure.error==='Unrecognized grid',maxError,
        outputs:batch.points.length,batchMs:batch.conversionMs,repeatedMs:secondBatch.conversionMs,
        consistent:JSON.stringify(batch.points)===JSON.stringify(secondBatch.points),oversizedRejected:Boolean(oversized.error)};
    },{encoded:plain.toString('base64'),inputs,expected});
    assert.deepEqual(requests.sort(),[...files.keys()].sort());
    assert.deepEqual(unexpected,[]);
    assert.ok(result.integrityRejected&&result.transferred&&result.maxError<=3e-7&&result.consistent&&result.oversizedRejected);
    assert.equal(result.outputs,6000);
    return {engine:engine.name(),browser:browser.version(),offlineDuringProcessing:true,requests:requests.length,unexpected:0,...result};
  } finally {await browser.close();if(server.listening)server.close();}
}
(async()=>{
  const results=[];
  for(const engine of [chromium,firefox])results.push(await run(engine));
  console.log(JSON.stringify(results,null,2));
})().catch(error=>{console.error(error);process.exitCode=1;});
