import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {chromium,firefox} from 'playwright';
import {browserLaunchOptions,browserContextOptions} from './browser-environment.mjs';
import {installPrivacyGuard} from './privacy-network.mjs';
import {trackControls} from './control-evidence.mjs';
import {nativeNetwork} from './network-route-fixture.mjs';

const engine=process.env.ICM_BROWSER||'chromium';
const base=process.env.ICM_BASE_URL||'http://127.0.0.1:8000/';
const evidence=process.env.ICM_EVIDENCE_DIR;
const browser=await (engine==='firefox'?firefox:chromium).launch(browserLaunchOptions());
const manifest=JSON.parse(await readFile(new URL('../../reference/current-tool/synthetic-manifest.json',import.meta.url)));
const coordinates=[[0,450],[0,330],[0,160],[250,360],[0,10],[250,115],[510,235],[510,25],[780,160]];
const rows=['HydraBench network context v1','record,id,type,name,x_m,y_m,from,to'];
for(const [i,[id,,,upstream]] of manifest.association_rows.entries()){
  rows.push(['node',id,'manhole',id,...coordinates[i],'',''].join(','));
  for(const from of upstream.split(',').map(item=>item.trim()).filter(Boolean)){
    rows.push(['link',from+'-'+id,'','','','',from,id].join(','));
  }
}
const fixture=rows.join('\n')+'\n';
const geometry=page=>page.evaluate(()=>{
  const {nodes,edges}=ICMNetworkSchematic.snapshot();
  return {nodes:nodes.map(({id,x,y})=>({id,x,y})),edges:edges.map(({id,from,to,bends})=>({id,from,to,bends}))};
});
const settings=page=>page.evaluate(()=>ICMNetworkSchematic.snapshot().diagrams);
const errors=[];
try{
  if(evidence)await mkdir(evidence,{recursive:true});
  const context=await browser.newContext({...browserContextOptions(),viewport:{width:1520,height:1000},reducedMotion:'reduce',acceptDownloads:true});
  const guard=installPrivacyGuard(context,base);
  const writeControls=await trackControls(context,engine+'-network-diagram-controls.json');
  const page=await context.newPage(),ui=selector=>page.locator(selector);
  page.on('pageerror',error=>errors.push(error.message));
  const click=selector=>ui(selector).click();
  const load=(name,buffer,type='text/csv')=>ui('#nsLoadInput').setInputFiles({name,mimeType:type,buffer:Buffer.from(buffer)});
  const screenshot=async name=>{
    if(evidence)await ui('#nsCanvas').screenshot({path:evidence+'/'+engine+'-'+name+'.png',animations:'disabled'});
  };
  async function download(selector,extension){
    if(selector!=='#nsExportNetwork'&&!await ui('.ns-export-menu').evaluate(menu=>menu.open))await click('.ns-export-menu > summary');
    const request=page.waitForEvent('download');
    await click(selector);
    const file=await request;
    assert(file.suggestedFilename().endsWith(extension));
    return readFile(await file.path());
  }
  await guard.navigate(page,base);
  await page.getByRole('link',{name:'Open network schematic'}).click();
  await load('bundled-survey.csv',fixture);
  await ui('#nsContextApply').waitFor();
  await ui('#nsContextLayout').selectOption({label:'Engineering schematic'});
  await click('#nsContextApply');
  await ui('#nsContextApply').waitFor({state:'hidden'});
  assert.equal(await ui('#nsOverview').getAttribute('aria-pressed'),'true');
  const original=await geometry(page);
  assert.deepEqual(original.nodes.map(node=>[node.x,node.y]),coordinates.map(([x,y])=>[x,-y]),
    'The initial schematic option preserves geographic easting and screen-space northing');
  const simpleLabels=await ui('#nsSvg [data-ns-label]').count();
  assert.equal(simpleLabels,9);
  const positions=await page.evaluate(()=>{
    const n=ICMNetworkSchematic.snapshot();
    return [...document.querySelectorAll('#nsSvg [data-ns-node]')].every(g=>{
      const {e:x,f:y}=g.transform.baseVal.consolidate().matrix;
      const p=n.nodes.find(node=>node.id===g.dataset.nsNode).sourcePosition;
      return Math.abs(x-(p.x*n.camera.zoom+n.camera.x))<0.01&&Math.abs(y-(p.y*n.camera.zoom+n.camera.y))<0.01;
    });
  });
  assert(positions,'Default engineering view retains source coordinates under a single camera transform');
  await click('#nsDiagramOptions > summary');
  await ui('#nsDiagramLayout').selectOption('logical');
  await click('#nsDiagramOptions > summary');
  const segments=await ui('#nsSvg [data-ns-wire]').evaluateAll(elements=>elements.map(element=>element.getAttribute('d')));
  assert.equal(segments.length,8);
  for(const path of segments){
    const xy=path.match(/-?\d+(?:\.\d+)?/g).map(Number);
    for(let i=2;i<xy.length;i+=2)assert(xy[i]===xy[i-2]||xy[i+1]===xy[i-1]);
  }
  await click('#nsFit');
  await screenshot('survey-engineering');
  await click('#nsStrategic');
  const grouped=ui('#nsSvg [data-ns-branch-group]');
  assert((await grouped.count())>0);
  const feederLabel=grouped.first().locator('[data-ns-label]').filter({hasText:'→'});
  assert(await feederLabel.isVisible());
  assert.match(await feederLabel.textContent(),/\S+\s*→\s*\S+/,'The folded feeder identifies its source and receiving asset');
  await screenshot('survey-strategic');
  const compactCount=await ui('#nsSvg [data-ns-node]').count();
  const groupId=await grouped.first().getAttribute('data-ns-node');
  await grouped.first().press('Enter');
  assert.match(await ui('#nsReach').innerText(),/one nominal connection downstream/);
  await ui('#nsReach').getByRole('button',{name:'Expand branch'}).click();
  assert((await ui('#nsSvg [data-ns-node]').count())>compactCount);
  await click('#nsDiagramOptions > summary');
  await ui('#nsSvg [data-ns-node="'+groupId+'"]').press('Enter');
  await click('#nsDiagramCollapseSelection');
  assert.equal(await ui('#nsSvg [data-ns-node]').count(),compactCount);
  await grouped.first().press('Enter');
  await ui('#nsReach').getByRole('button',{name:'Expand branch'}).click();
  await click('#nsDiagramCollapse');
  assert.equal(await ui('#nsSvg [data-ns-node]').count(),compactCount);
  await click('#nsOverview');
  // Selection may survive switching, so first assert the geometry-specific
  // affordances on simplified; its layout controls must never be in the tab order.
  await click('#nsSimplified');
  for(const id of ['nsDiagramAuto','nsDiagramEdit','nsDiagramResetLayout','nsPinDiagramPosition','nsDiagramWaypoint','nsDiagramResetRoute'])
    assert.equal(await ui('#'+id).isVisible(),false,id+' is not applicable in a geographic view');
  await click('#nsOverview');
  await ui('#nsDiagramLayout').selectOption('logical');
  assert.equal(await ui('#nsDiagramAuto').isVisible(),true);
  await ui('#nsDiagramOrientation').selectOption('vertical');
  assert.equal((await settings(page)).engineering.orientation,'vertical');
  await ui('#nsSecondaryControls').uncheck();
  assert.equal((await settings(page)).engineering.controls,false);
  await ui('#nsSecondaryControls').check();
  await ui('#nsSimplification').selectOption('compact');
  const engineeringCompactCount=await ui('#nsSvg [data-ns-node]').count();
  // Strategic folds ordinary singleton tributaries while compact engineering
  // retains them. Both counts are measured in the exact bundled fixture.
  assert.equal(engineeringCompactCount,3);
  assert.equal(compactCount,2);
  assert(engineeringCompactCount>compactCount);
  await ui('#nsSimplification').selectOption('standard');
  await ui('#nsShowLabels').uncheck();
  assert.equal(await ui('#nsSvg').getAttribute('data-ns-labels-hidden'),'');
  await ui('#nsShowLabels').check();
  await ui('#nsShowMonitors').uncheck();
  await ui('#nsShowMonitors').check();

  const node=ui('#nsSvg [data-ns-node="FM2961"]');
  await ui('#nsAssetSearch').fill('FM2961');
  await ui('#nsAssetSearch').press('Enter');
  assert.match(await ui('#nsPopup').getByRole('heading').first().textContent(),/FM2961/);
  const inspectedAction=await ui('#nsPopup [data-ns-edit-selected]').elementHandle();
  await ui('#nsAssetSearch').dispatchEvent('change');
  assert(await inspectedAction.evaluate(action=>action.isConnected),'The repeated search change preserves the active inspector action');
  await node.press('Enter');
  await click('#nsPinDiagramPosition');
  const pinned=(await settings(page)).engineering.positions.find(point=>point.id==='FM2961');
  assert(pinned);
  await click('#nsDiagramEdit');
  await node.press('ArrowRight');
  const moved=(await settings(page)).engineering.positions.find(point=>point.id==='FM2961');
  assert(moved.x>pinned.x);
  await click('#nsDiagramEdit');
  await click('#nsDiagramUndo');
  assert.deepEqual((await settings(page)).engineering.positions.find(point=>point.id==='FM2961'),pinned);
  await click('#nsDiagramRedo');
  assert.deepEqual((await settings(page)).engineering.positions.find(point=>point.id==='FM2961'),moved);
  await node.press('Enter');
  await click('#nsHideDiagramAsset');
  assert.equal(await node.count(),0);
  await click('#nsRestoreDiagramAssets');
  await node.waitFor();
  await ui('#nsSvg [data-ns-edge]').first().press('Enter');
  await click('#nsDiagramWaypoint');
  await page.keyboard.press('Enter');
  assert.equal((await settings(page)).engineering.routes[0].points.length,1);
  await click('#nsDiagramResetRoute');
  assert.equal((await settings(page)).engineering.routes.length,0);
  await click('#nsDiagramAuto');
  assert((await settings(page)).engineering.positions.some(point=>point.id==='FM2961'));
  assert.deepEqual(await geometry(page),original,'Diagram layout changes preserve all original geometry');

  await click('#nsDiagramOptions > summary');
  await click('#nsReviewTools > summary');
  await ui('#nsReviewTools').getByText('Views & snapshots',{exact:true}).click();
  await ui('#nsViewName').fill('Report view');
  await click('#nsSaveView');
  await click('#nsStrategic');
  await ui('#nsViewSelect').selectOption({label:'Report view'});
  assert.equal(await ui('#nsOverview').getAttribute('aria-pressed'),'true');
  assert.equal(await ui('#nsDiagramOrientation').inputValue(),'vertical');
  await click('#nsReviewTools > summary');
  await click('#nsDiagramOptions > summary');
  await ui('#nsDiagramOrientation').selectOption('horizontal');
  await click('#nsDiagramOptions > summary');
  await click('#nsFullscreen');
  assert.equal(await ui('#nsFullscreen').getAttribute('aria-pressed'),'true');
  await ui('#nsCanvas').press('Escape');
  assert.equal(await ui('#nsFullscreen').getAttribute('aria-pressed'),'false');
  await click('.ns-export-menu > summary');
  await ui('#nsPublicationTitle').fill('Bundled survey topology <report>');
  const svg=await download('#nsSvgExport','.svg');
  assert.match(svg.toString(),/Bundled survey topology &lt;report&gt;/);
  assert.match(svg.toString(),/FM2961/);
  assert.doesNotMatch(svg.toString(),/tabindex=|data-ns-position-pin/);
  const png=await download('#nsPngExport','.png');
  assert.equal(png.readUInt32BE(0),0x89504e47);
  assert(png.readUInt32BE(16)>1000);
  const popup=page.waitForEvent('popup');
  await click('.ns-export-menu > summary');
  await click('#nsPdfExport');
  const report=await popup;
  await report.getByRole('button',{name:'Print / save PDF'}).waitFor();
  assert.match(await report.locator('body > svg').textContent(),/Bundled survey topology/);
  if(evidence){
    await writeFile(evidence+'/'+engine+'-survey-engineering.svg',svg);
    await writeFile(evidence+'/'+engine+'-survey-engineering-report.png',png);
    if(engine==='chromium')await report.pdf({path:evidence+'/'+engine+'-survey-engineering.pdf',preferCSSPageSize:true});
  }
  await report.close();
  await click('.ns-export-menu > summary');
  await ui('#nsPublicationScope').selectOption('viewport');
  await ui('#nsPublicationLegend').uncheck();
  await ui('#nsPublicationMonitors').uncheck();
  await ui('#nsPublicationResults').uncheck();
  const crop=await download('#nsSvgExport','.svg');
  assert.doesNotMatch(crop.toString(),/Schematic positions · Nominal direction/);
  await node.press('Shift+F10');
  await click('[data-ns-context="down"]');
  await click('#nsReviewTools > summary');
  await click('#nsIsolateBranch');
  assert.equal(await ui('#nsSvg [data-ns-node]').count(),2);
  await click('#nsFit');
  await click('.ns-export-menu > summary');
  await ui('#nsPublicationScope').selectOption('branch');
  const branch=await download('#nsSvgExport','.svg');
  assert.match(branch.toString(),/FM7307/);
  assert.doesNotMatch(branch.toString(),/FM9320/);
  await click('#nsClearTrace');
  await click('#nsReviewTools > summary');
  await ui('#nsMinimap').press('ArrowRight');
  await ui('#nsMinimap').press('Enter');
  const save=await download('#nsExportNetwork','.json');
  assert.equal(JSON.parse(save).diagrams.engineering.orientation,'horizontal');
  await click('#nsClearMap');
  await click('#nsConfirmClearMap');
  await load('network-saved.json',save,'application/json');
  await ui('#nsStatus').filter({hasText:'Network restored.'}).waitFor();
  assert.equal(await ui('#nsOverview').getAttribute('aria-pressed'),'true');
  assert.deepEqual(await geometry(page),original);
  assert.deepEqual((await settings(page)).engineering.positions,JSON.parse(save).diagrams.engineering.positions);
  await page.setViewportSize({width:1024,height:800});
  await click('#nsFit');
  await screenshot('survey-engineering-narrow');
  await click('#nsDetailed');
  assert.equal(await ui('#nsDetailed').getAttribute('aria-pressed'),'true');
  assert.equal(await ui('#nsSimulation').isVisible(),true);
  assert.deepEqual(await geometry(page),original);

  if(await ui('.ns-export-menu').evaluate(menu=>menu.open))await click('.ns-export-menu > summary');
  await click('#nsClearMap');
  await click('#nsConfirmClearMap');
  await load('synthetic-structures.csv',nativeNetwork);
  await ui('#nsContextUnits').check();
  await click('#nsContextApply');
  await click('#nsOverview');
  const mark=ui('#nsSvg [data-ns-structure]').filter({hasText:'weir'});
  const onHost=await mark.evaluate(marker=>{
    const point=marker.transform.baseVal.getItem(0).matrix;
    const path=marker.parentElement.querySelector('[data-ns-wire]').getAttribute('d');
    const vertices=path.match(/-?\d+(?:\.\d+)?/g).map(Number);
    return vertices.some((x,i)=>{
      if(i%2!==0||i===0)return false;
      const a={x:vertices[i-2],y:vertices[i-1]},b={x,y:vertices[i+1]};
      const dx=b.x-a.x,dy=b.y-a.y,t=Math.max(0,Math.min(1,((point.e-a.x)*dx+(point.f-a.y)*dy)/(dx*dx+dy*dy||1)));
      return Math.hypot(point.e-(a.x+t*dx),point.f-(a.y+t*dy))<.015;
    });
  });
  assert(onHost,'Structure symbol belongs to its own conduit centreline');
  await click('#nsDiagramOptions > summary');
  assert.equal(await ui('#nsDiagramComponent option').count(),4);
  await ui('#nsDiagramComponent').selectOption({label:'Component 2 · 1 points'});
  assert.equal(await ui('#nsSvg [data-ns-node]').count(),1);
  assert.equal(await ui('#nsSvg [data-ns-edge]').count(),0);
  await ui('#nsDiagramComponent').selectOption('');
  await click('#nsStrategic');
  assert.equal(await ui('#nsSvg [data-ns-structure]').count(),2);
  assert.deepEqual(errors,[]);
  guard.assertClean();
  await writeControls?.();
  console.log('NETWORK_DIAGRAM_SMOKE_PASS',engine);
}finally{
  await browser.close();
}
