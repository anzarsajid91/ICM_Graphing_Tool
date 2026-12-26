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
  await page.evaluate(()=>{
    const session=HBWorkspaceSession,original=session.saveNetwork;
    session.saveNetwork=async function(...args){
      session.saveNetwork=original;
      await new Promise(resolve=>{window.releaseNetworkSave=resolve;});
      return original.apply(this,args);
    };
    const worker=engine, call=worker.call;
    worker.call=async function(name,...args){
      if(name==='network_spill_result')window.networkRPCGeneration=HBWorkspaceSession.generation();
      return call.call(this,name,...args);
    };
  });
  await field('nsGap','3800');
  const generation=await page.evaluate(()=>HBWorkspaceSession.generation());
  await page.click('#nsCalculate');
  await page.waitForFunction(()=>window.releaseNetworkSave);
  assert.equal(await page.evaluate(()=>window.networkRPCGeneration),undefined);
  assert(await page.locator('#nsCalculate').isDisabled());
  await page.evaluate(()=>window.releaseNetworkSave());
  await page.waitForFunction(id=>ICMNetworkSchematic.debug().fresh.find(row=>row.id===id)?.fresh,cso.id,{timeout:120000});
  assert(await page.evaluate(()=>window.networkRPCGeneration)>generation);
  assert.deepEqual((await asset()).applied.rows.map(row=>row.spill_count).sort(),[1,2]);
  assert.deepEqual([(await asset()).x,(await asset()).y],[cso.x,cso.y]);
  console.log('PASS Network Calculate waits for pending autosave before its worker, preserving known counts and X/Y');
  await page.waitForFunction(async id=>(await HBWorkspaceSession.read()).configuration.workspace.network_schematic.nodes.find(node=>node.id===id)?.applied?.rows?.length===2,cso.id);
  await page.evaluate(()=>{
    const design=window.HydraDesign;
    window.HydraDesign={...design,prepareReportFont:async()=>{
      window.HydraDesign=design;
      await design.prepareReportFont();
      await new Promise(resolve=>{window.releaseNetworkExport=resolve;});
    }};
  });
  page.on('dialog',d=>d.accept());
  let emitted=0;
  page.on('download',()=>emitted++);
  const summary=page.locator('.ns-export-menu > summary');
  await summary.click();
  await page.locator('#nsSvgExport').click();
  await page.waitForFunction(()=>window.releaseNetworkExport);
  if(!await summary.evaluate(el=>el.parentElement.open))await summary.click();
  await page.locator('#nsPublicationTitle').fill('Synthetic new diagram scope');
  await page.evaluate(()=>window.releaseNetworkExport());
  await page.locator('#nsStatus').filter({hasText:'Diagram changed. Export the current view again.'}).waitFor();
  assert.equal(emitted,0);
  if(!await summary.evaluate(el=>el.parentElement.open))await summary.click();
  const download=page.waitForEvent('download');
  await page.locator('#nsSvgExport').click();
  assert.match(await readFile(await (await download).path(),'utf8'),/Synthetic new diagram scope/);
  assert.equal(emitted,1);
  console.log('PASS Network actual SVG action withholds stale scope bytes and issues fresh scope');
  await page.evaluate(()=>{
    const worker=engine, original=worker.call;
    worker.call=async function(name,...args){
      const result=await original.call(this,name,...args);
      if(name==='network_spill_result'){
        worker.call=original;
        await new Promise((resolve,reject)=>{window.rejectRetiredNetwork=()=>reject(Error('Synthetic retired network job'));});
      }
      return result;
    };
  });
  await page.click('#nsCalculate');
  await page.waitForFunction(()=>window.rejectRetiredNetwork);
  const currentGeneration=await page.evaluate(()=>HBWorkspaceSession.generation());
  const workspace=await page.evaluate(()=>workspaceObject(false));
  workspace.network_schematic.nodes.find(n=>n.id===cso.id).gap=4000;
  await page.setInputFiles('#workspaceInput',{name:'synthetic-network-restore.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(workspace))});
  await page.getByRole('button',{name:'Replace workspace'}).click();
  await page.waitForFunction(g=>HBWorkspaceSession.generation()===g+1&&!HBWorkspaceSession.locked(),currentGeneration);
  const restored=await asset();
  await page.evaluate(async()=>{
    window.rejectRetiredNetwork();
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  });
  assert.deepEqual(await asset(),restored);
  assert.equal(restored.applied.signature,'');
  assert.deepEqual([restored.x,restored.y],[cso.x,cso.y]);
  assert.doesNotMatch(await page.locator('#nsStatus').textContent(),/Synthetic retired network job/);
  console.log('PASS late Network worker rejection after restore preserves historical rows and X/Y silently');
  assert.deepEqual(errors,[]);
  guard.assertClean();
}finally{await browser.close();}
