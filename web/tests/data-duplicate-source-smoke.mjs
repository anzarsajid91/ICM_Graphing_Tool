// Exact bytes are the authoritative duplicate test, not name/size/mtime.
// Synthetic browser-local data and ordinary input change/row controls.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {chromium,firefox} from 'playwright';
import {browserLaunchOptions,browserContextOptions} from './browser-environment.mjs';
import {installPrivacyGuard} from './privacy-network.mjs';
const base=process.env.ICM_BASE_URL||'http://127.0.0.1:8132/';
const engine=process.env.ICM_BROWSER||'chromium';
const browser=await {chromium,firefox}[engine].launch(browserLaunchOptions());
const failures=[];
const verify=(name,actual,expected)=>{const pass=Object.is(actual,expected);console.log(JSON.stringify({name,actual,expected,pass}));if(!pass)failures.push(name);};
const txt='Timestamp,Flow (m3/s)\n2026-01-05T00:00:00,0.1\n2026-01-05T00:05:00,0.2\n2026-01-05T00:10:00,0.3\n';
try{
 const context=await browser.newContext({...browserContextOptions(),viewport:{width:1440,height:1000},acceptDownloads:true});
 const page=await context.newPage(),guard=installPrivacyGuard(context,base),errors=[];
 page.on('pageerror',error=>errors.push(error.message));await guard.navigate(page,base);
 await page.locator('.pw-primary-nav [data-workspace="data"]').click();
 const add=async(name,body)=>{
   await page.evaluate(({name,body})=>{
     const input=document.getElementById('fileInput'),data=new DataTransfer();
     data.items.add(new File([body],name,{type:'text/csv',lastModified:1700000000000}));
     input.files=data.files;input.dispatchEvent(new Event('change',{bubbles:true}));
   },{name,body});
   await page.waitForFunction(()=>!document.body.classList.contains('operation-busy')&&![...state.files.values()].some(x=>['reading','preview-ready','waiting-engine','validating','restoring'].includes(x.status)),null,{timeout:180000});
 };
 const take=()=>page.evaluate(()=>({
   rows:[...state.files.values()].map(x=>({id:x.id,name:x.displayName,status:x.status,hash:x.hash,
      size:x.file.size,mtime:x.file.lastModified,duplicateOf:x.duplicateOf??null,duplicateReview:x.duplicateReview??null,repeatCount:x.duplicateImportCount??0})),
   summary:document.getElementById('poolSummary').textContent,
   text:document.getElementById('poolBody').innerText,
   series:allSeries().map(s=>({name:s.item.displayName,hash:s.item.hash,key:s.key,label:s.label})),health:JSON.parse(healthInputSignature()).sources
 }));
 await add('FM01.csv',txt);
 const first=await take();
 verify('first source ready',first.rows.filter(r=>r.status==='ready').length,1);
 verify('small source size explicit bytes not 0.00 MB',/\b\d+ B · SHA/.test(first.text)&&!/0\.00 MB/.test(first.text),true);
 await add('FM01.csv',txt.replace('0.2','0.9'));
 const collision=await take();
 verify('same name size mtime but different bytes retained',collision.rows.filter(r=>r.status==='ready').length,2);
 verify('distinct exact byte fingerprints',new Set(collision.rows.filter(r=>r.status==='ready').map(r=>r.hash)).size,2);
 verify('metadata collision not treated as exact repeat',collision.rows.length,2);
 verify('same-name source labels expose distinct hashes',new Set(collision.series.map(s=>s.label)).size===2&&collision.series.every(s=>s.label.includes(s.hash.slice(0,10))),true);
 await add('FM01.csv',txt);
 const repeat=await take();
 verify('exact same-name byte repeat not imported again',repeat.rows.length,collision.rows.length);
 verify('exact repeat explicitly reported',/identical re-import|exact repeat|identical repeat/i.test(repeat.text+' '+repeat.summary),true);
 await add('Copy-FM01.csv',txt);
 const duplicate=await take();
 const alias=duplicate.rows.find(r=>r.name==='Copy-FM01.csv');
 verify('renamed byte-identical source excluded by default',alias?.status,'duplicate');
 verify('no duplicate alias in assignable series',duplicate.series.some(r=>r.name==='Copy-FM01.csv'),false);
 verify('duplicate row identifies exact matching source',/exact duplicate|byte-identical/i.test(duplicate.text),true);
 verify('health aggregation excludes unreviewed aliases',duplicate.health.length===collision.health.length,true);
 let promoted=null;
 // Baseline RED has no duplicate declaration control; preserve its actual output.
 if(alias?.status==='duplicate'){
   const row=page.locator('[data-source-id="'+alias.id+'"]');
   await row.getByText('Review duplicate',{exact:true}).click();
   await row.getByRole('button',{name:'Declare distinct source',exact:true}).click();
   verify('blank declaration cannot activate alias',await page.evaluate(id=>state.files.get(id).status,alias.id),'duplicate');
   await row.getByLabel('Distinct source context',{exact:true}).fill('Synthetic controlled comparison: same values intentionally represent a separate declared source context.');
   await row.getByRole('button',{name:'Declare distinct source',exact:true}).click();
   await page.waitForFunction(id=>state.files.get(id)?.status==='ready',alias.id,{timeout:120000});
   promoted=await take();
   const reviewed=promoted.rows.find(r=>r.id===alias.id);
   verify('explicit distinct declaration activates alias',reviewed.status,'ready');
   verify('exact source hash retained after declaration',reviewed.hash,first.rows[0].hash);
   verify('dated distinct declaration has reason and byte scope',Boolean(reviewed.duplicateReview?.reviewed_at&&reviewed.duplicateReview?.sha256===reviewed.hash&&reviewed.duplicateReview?.reason),true);
   const workspace=await page.evaluate(()=>workspaceObject(false));
   verify('workspace provenance retains distinct declaration',workspace.source_references.some(r=>r.display_name==='Copy-FM01.csv'&&r.duplicate_review?.sha256===reviewed.hash),true);
   const aliasRef=await page.evaluate(id=>workspaceSeries(allSeries().find(x=>x.item.id===id).key),alias.id);
   verify('reviewed alias is independently addressable',await page.evaluate(ref=>Boolean(findSeriesFromWorkspace(ref)),aliasRef),true);
   await page.locator('[data-source-remove="'+alias.id+'"]').click();
   await page.waitForFunction(id=>!state.files.has(id),alias.id);
   verify('missing declared alias cannot restore to canonical same bytes',await page.evaluate(ref=>findSeriesFromWorkspace(ref),aliasRef),'');
   await add('Copy-FM01.csv',txt);
   verify('reattached but unreviewed alias cannot restore mapping',await page.evaluate(ref=>findSeriesFromWorkspace(ref),aliasRef),'');
 }
 // Reports use the same source pool. Byte-identical reports must stay
 // excluded until a separate context is deliberately declared.
 const reportBytes=await fs.readFile('tests/fixtures/detriment/flood-a.csv','utf8');
 await add('Flood-A.csv',reportBytes);
 await add('Flood-A-copy.csv',reportBytes);
 const reportRows=await take();
 let reportAliasEvidence=null, reportReplay=null;
 const reportAlias=reportRows.rows.find(r=>r.name==='Flood-A-copy.csv');
 verify('report alias quarantined by exact bytes',reportAlias?.status,'duplicate');
 verify('report sources never appear in time-series options',reportRows.series.some(r=>r.name.startsWith('Flood-A')),false);
 if(reportAlias?.status==='duplicate'){
   const row=page.locator('[data-source-id="'+reportAlias.id+'"]');
   if(!await row.isVisible())await page.locator('#sourcePoolToggle').click();
   verify('report alias review visible after expanding existing source pool',await row.isVisible(),true);
   await row.getByText('Review duplicate',{exact:true}).click();
   await row.getByLabel('Distinct source context',{exact:true}).fill('Synthetic independently declared report scenario; reused bytes retained as separate context.');
   await row.getByRole('button',{name:'Declare distinct source',exact:true}).click();
   await page.waitForFunction(id=>state.files.get(id)?.status==='ready',reportAlias.id,{timeout:120000});
   const report=await page.evaluate(id=>({kind:state.files.get(id).parsed?.metadata?.source_kind,hash:state.files.get(id).hash,review:state.files.get(id).duplicateReview}),reportAlias.id);
   verify('explicit report alias remains a report, not a hydraulic channel',report.kind,'detriment_report');
   verify('identical report declaration bound to bytes',report.review?.sha256,report.hash);
   reportAliasEvidence=report;
   await page.locator('.pw-primary-nav [data-workspace="detriment"]').click();
   const a=page.locator('#dtForm [data-key="a.id"]');
   await a.selectOption(reportAlias.id);
   const canonicalId=reportRows.rows.find(x=>x.name==='Flood-A.csv')?.id;
   await page.locator('#dtForm [data-key="b.id"]').selectOption(canonicalId);
   await page.locator('#dtForm [data-key="scope"]').fill('Synthetic separate declared report contexts, identical values');
   await page.locator('#dtForm [data-key="threshold"]').fill('0');
   await page.locator('#dtForm [data-key="scope_confirmed"]').check();
   await page.locator('#runDetrimentBtn').click();
   await page.waitForFunction(()=>window.ICMDetriment.result()!==null,null,{timeout:120000});
   const assessed=await page.evaluate(()=>window.ICMDetriment.result());
   verify('declared report alias actual native scope remains reviewed',assessed.qualification?.reviewed,true);
   verify('actual native result has zero change for identical reported values',assessed.rows.every(r=>r.delta===0),true);
   verify('actual native scope attestation includes alias declaration',assessed.qualification?.attestation?.basis?.scenario_a?.duplicate_review?.sha256,report.hash);
   if(!await page.locator('#dtExportCsv').isVisible())await page.locator('.dt-export-menu > summary').click();
   const downloadPromise=page.waitForEvent('download');await page.locator('#dtExportCsv').click();
   const exportResult=await fs.readFile(await (await downloadPromise).path(),'utf8');
   verify('actual report CSV provenance includes declaration reason',exportResult.includes('Synthetic independently declared report scenario'),true);
   const evidenceRoot=process.env.ICM_EVIDENCE_DIR||'./test-results';await fs.mkdir(evidenceRoot,{recursive:true});
   await fs.writeFile(evidenceRoot+'/actual-report-alias.csv',exportResult);
   await fs.writeFile(evidenceRoot+'/actual-report-alias-result.json',JSON.stringify(assessed,null,2));
   const saved=await page.evaluate(()=>workspaceObject(false));
   const ref=saved.detriment.flooding.a.reference;
   verify('Detriment reference retains declared alias context',Boolean(ref?.duplicate_review?.sha256===report.hash),true);
   await page.locator('.pw-primary-nav [data-workspace="data"]').click();
   if(!await page.locator('[data-source-id="'+reportAlias.id+'"]').isVisible())await page.locator('#sourcePoolToggle').click();
   await page.locator('[data-source-remove="'+reportAlias.id+'"]').click();
   await page.waitForFunction(id=>!state.files.has(id),reportAlias.id);
   await page.locator('.pw-primary-nav [data-workspace="detriment"]').click();
   const live=await a.inputValue();
   verify('removing declared Detriment report alias clears selection, not canonical',live,'');
   await page.evaluate(w=>applyWorkspace(w),saved);
   await page.locator('.pw-primary-nav [data-workspace="detriment"]').click();
   const restored=await a.inputValue();
   verify('restoring saved Detriment alias does not bind canonical',restored,'');
   reportReplay={ref,live,restored,canonical:reportRows.rows.find(x=>x.name==='Flood-A.csv')?.id};
   await page.locator('.pw-primary-nav [data-workspace="data"]').click();
 }
 const root=process.env.ICM_EVIDENCE_DIR||'./test-results';await fs.mkdir(root,{recursive:true});
 await fs.writeFile(root+'/actual-duplicate-source.json',JSON.stringify({first,collision,repeat,duplicate,promoted,reportRows,reportAliasEvidence,reportReplay},null,2));
 await page.locator('#poolBody').scrollIntoViewIfNeeded();await page.screenshot({path:root+'/source-pool.png'});
 assert.deepEqual(errors,[]);guard.assertClean();assert.deepEqual(failures,[],'Byte identity and duplicate-source controls');
 console.log('DATA_DUPLICATE_SOURCE_PASS '+engine);
}finally{await browser.close();}
