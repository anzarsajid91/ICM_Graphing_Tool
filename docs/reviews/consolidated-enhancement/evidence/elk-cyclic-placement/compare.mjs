import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {mkdir,readFile,stat,writeFile} from 'node:fs/promises';
import {join,extname} from 'node:path';
import {chromium,firefox} from 'playwright';
import {installPrivacyGuard,resourcePaths,requestViolation} from '../../../../../web/tests/privacy-network.mjs';
import {candidate,synthetic} from './geometry.mjs';
import {rendered} from './render-metrics.mjs';

const {HB_ELK_WORK:work,HB_ELK_SOURCE:source,HB_ELK_SITE:built,HB_ELK_BUNDLE:bundle}=process.env;
assert.ok(work&&source&&built&&bundle,'Set the ELK test output, frozen source, built site and pinned bundle paths');
const sha='7866c921b5b9256ae3e6cbdc0be4b89bd5767057';
const packageHash='f17e0d78eb2b7262907c4503376399f75a4c6e78cfbc6ad677c94a3def5cd54c';
const engines=process.argv[2]?[process.argv[2]]:['chromium','firefox'];
const profiles=process.env.HB_ELK_PROFILES?.split(',')??['native','padded','ports','positions'];
const paths=resourcePaths(source);
const useWorker=process.env.HB_ELK_BROWSER_WORKER==='1';
const workerAssets=new Map();
if(useWorker){
  const browserWrapperDigest=
    'ccca46175c05bbd280b5de6c9853103711e52c666a101f145b717e345363e24d';
  for(const [name,hash] of [
    ['elk-api.js',browserWrapperDigest],
    ['elk-worker.min.js','217396b27499391bf3a44890a9c54946ce9e1449fec5c2e195ad1df7f8aa7443']
  ]){
    const bytes=await readFile(join(work,'vendor-review','package','lib',name));
    assert.equal(createHash('sha256').update(bytes).digest('hex'),hash);
    const path='research/'+name;
    workerAssets.set(path,bytes);
    paths.add(path);
  }
}
const pathname='/ICM_Graphing_Tool/';
const contents={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.wasm':'application/wasm','.svg':'image/svg+xml','.csv':'text/csv','.woff2':'font/woff2','.png':'image/png'};
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
assert.equal(digest(await readFile(bundle)),packageHash);
const build=JSON.parse(await readFile(join(built,'build.json'),'utf8'));
assert.equal(build.commit,sha);
const assets=['network-schematic.js','network-schematic-core.js','network-review-core.js','network-diagram-core.js','network-schematic.css'];
const sourceHashes={};
for(const file of assets){
  const key='assets/'+file;
  sourceHashes[key]=digest(await readFile(join(built,key)));
  assert.equal(sourceHashes[key],digest(await readFile(join(source,'web',key))),key+' matches exact source renderer');
}
const server=createServer(async(request,response)=>{
  const local=new URL(request.url,'http://127.0.0.1');
  const resource=local.pathname.slice(pathname.length)||'index.html',file=join(built,resource);
  if(!local.pathname.startsWith(pathname)||!paths.has(resource)||request.method!=='GET'){
    response.writeHead(404).end();return;
  }
  if(workerAssets.has(resource)){
    response.writeHead(200,{'Content-Type':'text/javascript'}).end(workerAssets.get(resource));return;
  }
  try{
    const details=await stat(file);
    if(!details.isFile()){response.writeHead(404).end();return;}
    response.writeHead(200,{'Content-Type':contents[extname(file)]||'application/octet-stream','Content-Length':details.size});
    createReadStream(file).pipe(response);
  }catch{response.writeHead(404).end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base='http://127.0.0.1:'+server.address().port+pathname;
const evidence=join(work,process.env.HB_ELK_RUN||'evidence');
const reference=await readFile(join(source,'docs/reviews/v3.0.1/evidence/branched-network.csv'));
const monitors=await readFile(join(source,'docs/reviews/v3.0.1/evidence/monitor-locations.csv'));
const cases=[
  {id:'reference-101',csv:reference,sourceCounts:[101,101],hasMonitors:true},
  {id:'cyclic-100',csv:Buffer.from(synthetic(100,'cyclic')),sourceCounts:[100,108]},
  {id:'dense-60',csv:Buffer.from(synthetic(60,'dense')),sourceCounts:[60,226]}
].filter(fixture=>!process.env.HB_ELK_CASE||fixture.id===process.env.HB_ELK_CASE);
await mkdir(evidence,{recursive:true});
const candidateResults=new Map();
async function prepareWorker(page,context){
  const workerEvent=page.waitForEvent('worker');
  const workerUrl=base+'research/elk-worker.min.js';
  await page.addScriptTag({url:base+'research/elk-api.js'});
  await page.evaluate(workerUrl=>{
    window.__researchElk=new ELK({workerUrl,algorithms:['layered']});
  },workerUrl);
  const worker=await workerEvent;
  assert.equal(worker.url(),workerUrl);
  assert.ok(await page.evaluate(async()=> (await window.__researchElk.knownLayoutAlgorithms()).length>0));
  return async input=>{
    await context.setOffline(true);
    try{return await page.evaluate(input=>window.__researchElk.layout(input),input);}
    finally{await context.setOffline(false);}
  };
}

async function layoutInput(page) {
  return page.evaluate(()=>{
    const {core:C}=ICMNetworkSchematic,D=ICMNetworkDiagram;
    const source=ICMNetworkSchematic.snapshot(),mode='engineering';
    const settings=source.diagrams?.[mode]||D.defaults(mode);
    const graph=D.project(source,mode,settings,true);
    const linkById=new Map(source.edges.map(edge=>[edge.id,edge]));
    for(const edge of graph.edges){
      if(edge.sourceNodes.length!==edge.sourceEdges.length+1)throw new Error('Inconsistent reach member count');
      edge.sourceEdges.forEach((member,index)=>{
        const link=linkById.get(member);
        if(link.from!==edge.sourceNodes[index]||link.to!==edge.sourceNodes[index+1])throw new Error('Reach member order mismatch');
      });
    }
    const model={
      nodes:graph.nodes.map(node=>({id:node.id,bounds:node.diagramGroup?{x:22,y:18}:C.bounds(node.type)})),
      edges:graph.edges.map(edge=>({id:edge.id,from:edge.from,to:edge.to,uncertain:C.directionInfo(edge).uncertain,
        members:edge.sourceEdges,kinds:edge.memberKinds,memberRouteKinds:edge.memberRouteKinds}))
    };
    const timings=[];
    let layout;
    for(let i=0;i<4;i++){
      const time=performance.now();layout=D.layout(graph,settings);
      if(i)timings.push(performance.now()-time);
    }
    const snapshot={nodes:source.nodes,edges:source.edges,monitors:source.monitorLocations};
    window.__layoutEvidence={D,graph,settings,snapshot,native:D.layout.bind(D)};
    const sourceMembership=graph.edges.flatMap(edge=>edge.sourceEdges);
    if(sourceMembership.length!==source.edges.length||new Set(sourceMembership).size!==source.edges.length)
      throw new Error('Engineering projection must account for every source edge once');
    return {model,sourceCounts:[source.nodes.length,source.edges.length],nativeStrategies:layout.strategies,
      nativeMs:+timings.sort((a,b)=>a-b)[1].toFixed(1)};
  });
}

async function inject(page,geometry) {
  return page.evaluate(geometry=>{
    const {D,graph,settings,native}=window.__layoutEvidence;
    const positions=new Map(geometry.positions),routes=new Map(geometry.routes);
    const nativeLayout=native(graph,settings);
    if(routes.size!==graph.edges.length){
      const local=native(graph,{...settings,positions:[...positions].map(([id,position])=>({id,...position}))});
      for(const edge of graph.edges)if(!routes.has(edge.id))routes.set(edge.id,local.routes.get(edge.id));
    }
    if(positions.size!==graph.nodes.length||routes.size!==graph.edges.length)throw new Error('Candidate geometry coverage mismatch');
    const nodeIds=graph.nodes.map(node=>node.id).join('|');
    const edgeIds=graph.edges.map(edge=>edge.id).join('|');
    window.__layoutEvidence.injected=0;
    D.layout=(current,options={})=>{
      if(options.orientation==='vertical'||options.positions?.length||options.routes?.length||
        current.nodes.map(node=>node.id).join('|')!==nodeIds||current.edges.map(edge=>edge.id).join('|')!==edgeIds)
        return native(current,options);
      window.__layoutEvidence.injected++;
      return {positions,routes,parts:nativeLayout.parts};
    };
    return D.routingQuality(graph.nodes,graph.edges,positions,routes);
  },geometry);
}

async function measure(profile,fixture,model,page,context,directory){
  const file=(suffix)=>join(directory,fixture.id+'-'+profile+suffix);
  await page.locator('#nsFit').click();
  await page.evaluate(()=>document.fonts.ready.then(()=>true));
  const canvas=await page.evaluate(rendered,{root:'#nsSvg',graph:model,isExport:false});
  const camera=await page.evaluate(()=>ICMNetworkSchematic.snapshot().camera);
  await page.locator('#nsCanvas').screenshot({path:file('-canvas.png'),animations:'disabled'});
  const menu=page.locator('.ns-export-menu > summary');
  if(!await menu.evaluate(el=>el.parentElement.open))await menu.click();
  await page.locator('#nsPublicationScope').selectOption('entire');
  await page.locator('#nsPublicationTitle').fill('Synthetic '+fixture.id+' network');
  const pending=page.waitForEvent('download');
  await page.locator('#nsSvgExport').click();
  const download=await pending;
  await download.saveAs(file('.svg'));
  const raw=await readFile(file('.svg'),'utf8');
  assert.doesNotMatch(raw,/tabindex=|data-ns-position-pin/);
  const standalone=await context.newPage();
  try{
    await standalone.setContent('<!doctype html><style>body{margin:0;background:white}svg{display:block}</style>'+raw);
    await standalone.evaluate(()=>document.fonts.ready.then(()=>true));
    const publication=await standalone.evaluate(rendered,{root:'body > svg',graph:model,isExport:true});
    assert.deepEqual(publication.nodeIds,model.nodes.map(node=>node.id));
    assert.deepEqual(publication.edgeIds,model.edges.map(edge=>edge.id));
    assert.deepEqual(publication.metadata.reaches,model.edges.map(({id,members,kinds,memberRouteKinds})=>({id,members,kinds,memberRouteKinds})));
    assert.equal(new Set(publication.metadata.sourceEdges).size,fixture.sourceCounts[1]);
    assert.equal(publication.metadata.sourceEdges.length,fixture.sourceCounts[1]);
    assert.equal(new Set(publication.metadata.sourceNodes).size,fixture.sourceCounts[0]);
    assert.deepEqual(publication.nodeIds,canvas.nodeIds);
    assert.deepEqual(publication.edgeIds,canvas.edgeIds);
    const preview=await standalone.evaluate(()=>{
      const root=document.querySelector('body > svg'),scale=Math.min(1,1100/Number(root.getAttribute('width')),930/Number(root.getAttribute('height')));
      root.style.width=Number(root.getAttribute('width'))*scale+'px';root.style.height=Number(root.getAttribute('height'))*scale+'px';
      return scale;
    });
    await standalone.locator('body > svg').screenshot({path:file('-report-fit.png'),animations:'disabled'});
    return {canvas,camera,publication,preview,svgSha256:digest(raw)};
  }finally{await standalone.close();}
}

try{
  for(const engine of engines){
    const browser=await (engine==='firefox'?firefox:chromium).launch({headless:true});
    const directory=join(evidence,engine);
    await mkdir(directory,{recursive:true});
    const output={engine,browser:browser.version(),commit:sha,packageHash,sourceHashes,mode:useWorker?'local-browser-worker network disconnected for layout calls':'Node local bundled ELK',fixtures:{}};
    try{
      for(const fixture of cases){
        const {id,csv,sourceCounts,hasMonitors}=fixture;
        await writeFile(join(evidence,id+'.csv'),csv);
        const context=await browser.newContext({acceptDownloads:true,serviceWorkers:'block',viewport:{width:1440,height:1000},reducedMotion:'reduce'});
        const canaries=[id+'.csv','monitor-locations.csv','Synthetic%20'+id+'%20network'];
        const privacy=installPrivacyGuard(context,base,{buildToken:sha,paths,canaries});
        await context.route('**/*',route=>{
          const request=route.request();
          const violation=requestViolation({url:request.url(),method:request.method(),body:request.postDataBuffer(),
            headers:request.headers(),navigation:request.isNavigationRequest()},{baseUrl:base,paths,buildToken:sha,canaries});
          return violation?route.abort():route.continue();
        });
        const page=await context.newPage(),errors=[];
        page.setDefaultTimeout(20000);
        page.on('pageerror',error=>errors.push(error.message));
        page.on('dialog',dialog=>dialog.accept());
        try{
          await privacy.navigate(page,base);
          await page.getByRole('link',{name:'Open network schematic'}).click();
          await page.setInputFiles('#nsLoadInput',{name:id+'.csv',mimeType:'text/csv',buffer:csv});
          await page.locator('#nsContextUnits').check();
          await page.locator('#nsContextApply').click();
          await page.locator('#nsContextApply').waitFor({state:'hidden'});
          if(hasMonitors){
            await page.locator('#nsOpenMonitorImport').click();
            await page.setInputFiles('#nsMonitorFile',{name:'monitor-locations.csv',mimeType:'text/csv',buffer:monitors});
            await page.locator('#nsMonitorApply').click();
            assert.match(await page.locator('#nsMonitorMessage').innerText(),/2 applied · 0 unresolved/);
            await page.locator('#nsMonitorClose').click();
          }
          await page.locator('#nsOverview').click();
          const input=await layoutInput(page);
          assert.deepEqual(input.sourceCounts,sourceCounts);
          const result={sourceCounts,projection:{nodes:input.model.nodes.length,edges:input.model.edges.length},
            nativeMedianMs:input.nativeMs,nativeStrategies:input.nativeStrategies,layouts:{}};
          output.fixtures[id]=result;
          const execute=useWorker?await prepareWorker(page,context):undefined;
          for(const profile of profiles){
            if(profile==='native'){
              result.layouts.native=await measure('native',fixture,input.model,page,context,directory);
            }else{
              const key=(useWorker?engine+'-':'')+id+'-'+profile,previous=candidateResults.get(key);
              let set=previous;
              if(!set){
                try{
                  const first=await candidate(input.model,profile,execute);
                  if(useWorker){
                    const bundled=await candidate(input.model,profile);
                    assert.deepEqual(first.positions,bundled.positions);
                    assert.deepEqual(first.routes,bundled.routes);
                  }
                  const elapsed=[];
                  for(let trial=0;trial<3;trial++){
                    const repeat=await candidate(input.model,profile,execute);
                    assert.deepEqual(first.positions,repeat.positions);
                    assert.deepEqual(first.routes,repeat.routes);
                    elapsed.push(repeat.elapsed);
                  }
                  set={first,medianMs:elapsed.sort((a,b)=>a-b)[1],inputModel:input.model};
                }catch(error){set={failure:String(error.stack||error)};}
                candidateResults.set(key,set);
              }
              if(set.failure){
                result.layouts[profile]={failure:set.failure};
                console.log(engine,id,profile,set.failure.split('\n')[0]);
                continue;
              }
              assert.deepEqual(set.inputModel,input.model);
              let geometry=set.first;
              if(profile.startsWith('positions')){
                const positions=profile==='positions-spread'?
                  geometry.positions.map(([id,{x,y}])=>[id,{x:x*1.75,y}]):geometry.positions;
                geometry={...geometry,positions,routes:[]};
              }
              const quality=await inject(page,geometry);
              await page.locator('#nsDetailed').click();
              await page.locator('#nsOverview').click();
              assert.ok(await page.evaluate(()=>window.__layoutEvidence.injected>0));
              const layout=await measure(profile,fixture,input.model,page,context,directory);
              const identical=await page.evaluate(()=>{
                const {snapshot}=window.__layoutEvidence,n=ICMNetworkSchematic.snapshot();
                return JSON.stringify(snapshot)===JSON.stringify({nodes:n.nodes,edges:n.edges,monitors:n.monitorLocations});
              });
              assert(identical,'Candidate must never modify imported source geometry or evidence');
              result.layouts[profile]={...layout,quality,medianElkNodeMs:set.medianMs,handles:set.first.handles};
            }
            const {canvas,publication,camera}=result.layouts[profile];
            if(hasMonitors)assert.deepEqual([canvas.monitors,publication.monitors],[2,2]);
            assert.equal(canvas.directions.uncertain,input.model.edges.filter(edge=>edge.uncertain).length);
            assert.equal(publication.uncertainStyleErrors,0);
            console.log(engine,id,profile,JSON.stringify({camera:camera.zoom,publication:{crossings:publication.crossingOccurrences,port:publication.missingPorts,labelHits:publication.labelHits,overlaps:publication.labelLabelPairs,nominalArrows:publication.directions.nominalVisible,scale:publication.inNativeReportUnits.estimatedA4FontPx}}));
          }
          privacy.assertClean();
          assert.deepEqual(errors,[]);
          await writeFile(join(directory,'metrics.json'),JSON.stringify(output,null,2)+'\n');
        }finally{await context.close();}
      }
    }finally{await browser.close();}
  }
}finally{
  await new Promise(resolve=>server.close(resolve));
}
