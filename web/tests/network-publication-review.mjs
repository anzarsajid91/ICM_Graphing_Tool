// Actual generated, synthetic five-mode publications. Never change locked baselines.
import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile,mkdtemp} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {chromium,firefox} from 'playwright';
import {browserLaunchOptions,browserContextOptions} from './browser-environment.mjs';
import {installPrivacyGuard} from './privacy-network.mjs';
const engine=process.env.ICM_BROWSER||'chromium',base=process.env.ICM_BASE_URL||'http://127.0.0.1:8316/';
const expected=process.env.GITHUB_SHA||'local';
const parent=process.env.ICM_EVIDENCE_DIR||'/tmp/hydra-network-publications';
await mkdir(parent,{recursive:true});
const directory=await mkdtemp(parent+'/'+engine+'-');
const browser=await(engine==='firefox'?firefox:chromium).launch(browserLaunchOptions());
const context=await browser.newContext({...browserContextOptions(),viewport:{width:1440,height:1000},acceptDownloads:true,reducedMotion:'reduce'});
const privacy=installPrivacyGuard(context,base,{buildToken:expected});
const page=await context.newPage(),errors=[],densityWarnings=[];
page.on('dialog',async dialog=>{densityWarnings.push(dialog.message());await dialog.accept();});
page.on('pageerror',error=>errors.push(error.message));
const evidence={engine,browser:browser.version(),base,buildToken:expected,directory,sourceDigests:{},modes:{}};
const menu=page.locator('.ns-export-menu > summary');
async function openMenu(){if(!await menu.evaluate(el=>el.parentElement.open))await menu.click();}
async function download(selector,file){
  await openMenu();const pending=page.waitForEvent('download');await page.locator(selector).click();
  const result=await pending;await result.saveAs(directory+'/'+file);return result.suggestedFilename();
}
async function pngFile(file){const data=await readFile(directory+'/'+file);assert.equal(data.subarray(1,4).toString(),'PNG');return data.byteLength;}
try{
  const build=await(await page.request.get(new URL('build.json',base).href)).json();
  assert.equal(build.commit,expected);evidence.version=build.app_version;
  for(const filename of ['network-schematic.js','network-schematic-core.js','network-review-core.js','network-diagram-core.js','network-schematic.css']){
    const response=await page.request.get(new URL('assets/'+filename+'?v='+expected,base).href);assert.equal(response.status(),200);
    evidence.sourceDigests[filename]=createHash('sha256').update(await response.body()).digest('hex');
  }
  await privacy.navigate(page,base);
  await page.getByRole('link',{name:'Open network schematic'}).click();
  const fixture=new URL('../../docs/reviews/v3.0.1/evidence/branched-network.csv',import.meta.url);
  await page.setInputFiles('#nsLoadInput',{name:'branched-network.csv',mimeType:'text/csv',buffer:await readFile(fixture)});
  await page.locator('#nsContextUnits').check();await page.locator('#nsContextApply').click();
  await page.locator('#nsContextApply').waitFor({state:'hidden'});
  await page.locator('#nsOpenMonitorImport').click();
  await page.setInputFiles('#nsMonitorFile',{name:'monitor-locations.csv',mimeType:'text/csv',buffer:await readFile(new URL('../../docs/reviews/v3.0.1/evidence/monitor-locations.csv',import.meta.url))});
  await page.locator('#nsMonitorApply').click();assert.match(await page.locator('#nsMonitorMessage').innerText(),/2 applied · 0 unresolved/);await page.locator('#nsMonitorClose').click();
  const source=await page.evaluate(()=>{const {nodes,edges}=ICMNetworkSchematic.snapshot();return {nodes,edges};});
  assert.deepEqual([source.nodes.length,source.edges.length],[101,101]);
  for(const[mode,button]of[['detailed','#nsDetailed'],['simplified','#nsSimplified'],['engineering','#nsOverview'],['strategic','#nsStrategic'],['system','#nsSystem']]){
    await page.locator(button).click();await page.locator('#nsFit').click();
    console.log(engine+': inspect '+mode+' publications');
    const metrics=await page.evaluate(mode=>{
      const n=ICMNetworkSchematic.snapshot(),D=ICMNetworkDiagram;
      const graph=mode==='detailed'?n:D.project(n,mode,n.diagrams?.[mode],true);
      const result={visiblePoints:document.querySelectorAll('#nsSvg [data-ns-node]').length,visibleLinks:document.querySelectorAll('#nsSvg [data-ns-edge]').length,monitors:document.querySelectorAll('#nsSvg [data-ns-monitor]').length};
      if(mode!=='detailed'){
        const begin=performance.now(),layout=D.layout(graph,n.diagrams?.[mode]);result.layoutMs=performance.now()-begin;result.strategies=layout.strategies;
        const owned=[...graph.edges.flatMap(edge=>edge.sourceEdges),...graph.groups.flatMap(group=>group.sourceEdges)];
        result.ownership=owned.length===n.edges.length&&new Set(owned).size===n.edges.length;
        result.structures=graph.edges.flatMap(edge=>edge.structures||[]);
        result.groups=graph.groups.map(group=>({id:group.id,to:group.to,sourceNodes:group.sourceNodes.length}));
      }
      return result;
    },mode);
    assert.equal(metrics.monitors,2);if(mode!=='detailed')assert.equal(metrics.ownership,true);
    await page.locator('#nsCanvas').screenshot({path:directory+'/'+mode+'-canvas.png'});
    await openMenu();await page.locator('#nsPublicationScope').selectOption('entire');
    const title='Synthetic branched wastewater network with pumping, overflow and two receiving destinations';
    await page.locator('#nsPublicationTitle').fill(title);
    const svgName=await download('#nsSvgExport',mode+'.svg');assert.ok(svgName.includes(mode));
    const svg=await readFile(directory+'/'+mode+'.svg','utf8');
    const standalone=await context.newPage();
    await standalone.setContent(svg);
    await standalone.setViewportSize({width:1440,height:1000});
    const publication=await standalone.evaluate(()=>{
      const root=document.querySelector('svg'),metadata=JSON.parse(root.querySelector('metadata').textContent);
      return {name:root.getAttribute('aria-label'),metadata,titleLines:[...root.querySelectorAll('text')].find(text=>text.getAttribute('font-size')==='21')?.textContent,pointIds:[...root.querySelectorAll('[data-ns-node]')].map(node=>node.dataset.nsNode),edgeIds:[...root.querySelectorAll('[data-ns-edge]')].map(edge=>edge.dataset.nsEdge),width:root.getAttribute('width'),height:root.getAttribute('height')};
    });
    if(mode==='detailed')assert.ok(densityWarnings.some(message=>/crowded/i.test(message)&&/visible area/i.test(message)&&/branch/i.test(message)), 'Dense detailed export must warn with a practical workflow');
    const key=await standalone.locator('[data-ns-monitor-key]').allTextContents();
    assert.equal(key.length,2);
    assert.match(key.join(' '),/FM-01 · Node W-06/);
    assert.match(key.join(' '),/FM-02 · Host link R-04\.1/);
    const markers=await standalone.locator('[data-ns-monitor]').evaluateAll(groups=>groups.map(group=>[group.querySelector('text').textContent,group.querySelector('title').textContent.split(' · ')[0]]));
    assert.equal(markers.length,2);
    for(const [number,name] of markers)assert.ok(key[Number(number)-1].startsWith(number+' · '+name+' · '));
    assert.equal(publication.metadata.mode,mode);assert.equal(publication.metadata.scope,'entire');
    assert.equal(publication.metadata.sourceEdges.length,101);assert.equal(new Set(publication.metadata.sourceEdges).size,101);
    assert.equal(publication.pointIds.length,metrics.visiblePoints);assert.equal(publication.edgeIds.length,metrics.visibleLinks);
    assert.ok(publication.name.toLowerCase().includes(mode));
    // Join measured word-aware lines: all words survive, with no split/truncation.
    const lines=await standalone.locator('text[font-size="21"] tspan').allTextContents();assert.equal(lines.join(' '),title);
    // Chromium's full-page capture of a standalone XML/SVG document can stall.
    // Render the unchanged SVG bytes as a local image at a fixed report width.
    await standalone.goto('about:blank');
    await standalone.setContent('<!doctype html><style>body{margin:0;background:white}img{display:block;width:1400px;height:auto}</style><img alt="Generated standalone diagram">');
    await standalone.locator('img').evaluate((img,data)=>{img.src='data:image/svg+xml;base64,'+data;},Buffer.from(svg).toString('base64'));
    await standalone.locator('img').evaluate(img=>img.decode());
    await standalone.screenshot({path:directory+'/'+mode+'-standalone.png',fullPage:false});await standalone.close();
    const pngName=await download('#nsPngExport',mode+'-publication.png');assert.ok(pngName.includes(mode));metrics.pngBytes=await pngFile(mode+'-publication.png');
    await openMenu();await page.locator('#nsPublicationPaper').selectOption('A3');await page.locator('#nsPublicationOrientation').selectOption('portrait');
    const popupEvent=page.waitForEvent('popup');await page.locator('#nsPdfExport').click();
    const report=await popupEvent;await report.waitForLoadState();
    assert.ok((await report.title()).toLowerCase().includes(mode));assert.equal(await report.locator('svg metadata').count(),1);
    assert.match(await report.locator('style').textContent(),/@page\{size:A3 portrait/);
    assert.deepEqual(await report.locator('svg metadata').evaluate(el=>JSON.parse(el.textContent)),publication.metadata);
    await report.emulateMedia({media:'print'});await report.screenshot({path:directory+'/'+mode+'-print-layout.png',fullPage:true});
    if(engine==='chromium'){await report.pdf({path:directory+'/'+mode+'.pdf',preferCSSPageSize:true,printBackground:true});}
    await report.close();
    const capture=page.waitForEvent('download');await page.locator('#nsCapture').click();await(await capture).saveAs(directory+'/'+mode+'-capture.png');await pngFile(mode+'-capture.png');
    evidence.modes[mode]={...metrics,svgName,pngName,publication};
  }
  // Current trace scope must agree between display, standalone nodes and metadata.
  await page.locator('#nsStrategic').click();await page.locator('#nsAssetSearch').fill('CSO-01');await page.locator('#nsAssetSearch').press('Enter');
  const tools=page.locator('#nsReviewTools');if(!await tools.evaluate(el=>el.open))await tools.locator(':scope > summary').click();
  await page.locator('[data-ns-trace="down"]').click();
  await openMenu();await page.locator('#nsPublicationScope').selectOption('branch');await download('#nsSvgExport','strategic-branch.svg');
  const branch=await readFile(directory+'/strategic-branch.svg','utf8');
  assert.ok(!branch.includes('N-08 → SPLIT'));assert.ok(!branch.includes('W-05 → W-06'));
  evidence.branchExport={bytes:Buffer.byteLength(branch),unrelatedFeederLabelsExcluded:true};
  await page.locator('#nsClearTrace').click();assert.equal(await page.locator('#nsIsolateBranch').getAttribute('aria-pressed'),'false');assert.match(await page.locator('#nsStatus').innerText(),/Trace cleared/);
  // A trace starting inside an aggregated reach must neither lose its
  // downstream members nor acquire any links from upstream of the start.
  const interiorLinks=await page.evaluate(()=>{
    const {nodes,edges}=ICMNetworkSchematic.snapshot();
    return [...ICMNetworkReviewCore.trace(nodes,edges,'N-04').wires].sort();
  });
  assert.equal(interiorLinks.length,84);
  evidence.interiorTrace={};
  for(const [mode,selector] of [['detailed','#nsDetailed'],['simplified','#nsSimplified'],['engineering','#nsOverview'],['strategic','#nsStrategic'],['system','#nsSystem']]){
    await page.locator(selector).click();
    await page.locator('#nsAssetSearch').fill('N-04');
    await page.locator('#nsAssetSearch').press('Enter');
    await page.locator('[data-ns-trace="down"]').click();
    await page.locator('#nsIsolateBranch').click();
    await openMenu();await page.locator('#nsPublicationScope').selectOption('branch');
    const file=mode+'-interior-trace.svg';
    await download('#nsSvgExport',file);
    const xml=await readFile(directory+'/'+file,'utf8');
    const metadata=await page.evaluate(xml=>JSON.parse(new DOMParser().parseFromString(xml,'image/svg+xml').querySelector('metadata').textContent),xml);
    assert.deepEqual(metadata.sourceEdges.sort(),interiorLinks,'Trace membership is exact in '+mode);
    evidence.interiorTrace[mode]=metadata.sourceEdges.length;
    await page.locator('#nsClearTrace').click();
  }
  await page.locator('#nsDetailed').click();
  // A dense export with labels off does not need label-density advice.
  await page.locator('#nsShowLabels').uncheck();
  await openMenu();await page.locator('#nsPublicationScope').selectOption('entire');
  const warningCount=densityWarnings.length;
  await download('#nsSvgExport','detailed-no-labels.svg');
  assert.equal(densityWarnings.length,warningCount);
  assert.doesNotMatch(await readFile(directory+'/detailed-no-labels.svg','utf8'),/data-ns-monitor-key/);
  await page.locator('#nsShowLabels').check();
  await openMenu();await page.locator('#nsPublicationMonitors').uncheck();
  await download('#nsSvgExport','detailed-no-monitors.svg');
  assert.doesNotMatch(await readFile(directory+'/detailed-no-monitors.svg','utf8'),/FM-0[12]|data-ns-monitor/);
  await openMenu();await page.locator('#nsPublicationMonitors').check();
  await page.keyboard.press('Escape');
  // Center a local sheet on the previously crowded CSO, retaining scope lineage.
  await page.evaluate(()=>{
    const current=ICMNetworkSchematic.snapshot(),node=current.nodes.find(item=>item.id==='CSO-01');
    const viewport=document.querySelector('#nsCanvas').getBoundingClientRect();
    current.camera={zoom:4,x:viewport.width/2-node.x*4,y:viewport.height/2-node.y*4};
    ICMNetworkSchematic.restore(current);
  });
  await openMenu();await page.locator('#nsPublicationScope').selectOption('viewport');
  await download('#nsSvgExport','detailed-cso-viewport.svg');
  const csoSvg=await readFile(directory+'/detailed-cso-viewport.svg','utf8');
  assert.doesNotMatch(csoSvg,/FM-0[12]|data-ns-monitor-key/);
  const csoScope=await page.evaluate(xml=>JSON.parse(new DOMParser().parseFromString(xml,'image/svg+xml').querySelector('metadata').textContent),csoSvg);
  assert.ok(csoScope.sourceNodes.includes('CSO-01'));assert.ok(csoScope.sourceEdges.length>0&&csoScope.sourceEdges.length<101);
  assert.match(csoSvg,/>CSO-01</);evidence.csoViewport=csoScope;
  await openMenu();const csoPopup=page.waitForEvent('popup');await page.locator('#nsPdfExport').click();
  const csoReport=await csoPopup;await csoReport.waitForLoadState();await csoReport.emulateMedia({media:'print'});
  assert.deepEqual(await csoReport.locator('svg metadata').evaluate(el=>JSON.parse(el.textContent)),csoScope);
  await csoReport.screenshot({path:directory+'/detailed-cso-print.png',fullPage:true});
  if(engine==='chromium')await csoReport.pdf({path:directory+'/detailed-cso.pdf',format:'A4',landscape:true,printBackground:true});
  await csoReport.close();
  const csoPage=await context.newPage();await csoPage.setViewportSize({width:1400,height:1000});
  await csoPage.setContent('<style>body{margin:0}img{width:1400px}</style><img alt="CSO detail">');
  await csoPage.locator('img').evaluate((img,data)=>{img.src='data:image/svg+xml;base64,'+data;},Buffer.from(csoSvg).toString('base64'));
  await csoPage.locator('img').evaluate(img=>img.decode());await csoPage.screenshot({path:directory+'/detailed-cso-viewport.png'});await csoPage.close();
  // Overlapping continuation sheets keep the junction and its two routes traceable.
  evidence.csoContinuations={};
  for(const id of ['S-02','G-02']){
    await page.evaluate(id=>{
      const current=ICMNetworkSchematic.snapshot(),node=current.nodes.find(item=>item.id===id);
      const viewport=document.querySelector('#nsCanvas').getBoundingClientRect();
      current.camera={zoom:6,x:viewport.width/2-node.x*6,y:viewport.height/2-node.y*6};
      ICMNetworkSchematic.restore(current);
    },id);
    await openMenu();await page.locator('#nsPublicationScope').selectOption('viewport');
    await download('#nsSvgExport','continuation-'+id+'.svg');
    const svg=await readFile(directory+'/continuation-'+id+'.svg','utf8');
    const metadata=await page.evaluate(xml=>JSON.parse(new DOMParser().parseFromString(xml,'image/svg+xml').querySelector('metadata').textContent),svg);
    assert.ok(metadata.sourceNodes.includes(id));assert.ok(metadata.sourceNodes.some(node=>csoScope.sourceNodes.includes(node)));
    evidence.csoContinuations[id]=metadata;
    const shot=await context.newPage();await shot.setViewportSize({width:1400,height:1000});
    await shot.setContent('<style>body{margin:0}img{width:1400px}</style><img alt="Continuation">');
    await shot.locator('img').evaluate((img,data)=>{img.src='data:image/svg+xml;base64,'+data;},Buffer.from(svg).toString('base64'));
    await shot.locator('img').evaluate(img=>img.decode());await shot.screenshot({path:directory+'/continuation-'+id+'.png'});await shot.close();
  }
  await page.evaluate(()=>{
    const current=ICMNetworkSchematic.snapshot();
    const outlet=current.nodes.find(node=>node.id==='OUT-MAIN');
    const viewport=document.querySelector('#nsCanvas').getBoundingClientRect();
    current.camera={zoom:2,x:viewport.width/2-outlet.x*2,y:viewport.height/2-outlet.y*2};
    ICMNetworkSchematic.restore(current);
  });
  await openMenu();await page.locator('#nsPublicationScope').selectOption('viewport');
  await download('#nsSvgExport','detailed-viewport.svg');
  const viewportSvg=await readFile(directory+'/detailed-viewport.svg','utf8');
  const viewportScope=await page.evaluate(xml=>JSON.parse(new DOMParser().parseFromString(xml,'image/svg+xml').querySelector('metadata').textContent),viewportSvg);
  assert.equal(viewportScope.scope,'viewport');
  assert.ok(viewportScope.sourceNodes.includes('OUT-MAIN'));
  assert.ok(!viewportScope.sourceNodes.includes('IN-W'),'Unrepresented offscreen source references are omitted');
  assert.ok(viewportScope.sourceEdges.length>0&&viewportScope.sourceEdges.length<101);
  evidence.viewportSourceLinks=viewportScope.sourceEdges.length;
  const after=await page.evaluate(()=>{const {nodes,edges}=ICMNetworkSchematic.snapshot();return {nodes,edges};});assert.deepEqual(after,source);
  await page.evaluate(()=>ICMNetworkSchematic.restore(null));
  const bent='**** hw_node\nnode_id,node_type,x,y\nA,Manhole,-500,-500\nB,Manhole,500,500\nC,Manhole,-30,20\nD,Manhole,30,20\n'+
    '**** hw_conduit\nus_node_id,ds_node_id,link_suffix,point_array\nA,B,1,"{-500,-500,500,-500,500,500}"\nC,D,1,\n';
  await page.setInputFiles('#nsLoadInput',{name:'synthetic-bent-viewport.csv',mimeType:'text/csv',buffer:Buffer.from(bent)});
  await page.locator('#nsContextUnits').check();await page.locator('#nsContextApply').click();
  await page.locator('#nsContextApply').waitFor({state:'hidden'});
  await page.locator('#nsResetView').click();
  for(let step=0;step<7;step++)await page.locator('#nsZoomIn').click();
  await openMenu();await page.locator('#nsPublicationScope').selectOption('viewport');
  await download('#nsSvgExport','bent-viewport.svg');
  const bentSvg=await readFile(directory+'/bent-viewport.svg','utf8');
  const bentScope=await page.evaluate(xml=>JSON.parse(new DOMParser().parseFromString(xml,'image/svg+xml').querySelector('metadata').textContent),bentSvg);
  assert.deepEqual(bentScope.sourceNodes.sort(),['C','D']);
  assert.deepEqual(bentScope.sourceEdges,['ICM conduit '+JSON.stringify(['C','1'])]);
  evidence.bentViewport={sourceNodes:bentScope.sourceNodes,sourceEdges:bentScope.sourceEdges};
  // A larger dense branched component exercises the bounded-work fallback.
  await page.evaluate(()=>ICMNetworkSchematic.restore(null));
  const denseNodes=Array.from({length:161},(_,i)=>`DENSE-${i},Manhole,${(i%23)*8},${Math.floor(i/23)*8}`).join('\n');
  const denseLinks=Array.from({length:160},(_,i)=>`DENSE-${Math.floor(i/2)},DENSE-${i+1},${i+1}`).join('\n');
  const dense='**** hw_node\nnode_id,node_type,x,y\n'+denseNodes+'\n**** hw_conduit\nus_node_id,ds_node_id,link_suffix\n'+denseLinks+'\n';
  await page.setInputFiles('#nsLoadInput',{name:'synthetic-dense.csv',mimeType:'text/csv',buffer:Buffer.from(dense)});
  await page.locator('#nsContextUnits').check();await page.locator('#nsContextApply').click();await page.locator('#nsContextApply').waitFor({state:'hidden'});
  await page.locator('#nsDetailed').click();await openMenu();await page.locator('#nsPublicationScope').selectOption('entire');
  const beforeDense=densityWarnings.length,startDense=Date.now();await download('#nsSvgExport','dense.svg');
  const denseSeconds=(Date.now()-startDense)/1000;
  assert.ok(densityWarnings.length>beforeDense,'Larger dense export must warn');
  const denseSvg=await readFile(directory+'/dense.svg','utf8');
  const denseScope=await page.evaluate(xml=>{const root=new DOMParser().parseFromString(xml,'image/svg+xml');return {metadata:JSON.parse(root.querySelector('metadata').textContent),labels:root.querySelectorAll('[data-ns-label],[data-ns-edge-label]').length};},denseSvg);
  assert.equal(denseScope.metadata.sourceNodes.length,161);assert.equal(denseScope.metadata.sourceEdges.length,160);
  assert.ok(denseScope.labels>=161,'Fallback retains identifiers');
  evidence.dense={...denseScope,seconds:denseSeconds};
  // E31-01: coincident geographic routes must remain distinguishable without
  // changing native links, and arrows must follow the recorded from/to order.
  const applySynthetic=async(name,content)=>{
    await page.setInputFiles('#nsLoadInput',{name,mimeType:'text/csv',buffer:Buffer.from(content)});
    await page.locator('#nsContextUnits').check();await page.locator('#nsContextApply').click();
    await page.locator('#nsContextApply').waitFor({state:'hidden'});
  };
  const readRoutes=async(target,selector)=>target.evaluate(selector=>[...document.querySelectorAll(selector)].map(group=>{
    const path=group.querySelector('[data-ns-wire]'),length=path.getTotalLength();
    const start=path.getPointAtLength(0),end=path.getPointAtLength(length),middle=path.getPointAtLength(length/2);
    const marker=group.querySelector('[data-ns-direction]');
    const arrow=marker?.getAttribute('points').trim().split(/\s+/).map(point=>point.split(',').map(Number));
    const arrowDirectionDot=arrow?((arrow[0][0]-(arrow[1][0]+arrow[2][0])/2)*(end.x-start.x)+
      (arrow[0][1]-(arrow[1][1]+arrow[2][1])/2)*(end.y-start.y)):null;
    return {id:group.getAttribute('data-ns-edge'),path:path.getAttribute('d'),dash:path.getAttribute('stroke-dasharray'),
      middle:{x:middle.x,y:middle.y},arrow:Boolean(marker),arrowDirectionDot};
  }),selector);
  const assertRouteSpacing=(routes,label)=>{
    assert.equal(new Set(routes.map(route=>route.path)).size,routes.length,label+' have distinct path strings');
    for(let i=0;i<routes.length;i++)for(let j=i+1;j<routes.length;j++)
      assert.ok(Math.hypot(routes[i].middle.x-routes[j].middle.x,routes[i].middle.y-routes[j].middle.y)>3,
        label+' have visible spacing');
  };
  const coincidentFixture='**** hw_node\nnode_id,node_type,x,y\nA,Manhole,0,0\nB,Outfall,180,0\n'+
    '**** hw_conduit\nus_node_id,ds_node_id,link_suffix,direction\n'+
    'A,B,2,nominal\nA,B,1,unknown\nB,A,1,nominal\n';
  await page.evaluate(()=>ICMNetworkSchematic.restore(null));
  await applySynthetic('synthetic-coincident-routes.csv',coincidentFixture);
  await page.locator('#nsSimplified').click();
  const coincidentSource=await page.evaluate(()=>{
    const n=ICMNetworkSchematic.snapshot();return {nodes:n.nodes,edges:n.edges,
      uncertain:Object.fromEntries(n.edges.map(edge=>[edge.id,ICMNetworkCore.directionInfo(edge).uncertain]))};
  });
  const directions=coincidentSource.uncertain;
  const unknownIds=coincidentSource.edges.filter(edge=>directions[edge.id]).map(edge=>edge.id);
  const nominalIds=coincidentSource.edges.filter(edge=>!directions[edge.id]).map(edge=>edge.id);
  assert.equal(unknownIds.length,1,'Fixture has one unconfirmed parallel source link');
  assert.equal(nominalIds.length,2,'Fixture has two nominal source links, including reversed endpoints');
  const canvasRoutes=await readRoutes(page,'#nsSvg [data-ns-edge]');
  assert.deepEqual(canvasRoutes.map(route=>route.id).sort(),coincidentSource.edges.map(edge=>edge.id).sort());
  assertRouteSpacing(canvasRoutes,'Coincident canvas routes');
  for(const route of canvasRoutes){
    if(directions[route.id])assert.equal(route.arrow,false,'Unknown direction has no canvas arrow');
    else assert.ok(route.arrow&&route.arrowDirectionDot>0,'Nominal canvas arrow follows source from/to order: '+route.id);
  }
  await page.locator('#nsCanvas').screenshot({path:directory+'/e31-coincident-canvas.png'});
  await openMenu();await page.locator('#nsPublicationScope').selectOption('entire');
  await download('#nsSvgExport','e31-coincident-routes.svg');
  const coincidentSvg=await readFile(directory+'/e31-coincident-routes.svg','utf8');
  const routePublication=await context.newPage();await routePublication.setContent(coincidentSvg);
  const publishedRoutes=await readRoutes(routePublication,'[data-ns-edge]');
  assert.deepEqual(publishedRoutes.map(route=>route.id).sort(),coincidentSource.edges.map(edge=>edge.id).sort());
  assertRouteSpacing(publishedRoutes,'Coincident published routes');
  for(const route of publishedRoutes){
    if(directions[route.id])assert.equal(route.arrow,false,'Unknown direction has no SVG arrow');
    else assert.ok(route.arrow&&route.arrowDirectionDot>0,'Nominal SVG arrow follows source from/to order: '+route.id);
  }
  const afterCoincidentExport=await page.evaluate(()=>{const n=ICMNetworkSchematic.snapshot();return {nodes:n.nodes,edges:n.edges};});
  assert.deepEqual(afterCoincidentExport,{nodes:coincidentSource.nodes,edges:coincidentSource.edges},
    'Projection and publication leave native source geometry and direction unchanged');
  evidence.coincidentRoutes={sourceEdges:coincidentSource.edges.map(({id,from,to,direction})=>({id,from,to,direction})),canvas:canvasRoutes,publication:publishedRoutes};
  await routePublication.close();

  // Collinear source segmentation must not defeat route coincidence detection:
  // compare a direct uncertain A→B link with a nominal A→X→B reach whose X is
  // retained in native geometry but lies exactly on the same line.
  const collinearFixture='**** hw_node\nnode_id,node_type,x,y\nA,Manhole,0,0\nX,Manhole,90,0\nB,Outfall,180,0\n'+
    '**** hw_conduit\nus_node_id,ds_node_id,link_suffix,direction\n'+
    'A,B,1,unknown\nA,X,2,nominal\nX,B,3,nominal\n';
  await page.evaluate(()=>ICMNetworkSchematic.restore(null));
  await applySynthetic('synthetic-collinear-routes.csv',collinearFixture);
  await page.locator('#nsSimplified').click();
  const collinearSource=await page.evaluate(()=>{const n=ICMNetworkSchematic.snapshot();return {nodes:n.nodes,edges:n.edges};});
  const collinearGraph=await page.evaluate(()=>{
    const n=ICMNetworkSchematic.snapshot(),settings={...ICMNetworkDiagram.defaults('simplified'),...n.diagrams?.simplified};
    return ICMNetworkDiagram.project(n,'simplified',settings,true).edges.map(edge=>({id:edge.id,from:edge.from,to:edge.to,
      sourceEdges:edge.sourceEdges,sourceNodes:edge.sourceNodes,uncertain:ICMNetworkCore.directionInfo(edge).uncertain}));
  });
  assert.equal(collinearGraph.length,2,'Direct uncertain link and folded nominal reach both remain visible');
  const uncertainRoute=collinearGraph.find(edge=>edge.uncertain),nominalReach=collinearGraph.find(edge=>!edge.uncertain);
  assert.ok(uncertainRoute&&nominalReach);
  assert.deepEqual(nominalReach.sourceNodes,['A','X','B'],'The nominal route retains its original collinear source point');
  const collinearCanvas=await readRoutes(page,'#nsSvg [data-ns-edge]');
  assert.deepEqual(collinearCanvas.map(route=>route.id).sort(),collinearGraph.map(edge=>edge.id).sort());
  assertRouteSpacing(collinearCanvas,'Collinear canvas routes');
  for(const route of collinearCanvas){
    if(route.id===uncertainRoute.id)assert.equal(route.arrow,false,'Unconfirmed direct link has no canvas arrow');
    else assert.ok(route.arrow&&route.arrowDirectionDot>0,'Folded nominal route arrow follows A→X→B');
  }
  const collinearBeforeExport=await page.evaluate(()=>{const n=ICMNetworkSchematic.snapshot();return {nodes:n.nodes,edges:n.edges};});
  await openMenu();await page.locator('#nsPublicationScope').selectOption('entire');
  await download('#nsSvgExport','e31-collinear-routes.svg');
  const collinearSvg=await readFile(directory+'/e31-collinear-routes.svg','utf8');
  const collinearPublication=await context.newPage();await collinearPublication.setContent(collinearSvg);
  const collinearPublished=await readRoutes(collinearPublication,'[data-ns-edge]');
  assert.deepEqual(collinearPublished.map(route=>route.id).sort(),collinearGraph.map(edge=>edge.id).sort());
  assertRouteSpacing(collinearPublished,'Collinear published routes');
  for(const route of collinearPublished){
    if(route.id===uncertainRoute.id)assert.equal(route.arrow,false,'Unconfirmed direct link has no SVG arrow');
    else assert.ok(route.arrow&&route.arrowDirectionDot>0,'Folded nominal SVG arrow follows A→X→B');
  }
  const collinearAfterExport=await page.evaluate(()=>{const n=ICMNetworkSchematic.snapshot();return {nodes:n.nodes,edges:n.edges};});
  assert.deepEqual(collinearAfterExport,collinearBeforeExport,'Collinear projection and publication preserve original source points and links');
  evidence.collinearRoutes={nativeNodes:collinearSource.nodes.map(({id,x,y})=>({id,x,y})),sourceEdges:collinearSource.edges.map(({id,from,to})=>({id,from,to})),
    projected:collinearGraph,canvas:collinearCanvas,publication:collinearPublished};
  await collinearPublication.close();

  // Surveyed decimal coordinates exercise exact-float collinearity at the
  // scale used by imported models, while retaining the same route semantics.
  const surveyedFixture='**** hw_node\nnode_id,node_type,x,y\n'+
    'A,Manhole,515000.1,440000.1\nX,Manhole,515090.2,440030.2\nB,Outfall,515180.3,440060.3\n'+
    '**** hw_conduit\nus_node_id,ds_node_id,link_suffix,direction\n'+
    'A,B,1,unknown\nA,X,2,nominal\nX,B,3,nominal\n';
  await page.evaluate(()=>ICMNetworkSchematic.restore(null));
  await applySynthetic('synthetic-surveyed-collinear-routes.csv',surveyedFixture);
  await page.locator('#nsSimplified').click();
  const surveyedSource=await page.evaluate(()=>{const n=ICMNetworkSchematic.snapshot();return {nodes:n.nodes,edges:n.edges};});
  assert.deepEqual(surveyedSource.nodes.filter(node=>['A','X','B'].includes(node.id)).map(({id,x,y,sourcePosition})=>({id,x,y,sourcePosition})),[
    {id:'A',x:515000.1,y:-440000.1,sourcePosition:{x:515000.1,y:-440000.1}},
    {id:'X',x:515090.2,y:-440030.2,sourcePosition:{x:515090.2,y:-440030.2}},
    {id:'B',x:515180.3,y:-440060.3,sourcePosition:{x:515180.3,y:-440060.3}}
  ],'Surveyed decimal source coordinates are preserved exactly');
  const surveyedGraph=await page.evaluate(()=>{
    const n=ICMNetworkSchematic.snapshot(),settings={...ICMNetworkDiagram.defaults('simplified'),...n.diagrams?.simplified};
    return ICMNetworkDiagram.project(n,'simplified',settings,true).edges.map(edge=>({id:edge.id,sourceNodes:edge.sourceNodes,
      uncertain:ICMNetworkCore.directionInfo(edge).uncertain}));
  });
  assert.equal(surveyedGraph.length,2);
  const surveyedUnknown=surveyedGraph.find(edge=>edge.uncertain),surveyedNominal=surveyedGraph.find(edge=>!edge.uncertain);
  assert.ok(surveyedUnknown&&surveyedNominal);
  assert.deepEqual(surveyedNominal.sourceNodes,['A','X','B']);
  const surveyedCanvas=await readRoutes(page,'#nsSvg [data-ns-edge]');
  assertRouteSpacing(surveyedCanvas,'Surveyed decimal canvas routes');
  for(const route of surveyedCanvas){
    if(route.id===surveyedUnknown.id)assert.equal(route.arrow,false,'Surveyed unconfirmed link has no canvas arrow');
    else assert.ok(route.arrow&&route.arrowDirectionDot>0,'Surveyed nominal canvas arrow follows A→X→B');
  }
  const surveyedBeforeExport=await page.evaluate(()=>{const n=ICMNetworkSchematic.snapshot();return {nodes:n.nodes,edges:n.edges};});
  await openMenu();await page.locator('#nsPublicationScope').selectOption('entire');
  await download('#nsSvgExport','e31-surveyed-collinear-routes.svg');
  const surveyedSvg=await readFile(directory+'/e31-surveyed-collinear-routes.svg','utf8');
  const surveyedPublication=await context.newPage();await surveyedPublication.setContent(surveyedSvg);
  const surveyedPublished=await readRoutes(surveyedPublication,'[data-ns-edge]');
  assertRouteSpacing(surveyedPublished,'Surveyed decimal published routes');
  for(const route of surveyedPublished){
    if(route.id===surveyedUnknown.id)assert.equal(route.arrow,false,'Surveyed unconfirmed link has no SVG arrow');
    else assert.ok(route.arrow&&route.arrowDirectionDot>0,'Surveyed nominal SVG arrow follows A→X→B');
  }
  const surveyedAfterExport=await page.evaluate(()=>{const n=ICMNetworkSchematic.snapshot();return {nodes:n.nodes,edges:n.edges};});
  assert.deepEqual(surveyedAfterExport,surveyedBeforeExport,'Surveyed-route publication leaves source geometry and direction unchanged');
  evidence.surveyedCollinearRoutes={nativeNodes:surveyedSource.nodes.filter(node=>['A','X','B'].includes(node.id)).map(({id,x,y,sourcePosition})=>({id,x,y,sourcePosition})),
    projected:surveyedGraph,canvas:surveyedCanvas,publication:surveyedPublished};
  await surveyedPublication.close();

  // E31-02: the compact System feeder's provenance belongs in a viewport
  // publication only while its complete feeder badge is visible. Check both
  // the positive visible case and a badge placed fully below the live canvas.
  const feederFixture='**** hw_node\nnode_id,node_type,x,y\nA,Manhole,0,0\nB,Manhole,100,0\nC,Outfall,180,0\n'+
    '**** hw_conduit\nus_node_id,ds_node_id,link_suffix\nA,B,1\nB,C,1\n';
  await page.evaluate(()=>ICMNetworkSchematic.restore(null));
  await applySynthetic('synthetic-system-feeder.csv',feederFixture);
  await page.locator('#nsSystem').click();
  const feederSource=await page.evaluate(()=>{const n=ICMNetworkSchematic.snapshot();return {nodes:n.nodes,edges:n.edges};});
  const feederEdgeIds=feederSource.edges.map(edge=>edge.id).sort();
  const setFeederCamera=async placement=>page.evaluate(placement=>{
    const state=ICMNetworkSchematic.snapshot(),mode='system',options={...ICMNetworkDiagram.defaults(mode),...state.diagrams?.[mode]};
    const graph=ICMNetworkDiagram.project(state,mode,options,true),layout=ICMNetworkDiagram.layout(graph,options),point=layout.positions.get('C');
    const svg=document.querySelector('#nsSvg'),bounds=svg.getBoundingClientRect(),y=placement==='visible'?bounds.height/2:bounds.height-12;
    state.camera={zoom:1,x:bounds.width/2-point.x,y:y-point.y};ICMNetworkSchematic.restore(state);
    const live=svg.getBoundingClientRect(),badge=svg.querySelector('[data-ns-system-feeders="C"]')?.getBoundingClientRect();
    return {svg:{left:live.left,right:live.right,top:live.top,bottom:live.bottom},badge:badge&&{left:badge.left,right:badge.right,top:badge.top,bottom:badge.bottom}};
  },placement);
  const exportViewportMetadata=async(file)=>{
    await openMenu();await page.locator('#nsPublicationScope').selectOption('viewport');await download('#nsSvgExport',file);
    const xml=await readFile(directory+'/'+file,'utf8');
    return page.evaluate(xml=>JSON.parse(new DOMParser().parseFromString(xml,'image/svg+xml').querySelector('metadata').textContent),xml);
  };
  const visibleFeederBounds=await setFeederCamera('visible');
  assert.ok(visibleFeederBounds.badge&&visibleFeederBounds.badge.left>=visibleFeederBounds.svg.left&&
    visibleFeederBounds.badge.right<=visibleFeederBounds.svg.right&&visibleFeederBounds.badge.top>=visibleFeederBounds.svg.top&&
    visibleFeederBounds.badge.bottom<=visibleFeederBounds.svg.bottom,'Positive case places the complete feeder badge in view');
  const visibleFeeder=await exportViewportMetadata('e31-system-feeder-visible.svg');
  const visibleGroup=visibleFeeder.groups?.find(group=>JSON.stringify([...group.sourceEdges].sort())===JSON.stringify(feederEdgeIds));
  assert.ok(visibleGroup,'A fully visible System feeder retains its source-link ownership in viewport metadata');
  assert.ok(['A','B'].every(id=>visibleGroup.sourceNodes.includes(id)));
  const clippedFeederBounds=await setFeederCamera('clipped');
  assert.ok(clippedFeederBounds.badge&&clippedFeederBounds.badge.top>=clippedFeederBounds.svg.bottom,
    'Negative case places the complete feeder badge below the viewport');
  await page.locator('#nsCanvas').screenshot({path:directory+'/e31-system-feeder-clipped-canvas.png'});
  const clippedFeeder=await exportViewportMetadata('e31-system-feeder-clipped.svg');
  assert.ok(!clippedFeeder.groups?.some(group=>JSON.stringify([...group.sourceEdges].sort())===JSON.stringify(feederEdgeIds)),
    'A fully clipped System feeder is excluded from viewport metadata');
  assert.ok(feederEdgeIds.every(id=>!clippedFeeder.sourceEdges.includes(id)),
    'A fully clipped System feeder contributes no source links to the viewport');
  evidence.systemFeederViewport={edgeIds:feederEdgeIds,visible:{bounds:visibleFeederBounds,metadata:visibleFeeder},
    clipped:{bounds:clippedFeederBounds,metadata:clippedFeeder}};

  // E31-03: geographic Simplified mode retains the typed endpoints of a
  // secondary control when the Secondary controls display option is off.
  const controlFixture='**** hw_node\nnode_id,node_type,x,y\nA,Manhole,0,0\nB,Manhole,1000,0\n'+
    'C,Manhole,1010,0\nD,Manhole,1020,0\n**** hw_conduit\nus_node_id,ds_node_id,link_suffix\n'+
    'A,B,1\nC,D,1\n**** hw_orifice\nus_node_id,ds_node_id,link_suffix\nB,C,1\n';
  await page.evaluate(()=>ICMNetworkSchematic.restore(null));
  await applySynthetic('synthetic-geographic-control.csv',controlFixture);
  await page.locator('#nsSimplified').click();
  const controlSourceBefore=await page.evaluate(()=>ICMNetworkSchematic.snapshot().edges);
  const diagramOptions=page.locator('#nsDiagramOptions');
  if(!await diagramOptions.evaluate(element=>element.open))await diagramOptions.locator(':scope > summary').click();
  await page.locator('#nsSecondaryControls').uncheck();
  const typedControl=await page.evaluate(()=>{
    const snapshot=ICMNetworkSchematic.snapshot(),edge=snapshot.edges.find(item=>item.from==='B'&&item.to==='C');
    const graph=ICMNetworkDiagram.project(snapshot,'simplified',{...ICMNetworkDiagram.defaults('simplified'),...snapshot.diagrams?.simplified},true);
    const rendered=[...document.querySelectorAll('#nsSvg [data-ns-node]')].map(node=>node.dataset.nsNode);
    const group=[...document.querySelectorAll('#nsSvg [data-ns-edge]')].find(item=>item.dataset.nsEdge===edge?.id);
    const marker=group?.querySelector('[data-ns-structure]'),transform=marker?.getAttribute('transform')||'';
    const match=transform.match(/translate\(([-+\d.e]+)[ ,]+([-+\d.e]+)\)/),position=match?{x:Number(match[1]),y:Number(match[2])}:null;
    const points=Object.fromEntries(['B','C'].map(id=>{const value=document.querySelector('#nsSvg [data-ns-node="'+id+'"]').getAttribute('transform').match(/translate\(([-+\d.e]+)[ ,]+([-+\d.e]+)\)/);return [id,{x:Number(value[1]),y:Number(value[2])}];}));
    return {edgeId:edge?.id,table:edge?.icm?.table,projectedNodes:graph.nodes.map(node=>node.id),rendered,markerId:marker?.dataset.nsSourceStructure,position,points,source:edge};
  });
  assert.equal(typedControl.table,'hw_orifice');
  for(const id of ['B','C']){assert.ok(typedControl.projectedNodes.includes(id));assert.ok(typedControl.rendered.includes(id));}
  assert.equal(typedControl.markerId,typedControl.edgeId,'The route retains its typed orifice marker and source-link identity');
  const span=typedControl.points.C.x-typedControl.points.B.x;
  assert.ok(span>0&&typedControl.position&&typedControl.position.x>typedControl.points.B.x&&typedControl.position.x<typedControl.points.C.x,
    'The orifice marker remains between its two native geographic endpoints');
  const controlSourceAfter=await page.evaluate(()=>ICMNetworkSchematic.snapshot().edges);
  assert.deepEqual(controlSourceAfter,controlSourceBefore,'Geographic projection leaves the typed source link unchanged');
  evidence.geographicControl={edgeId:typedControl.edgeId,table:typedControl.table,projectedNodes:typedControl.projectedNodes,
    rendered:typedControl.rendered,markerId:typedControl.markerId,position:typedControl.position,points:typedControl.points};
  // A typed operational route can have both classifications while direction remains unresolved.
  const mixedFixture='**** hw_node\nnode_id,node_type,x,y\nA,Manhole,100,100\nB,Outfall,200,100\n'+
    '**** hw_conduit\nus_node_id,ds_node_id,link_suffix,route_type,hydraulic_type,flow_direction\nA,B,1,Overflow,Pumped,Unconfirmed\n';
  await page.evaluate(()=>ICMNetworkSchematic.restore(null));
  await applySynthetic('synthetic-mixed-route.csv',mixedFixture);
  await page.locator('#nsOverview').click();
  await page.locator('#nsFit').click();
  const connector=page.locator('#nsSvg [data-ns-edge]');
  assert.match(await connector.getAttribute('aria-label'),/Direction unconfirmed.*Pumped route.*Overflow route/);
  assert.match(await connector.locator('[data-ns-route-classifications]').textContent(),/Pumped.*Overflow/);
  assert.equal(await connector.locator('[data-ns-direction]').count(),0);
  const cropIntersection=await page.evaluate(()=>{
    const snapshot=ICMNetworkSchematic.snapshot(),svg=document.querySelector('#nsSvg');
    snapshot.camera.y+=svg.clientHeight-5-svg.querySelector('[data-ns-wire]').getBBox().y;
    ICMNetworkSchematic.restore(snapshot);
    return svg.querySelector('[data-ns-route-classifications]').getBBox().y>svg.clientHeight;
  });
  assert.equal(cropIntersection,true,'Fixture leaves the wire in view and the classification label outside the crop');
  const mixedViewport=await exportViewportMetadata('mixed-classifications-viewport.svg');
  assert.deepEqual(mixedViewport.reaches[0].memberRouteKinds,[['pumped','overflow']]);
  const mixedSvg=await readFile(directory+'/mixed-classifications-viewport.svg','utf8');
  const mixedLegend=await page.evaluate(text=>{
    const document=new DOMParser().parseFromString(text,'image/svg+xml');
    return document.querySelector('[data-ns-publication-classifications]')?.textContent;
  },mixedSvg);
  assert.match(mixedLegend,/A\.1.*Pumped route.*Overflow route/);
  evidence.mixedClassificationsViewport={sourcePreserved:true,legend:mixedLegend};

  // OS OSTN15 independent test point TP01; official published reference rounded to eight decimal places.
  const coordinateFixture='**** hw_node\nnode_id,node_type,x,y,ground_level\nA,Manhole,91492.146,11318.804,82.5\nB,Outfall,91528.146,11318.804,80\n'+
    '**** hw_conduit\nus_node_id,ds_node_id,link_suffix,shape,conduit_length,point_array\n'+
    'A,B,1,CIRC,42,"{'+Array.from({length:37},(_,index)=>(91492.146+index)+',11318.804').join(',')+'}"\n';
  await page.evaluate(()=>ICMNetworkSchematic.restore(null));
  await applySynthetic('synthetic-coordinate.csv',coordinateFixture);
  const coordinateBefore=await page.evaluate(()=>ICMNetworkSchematic.snapshot());
  await openMenu();
  await page.locator('#nsCoordinateExport').click();
  const coordinateAction=page.locator('#nsCoordinateDownload');
  assert.equal(await coordinateAction.isDisabled(),true,'The export requires explicit source CRS confirmation');
  await page.locator('#nsCoordinateConfirm').check();
  const coordinatesReady=page.waitForEvent('download');
  await coordinateAction.click();
  const coordinateFile=await coordinatesReady;
  assert.equal(coordinateFile.suggestedFilename(),'hydra-network-etrs89-coordinates.json');
  const coordinates=JSON.parse(await readFile(await coordinateFile.path(),'utf8'));
  assert.deepEqual([coordinates.source,coordinates.target,coordinates.operation],['EPSG:27700','EPSG:4258','OSTN15']);
  assert.equal(coordinates.links[0].originalVertices.length,37);
  const checkPoint=coordinates.nodes.find(node=>node.id==='A');
  const expectedTP01=[-6.29977752,49.92226394];
  assert.ok(Math.abs(checkPoint.longitude-expectedTP01[0])<3e-7);
  assert.ok(Math.abs(checkPoint.latitude-expectedTP01[1])<3e-7);
  assert.deepEqual(await page.evaluate(()=>ICMNetworkSchematic.snapshot()),coordinateBefore,'Derived export preserves the source network');
  evidence.coordinateExport={operation:coordinates.operation,control:'OSTN15 TP01',originalVertices:37,result:'PASS'};
  assert.deepEqual(errors,[]);privacy.assertClean();evidence.sourcePreserved=true;
  console.log('NETWORK_PUBLICATION_REVIEW_PASS',engine,directory);
}catch(error){evidence.failure=error.stack;await page.screenshot({path:directory+'/failure.png',fullPage:true}).catch(()=>{});throw error;}
finally{await writeFile(directory+'/review.json',JSON.stringify(evidence,null,2)+'\n');await browser.close();}
