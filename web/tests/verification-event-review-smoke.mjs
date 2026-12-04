import {confirmReviewedClock} from "./readiness-controls.mjs";
import assert from 'node:assert/strict';
import {chromium,firefox} from 'playwright';
import {browserLaunchOptions,browserContextOptions} from './browser-environment.mjs';
import {installPrivacyGuard} from './privacy-network.mjs';

const base=process.env.ICM_BASE_URL||'http://127.0.0.1:8000/';
const browser=await (process.env.ICM_BROWSER==='firefox'?firefox:chromium).launch(browserLaunchOptions());
const context=await browser.newContext({...browserContextOptions(),viewport:{width:1280,height:950}});
const guard=installPrivacyGuard(context,base,{canaries:['SYNTHETIC-EVENT-REVIEW']});
const page=await context.newPage(),errors=[];
page.setDefaultTimeout(30000);
page.on('pageerror',error=>errors.push(error.message));
const file=(name,rows)=>({name,mimeType:'text/csv',buffer:Buffer.from('Timestamp,Flow (m3/s)\n'+rows.join('\n')+'\n')});
const row=(minute,value)=>`2026-01-01T00:0${minute}:00,${value}`;
const obs=[row(0,1),row(1,2),row(2,1),row(3,2),row(4,1),row(5,1)];
const model=[row(0,1),row(1,1),row(2,2.2),row(3,1),row(4,1),row(5,1)];
const rain={name:'synthetic-event-rain.R',mimeType:'text/plain',buffer:Buffer.from('**FIELD: 1,RAINFALL\n**UNITS: 1,mm/h\n*CSTART\n2601010000 2601010006 1\n*CEND\n0 60 60 60 0 0 0\n')};
const option=async(id,label)=>page.locator(id+' option').filter({hasText:label}).first().getAttribute('value');
try {
  await guard.navigate(page,base);
  await page.locator('button[data-workspace="data"]').click();
  await page.setInputFiles('#fileInput',[file('SYNTHETIC-EVENT-REVIEW-observed.csv',obs),file('SYNTHETIC-EVENT-REVIEW-clean.csv',model),
    file('SYNTHETIC-EVENT-REVIEW-duplicate.csv',[...model.slice(0,3),row(2,5),...model.slice(3)]),
    file('SYNTHETIC-EVENT-REVIEW-nonoverlap.csv',model.map(line=>line.replace('2026-01-01','2026-01-02'))),rain]);
  await page.waitForFunction(()=>window.__ICM_WORKBENCH__.stateSummary().readyFiles===5,null,{timeout:120000});
  await page.selectOption('#observedSelect',await option('#observedSelect','SYNTHETIC-EVENT-REVIEW-observed'));
  await page.selectOption('#modelSelect',[await option('#modelSelect','SYNTHETIC-EVENT-REVIEW-clean'),await option('#modelSelect','SYNTHETIC-EVENT-REVIEW-duplicate'),await option('#modelSelect','SYNTHETIC-EVENT-REVIEW-nonoverlap')]);
  await page.selectOption('#rainSelect',await option('#rainSelect','synthetic-event-rain'));
  await page.locator('#applyMappingBtn').click();
  await page.locator('#rainCriteriaMode').selectOption('manual');
  for(const [id,value] of Object.entries({rainMinIntensity:'1',rainIntensityDuration:'1',rainEventDuration:'2',rainTotalDepth:'.1',rainDryGap:'2'})) await page.locator('#'+id).fill(value);
  await page.locator('#runRainEventsBtn').click();
  await page.waitForFunction(()=>rainEventsFresh()&&state.rainEvents.length>0&&!document.body.classList.contains('operation-busy'),null,{timeout:120000});
  await page.evaluate(()=>window.__ICM_PRECISION_WORKBENCH__.navigate('graphs','events'));
  const result=page.locator('#verificationEventResult'),run=page.locator('#verificationEventRun'),graph=page.locator('#verificationEventGraph');
  await page.selectOption('#verificationEventModel',await option('#verificationEventModel','SYNTHETIC-EVENT-REVIEW-clean'));
  await confirmReviewedClock(page,{rainfall:true,target:'#eventComparisonReadiness'});
  await run.click();await result.getByText('Observed volume',{exact:true}).waitFor({timeout:120000});
  const text=await result.innerText();
  assert.match(text,/Ambiguous \(tied peak\)[\s\S]*Peak lag/);
  assert.match(text,/2 m³\/s[\s\S]*Observed peak/);
  assert.match(text,/2\.2 m³\/s[\s\S]*Modelled peak/);
  assert.match(text,/270 m³[\s\S]*Observed volume/);
  assert.match(text,/252 m³[\s\S]*Modelled volume/);
  assert.match(text,/3 min · complete/);
  assert.equal(await graph.isEnabled(),true);
  await page.selectOption('#verificationEventModel',await option('#verificationEventModel','SYNTHETIC-EVENT-REVIEW-duplicate'));
  assert.equal(await graph.isDisabled(),true);assert.doesNotMatch(await result.innerText(),/Observed volume/);
  await run.click();await page.waitForFunction(()=>/conflicting or duplicate timestamps|Modelled source has invalid/.test(document.querySelector('#verificationEventResult').textContent),null,{timeout:120000});
  assert.equal(await graph.isDisabled(),true);assert.doesNotMatch(await result.innerText(),/Observed volume/);
  await page.selectOption('#verificationEventModel',await option('#verificationEventModel','SYNTHETIC-EVENT-REVIEW-clean'));
  await confirmReviewedClock(page,{rainfall:true,target:'#eventComparisonReadiness'});
  await run.click();await result.getByText('Observed volume',{exact:true}).waitFor({timeout:120000});
  assert.equal(await graph.isEnabled(),true);
  await page.selectOption('#verificationEventModel',await option('#verificationEventModel','SYNTHETIC-EVENT-REVIEW-nonoverlap'));
  await confirmReviewedClock(page,{rainfall:true,target:'#eventComparisonReadiness'});
  await run.click();await result.getByText('Observed peak',{exact:true}).waitFor({timeout:30000});
  for(const caption of ['Observed peak','Modelled peak','Peak error (model − observed)','Peak lag (model − observed)']){
    const value=result.locator('div').filter({has:page.getByText(caption,{exact:true})}).locator('strong');
    assert.equal(await value.innerText(),'Unavailable','No-support result has no numeric quantity or unit for '+caption);
  }
  const reviewed=await page.evaluate(()=>__ICM_WORKBENCH__.resumeVerificationEvent.capture());
  assert.equal(reviewed.reviewed,true);
  await page.selectOption('#verificationEventModel',await option('#verificationEventModel','SYNTHETIC-EVENT-REVIEW-clean'));
  await page.evaluate(context=>__ICM_WORKBENCH__.resumeVerificationEvent.restore(context),reviewed);
  await result.getByText('Observed peak',{exact:true}).waitFor({timeout:30000});
  assert.equal(await page.locator('#verificationEventModel').inputValue(),reviewed.model,'Event Review restores the saved non-default model');
  assert.deepEqual(errors,[]);guard.assertClean();
  console.log('Event Review cleared invalid results and recovered on a clean source.');
} finally {await browser.close();}
