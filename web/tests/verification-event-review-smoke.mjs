import {confirmReviewedClock,openTimeSeriesRainfallSettings} from "./readiness-controls.mjs";
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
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
const obs=[row(0,1),row(1,2),row(2,1),row(3,1.5),row(4,1),row(5,1)];
const model=[row(0,1),row(1,1),row(2,2.2),row(3,1),row(4,1),row(5,1)];
const rain={name:'synthetic-event-rain.R',mimeType:'text/plain',buffer:Buffer.from('**FIELD: 1,RAINFALL\n**UNITS: 1,mm/h\n*CSTART\n2601010000 2601010006 1\n*CEND\n0 60 60 60 0 0 0\n')};
const option=async(id,label)=>page.locator(id+' option').filter({hasText:label}).first().getAttribute('value');
const navigate=(workspace,route)=>page.evaluate(([workspace,route])=>window.__ICM_PRECISION_WORKBENCH__.navigate(workspace,route),[workspace,route]);
async function downloadReport(checkHtml){
  const [download]=await Promise.all([page.waitForEvent('download',{timeout:120000}),page.locator('#downloadReportBtn').click()]);
  const html=await readFile(await download.path(),'utf8');
  const {mapped,audit,comparison}=await page.evaluate(html=>{
    const doc=new DOMParser().parseFromString(html,'text/html');
    const heading=Array.from(doc.querySelectorAll('h3')).find(el=>el.textContent==='Mapped series');
    const mapped=Array.from(heading.parentElement.querySelectorAll('tbody tr'),row=>[row.cells[0].textContent,row.cells[1].textContent]);
    const snapshot=JSON.parse(doc.querySelector('details pre').textContent);
    return {mapped,audit:snapshot.verification_event_review,comparison:snapshot.comparison};
  },html);
  checkHtml?.(html,comparison);
  assert.deepEqual(mapped,[
    ['Observed','SYNTHETIC-EVENT-REVIEW-observed.csv'],
    ['Model 1','SYNTHETIC-EVENT-REVIEW-clean.csv'],
    ['Model 2','SYNTHETIC-EVENT-REVIEW-tied.csv'],
    ['Model 3','SYNTHETIC-EVENT-REVIEW-duplicate.csv'],
    ['Model 4','SYNTHETIC-EVENT-REVIEW-nonoverlap.csv'],
    ['Rainfall','synthetic-event-rain.R']
  ]);
  if(html.includes('id="verification-event-review"'))
    assert(html.indexOf('id="verification-event-review"')<html.indexOf('<h2>Observed vs modelled comparison</h2>'));
  return {
    event:html.match(/<section id="verification-event-review">([\s\S]*?)<\/section>/)?.[1],
    paired:html.includes('300 / 300 s common / requested'),
    audit
  };
}
try {
  await guard.navigate(page,base);
  await page.locator('button[data-workspace="data"]').click();
  await page.setInputFiles('#fileInput',[file('SYNTHETIC-EVENT-REVIEW-observed.csv',obs),file('SYNTHETIC-EVENT-REVIEW-clean.csv',model),
    file('SYNTHETIC-EVENT-REVIEW-tied.csv',[row(0,1),row(1,2.2),row(2,2.2),...model.slice(3)]),
    file('SYNTHETIC-EVENT-REVIEW-duplicate.csv',[...model.slice(0,3),row(2,5),...model.slice(3)]),
    file('SYNTHETIC-EVENT-REVIEW-nonoverlap.csv',model.map(line=>line.replace('2026-01-01','2026-01-02'))),rain]);
  await page.waitForFunction(()=>window.__ICM_WORKBENCH__.stateSummary().readyFiles===6,null,{timeout:120000});
  await page.selectOption('#observedSelect',await option('#observedSelect','SYNTHETIC-EVENT-REVIEW-observed'));
  await page.selectOption('#modelSelect',[await option('#modelSelect','SYNTHETIC-EVENT-REVIEW-clean'),await option('#modelSelect','SYNTHETIC-EVENT-REVIEW-tied'),await option('#modelSelect','SYNTHETIC-EVENT-REVIEW-duplicate'),await option('#modelSelect','SYNTHETIC-EVENT-REVIEW-nonoverlap')]);
  await page.selectOption('#rainSelect',await option('#rainSelect','synthetic-event-rain'));
  await page.locator('#applyMappingBtn').click();
  await page.waitForFunction(()=>state.mapping.models.length===4&&
    !document.getElementById('applyMappingBtn').disabled&&!document.body.classList.contains('operation-busy'));
  await openTimeSeriesRainfallSettings(page);
  await page.locator('#rainCriteriaMode').selectOption('manual');
  for(const [id,value] of Object.entries({rainMinIntensity:'1',rainIntensityDuration:'1',rainEventDuration:'2',rainTotalDepth:'.1',rainDryGap:'2'})) await page.locator('#'+id).fill(value);
  await page.locator('#runRainEventsBtn').click();
  await page.waitForFunction(()=>rainEventsFresh()&&state.rainEvents.length>0&&!document.body.classList.contains('operation-busy'),null,{timeout:120000});
  await navigate('reports','report-generation');
  const readiness=page.locator('#reportEventReadiness');
  assert.equal(await readiness.isVisible(),true);
  assert.match(await readiness.innerText(),/^Event Review · Run Compare selected event/);
  await navigate('graphs','events');
  const result=page.locator('#verificationEventResult'),run=page.locator('#verificationEventRun'),graph=page.locator('#verificationEventGraph');
  const compareEvent=async label=>{
    await page.selectOption('#verificationEventModel',await option('#verificationEventModel',label));
    await confirmReviewedClock(page,{rainfall:true,target:'#eventComparisonReadiness'});
    await run.click();
    await result.getByText('Observed volume',{exact:true}).waitFor({timeout:120000});
  };
  await compareEvent('SYNTHETIC-EVENT-REVIEW-tied');
  assert.match(await result.innerText(),/Ambiguous \(tied peak\)[\s\S]*Peak lag/);
  await compareEvent('SYNTHETIC-EVENT-REVIEW-clean');
  const text=await result.innerText();
  assert.match(text,/1 min[\s\S]*Peak lag/);
  assert.match(text,/2 m³\/s[\s\S]*Observed peak/);
  assert.match(text,/2\.2 m³\/s[\s\S]*Modelled peak/);
  assert.match(text,/240 m³[\s\S]*Observed volume/);
  assert.match(text,/252 m³[\s\S]*Modelled volume/);
  assert.match(text,/3 min · complete/);
  assert.equal(await graph.isEnabled(),true);

  await navigate('reports','report-generation');
  await page.locator('#reportTemplate').selectOption('verification');
  await page.locator('#reportIncludeTimeSeries').uncheck();
  const scenarios=page.locator('#reportScenarioSelect');
  await page.setViewportSize({width:390,height:700});
  await scenarios.focus();
  const scenarioBox=await scenarios.evaluate(el=>{
    const overflow=el.scrollWidth-el.clientWidth;
    el.scrollLeft=el.scrollWidth;
    const reached=el.scrollLeft;
    el.scrollLeft=0;
    return {overflow,reached,mode:getComputedStyle(el).overflowX};
  });
  if(scenarioBox.overflow>1){
    assert.match(scenarioBox.mode,/auto|scroll/);
    assert(scenarioBox.reached>=scenarioBox.overflow-1,'The end of a long scenario name must be reachable');
  }
  await page.setViewportSize({width:1280,height:950});
  const clean=await option('#reportScenarioSelect','SYNTHETIC-EVENT-REVIEW-clean');
  await scenarios.selectOption(clean);
  assert.match(await readiness.innerText(),/^Event Review included · 2026-01-01T00:01:00 to 2026-01-01T00:04:00 \(model clock\) · SYNTHETIC-EVENT-REVIEW-clean/);
  assert.match(await readiness.innerText(),/The Comparison status refers to the full analysis window/);
  assert.doesNotMatch(await readiness.innerText(),/Pending selections/);
  const eventOnly=await downloadReport();
  assert.match(eventOnly.event,/2026-01-01T00:01:00 to 2026-01-01T00:04:00/);
  assert.match(eventOnly.event,/Rainfall depth<\/th><td>3 mm/);
  assert.match(eventOnly.event,/synthetic-event-rain/);
  assert.match(eventOnly.event,/SYNTHETIC-EVENT-REVIEW-observed/);
  assert.match(eventOnly.event,/SYNTHETIC-EVENT-REVIEW-clean/);
  assert.match(eventOnly.event,/Common valid support<\/th><td>3 min · complete/);
  assert.match(eventOnly.event,/Excluded time<\/th><td>0 min/);
  assert.match(eventOnly.event,/Observed peak<\/th><td>2 m³\/s/);
  assert.match(eventOnly.event,/Modelled peak<\/th><td>2\.2 m³\/s/);
  assert.match(eventOnly.event,/Peak lag \(model − observed\)<\/th><td>1 min/);
  assert.match(eventOnly.event,/Observed volume<\/th><td>240 m³/);
  assert.match(eventOnly.event,/Modelled volume<\/th><td>252 m³/);
  assert.equal(eventOnly.audit.metrics.common_support_seconds,180);
  assert.equal(eventOnly.paired,false);

  // A draft assignment must not displace the applied scenario or its reviewed evidence.
  await navigate('data','time-series');
  const applied=await page.locator('#modelSelect').evaluate(el=>Array.from(el.selectedOptions,o=>o.value));
  await page.selectOption('#modelSelect',await option('#modelSelect','SYNTHETIC-EVENT-REVIEW-tied'));
  await navigate('reports','report-generation');
  assert.deepEqual(await scenarios.evaluate(el=>Array.from(el.selectedOptions,o=>o.value)),[clean]);
  assert.match(await readiness.innerText(),/This report uses applied series. Pending selections in Data \/ time series are excluded/);
  assert.deepEqual(await downloadReport(),eventOnly);
  await navigate('data','time-series');
  await page.selectOption('#modelSelect',applied);
  await navigate('reports','report-generation');

  // The retained tied model is now first. Reordering alone still counts as a draft.
  assert.match(await readiness.innerText(),/Pending selections/);
  assert.deepEqual(await downloadReport(),eventOnly);
  await navigate('data','time-series');
  await page.selectOption('#modelSelect',[]);
  await page.selectOption('#modelSelect',applied);
  await navigate('reports','report-generation');
  assert.doesNotMatch(await readiness.innerText(),/Pending selections/);
  await scenarios.selectOption(await option('#reportScenarioSelect','SYNTHETIC-EVENT-REVIEW-tied'));
  assert.match(await readiness.innerText(),/^Event Review · Select SYNTHETIC-EVENT-REVIEW-clean.* in Comparison scenarios/);
  assert.deepEqual(await downloadReport(),{event:undefined,paired:false,audit:undefined});
  await scenarios.selectOption(clean);
  await page.locator('#reportIncludeComparison').uncheck();
  assert.match(await readiness.innerText(),/^Event Review · Enable Comparison diagnostics/);
  assert.deepEqual(await downloadReport(),{event:undefined,paired:false,audit:undefined});
  await page.locator('#reportIncludeComparison').check();
  await page.evaluate(()=>{
    // Workspace restore can render an exclusion before it clears the prior review.
    addExclusionRow({scope:'observed',reason:'Synthetic reversed exclusion',
      start:'2026-01-01T00:03:00',end:'2026-01-01T00:02:00'});
  });
  assert.match(await readiness.innerText(),/^Event Review · Correct invalid event inputs/);
  await page.locator('#downloadReportBtn').click();
  await page.locator('#pwReportStatusMirror').getByText(/Exclusion end must be after start/).waitFor();
  await page.evaluate(()=>{state.exclusions=[];renderExclusions();});
  assert.match(await readiness.innerText(),/^Event Review included/);
  await page.locator('#gapInput').evaluate(input=>{
    input.value='120';
    input.dispatchEvent(new Event('input',{bubbles:true}));
    input.dispatchEvent(new Event('change',{bubbles:true}));
  });
  assert.match(await readiness.innerText(),/^Event Review · Run Compare selected event/);
  assert.deepEqual(await downloadReport(),{event:undefined,paired:false,audit:undefined});

  await navigate('graphs','events');
  await compareEvent('SYNTHETIC-EVENT-REVIEW-clean');
  await navigate('graphs','comparison');
  await page.locator('#runCompareBtn').click();
  await page.waitForFunction(()=>state.comparisonSnapshot?.results.some(row=>row.result?.coverage?.common_support_seconds===300),
    null,{timeout:120000});
  await navigate('reports','report-generation');
  assert.match(await readiness.innerText(),/^Event Review included/);
  const combined=await downloadReport((html,comparison)=>{
    assert.deepEqual(comparison.results.map(row=>row.model.file_name),['SYNTHETIC-EVENT-REVIEW-clean.csv'],
      'Comparison audit must use the same selected scenario as the visible comparison');
  });
  assert.equal(combined.event,eventOnly.event);
  assert.equal(combined.audit.metrics.peak_lag_minutes,1);
  assert.equal(combined.paired,true);

  // Selecting a non-first scenario must not export the first scenario's
  // results or reviewed event. The applied source inventory stays complete.
  const tied=await option('#reportScenarioSelect','SYNTHETIC-EVENT-REVIEW-tied');
  await scenarios.selectOption(tied);
  const tiedOnly=await downloadReport((html,comparison)=>{
    assert.deepEqual(comparison.results.map(row=>row.model.file_name),['SYNTHETIC-EVENT-REVIEW-tied.csv']);
    assert.equal(comparison.results[0].result.coverage.common_support_seconds,300);
    assert.match(html,/<strong>SYNTHETIC-EVENT-REVIEW-tied\.csv · /);
    assert.doesNotMatch(html,/<strong>SYNTHETIC-EVENT-REVIEW-clean\.csv · /);
  });
  assert.deepEqual(tiedOnly,{event:undefined,paired:true,audit:undefined});
  await scenarios.selectOption([]);
  const preflight=page.locator('#reportReadinessGrid [data-result="comparison"] .report-readiness-state');
  assert.equal(await preflight.textContent(),'No scenario');
  const empty=await downloadReport((html,comparison)=>{
    assert.deepEqual(comparison.results,[]);
    assert.match(html,/Comparison · No scenario/);
    assert.doesNotMatch(html,/alt="(?:Residual plot|Cumulative flow volume plot|Flow duration plot)"/);
    assert.match(html,/No selected comparison scenario/);
  });
  assert.deepEqual(empty,{event:undefined,paired:false,audit:undefined});
  await scenarios.selectOption(clean);
  assert.equal(await page.evaluate(()=>state.comparisonSnapshot.results.length),4);
  const allScenarios=await scenarios.locator('option').evaluateAll(nodes=>nodes.map(n=>n.value));
  await scenarios.selectOption(allScenarios);
  const preflightLabel=await preflight.textContent();
  assert.notEqual(preflightLabel,'No scenario');
  await page.waitForFunction(()=>state.comparisons.some(row=>comparisonChartOwners.has(row)),null,{timeout:30000});
  await downloadReport((html,comparison)=>{
    assert.equal(comparison.results.length,4);
    assert(html.includes('<dt>Comparison · '+preflightLabel+'</dt>'));
    assert.match(html,/alt="Residual plot"><figcaption>SYNTHETIC-EVENT-REVIEW-clean\.csv · .*?Model minus observed residual/);
    assert.match(html,/SYNTHETIC-EVENT-REVIEW-duplicate\.csv · [^<]+<\/strong> · Unavailable/);
  });
  await scenarios.selectOption(clean);
  // The Data workspace can auto-compute full-period statistics while an
  // engineer uses the picker. Exercise it with that evidence already present.
  await navigate('data','time-series');
  const picker=page.locator('#modelPickerTrigger');
  await picker.click();
  for(const suffix of ['clean','duplicate','nonoverlap']){
    const choice=page.locator('#modelPickerPopover .pw-scenario-option')
      .filter({hasText:'SYNTHETIC-EVENT-REVIEW-'+suffix}).locator('input');
    assert(await choice.isChecked());
    await choice.uncheck();
    assert(!await choice.isChecked());
  }
  await picker.click();
  assert.deepEqual(await page.locator('#modelSelect').evaluate(el=>Array.from(el.selectedOptions,o=>o.value)),
    [await option('#modelSelect','SYNTHETIC-EVENT-REVIEW-tied')]);
  await navigate('reports','report-generation');
  assert.match(await readiness.innerText(),/Pending selections/);
  assert.deepEqual(await downloadReport(),combined);
  await navigate('data','time-series');
  await page.selectOption('#modelSelect',[]);
  await page.selectOption('#modelSelect',applied);
  await navigate('reports','report-generation');
  assert.doesNotMatch(await readiness.innerText(),/Pending selections/);
  assert.deepEqual(await downloadReport(),combined);

  // Dex shared-window regression. The four paired samples from minute 1
  // to minute 4 span 180 seconds, not the original 300-second window.
  async function setWindow(start,end){
    await navigate('graphs','comparison');
    if(!start&&!end)await page.locator('#clearPeriodBtn').click();
    else for(const [id,value] of [['analysisStart',start],['analysisEnd',end]]){
      const input=page.locator('#'+id);
      await input.fill(value?'2026-01-01T00:0'+value:'');
      await input.dispatchEvent('change');
    }
    await navigate('reports','report-generation');
  }
  async function rerun(seconds){
    await navigate('graphs','comparison');
    await page.locator('#runCompareBtn').click();
    await page.waitForFunction(n=>state.comparisonSnapshot?.results.some(row=>row.result?.coverage?.common_support_seconds===n),
      seconds,{timeout:120000});
    await navigate('reports','report-generation');
  }
  async function assertStaleBlocked(){
    const downloads=[];
    const record=download=>downloads.push(download);
    page.on('download',record);
    await page.locator('#downloadReportBtn').click();
    await page.locator('#pwReportStatusMirror').getByText(/Comparison results are stale/).waitFor();
    page.off('download',record);
    assert.equal(downloads.length,0);
  }
  await setWindow(1,4);
  await assertStaleBlocked();
  await rerun(180);
  await downloadReport((html,comparison)=>{
    assert(!html.includes('300 / 300 s common / requested'));
    assert(html.includes('180 / 180 s common / requested'));
    assert(html.includes('4 supported pairs · 2026-01-01T00:01:00 to 2026-01-01T00:04:00'));
    // Clean applied model minus observed residuals are -1, +1.2, -0.5, 0.
    assert(Math.abs(comparison.results[0].result.metrics.rmse-Math.sqrt(2.69/4))<1e-10);
  });
  await setWindow('','');
  await assertStaleBlocked();
  await rerun(300);
  assert((await downloadReport()).paired);
  // Editing the shared bounds invalidates rainfall qualification too.
  await navigate('data','time-series');
  await openTimeSeriesRainfallSettings(page);
  await page.locator('#runRainEventsBtn').click();
  await page.waitForFunction(()=>rainEventsFresh()&&state.rainEvents.length>0&&!document.body.classList.contains('operation-busy'),null,{timeout:120000});

  await navigate('graphs','events');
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
  console.log('Event Review report verified canonical event metrics, whole-window separation, scenario scope and freshness.');
} finally {await browser.close();}
