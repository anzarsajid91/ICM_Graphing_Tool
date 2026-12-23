import assert from 'node:assert/strict';
import {mkdir,readFile} from 'node:fs/promises';
import {chromium,firefox} from 'playwright';
import {browserLaunchOptions,browserContextOptions} from './browser-environment.mjs';
import {installPrivacyGuard} from './privacy-network.mjs';
const engine=process.env.ICM_BROWSER||'chromium',base=process.env.ICM_BASE_URL||'http://127.0.0.1:8000/';
const evidence=process.env.ICM_EVIDENCE_DIR;
const browser=await {chromium,firefox}[engine].launch(browserLaunchOptions());
const context=await browser.newContext({...browserContextOptions(),viewport:{width:1440,height:900},acceptDownloads:true,reducedMotion:'reduce'});
const guard=installPrivacyGuard(context,base),page=await context.newPage(),errors=[];
page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
const snapshot=()=>page.evaluate(()=>ICMNetworkSchematic.snapshot());
async function saveScreenshot(name){if(evidence){await mkdir(evidence,{recursive:true});await page.screenshot({path:evidence+'/'+engine+'-'+name+'.png',fullPage:false,animations:'disabled'});}}
async function exportMetadata(scope){
  const menu=page.locator('.ns-export-menu');
  if(!await menu.evaluate(el=>el.open))await menu.locator(':scope > summary').click();
  await page.locator('#nsPublicationScope').selectOption(scope);
  const promise=page.waitForEvent('download');await page.locator('#nsSvgExport').click();const file=await promise;
  const xml=await readFile(await file.path(),'utf8');
  return page.evaluate(xml=>JSON.parse(new DOMParser().parseFromString(xml,'image/svg+xml').querySelector('metadata').textContent),xml);
}
try{
 await guard.navigate(page,base);
 await page.getByRole('link',{name:'Open network schematic'}).click();
 await page.locator('#nsSvg').waitFor();
 await page.evaluate(()=>{
  const network=ICMNetworkCore.empty();
  const node=(id,type,x,y)=>network.nodes.push({id,name:'Synthetic '+id,type,x,y,colour:'blue',bindings:[],exclusions:[],defaults:{observed:'',model:''},gap:900,confirmed:false});
  const edge=(id,from,to,table='hw_conduit')=>network.edges.push({id,name:id,from,to,colour:'blue',arrow:true,icm:{table}});
  for(let i=0;i<28;i++){
    node('T'+i,i===0?'pump':i===12?'cso':i===27?'wwtw':'manhole',i*80,300);
    if(i)edge('trunk'+i,'T'+(i-1),'T'+i);
    if(i>0&&i<27){node('L'+i,'manhole',i*80,70+(i%2)*60);edge('feeder'+i,'L'+i,'T'+i);}
  }
  node('O1','outfall',1000,450);edge('overflow','T12','O1','hw_weir');
  ICMNetworkSchematic.restore(network);
 });
 const original=await snapshot();
 await page.locator('#nsStrategic').click();await page.locator('#nsFit').click();await page.locator('#nsCanvas').scrollIntoViewIfNeeded();
 const strategicCount=await page.locator('#nsSvg [data-ns-node]').count();await saveScreenshot('strategic-receiver-groups');
 await page.locator('#nsSystem').click();await page.locator('#nsFit').click();await page.locator('#nsCanvas').scrollIntoViewIfNeeded();
 const systemCount=await page.locator('#nsSvg [data-ns-node]').count();
 assert(await page.evaluate(()=>{
  const n=ICMNetworkSchematic.snapshot();
  return [...document.querySelectorAll('#nsSvg [data-ns-node]')].every(g=>{
    const a=n.nodes.find(node=>node.id===g.dataset.nsNode),p=a.sourcePosition||a,m=g.transform.baseVal.consolidate().matrix;
    return Math.abs(m.e-(p.x*n.camera.zoom+n.camera.x))<0.01&&Math.abs(m.f-(p.y*n.camera.zoom+n.camera.y))<0.01;
  });
 }),'System retains exact source positions');
 assert(systemCount<strategicCount*.35,'System must genuinely summarize receiving nodes');
 const graph=await page.evaluate(()=>{
  const n=ICMNetworkSchematic.snapshot(),g=ICMNetworkDiagram.project(n,'system',{...ICMNetworkDiagram.defaults('system'),...n.diagrams?.system});
  const group=g.nodeToGroup.get('L1');return {group,reach:g.edges.find(e=>e.id===group.host.id),groups:g.groups.length};
 });
 assert.equal(graph.group.outlet,'T1');assert.equal(graph.group.host.kind,'reach');
 const badge=page.locator('#nsSvg [data-ns-reach-feeders="'+graph.reach.id+'"]');
 assert.equal(await badge.isVisible(),true);await saveScreenshot('system-contract-reach-summary');
 const full=await exportMetadata('entire');
 assert.deepEqual(full.sourceEdges.sort(),original.edges.map(e=>e.id).sort());
 const exact=full.groups.find(g=>g.key===graph.group.key);
 assert.equal(full.layout,'spatial');assert.equal(exact.outlet,'T1');assert.equal(exact.connector,'feeder1');assert.equal(exact.host.id,graph.reach.id);
 const attach=full.reaches.find(r=>r.id===graph.reach.id).feederAttachments.find(a=>a.groupKey===graph.group.key);
 assert.equal(attach.outlet,'T1');assert.equal(attach.sourceNodeIndex,graph.group.host.sourceNodeIndex);
 // A visible host edge alone must not imply the off-sheet feeder groups appear.
 if(await page.locator('.ns-export-menu').evaluate(el=>el.open))await page.locator('.ns-export-menu > summary').click();
 // Test the viewport exclusion in logical placement, where fixed routes
 // permit a predictable clipped badge. Spatial exports above independently
 // assert the entire represented source population and exact layout.
 await page.locator('#nsDiagramOptions > summary').click();
 await page.locator('#nsDiagramLayout').selectOption('logical');
 await page.locator('#nsDiagramOptions > summary').click();
 const clipped=await page.evaluate(id=>{
  const b=document.querySelector('[data-ns-reach-feeders="'+id+'"]'),svg=document.getElementById('nsSvg');
  const B=b.getBoundingClientRect(),S=svg.getBoundingClientRect();const n=ICMNetworkSchematic.snapshot();
  n.camera.x+=S.left-B.right-8;ICMNetworkSchematic.restore(n);
  const V=document.getElementById('nsSvg').getBoundingClientRect();
  const restored=document.querySelector('[data-ns-reach-feeders="'+id+'"]').getBoundingClientRect();
  const host=document.querySelector('[data-ns-edge="'+id+'"] [data-ns-wire]').getBoundingClientRect();
  return {badgeOutside:restored.right<V.left,hostInside:host.right>V.left&&host.left<V.right};
 },graph.reach.id);
 assert(clipped.badgeOutside&&clipped.hostInside,'Clipped badge with visible host is a meaningful viewport case');
 const view=await exportMetadata('viewport');
 assert(view.reaches.some(r=>r.id===graph.reach.id));
 assert(!view.groups?.some(g=>g.key===graph.group.key));assert(!view.sourceEdges.includes('feeder1'));
 if(await page.locator('.ns-export-menu').evaluate(el=>el.open))await page.locator('.ns-export-menu > summary').click();
 await page.locator('#nsFit').click();
 await page.locator('#nsSvg [data-ns-edge="'+graph.reach.id+'"]').press('Enter');
 const panel=page.locator('#nsReach');
 assert.match(await panel.innerText(),/Schematic reach/);
 const groups=panel.getByRole('combobox',{name:'Grouped feeder entering reach'});
 await groups.selectOption(graph.group.key);
 await panel.getByRole('button',{name:'Review feeder',exact:true}).click();
 assert.match(await panel.innerText(),/source links to T1/);
 await panel.getByRole('button',{name:'Expand branch'}).click();
 assert.equal(await page.locator('#nsSvg [data-ns-node="L1"]').count(),1);
 assert.equal(await page.locator('#nsSvg [data-ns-node="T1"]').count(),1);
 await page.locator('#nsDiagramOptions > summary').click();await page.locator('#nsDiagramCollapse').click();
 assert.equal(await page.locator('#nsSvg [data-ns-node]').count(),systemCount);
 await page.locator('#nsAssetSearch').fill('L1');await page.locator('#nsAssetSearch').press('Enter');
 assert.match(await page.locator('#nsPopup').innerText(),/Synthetic L1/);
 // Hide must apply to the whole contracted reach, not just its first edge ID.
 if(await page.locator('#nsDiagramOptions').evaluate(el=>!el.open))await page.locator('#nsDiagramOptions > summary').click();
 await page.locator('#nsSvg [data-ns-edge="'+graph.reach.id+'"]').press('Enter');
 await page.locator('#nsHideDiagramAsset').click();
 const hidden=await snapshot();const hiddenKeys=new Set(hidden.diagrams.system.hidden.filter(ref=>ref.kind==='edge').map(ref=>ref.id));
 for(const id of graph.reach.sourceEdges)assert(hiddenKeys.has(id),'Hidden reach retains each source member');
 const hiddenExport=await exportMetadata('entire');
 for(const id of graph.reach.sourceEdges)assert(!hiddenExport.sourceEdges.includes(id),'Hidden source member not represented in export');
 if(await page.locator('.ns-export-menu').evaluate(el=>el.open))await page.locator('.ns-export-menu > summary').click();
 await page.locator('#nsRestoreDiagramAssets').click();
 assert.equal((await snapshot()).diagrams.system.hidden.length,0);
 const final=await snapshot();assert.deepEqual(final.nodes,original.nodes);assert.deepEqual(final.edges,original.edges);
 guard.assertClean();assert.deepEqual(errors,[]);
 console.log('NETWORK_SYSTEM_REACH_BROWSER_PASS',engine,JSON.stringify({strategicCount,systemCount,groups:graph.groups}));
}finally{await browser.close();}
