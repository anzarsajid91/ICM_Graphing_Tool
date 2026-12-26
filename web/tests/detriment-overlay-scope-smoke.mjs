// Actual synthetic Detriment result and export contract. Incomplete or
// unreviewed assessment evidence must not look like an official deliverable.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {chromium,firefox} from 'playwright';
import {browserLaunchOptions,browserContextOptions} from './browser-environment.mjs';
import {installPrivacyGuard} from './privacy-network.mjs';
const name=process.env.ICM_BROWSER||'chromium',base=process.env.ICM_BASE_URL||'http://127.0.0.1:8000/';
const browser=await ({chromium,firefox}[name]).launch(browserLaunchOptions());
const context=await browser.newContext({...browserContextOptions(),viewport:{width:1440,height:1000},acceptDownloads:true});
const guard=installPrivacyGuard(context,base),page=await context.newPage(),errors=[],failures=[];
page.on('pageerror',error=>errors.push(error.message));
const root=process.env.ICM_EVIDENCE_DIR||'./test-results';
await fs.mkdir(root,{recursive:true});
const field=k=>page.locator('#dtForm [data-key="'+k+'"]');
const verify=(label,actual,expected)=>{const pass=actual===expected;console.log(JSON.stringify({label,actual,expected,pass}));if(!pass)failures.push(label);};
const choose=async(slot,name)=>{await field(slot+'.id').selectOption({label:name});};
async function download(id,label){
  const request=page.waitForEvent('download');await page.locator('#'+id).click();
  const file=await request,filename=file.suggestedFilename(),body=await fs.readFile(await file.path(),'utf8');
  await fs.writeFile(path.join(root,label+path.extname(filename)),body);
  return {filename,body};
}
try{
  const hash=async name=>createHash('sha256').update(await fs.readFile('tests/fixtures/detriment/'+name)).digest('hex');
  const baselineSha=await hash('flood-a.csv'),proposedSha=await hash('flood-b.csv');
  await guard.navigate(page,base);
  await page.getByRole('link',{name:'Open Data / time series'}).click();
  await page.setInputFiles('#fileInput',['tests/fixtures/detriment/flood-a.csv','tests/fixtures/detriment/flood-b.csv']);
  await page.waitForFunction(()=>window.__ICM_WORKBENCH__.stateSummary().readyFiles===2,null,{timeout:240000});
  await page.evaluate(()=>window.__ICM_PRECISION_WORKBENCH__.navigate('detriment','flooding',false));
  await choose('a','flood-a.csv');await choose('b','flood-b.csv');
  await field('scope').fill('Synthetic matching scope');await field('threshold').fill('0');await field('scope_confirmed').check();
  await page.locator('#runDetrimentBtn').click();
  await page.waitForFunction(()=>window.ICMDetriment.result()?.rows?.length>0,null,{timeout:180000});
  const result=await page.evaluate(()=>window.ICMDetriment.result());
  verify('actual calculation retains known flood delta',result.rows.find(r=>r.asset_id==='001').delta,6);
  verify('actual full result records both unresolved assets',result.summary.unresolved,2);
    // Exact applied ID scope, not transient table filter. The direct schematic
  // overlay currently exposes all underlying result rows instead of this scope.
  await page.locator('#dtAssetIds').fill('001\nSYNTHETIC-ABSENT');await page.locator('#dtApplyIds').click();
  const view=await page.evaluate(()=>{const v=window.ICMDetriment.schematicEvidence('flooding');return {ids:[...v.rows.keys()],caption:v.caption,qualification:v.qualification||null,basis:v.basis};});
  console.log('Actual overlay evidence '+JSON.stringify(view));
  verify('direct network overlay respects applied ID list, not unfiltered dataset',JSON.stringify(view.ids),JSON.stringify(['001']));
  verify('direct overlay explicitly retains draft scope for absent requested ID',view.qualification?.status,'DRAFT / UNREVIEWED');
  verify('direct overlay caption names draft qualification',/DRAFT/.test(view.caption),true);
  verify('direct scoped source basis exact SHA',view.basis.sources.baseline.sha256===baselineSha&&view.basis.sources.proposed.sha256===proposedSha,true);
  verify('direct scoped provenance records requested found and absent',JSON.stringify(view.basis.applied_scope.ids),JSON.stringify(['001','SYNTHETIC-ABSENT']));
  // Apply a new list to the same calculated result, then clear it. WeakMap
  // evidence must not retain the cached initial ID list; valid source binding
  // remains separate from presentation scope.
  const beforeSignature=await page.evaluate(()=>window.ICMDetriment.schematicEvidence('flooding').signature);
  await page.locator('#dtAssetIds').fill('002');await page.locator('#dtApplyIds').click();
  const switched=await page.evaluate(()=>{const v=window.ICMDetriment.schematicEvidence('flooding');return {ids:[...v.rows.keys()],signature:v.signature};});
  verify('new applied scope recomputes exact ID rows',JSON.stringify(switched.ids),JSON.stringify(['002']));
  verify('physical mapping source signature unchanged by applied ID selection',switched.signature,beforeSignature);
  await page.locator('#dtClearIds').click();
  const cleared=await page.evaluate(()=>{const v=window.ICMDetriment.schematicEvidence('flooding');return {ids:[...v.rows.keys()],qualification:v.qualification};});
  verify('clear applied list restores all actual rows',cleared.ids.length,result.rows.length);
  verify('unreviewed full result is explicitly draft',cleared.qualification?.status,'DRAFT / UNREVIEWED');
  // Actual source network, explicit physical link, scoped badge and drawer.
  await page.locator('#dtAssetIds').fill('001\nSYNTHETIC-ABSENT');await page.locator('#dtApplyIds').click();
  await page.locator('button[data-workspace="network"]').click();
  const network=await fs.readFile('tests/fixtures/network-context/synthetic-default.csv');
  await page.locator('#nsLoadInput').setInputFiles({name:'synthetic-direct-network.csv',mimeType:'text/csv',buffer:network});
  const audit=page.getByRole('dialog',{name:'Model Context Import Audit'});
  await audit.getByRole('checkbox').check();await audit.getByRole('button',{name:'Apply network context'}).click();await audit.waitFor({state:'hidden'});
  if(!await page.locator('#nsReviewTools').evaluate(el=>el.open))await page.getByText('Tools',{exact:true}).click();
  await page.getByLabel('Detriment evidence layer').check();
  verify('no automatic association even when ID matches',await page.locator('[data-ns-detriment]').count(),0);
  const point=page.locator('[data-ns-node="001"]');
  await point.focus();await point.press('Enter');
  if(!await page.getByText('Detriment association',{exact:true}).isVisible()){
    if(await page.getByRole('tab',{name:'Data linking',exact:true}).isVisible())await page.getByRole('tab',{name:'Data linking',exact:true}).click();
    else {await page.locator('#nsEdit').click();await point.focus();await point.press('Enter');}
  }
  await page.getByText('Detriment association',{exact:true}).click();
  await page.getByLabel('Exact report asset ID').fill('001');
  await page.getByRole('button',{name:'Confirm association',exact:true}).click();
  const badge=point.locator('[data-ns-detriment="detriment"] title');
  verify('rendered direct badge shows draft and raw +6 m³',/DRAFT \/ UNREVIEWED.*Δ 6 m³/.test(await badge.textContent()),true);
  verify('canvas qualification is visible without Tools',await page.locator('#nsDetrimentOverlaySummary').isVisible(),true);
  verify('canvas qualification names applied draft scope',/1 of 2 applied IDs.*DRAFT/.test(await page.locator('#nsDetrimentOverlaySummary').textContent()),true);
  await page.screenshot({path:path.join(root,'direct-draft-schematic.png'),animations:'disabled'});
  page.on('dialog',dialog=>dialog.accept());
  const menu=page.locator('.ns-export-menu > summary');
  async function publication(stem){
    if(!await menu.evaluate(el=>el.parentElement.open))await menu.click();
    await page.locator('#nsPublicationScope').selectOption('entire');await page.locator('#nsPublicationResults').check();
    const output=await download('nsSvgExport',stem);
    const parsed=await page.evaluate(raw=>{const xml=new DOMParser().parseFromString(raw,'image/svg+xml');return {metadata:JSON.parse(xml.querySelector('metadata').textContent),visible:[...xml.querySelectorAll('text')].map(t=>t.textContent).join(' ')};},output.body);
    return {...parsed,filename:output.filename};
  }
  const draftPublication=await publication('direct-draft');
  const directEntry=draftPublication.metadata.detriment_overlay[0];
  verify('direct SVG source hashes exactly match original local bytes',directEntry.basis.sources.baseline.sha256===baselineSha&&directEntry.basis.sources.proposed.sha256===proposedSha,true);
  verify('direct SVG visible short hashes and DRAFT',draftPublication.visible.includes(baselineSha.slice(0,12))&&draftPublication.visible.includes(proposedSha.slice(0,12))&&/DRAFT/.test(draftPublication.filename),true);
  verify('direct SVG applied absent ID and rendered physical relation distinct',JSON.stringify({absent:directEntry.basis.applied_scope.absent,rendered:directEntry.rendered_assets}),JSON.stringify({absent:['SYNTHETIC-ABSENT'],rendered:[{kind:'node',id:'001',report_id:'001',status:'detriment'}]}));

  await page.locator('button[data-workspace="detriment"]').click();
  await page.getByRole('tab',{name:'Flooding detriment',exact:true}).click();
  await page.locator('#dtAssetIds').fill('002');await page.locator('#dtApplyIds').click();
  await page.locator('button[data-workspace="network"]').click();
  const outside=point.locator('[data-ns-detriment="outside-scope"] title');
  verify('excluded ID clearly outside scope, no numerical value',/Outside applied detriment scope.*association retained/.test(await outside.textContent())&&!/m³/.test(await outside.textContent()),true);
  const outsidePublication=await publication('direct-outside-scope'),outsideEntry=outsidePublication.metadata.detriment_overlay[0];
  verify('outside-scope publication names outside mapping without numerical qualification',/outside applied scope; no current values/i.test(outsidePublication.visible)&&outsideEntry.rendered_assets[0].status==='outside-scope'&&outsideEntry.selected_qualification==='QUALIFIED'&&outsideEntry.status==='DRAFT / UNREVIEWED',true);

  await page.locator('button[data-workspace="detriment"]').click();
  await page.getByRole('tab',{name:'Flooding detriment',exact:true}).click();
  await page.locator('#dtAssetIds').fill('001');await page.locator('#dtApplyIds').click();
  await page.locator('button[data-workspace="network"]').click();
  verify('re-added confirmed ID restores qualified raw evidence',/QUALIFIED.*Δ 6 m³/.test(await badge.textContent())&&!/DRAFT/.test(await badge.textContent()),true);
  const caption=await page.locator('#nsDetrimentCaption').textContent();
  verify('rendered layer caption names exact applied scope',/1 of 1 applied IDs found.*QUALIFIED/.test(caption),true);
  verify('canvas qualification updates when applied scope changes',/1 of 1 applied IDs.*QUALIFIED/.test(await page.locator('#nsDetrimentOverlaySummary').textContent()),true);
  await page.screenshot({path:path.join(root,'direct-qualified-schematic.png'),animations:'disabled'});
  const qualifiedPublication=await publication('direct-qualified'),qualifiedEntry=qualifiedPublication.metadata.detriment_overlay[0];
  verify('qualified re-added direct ID retains verified source basis and qualified publication',qualifiedEntry.status==='QUALIFIED'&&qualifiedEntry.basis.sources.baseline.sha256===baselineSha&&!/DRAFT/.test(qualifiedPublication.filename)&&/QUALIFIED/.test(qualifiedPublication.visible),true);

  assert.deepEqual(errors,[]);guard.assertClean();assert.deepEqual(failures,[],'Detriment schematic scope qualification failures');
}finally{await browser.close();}
