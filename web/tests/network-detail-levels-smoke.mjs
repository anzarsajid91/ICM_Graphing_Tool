// Exercise saved presentation and source geometry with a synthetic ICM fixture.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium,firefox} from 'playwright';
import {browserLaunchOptions,browserContextOptions} from './browser-environment.mjs';
import {installPrivacyGuard} from './privacy-network.mjs';

const base=process.env.ICM_BASE_URL||'http://127.0.0.1:8000/';
const browser=await (process.env.ICM_BROWSER==='firefox'?firefox:chromium).launch(browserLaunchOptions());
const context=await browser.newContext({...browserContextOptions(),viewport:{width:1024,height:840}});
const guard=installPrivacyGuard(context,base),page=await context.newPage(),errors=[];
page.on('pageerror',error=>errors.push(error.message));
const modes=[
  ['detailed','nsDetailed','Detailed network'],['simplified','nsSimplified','Simplified network'],
  ['engineering','nsOverview','Engineering schematic'],['strategic','nsStrategic','Strategic asset diagram'],
  ['system','nsSystem','System overview']
];
try{
  await guard.navigate(page,base);
  await page.getByRole('link',{name:'Open network schematic'}).click();
  await page.locator('#nsDetailed').waitFor();
  const controls=page.getByRole('group',{name:'Network detail'});
  assert.equal(await controls.getByRole('button').count(),5);
  const primary=page.getByRole('group',{name:'Network file actions'});
  const importNetwork=primary.getByRole('button',{name:'Import Network',exact:true});
  const exportNetwork=primary.getByRole('button',{name:'Export Network',exact:true});
  const savePng=primary.getByRole('button',{name:'Save as PNG',exact:true});
  assert.equal(await importNetwork.isVisible(),true,'Import is visible before any network is loaded');
  assert.equal(await page.locator('#nsSave,#nsLoad').count(),0,'No duplicate import/export route');
  assert(await page.getByRole('button',{name:'Simulation setup',exact:true}).isVisible(),'Simulation setup is available without an imported network');
  assert.equal(await page.locator('#nsAnnualTable').isVisible(),false,'Annual evidence action requires assigned data');

  assert.equal(await exportNetwork.isVisible(),true,'Export is visible on the empty workspace');
  assert.equal(await savePng.isVisible(),true,'PNG is visible on the empty workspace');
  assert.equal(await exportNetwork.isEnabled(),false,'Empty network cannot be exported');
  assert.equal(await savePng.isEnabled(),false,'Empty diagram cannot be saved as PNG');
  assert.equal(await page.locator('#nsEditTools').isVisible(),false,'Editing tools start hidden');
  const findAsset=page.locator('#nsAssetSearch');
  assert.equal(await findAsset.isVisible(),false);
  await page.locator('#nsEdit').click();
  assert.equal(await page.locator('#nsEditTools').isVisible(),true);
  await page.locator('#nsAddManhole').click();
  assert.equal(await exportNetwork.isEnabled(),true);
  assert.equal(await savePng.isEnabled(),true);
  assert.equal(await findAsset.isVisible(),true);
  await page.locator('#nsDelete').click();
  assert.equal(await exportNetwork.isEnabled(),false,'Deleting the only asset returns to empty export availability');
  assert.equal(await savePng.isEnabled(),false);
  assert.equal(await findAsset.isVisible(),false);
  assert.equal(await page.locator('#nsEmptyHint').isVisible(),true);
  await page.locator('#nsUndo').click();
  assert.equal(await exportNetwork.isEnabled(),true,'Undo restores the schematic file actions');
  await page.locator('#nsUndo').click();
  assert.equal(await exportNetwork.isEnabled(),false);
  await page.locator('#nsEdit').click();
  assert.equal(await page.locator('#nsEditTools').isVisible(),false);
  const primaryOrder=await primary.getByRole('button').allTextContents();
  const fixture=new URL('../../docs/reviews/v3.0.1/evidence/branched-network.csv',import.meta.url);
  const chooser=page.waitForEvent('filechooser');
  await importNetwork.click();
  await (await chooser).setFiles({name:'branched-network.csv',mimeType:'text/csv',buffer:await readFile(fixture)});
  await page.locator('#nsContextUnits').check();
  await page.locator('#nsContextApply').click();
  await page.locator('#nsContextApply').waitFor({state:'hidden'});
  for(const selector of ['#nsAssetSearch','#nsDetailed','#nsGeometryView summary','#nsSimulation summary','#nsFit']){
    const unobscured=await page.locator(selector).evaluate(el=>{
      const rect=el.getBoundingClientRect(),target=document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2);
      return target===el||el.contains(target);
    });
    assert(unobscured,selector+' is accessible after import');
  }
  await page.locator('#nsOpenMonitorImport').click();
  const monitors=new URL('../../docs/reviews/v3.0.1/evidence/monitor-locations.csv',import.meta.url);
  await page.setInputFiles('#nsMonitorFile',{name:'monitor-locations.csv',mimeType:'text/csv',buffer:await readFile(monitors)});
  await page.locator('#nsMonitorApply').click();
  await page.locator('#nsMonitorClose').click();
  const snapshot=()=>page.evaluate(()=>ICMNetworkSchematic.snapshot());
  const {nodes,edges}=await snapshot();
  assert.equal(nodes.length,101);
  const evidenceFilters=page.getByRole('group',{name:'Network evidence filters'});
  assert.equal(await evidenceFilters.isVisible(),false,'Geometry alone does not expose annual evidence filters');
  assert.deepEqual(await primary.getByRole('button').allTextContents(),primaryOrder.filter(text=>text!=='Simulation setup'));
  assert.equal(await page.getByRole('group',{name:'Analysis',exact:true}).getByRole('button',{name:'Simulation setup'}).count(),1);
  assert.equal(await importNetwork.isEnabled(),true,'Import remains available for a revised network');
  assert.equal(await exportNetwork.isEnabled(),true);
  assert.equal(await savePng.isEnabled(),true);
  const networkDownload=page.waitForEvent('download');
  await exportNetwork.click();
  const savedNetwork=await networkDownload;
  assert.equal(savedNetwork.suggestedFilename(),'hydra-network-schematic.json');
  const editableBytes=await readFile(await savedNetwork.path());
  const editable=JSON.parse(editableBytes.toString('utf8'));
  assert.deepEqual(editable.nodes,nodes);
  assert.deepEqual(editable.edges,edges);
  const pngDownload=page.waitForEvent('download');
  await savePng.click();
  const savedPng=await pngDownload;
  assert.ok(savedPng.suggestedFilename().endsWith('.png'));
  const pngBytes=await readFile(await savedPng.path());
  assert.equal(pngBytes.subarray(1,4).toString(),'PNG');
  assert.ok(pngBytes.readUInt32BE(16)>0&&pngBytes.readUInt32BE(20)>0);
  assert.deepEqual((await snapshot()).nodes,nodes,'File actions do not change canonical nodes');
  const reimport=page.waitForEvent('filechooser');
  await importNetwork.click();
  await (await reimport).setFiles({name:savedNetwork.suggestedFilename(),mimeType:'application/json',buffer:editableBytes});
  await page.getByRole('status').filter({hasText:'Network restored.'}).waitFor();
  const roundTrip=await snapshot();
  assert.deepEqual(roundTrip.nodes,nodes,'Reimporting the editable file preserves original assets');
  assert.deepEqual(roundTrip.edges,edges,'Reimporting the editable file preserves directed source connections');
  const canvas=page.locator('#nsCanvas'),tools=page.locator('#nsReviewTools > summary');
  const metrics=()=>canvas.evaluate(el=>({y:el.getBoundingClientRect().top+scrollY,height:el.getBoundingClientRect().height}));
  for(const width of [1024,1280,1440]){
    await page.setViewportSize({width,height:900});
    const before=await metrics(),beforeView=await snapshot();
    const beforePrimary=await primary.boundingBox();
    assert.ok(beforePrimary.x>=0&&beforePrimary.x+beforePrimary.width<=width,'File actions fit within the desktop viewport');
    await tools.click();
    const toolPanel=page.locator('#nsReviewTools .ns-tool-panel');
    await page.waitForFunction(()=>{
      const panel=document.querySelector('#nsReviewTools[open] .ns-tool-panel');
      const header=document.querySelector('.topbar');
      return panel&&panel.getBoundingClientRect().top>=Math.max(0,header.getBoundingClientRect().bottom);
    });
    assert.equal(await toolPanel.getByRole('button',{name:'Upstream',exact:true}).isEnabled(),false,
      'Tracing is unavailable until an asset is selected');
    const after=await metrics();
    assert.deepEqual((await snapshot()).camera,beforeView.camera,'Opening tools preserves the camera');
    for(const control of [importNetwork,exportNetwork,savePng])
      await control.click({trial:true});
    assert.ok(Math.abs(before.height-after.height)<1,'Open tools retain canvas height');
    assert.ok(Math.abs(before.y-after.y)<2,'Open tools do not move the canvas: '+JSON.stringify({width,before,after}));
    const panel=await page.locator('#nsReviewTools .ns-tool-panel').boundingBox();
    assert.ok(panel.x>=0&&panel.x+panel.width<=width);
    const headerBottom=await page.locator('.topbar').evaluate(el=>el.getBoundingClientRect().bottom);
    assert.ok(panel.y>=Math.max(0,headerBottom),'Open tools remain visible below the sticky header');
    const canvasBox=await canvas.boundingBox();
    assert.ok(panel.y+panel.height<=canvasBox.y,'Open tools stay outside the diagram canvas');
    await tools.press('Escape');
    assert.equal(await page.locator('#nsReviewTools').evaluate(el=>el.open),false);
    assert.equal(await tools.evaluate(el=>el===document.activeElement),true);
  }
  await findAsset.fill(nodes[0].name);
  await findAsset.press('Enter');
  await tools.click();
  assert.equal(await page.getByRole('button',{name:'Upstream',exact:true}).isEnabled(),true);
  await controls.locator('#nsSimplified').click();
  assert.equal(await controls.locator('#nsSimplified').getAttribute('aria-pressed'),'true');
  await tools.press('Escape');
  const counts={};
  for(const [mode,id,label] of modes){
    await controls.locator('#'+id).click();
    assert.equal(await controls.locator('#'+id).getAttribute('aria-pressed'),'true');
    assert.equal(await controls.locator('[aria-pressed="true"]').count(),1);
    assert.equal(await page.locator('#nsSvg').getAttribute('aria-label'),label);
    const saved=await snapshot();
    assert.equal(saved.preferences.diagramMode,mode);
    assert.deepEqual(saved.nodes,nodes);
    assert.deepEqual(saved.edges,edges);
    assert.equal(await page.evaluate(()=>ICMNetworkCore.validateNetwork(ICMNetworkSchematic.snapshot()).preferences.diagramMode),mode);
    counts[mode]=await page.locator('#nsSvg [data-ns-node]').count();
    assert.equal(await page.locator('#nsSvg [data-ns-monitor]').count(),2);
    if(mode==='simplified'){
      assert.equal(await page.locator('#nsSvg [data-ns-wire]').evaluateAll(paths=>paths.some(path=>{
        const xy=path.getAttribute('d').match(/-?\d+(?:\.\d+)?/g).map(Number);
        return xy.some((x,index)=>index>1&&index%2===0&&x!==xy[index-2]&&xy[index+1]!==xy[index-1]);
      })),true,'Geographic simplification follows source directions and bends');
    }
  }
  assert.ok(counts.detailed>counts.simplified&&counts.engineering>=counts.strategic&&counts.strategic>counts.system);
  const receiving=page.locator('#nsSvg [data-ns-node]').filter({has:page.locator('[data-ns-system-feeders]')}).first();
  await receiving.press('Enter');
  const reachPanel=page.locator('#nsReach');
  await reachPanel.getByRole('button',{name:/source nodes/}).first().click();
  assert.ok(await reachPanel.getByRole('combobox').locator('option').count()>1);
  await reachPanel.getByRole('button',{name:'Expand branch',exact:true}).click();
  assert.ok(await page.locator('#nsSvg [data-ns-node]').count()>counts.system);
  await page.locator('#nsDiagramOptions > summary').click();
  await page.locator('#nsDiagramCollapse').click();
  assert.equal(await page.locator('#nsSvg [data-ns-node]').count(),counts.system);
  await page.evaluate(()=>ICMNetworkSchematic.restore(ICMNetworkSchematic.snapshot()));
  assert.equal(await controls.locator('#nsSystem').getAttribute('aria-pressed'),'true');
  await page.locator('#nsDetailedPlayback').click();
  assert.equal(await controls.locator('#nsDetailed').getAttribute('aria-pressed'),'true');
  assert.equal(await page.locator('#nsSimulation').evaluate(el=>el.open),true);
  await page.locator('#nsOpenNetworkResults').click();
  await page.waitForURL('**/#/network/simulation-results');
  guard.assertClean();
  assert.deepEqual(errors,[]);
  console.log('NETWORK DETAIL LEVELS PASS',JSON.stringify(counts));
}finally{await browser.close();}
