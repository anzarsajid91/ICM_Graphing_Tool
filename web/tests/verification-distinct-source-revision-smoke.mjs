// Actual generic Verification revision with two separately declared model
// contexts sharing the identical local bytes. No SHA-only alias review reuse.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {chromium,firefox} from 'playwright';
import {browserLaunchOptions,browserContextOptions} from './browser-environment.mjs';
import {installPrivacyGuard} from './privacy-network.mjs';
const engine=process.env.ICM_BROWSER||'chromium',base=process.env.ICM_BASE_URL||'http://127.0.0.1:8144/';
const browser=await {chromium,firefox}[engine].launch(browserLaunchOptions()),failures=[];
const verify=(name,actual,expected)=>{let pass=Object.is(actual,expected); console.log(JSON.stringify({name,actual,expected,pass})); if(!pass)failures.push(name);};
try{
 const context=await browser.newContext({...browserContextOptions(),viewport:{width:1440,height:1000},acceptDownloads:true});
 const page=await context.newPage(),guard=installPrivacyGuard(context,base),errors=[];
 page.on('pageerror',e=>errors.push(e.message));await guard.navigate(page,base);
 const route=(w,s)=>page.evaluate(([w,s])=>__ICM_PRECISION_WORKBENCH__.navigate(w,s,true),[w,s]);
 await route('data','time-series');
 const file=(name,values)=>({name,mimeType:'text/csv',buffer:Buffer.from(['Timestamp,Depth (m),Hydra Bench fixed model clock',...values.map((v,i)=>'2026-01-05T00:'+String(i*5).padStart(2,'0')+':00,'+v+',synthetic-common-clock')].join('\n'))});
 await page.setInputFiles('#fileInput',[file('Observed-Site-A.csv',[0,1,1,0,0]),file('Model-Canonical.csv',[0,.5,.5,0,0]),file('Model-Declared-Alias.csv',[0,.5,.5,0,0])]);
 await page.waitForFunction(()=>!document.body.classList.contains('operation-busy')&&[...state.files.values()].filter(x=>x.status==='ready').length===2&&[...state.files.values()].some(x=>x.status==='duplicate'),null,{timeout:180000});
 const alias=await page.evaluate(()=>[...state.files.values()].find(x=>x.displayName==='Model-Declared-Alias.csv').id);
 const dup=page.locator('[data-source-id="'+alias+'"]');await dup.getByText('Review duplicate',{exact:true}).click();await dup.getByLabel('Distinct source context').fill('Synthetic separately declared model interpretation sharing bytes');await dup.getByRole('button',{name:'Declare distinct source'}).click();
 await page.waitForFunction(id=>state.files.get(id)?.status==='ready',alias,{timeout:120000});
 const value=async(sel,name)=>page.locator(sel+' option').filter({hasText:name}).first().getAttribute('value');
 await page.selectOption('#observedSelect',await value('#observedSelect','Observed-Site-A'));
 await page.selectOption('#modelSelect',[await value('#modelSelect','Model-Canonical'),await value('#modelSelect','Model-Declared-Alias')]);await page.locator('#applyMappingBtn').click();await route('graphs','comparison');await page.locator('#runCompareBtn').click();
 await page.waitForFunction(()=>state.comparisonSnapshot?.results?.length===2&&state.comparisonSnapshot.results.every(r=>r.result?.coverage?.common_support_seconds===1200),null,{timeout:120000});
 const openReview=async name=>{
  await route('data','time-series');
  await page.waitForFunction(()=>state.comparisonSnapshot?.signature===comparisonInputSignature()&&state.comparisonSnapshot.results.length===2,null,{timeout:120000});
  await page.locator('#v2CalibrationMetricsBody tr').filter({hasText:name}).getByRole('button',{name:'Review physical site'}).click();
  await page.locator('#comparisonBasisNotice [data-physical-confirm="site"]').click();
 };
 const revisions=page.locator('#tab-assessment-revision');
 const open=async()=>{await page.locator('button[data-workspace="reports"]').click();await page.getByRole('tab',{name:'Revision comparison',exact:true}).click();await revisions.getByLabel('Revision name',{exact:true}).waitFor();};
 const button=n=>revisions.getByRole('button',{name:n,exact:true});
 const status=p=>revisions.locator('#hbAssessmentStatus').filter({hasText:p}).waitFor();
 const read=async n=>{const pending=page.waitForEvent('download');await button(n).click();const f=await pending;return {filename:f.suggestedFilename(),body:await fs.readFile(await f.path(),'utf8')};};
 const capture=async(side,label)=>{await open();await revisions.getByLabel('Revision name',{exact:true}).fill(label);await button('Capture '+side).click();await status(new RegExp(side[0].toUpperCase()+side.slice(1)+' assessment captured'));return read('Download '+side+' snapshot');};
 const record=(p,name)=>p.records.find(r=>r.id.startsWith('verification:')&&r.title.includes(name));
 const decl=r=>JSON.parse(r?.review.find(v=>v.key==='Physical site declaration')?.value||'null');
 const asset=r=>JSON.parse(decl(r)?.scope||'null')?.model?.interpretation?.asset;
 const scopeAlias=r=>JSON.parse(decl(r)?.scope||'null')?.model?.interpretation?.distinct_source_declaration;
 await openReview('Model-Canonical');
 const partial=await capture('baseline','Canonical reviewed only');const one=JSON.parse(partial.body),a=record(one,'Model-Canonical'),b=record(one,'Model-Declared-Alias');
 const ready=await page.evaluate(()=>workspaceObject(false).comparison_readiness.filter(r=>r.kind==='Data / Verification').map(r=>({source:r.model.display_name,asset:r.model.asset_id,site:r.physical_basis.site.review?.scope,qualified:r.physical_basis.qualified})));
 console.log('ACTUAL_READINESS',JSON.stringify(ready));
 verify('both raw independently computed metrics retained',Boolean(a&&b&&[a,b].every(r=>r.results.some(x=>x.key==='RMSE'&&Number.isFinite(x.value)))),true);
 verify('canonical recorded own review',Boolean(decl(a)&&asset(a)===ready.find(x=>x.source==='Model-Canonical.csv').asset),true);
 verify('unreviewed alias does not inherit canonical review',decl(b),null);
 await openReview('Model-Declared-Alias');
 const both=await capture('proposed','Both separately reviewed');const two=JSON.parse(both.body),a2=record(two,'Model-Canonical'),b2=record(two,'Model-Declared-Alias');
 verify('alias recorded its own declared source context',Boolean(scopeAlias(b2)?.reason==='Synthetic separately declared model interpretation sharing bytes'),true);
 verify('canonical remains independently reviewed',Boolean(decl(a2)&&!scopeAlias(a2)),true);
 verify('exact reviewed contexts each current',/DRAFT/.test(both.filename),false);
 const root=process.env.ICM_EVIDENCE_DIR||'./test-results';await fs.mkdir(root,{recursive:true});
 for(const [name,body] of [['canonical-only.json',partial.body],['both-reviewed.json',both.body],['actual-readiness.json',JSON.stringify(ready,null,2)]])await fs.writeFile(root+'/'+name,body);
 // Verify that the actual snapshot reader treats an altered distinct
 // interpretation as unqualified, not a same-fingerprint valid review.
 if(scopeAlias(b2)){
  const changed=structuredClone(two);changed.name='Tampered alias review';
  const review=record(changed,'Model-Declared-Alias').review.find(x=>x.key==='Physical site declaration');
  const bad=JSON.parse(review.value);bad.scope=bad.scope.replace('Synthetic separately declared model interpretation sharing bytes','Different explicit source context');review.value=JSON.stringify(bad);
  const upload=(side,packet)=>revisions.getByLabel('Open '+side+' snapshot',{exact:true}).setInputFiles({name:'synthetic-'+side+'.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(packet))});
  await upload('baseline',two);await status(/Baseline snapshot opened locally/);await upload('proposed',changed);await status(/Proposed snapshot opened locally/);await button('Compare assessment snapshots').click();
  const audit=await read('Download revision audit CSV');verify('tampered alias exact declaration makes audit DRAFT',/DRAFT/.test(audit.filename),true);await fs.writeFile(root+'/tampered-audit.csv',audit.body);
 }
 assert.deepEqual(errors,[]);guard.assertClean();assert.deepEqual(failures,[]);console.log('VERIFICATION_DISTINCT_SOURCE_REVISION_PASS '+engine);
}finally{await browser.close();}
