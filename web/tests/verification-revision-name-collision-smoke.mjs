// Same display filename, different bytes: both model diagnostics must remain
// independently addressable in the actual revision document and row labels.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {chromium,firefox} from 'playwright';
import {browserLaunchOptions,browserContextOptions} from './browser-environment.mjs';
import {installPrivacyGuard} from './privacy-network.mjs';
const engine=process.env.ICM_BROWSER||'chromium',base=process.env.ICM_BASE_URL||'http://127.0.0.1:8149/';
const browser=await {chromium,firefox}[engine].launch(browserLaunchOptions()),failures=[];
const verify=(name,actual,expected)=>{const pass=Object.is(actual,expected);console.log(JSON.stringify({name,actual,expected,pass}));if(!pass)failures.push(name);};
try{
 const context=await browser.newContext({...browserContextOptions(),viewport:{width:1440,height:1000},acceptDownloads:true});
 const page=await context.newPage(),guard=installPrivacyGuard(context,base),errors=[];
 page.on('pageerror',e=>errors.push(e.message));await guard.navigate(page,base);
 const route=(w,s)=>page.evaluate(([w,s])=>__ICM_PRECISION_WORKBENCH__.navigate(w,s,true),[w,s]);await route('data','time-series');
 const file=(name,values)=>({name,mimeType:'text/csv',buffer:Buffer.from(['Timestamp,Depth (m),Hydra Bench fixed model clock',...values.map((v,i)=>'2026-01-05T00:'+String(i*5).padStart(2,'0')+':00,'+v+',synthetic-common-clock')].join('\n'))});
 await page.setInputFiles('#fileInput',[file('Observed-Site-A.csv',[0,1,1,0,0]),file('Coincident-Model.csv',[0,.5,.5,0,0]),file('Coincident-Model.csv',[0,.8,.8,0,0])]);
 await page.waitForFunction(()=>!document.body.classList.contains('operation-busy')&&[...state.files.values()].filter(x=>x.status==='ready').length===3,null,{timeout:180000});
 const options=await page.evaluate(()=>({obs:[...document.querySelectorAll('#observedSelect option')].find(o=>o.textContent.includes('Observed-Site-A')).value,models:[...document.querySelectorAll('#modelSelect option')].filter(o=>o.textContent.includes('Coincident-Model')).map(o=>o.value)}));
 await page.selectOption('#observedSelect',options.obs);await page.selectOption('#modelSelect',options.models);await page.locator('#applyMappingBtn').click();await route('graphs','comparison');await page.locator('#runCompareBtn').click();await page.waitForFunction(()=>state.comparisonSnapshot?.results?.length===2&&state.comparisonSnapshot.results.every(r=>r.result?.coverage?.common_support_seconds===1200),null,{timeout:120000});
 const actual=await page.evaluate(()=>state.comparisonSnapshot.results.map(r=>({model:r.model,rmse:r.result.metrics.rmse})));
 verify('both exact fingerprints distinct and raw metrics retained',new Set(actual.map(r=>r.model.sha256)).size===2&&new Set(actual.map(r=>r.rmse)).size===2,true);
 await route('data','time-series');
 const rows=await page.locator('#v2CalibrationMetricsBody tbody tr th').allTextContents();
 console.log('ACTUAL_VISIBLE_LABELS',JSON.stringify(rows));
 // Use exact key on the row button so review is not silently attached to the first same-name model.
 const openReview=async key=>{await page.locator('#v2CalibrationMetricsBody button[data-calibration-readiness]').evaluateAll((buttons,key)=>buttons.find(b=>b.dataset.calibrationReadiness===key)?.click(),key);await page.locator('#comparisonBasisNotice [data-physical-confirm="site"]').click();};
 for(const key of options.models)await openReview(key);
 const scope=await page.evaluate(()=>workspaceObject(false).comparison_readiness.filter(r=>r.kind==='Data / Verification').map(r=>({source:r.model.display_name,sha:r.model.sha256,qualified:r.physical_basis.qualified})));
 verify('actual two explicit model site reviews separately recorded',scope.length===2&&scope.every(r=>r.qualified),true);
 await page.locator('button[data-workspace="reports"]').click();await page.getByRole('tab',{name:'Revision comparison',exact:true}).click();
 const rev=page.locator('#tab-assessment-revision');await rev.getByLabel('Revision name',{exact:true}).fill('Two same-name distinct models');await rev.getByRole('button',{name:'Capture baseline',exact:true}).click();
 const state=rev.locator('#hbAssessmentStatus');await state.filter({hasText:/Baseline assessment captured|duplicate evidence identities|invalid evidence/}).waitFor({timeout:30000});
 const status=await state.innerText();console.log('ACTUAL_CAPTURE_STATUS',status);
 verify('actual capture of coincident labels succeeds',/Baseline assessment captured/.test(status),true);
 const root=process.env.ICM_EVIDENCE_DIR||'./test-results';await fs.mkdir(root,{recursive:true});
 if(/Baseline assessment captured/.test(status)){
  const p=page.waitForEvent('download');await rev.getByRole('button',{name:'Download baseline snapshot',exact:true}).click();const f=await p,body=await fs.readFile(await f.path(),'utf8');const packet=JSON.parse(body),records=packet.records.filter(r=>r.id.startsWith('verification:'));
  verify('actual both model records retained with unique ids',records.length===2&&new Set(records.map(r=>r.id)).size===2,true);
  verify('both titles disambiguate fingerprints',records.every(r=>actual.some(a=>r.title.includes(a.model.sha256.slice(0,10)))),true);
  verify('both reviewed same-name records current',!/DRAFT/.test(f.suggestedFilename()),true);
  await fs.writeFile(root+'/coincident-models.json',body);
 }
 await fs.writeFile(root+'/actual-inputs-and-status.json',JSON.stringify({actual,scope,status,rows},null,2));await page.screenshot({path:root+'/coincident-models.png'});
 assert.deepEqual(errors,[]);guard.assertClean();assert.deepEqual(failures,[]);console.log('VERIFICATION_REVISION_NAME_COLLISION_PASS '+engine);
}finally{await browser.close();}
