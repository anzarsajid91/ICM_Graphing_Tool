import {openSpillExclusions} from './readiness-controls.mjs';
// DE-02: actual worker/import path; hand references q * shared seconds.
import assert from 'node:assert/strict';
import {chromium,firefox} from 'playwright';
import XLSX from '../vendor/sheetjs-0.20.3/xlsx.full.min.js';
import {browserLaunchOptions,browserContextOptions} from './browser-environment.mjs';
import {installPrivacyGuard} from './privacy-network.mjs';
import {writeEvidence} from './evidence-output.mjs';
const name=process.env.ICM_BROWSER||'chromium',base=process.env.ICM_BASE_URL||'http://127.0.0.1:8000/';
const evidence=process.env.ICM_EVIDENCE_DIR||'./test-results';
const browser=await {chromium,firefox}[name].launch(browserLaunchOptions());
const context=await browser.newContext({...browserContextOptions(),viewport:{width:1440,height:1000}}),page=await context.newPage(),errors=[];
const guard=installPrivacyGuard(context,base,{buildToken:process.env.GITHUB_SHA||'local',canaries:['DE02-synthetic']});
page.on('pageerror',e=>errors.push(e.message));
const proof={browser:name,scenarios:{},expected:{full:{seconds:240,eachM3:24},asymmetric:{seconds:120,eachM3:12,ratio:1,rag:'Grey'},symmetric:{seconds:120,eachM3:12,ratio:1,rag:'Green'},disjoint:{seconds:0,ratio:null,rag:'Grey'}}};
const near=(a,b)=>assert(Math.abs(a-b)<1e-8,`${a} != ${b}`);
try{
 await guard.navigate(page,base);await page.waitForFunction(()=>window.__ICM_WORKBENCH__?.workflow26);
 proof.build=await page.locator('meta[name="icm-build-sha"]').getAttribute('content');
 await page.getByRole('link',{name:'Open Data / time series'}).click();
 const fdv=monitor=>({name:monitor+'.FDV',mimeType:'text/plain',buffer:Buffer.from('**IDENTIFIER: 1,'+monitor+'\n**FIELD: 3,FLOW,DEPTH,VELOCITY\n**UNITS: 3,m3/s,m,m/s\n**CONSTANTS: 2,START,INTERVAL\n*CSTART\n2601050000 1\n*CEND\n'+'0.1 0.2 0.5\n'.repeat(5))});
 console.log('DE02_STAGE importing');
 await page.setInputFiles('#fileInput',[fdv('FM01'),fdv('FM02')]);await page.waitForFunction(()=>window.__ICM_WORKBENCH__.stateSummary().readyFiles===2,null,{timeout:180000});
 const book=XLSX.utils.book_new();XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([['FDV_Name','RG','Pipe Diameter (mm)','Upstream Trace'],['FM02','RG01',600,'FM01'],['FM01','RG01',450,'']]),'Associations');
 console.log('DE02_STAGE association');
 await page.setInputFiles('#assocFileInput',{name:'fm_rg_assoc.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(XLSX.write(book,{type:'array',bookType:'xlsx'}))});
 await page.waitForFunction(()=>window.__ICM_WORKBENCH__.survey.association?.records?.length===2,null,{timeout:90000});
 const navigate=async route=>{await page.locator('.pw-primary-nav [data-workspace="survey"]').click();await page.getByRole('tab',{name:route,exact:true}).click();};
 const run=async(label,seconds,volume,rag)=>{
  console.log('DE02_STAGE '+label);await navigate('Volume balance');await page.click('#runSurveyBalanceBtn');await page.waitForFunction(()=>Boolean(window.__ICM_WORKBENCH__.survey.balance&&window.__ICM_WORKBENCH__.surveyFresh('balance'))&&!document.body.classList.contains('operation-busy')&&!document.getElementById('runSurveyBalanceBtn').disabled,null,{timeout:180000});
  const result=await page.evaluate(()=>window.__ICM_WORKBENCH__.survey.balance),row=result.rows[0];
  near(row.common_valid_seconds,seconds);assert.equal(row.rag,rag);assert.equal(result.method,'weekly-volume-balance-v3-common-support');
  if(volume===null){assert.equal(row.balance_ratio,null);assert.equal(row.downstream_volume_m3,null);}else{near(row.downstream_volume_m3,volume);near(row.upstream_sum_m3,volume);near(row.balance_ratio,1);}
  assert.equal(row.requested_seconds,240);near(row.requested_coverage_fraction,seconds/240);
  const rendered=await page.locator('#surveyBalancePanel').innerText();assert.match(rendered,new RegExp(seconds+' / 240 requested s'));
  assert.match(rendered,rag==='Grey'?/formal RAG withheld/:/Retained-period screening/);
  if(seconds===0){assert.match(rendered,/No continuity diagnostic available/);assert.doesNotMatch(rendered,/Diagnostic only;|Same common valid intervals/);}
  const report=await page.evaluate(()=>window.__ICM_WORKBENCH__.reportSurveyContents());assert.match(report,new RegExp(seconds+' / 240 requested s'));if(seconds===0){assert.match(report,/No continuity diagnostic available/);assert.doesNotMatch(report,/Diagnostic only;/);}
  proof.scenarios[label]={row,monitor_weeks:result.monitor_weeks,rendered,reportSupport:true};
  return row;
 };
 await run('full',240,24,'Green');
 const balance=page.locator('#surveyBalanceTable .balance-table');
 const headers=await balance.getByRole('columnheader').allTextContents();
 assert.equal(headers.length,7);
 for(const [width,height] of [[512,330],[768,500],[1440,1000]]){
   await page.setViewportSize({width,height});
   const row=balance.locator('tbody tr').first();
   assert.equal(await row.getByRole('cell').count(),7);
   assert.deepEqual(await row.locator('.balance-label:visible').allTextContents(),width===1440?[]:headers);
   assert(await row.locator('td').evaluateAll(cells=>cells.every(c=>c.scrollWidth<=c.clientWidth+1 && c.clientWidth>=80)));
   assert(await balance.evaluate(el=>el.parentNode.scrollWidth<=el.parentNode.clientWidth+1));
 }
 // A separate balance uses only hydraulic flow support. Unfinished rainfall
 // or depth-only exclusions must not block this independently valid run.
 for(const [scope,label] of [['rainfall','incompleteRainOnly'],['survey:monitor:FM01:depth','incompleteDepthOnly']]){
   await page.locator('.pw-primary-nav [data-workspace="spills"]').click();await openSpillExclusions(page);
   await page.click('#addExclusionBtn');const draft=page.locator('#exclusionRows .ex-row').last();
   await draft.locator('[data-field="scope"]').selectOption(scope);
   await draft.locator('[data-field="start"]').fill('2026-01-05T00:00');await draft.locator('[data-field="start"]').press('Tab');
   await draft.locator('[data-field="reason"]').fill('Synthetic unrelated incomplete exclusion');await draft.locator('[data-field="reason"]').press('Tab');
   assert(await page.evaluate(()=>window.__ICM_WORKBENCH__.surveyFresh('balance')),'Unrelated exclusion edit must not stale continuity');
   await run(label,240,24,'Green');
   await page.locator('.pw-primary-nav [data-workspace="spills"]').click();await openSpillExclusions(page);
   await page.locator('#exclusionRows .ex-row').last().locator('.remove-ex').click();
 }
 await page.locator('.pw-primary-nav [data-workspace="spills"]').click();await openSpillExclusions(page);await page.click('#addExclusionBtn');
 const exclusion=page.locator('#exclusionRows .ex-row').last();
 for(const [field,value] of [['start','2026-01-05T00:00'],['end','2026-01-05T00:02'],['reason','DE02-synthetic approved outage']]){await exclusion.locator('[data-field="'+field+'"]').fill(value);await exclusion.locator('[data-field="'+field+'"]').press('Tab');}
 const scope=async value=>{await page.locator('.pw-primary-nav [data-workspace="spills"]').click();await exclusion.locator('[data-field="scope"]').selectOption(value);};
 await scope('survey:monitor:FM01:flow');await run('upstreamExcluded',120,12,'Grey');
 await scope('survey:monitor:FM02:flow');await run('downstreamExcluded',120,12,'Grey');
 await writeEvidence(evidence+'/de02-'+name+'-aligned-diagnostic.png',await page.screenshot({fullPage:true}));
 await scope('observed');await run('symmetricApproved',120,12,'Green');
 await scope('survey:monitor:FM01:flow');await page.click('#addExclusionBtn');const second=page.locator('#exclusionRows .ex-row').last();
 for(const [field,value] of [['start','2026-01-05T00:02'],['end','2026-01-05T00:04'],['reason','DE02-synthetic downstream outage']]){await second.locator('[data-field="'+field+'"]').fill(value);await second.locator('[data-field="'+field+'"]').press('Tab');}
 await second.locator('[data-field="scope"]').selectOption('survey:monitor:FM02:flow');await run('disjoint',0,null,'Grey');
 await writeEvidence(evidence+'/de02-'+name+'-disjoint.png',await page.screenshot({fullPage:true}));
 // Previous saved rows may contain the old diagnostic recommendation.
 await page.evaluate(()=>{const wb=window.__ICM_WORKBENCH__;wb.survey.balance.rows[0].recommendation='Common valid intervals support a diagnostic only';wb.workflow26.render();});
 const savedReport=await page.evaluate(()=>window.__ICM_WORKBENCH__.reportSurveyContents());assert.match(savedReport,/No continuity diagnostic available/);assert.doesNotMatch(savedReport,/Common valid intervals support a diagnostic only/);
 // Missing-source advice must survive both current and saved zero-support rows.
 const missingAdvice='Map/load the missing flow monitor source(s) before interpreting continuity.';
 for(const oldSaved of [false,true]){
  const result=await page.evaluate(oldSaved=>{const wb=window.__ICM_WORKBENCH__,row=wb.survey.balance.rows[0];row.recommendation='Map/load the missing flow monitor source(s) before interpreting continuity.';row.likely_source='FM01';if(oldSaved)row.rag_reason='Incomplete/unsupported calculation';wb.workflow26.render();const previous=wb.survey.batch,signature=wb.survey.batchSignature;wb.survey.batch={};wb.survey.batchSignature=wb.surveyDependencySignature('complete');const monthly=wb.workflow26.monthlyReportHtml();wb.survey.batch=previous;wb.survey.batchSignature=signature;return {survey:wb.reportSurveyContents(),monthly,screen:document.getElementById('surveyBalanceReviewTable').textContent};},oldSaved);
  for(const [surface,value] of Object.entries(result))assert(value.includes(missingAdvice),surface+' must preserve missing-source advice');
  proof.scenarios[oldSaved?'savedMissingSource':'missingSource']={advicePreserved:true};
 }
 // Compatibility reproduction: old saved evidence/review is retained, never current.
 proof.oldEvidence=await page.evaluate(()=>{const wb=window.__ICM_WORKBENCH__,s=wb.survey,row=s.balance.rows[0],signature=JSON.parse(s.balanceSignature);wb.workflow26.applyReview('balance',wb.workflow26.balanceRowKey(row),row.rag,'Green','Synthetic historical judgement','DE02 reviewer');delete signature.volume_balance_method;s.balanceSignature=JSON.stringify(signature);let refused=false;try{wb.workflow26.applyReview('balance',wb.workflow26.balanceRowKey(row),row.rag,'Green','Synthetic stale judgement','DE02 reviewer');}catch(err){refused=/Re-run/.test(String(err.message));}const state=wb.workflow26.reviewedBalanceState(row);wb.workflow26.render();return {fresh:wb.surveyFresh('balance'),review_current:state.review_current,historical:state.historical_review,reported:state.reviewed,calculated:state.calculated,refused};});
 assert.deepEqual(proof.oldEvidence,{fresh:false,review_current:false,historical:true,reported:'Grey',calculated:'Grey',refused:true});
 assert.deepEqual(errors,[]);guard.assertClean();proof.guard='pass';
 const artifact=await writeEvidence(evidence+'/de02-common-support-'+name+'.json',JSON.stringify(proof,null,2));console.log('DE02_COMMON_SUPPORT_PASS '+artifact);
}catch(error){console.error('DE02_FAILURE',await page.evaluate(()=>({status:document.getElementById('completeSurveyStatus')?.textContent,balance:document.getElementById('surveyBalanceStatus')?.textContent,engine:window.__ICM_WORKBENCH__?.stateSummary(),text:document.body.innerText.slice(-5000)})).catch(()=>null));throw error;}finally{await browser.close();}
