// Actual Verification Overview decisions with two separately declared model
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
 // First scenario unreviewed: overview must show direct exact-site action.
 await route('graphs','overview');const scenarios=page.locator('#verificationReviewScenario');
 const decision=page.locator('#verificationReviewDecision'),basis=page.locator('#verificationReviewBasis');
 const select=async name=>scenarios.selectOption(await scenarios.locator('option').filter({hasText:name}).first().getAttribute('value'));
 await select('Model-Canonical');
 verify('overview unreviewed selected source cannot be accepted',await decision.getByRole('option',{name:'Acceptable',exact:true}).evaluate(o=>o.disabled),true);
 const siteLink=basis.getByRole('button',{name:'Review physical site',exact:true});
 verify('overview exposes direct physical site action',await siteLink.count(),1);
 if(await siteLink.count()){await siteLink.click();await page.locator('#comparisonBasisNotice [data-physical-confirm="site"]').click();}
 else await openReview('Model-Canonical');
 await openReview('Model-Declared-Alias');
 await route('graphs','overview');
 const save=async(name,note,ref)=>{await select(name);await decision.selectOption('Acceptable with caveats');await page.getByLabel('Review comments').fill(note);await page.getByLabel('Assumptions and evidence references').fill(ref);await page.getByRole('button',{name:'Save engineer review'}).click();};
 await save('Model-Canonical','Canonical scoped outcome','Synthetic criterion A');
 await save('Model-Declared-Alias','Alias scoped outcome','Synthetic criterion B');
 const snapshot=await page.evaluate(()=>({reviews:workspaceObject(false).verification_reviews,reported:__ICM_WORKBENCH__.verificationReviews.report(),evidence:__ICM_WORKBENCH__.readVerificationEvidence()}));
 verify('both distinct model reviews saved independently',snapshot.reviews.length,2);
 verify('both distinct decisions listed in report',snapshot.reported.length,2);
 await select('Model-Canonical');verify('canonical comments preserved when returning to its own row',await page.getByLabel('Review comments').inputValue(),'Canonical scoped outcome');
 await select('Model-Declared-Alias');verify('alias comments preserved when selecting its own context',await page.getByLabel('Review comments').inputValue(),'Alias scoped outcome');
 const table=page.locator('#verificationEvidenceTable');
 verify('overview displays dated physical site evidence on both rows',await table.getByText(/Engineer-declared site/).count(),2);
 const root=process.env.ICM_EVIDENCE_DIR||'./test-results';await fs.mkdir(root,{recursive:true});
 await fs.writeFile(root+'/actual-overview-review.json',JSON.stringify(snapshot,null,2));await page.screenshot({path:root+'/actual-overview-review.png'});
 assert.deepEqual(errors,[]);guard.assertClean();assert.deepEqual(failures,[]);console.log('VERIFICATION_OVERVIEW_DISTINCT_SOURCE_PASS '+engine);
}finally{await browser.close();}
