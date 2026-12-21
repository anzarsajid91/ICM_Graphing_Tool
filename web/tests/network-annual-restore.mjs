// SPDX-License-Identifier: AGPL-3.0-only
import {annualCsv} from './network-annual-fixture.mjs';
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
  const fixture=new URL('../../docs/reviews/v3.0.1/evidence/branched-network.csv',import.meta.url);
  const chooser=page.waitForEvent('filechooser');
  await importNetwork.click();
  await (await chooser).setFiles({name:'branched-network.csv',mimeType:'text/csv',buffer:await readFile(fixture)});
  await page.locator('#nsContextUnits').check();
  await page.locator('#nsContextApply').click();
  await page.locator('#nsContextApply').waitFor({state:'hidden'});

  const snapshot=()=>page.evaluate(()=>ICMNetworkSchematic.snapshot());
  const initial=await snapshot();
  const cso=initial.nodes.find(n=>n.name==='CSO-01');
  assert.equal(cso?.type,'cso');
  const asset=async()=>(await snapshot()).nodes.find(n=>n.id===cso.id);
  const fresh=()=>page.evaluate(id=>ICMNetworkSchematic.debug().fresh.find(row=>row.id===id)?.fresh,cso.id);
  const nav=workspace=>page.locator('.pw-primary-nav button[data-workspace="'+workspace+'"]').click();
  const series=(year,count)=>({name:'Annual-'+year+'.csv',mimeType:'text/csv',buffer:annualCsv(year,count,false)});
  const files=[series(2023,1),series(2024,2)];
  async function upload(items,count){
    await nav('data');
    await page.setInputFiles('#fileInput',items);
    await page.waitForFunction(count=>__ICM_WORKBENCH__.stateSummary().readyFiles===count&&!document.body.classList.contains('operation-busy'),count,{timeout:120000});
    await nav('network');
  }
  await upload(files,2);
  const select=async()=>{
    await page.locator('#nsAssetSearch').fill('CSO-01');
    await page.locator('#nsAssetSearch').press('Enter');
    await page.locator('#nsSvg [data-ns-node="'+cso.id+'"] [data-ns-frame]').click();
  };
  await select();
  await page.getByRole('button',{name:'Edit asset',exact:true}).click();
  const field=async(id,value)=>{
    await page.fill('#'+id,value);
    await page.dispatchEvent('#'+id,'change');
  };
  await field('nsObservedDefault','1.2');
  await page.click('[data-ns-add-sources="observed"]');
  for(const {name} of files)await page.locator('#nsPicker .ns-file-list label').filter({hasText:name}).locator('input').check();
  await page.click('#nsAddSelected');
  const settings=page.locator('#nsDrawer details').filter({has:page.getByText('Assessment settings',{exact:true})});
  if(!await settings.evaluate(el=>el.open))await settings.locator(':scope > summary').click();
  await field('nsGap','3700');
  await page.click('#nsCalculate');
  await page.waitForFunction(id=>ICMNetworkSchematic.debug().fresh.find(row=>row.id===id)?.fresh,cso.id,{timeout:120000});
  const assessed=await asset();
  const verify=async()=>{
    const saved=await asset();
    assert.deepEqual(saved.applied.rows,assessed.applied.rows);
    assert.deepEqual(saved.bindings.map(b=>b.sha256),assessed.bindings.map(b=>b.sha256));
    assert.deepEqual([saved.x,saved.y],[cso.x,cso.y]);
    assert.deepEqual((await snapshot()).edges,initial.edges);
  };
  for(const [i,file] of files.entries()){
    const row=assessed.applied.rows.find(r=>r.source_name===file.name);
    assert.equal(row.spill_count,i+1);
    assert(Math.abs(row.duration_hours-5.8*(i+1))<1e-9);
  }
  await page.click('#nsEdit');
  for(const [mode,id] of modes){
    await controls.locator('#'+id).click();
    await verify();
    assert(await fresh(),mode);
    assert.equal(await page.locator('#nsSvg [data-ns-node="'+cso.id+'"]').count(),1,mode);
    console.log('CSO evidence retained',mode);
  }
  const checkInspector=async current=>{
    const search=page.locator('#nsAssetSearch');
    await search.fill('CSO-01');
    await search.press('Enter');
    await page.locator('#nsPopup').getByRole('tab',{name:'Evidence',exact:true}).click();
    await page.getByRole('button',{name:'Spill analysis',exact:true}).click();
    assert.equal(await page.locator('#nsAnalysisTitle').innerText(),'CSO-01');
    const basis=await page.locator('#nsAnalysisBasis').innerText();
    if(current)assert.equal(basis,'Annual evidence');
    else assert.match(basis,/Reload the original source.*Annual-2024[.]csv/);
    const rows=await page.locator('#nsAnalysisCounts tbody tr').evaluateAll(rs=>
      rs.map(r=>[r.cells[0].textContent,r.cells[2].textContent,r.cells[4].textContent]));
    assert.deepEqual(rows,current?[['2023','1','5.8'],['2024','2','11.6']]:[['2023','—','—'],['2024','—','—']]);
    const detail=page.locator('#nsAnalysis details').filter({has:page.locator('#nsAnalysisAudit')});
    if(!await detail.evaluate(el=>el.open))await detail.locator(':scope > summary').click();
    const audit=await page.locator('#nsAnalysisAudit').innerText();
    assert.equal(audit.includes('last calculation'),!current);
    for(const binding of assessed.bindings)assert(audit.includes(binding.sha256));
    if(process.env.ICM_EVIDENCE_DIR)await page.screenshot({path:process.env.ICM_EVIDENCE_DIR+'/cso-'+(current?'current':'stale')+'.png'});
    await page.click('#nsCloseAnalysis');
  };
  const workspace=async()=>{
    await nav('reports');
    await page.getByRole('tab',{name:'Workspace save / restore',exact:true}).click();
  };
  await workspace();
  const [download]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'Export workspace JSON',exact:true}).click()]);
  const buffer=await readFile(await download.path());
  const saved=JSON.parse(buffer);
  assert.equal(saved.network_schematic.preferences.diagramMode,'system');
  async function reopen(){
    await page.reload();
    await page.waitForFunction(()=>window.__ICM_PRECISION_WORKBENCH__?.navigate);
    await workspace();
    const [picker]=await Promise.all([page.waitForEvent('filechooser'),page.getByRole('button',{name:'Load workspace JSON',exact:true}).click()]);
    await picker.setFiles({name:'synthetic-cso.json',mimeType:'application/json',buffer});
    await page.waitForFunction(()=>__ICM_WORKBENCH__.workspaceRestore?.completedAt);
    await nav('network');
    await verify();
    assert.equal(await fresh(),false,'No source bytes after workspace reopen');
  }
  await reopen();
  await upload([files[0],series(2024,5)],2);
  assert.equal(await fresh(),false,'Same name cannot authenticate replacement values');
  await checkInspector(false);
  await reopen();
  await upload([...files].reverse(),2);
  await verify();
  assert.equal(await fresh(),true,'Restored by fingerprint independent of import order');
  await checkInspector(true);
  guard.assertClean();
  assert.deepEqual(errors,[]);
  console.log('CSO_ANNUAL_RESTORE_PASS');
}finally{await browser.close();}
