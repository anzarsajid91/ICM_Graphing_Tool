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
  await page.locator('#nsShowLabels').check();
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
  assert.deepEqual(errors,[]);privacy.assertClean();evidence.sourcePreserved=true;
  console.log('NETWORK_PUBLICATION_REVIEW_PASS',engine,directory);
}catch(error){evidence.failure=error.stack;await page.screenshot({path:directory+'/failure.png',fullPage:true}).catch(()=>{});throw error;}
finally{await writeFile(directory+'/review.json',JSON.stringify(evidence,null,2)+'\n');await browser.close();}
