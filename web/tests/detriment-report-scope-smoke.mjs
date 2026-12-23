import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {chromium,firefox} from 'playwright';
import {browserLaunchOptions,browserContextOptions} from './browser-environment.mjs';
import {installPrivacyGuard} from './privacy-network.mjs';
const engine=process.env.ICM_BROWSER||'chromium',base=process.env.ICM_BASE_URL||'http://127.0.0.1:8000/';
const browser=await (engine==='firefox'?firefox:chromium).launch(browserLaunchOptions());
const context=await browser.newContext({...browserContextOptions(),acceptDownloads:true,viewport:{width:1440,height:1000}});
const guard=installPrivacyGuard(context,base),page=await context.newPage(),errors=[];
page.on('pageerror',error=>errors.push(error.message));
const revisions=page.locator('#tab-assessment-revision'),field=key=>page.locator('#dtForm [data-key="'+key+'"]');
const status=pattern=>revisions.locator('#hbAssessmentStatus').filter({hasText:pattern}).waitFor({timeout:90000});
const button=name=>revisions.getByRole('button',{name,exact:true});
const root=process.env.ICM_EVIDENCE_DIR||'./test-results';await fs.mkdir(root,{recursive:true});
const file=(name,value)=>({name,mimeType:'text/csv',buffer:Buffer.from('ID,Flood volume (m³)\nSYNTHETIC-001,'+value+'\n')});
const openDetriment=()=>page.evaluate(()=>window.__ICM_PRECISION_WORKBENCH__.navigate('detriment','flooding',false));
async function run(proposal){
 await field('b.id').selectOption({label:proposal});await field('scope_confirmed').check();
 await page.locator('#runDetrimentBtn').click();
 await page.waitForFunction(()=>window.ICMDetriment.result()?.qualification?.reviewed===true,null,{timeout:180000});
}
async function openReports(){
 await page.locator('button[data-workspace="reports"]').click();
 await page.getByRole('tab',{name:'Revision comparison',exact:true}).click();
}
async function downloadArtifact(name,output){
 const pending=page.waitForEvent('download');await button(name).click();const d=await pending;
 const text=await fs.readFile(await d.path(),'utf8');await fs.writeFile(root+'/'+output,text);return {text,filename:d.suggestedFilename()};
}
const download=async(name,output)=>(await downloadArtifact(name,output)).text;
async function printDraft(html,stem,expectedRows){
 if(engine!=='chromium')return;
 for(const margin of [true,false]){
  const popup=await context.newPage(),markup=margin?html:html.replace(/@top-right\s*\{[^}]*\}/g,'');
  await popup.setContent(markup);await popup.emulateMedia({media:'print'});
  assert.equal(await popup.locator('.hb-draft-repeat').isVisible(),true);
  const layout=await popup.evaluate(()=>({rows:document.querySelectorAll('.hb-revision-print-table tbody tr').length+document.querySelectorAll('.hb-revision-audit-record').length,widths:[...document.querySelectorAll('.hb-revision-print-table th')].map(el=>el.getBoundingClientRect().width)}));
  assert.equal(layout.rows,expectedRows,'Every captured comparison field retained in result table or appendix');
  assert(layout.widths.length===8&&layout.widths.every(width=>width>=50),'No collapsed unreadable decision columns');
  await popup.pdf({path:root+'/'+stem+(margin?'-normal':'-simulated-no-margin')+'.pdf',preferCSSPageSize:true,printBackground:true});
  await popup.close();
 }
}
async function capture(side,name){
 await openReports();await revisions.getByLabel('Revision name',{exact:true}).fill(name);
 await revisions.getByLabel('Detriment asset ID (optional)',{exact:true}).fill('SYNTHETIC-001');
 await button('Capture '+side).click();await status(/assessment captured from current local evidence/);
 return JSON.parse(await download('Download '+side+' snapshot',side+'.json'));
}
const record=packet=>packet.records.find(r=>r.id.startsWith('detriment:'));
const fieldVal=(r,group,key)=>r[group].find(f=>f.key===key)?.value;
const upload=(side,packet)=>revisions.getByLabel('Open '+side+' snapshot',{exact:true}).setInputFiles({
 name:'synthetic-'+side+'.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(packet))});
try{
 await guard.navigate(page,base);await page.getByRole('link',{name:'Open Data / time series'}).click();
 await page.setInputFiles('#fileInput',[file('a.csv',2),file('b.csv',8),file('c.csv',9)]);
 await page.waitForFunction(()=>window.__ICM_WORKBENCH__.stateSummary().readyFiles===3,null,{timeout:240000});
 await openDetriment();await field('a.id').selectOption({label:'a.csv'});await field('scope').fill('Synthetic shared physical scope');await field('threshold').fill('0');
 await run('b.csv');const baseline=await capture('baseline','Baseline reviewed B'),a=record(baseline);
 assert.equal(fieldVal(a,'basis','Reviewed scope supplied'),true);
 assert.match(fieldVal(a,'review','Source scope attestation'),/detriment-source-scope-v1/);
 assert.doesNotMatch(fieldVal(a,'basis','Criteria'),/scope_attestation/);
 assert.equal(fieldVal(a,'results','Change in flood volume'),6);
 await openDetriment();await run('c.csv');const proposed=await capture('proposed','Proposed reviewed C'),b=record(proposed);
 assert.equal(fieldVal(b,'basis','Reviewed scope supplied'),true);
 assert.notEqual(JSON.parse(fieldVal(a,'review','Source scope attestation')).basis.scenario_b.sha256,JSON.parse(fieldVal(b,'review','Source scope attestation')).basis.scenario_b.sha256);
 assert.equal(fieldVal(b,'results','Change in flood volume'),7);
 await button('Compare assessment snapshots').click();await status(/Compared Baseline reviewed B/);
 const filter=revisions.getByLabel('Change status',{exact:true}),table=revisions.getByRole('table',{name:'Assessment changes',exact:true});
 await filter.selectOption('Changed');
 await table.getByRole('row',{name:/Change in flood volume.*6 m³.*7 m³.*Changed/}).waitFor({timeout:60000});
 const currentArtifact=await downloadArtifact('Download revision audit CSV','current-reviewed-audit.csv'),currentAudit=currentArtifact.text;
 assert.match(currentAudit,/"Qualification","CURRENT COMPARABLE EVIDENCE"/);assert.doesNotMatch(currentArtifact.filename,/DRAFT/);
 assert.match(currentAudit,/"Change in flood volume".*"6 m³".*"7 m³".*"Changed"/);
 // Keep legacy JSON accessible; do not permit its sticky boolean to qualify.
 const legacy=structuredClone(baseline);
 const old=record(legacy);old.review=old.review.filter(f=>!f.key.startsWith('Source scope'));
 await upload('baseline',legacy);await status(/Baseline snapshot opened locally/);
 assert.match(await revisions.locator('#hbAssessmentSides fieldset').first().innerText(),/DRAFT \/ UNREVIEWED/);
 await button('Compare assessment snapshots').click();await filter.selectOption('Not comparable');
 await table.getByRole('row',{name:/Change in flood volume.*6 m³.*7 m³.*matching dated Detriment source-scope review/i}).waitFor({timeout:60000});
 const legacyArtifact=await downloadArtifact('Download revision audit CSV','legacy-draft-audit.csv'),legacyAudit=legacyArtifact.text;
 assert.match(legacyArtifact.filename,/DRAFT/);assert.match(legacyAudit,/"Qualification","DRAFT \/ UNREVIEWED"/);
 assert.match(legacyAudit,/"Change in flood volume".*"6 m³".*"7 m³".*"Not comparable"/);
 const legacyHtml=await downloadArtifact('Download revision report','legacy-draft.html');
 assert.match(legacyHtml.filename,/DRAFT/);assert.match(legacyHtml.text,/<title>[^<]*DRAFT/);
 assert.match(legacyHtml.text,/hb-draft-repeat/);assert.doesNotMatch(legacyHtml.text,/<script\b/);
 const rowCount=await page.evaluate(({a,b})=>window.HydraAssessmentRevision.compareSnapshots(a,b).length,{a:legacy,b:proposed});
 await printDraft(legacyHtml.text,'legacy-draft',rowCount);
 const mismatch=structuredClone(baseline);
 const review=record(mismatch).review.find(f=>f.key==='Source scope attestation');
 const mismatchAtt=JSON.parse(review.value);mismatchAtt.basis.scenario_b.sha256='9'.repeat(64);review.value=JSON.stringify(mismatchAtt);
 await upload('baseline',mismatch);await status(/Baseline snapshot opened locally/);
 await button('Compare assessment snapshots').click();await filter.selectOption('Not comparable');
 await table.getByRole('row',{name:/Change in flood volume.*6 m³.*7 m³.*matching dated Detriment source-scope review/i}).waitFor({timeout:60000});
 await revisions.screenshot({path:root+'/mismatch-revision.png'});
 const mismatchArtifact=await downloadArtifact('Download revision audit CSV','mismatch-draft-audit.csv'),mismatchAudit=mismatchArtifact.text;
 assert.match(mismatchArtifact.filename,/DRAFT/);assert.match(mismatchAudit,/"Qualification","DRAFT \/ UNREVIEWED"/);
 assert.match(mismatchAudit,/"Change in flood volume".*"6 m³".*"7 m³".*"Not comparable"/);
 assert.deepEqual(errors,[]);guard.assertClean();console.log('DETRIMENT_REPORT_SCOPE_PASS '+engine);
}finally{await browser.close();}
