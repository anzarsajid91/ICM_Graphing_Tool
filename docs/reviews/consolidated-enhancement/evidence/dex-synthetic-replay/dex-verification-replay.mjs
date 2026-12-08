import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {chromium,firefox} from 'playwright';
import {browserLaunchOptions,browserContextOptions} from './browser-environment.mjs';
import {installPrivacyGuard} from './privacy-network.mjs';
import {confirmReviewedClock} from './readiness-controls.mjs';

const engine=process.env.ICM_BROWSER||'chromium';
const base=process.env.ICM_BASE_URL||'http://127.0.0.1:8000/';
const evidenceDir=process.env.ICM_EVIDENCE_DIR;
const browser=await (engine==='firefox'?firefox:chromium).launch(browserLaunchOptions());
const timestamp=minute=>'2026-01-01T00:'+String(minute).padStart(2,'0')+':00';
const file=(scenario,column,values)=>({
  name:'SYNTHETIC-DEX-'+scenario+'.csv',mimeType:'text/csv',
  buffer:Buffer.from('Timestamp,'+column+'\n'+values.map((value,minute)=>timestamp(minute)+','+value).join('\n')+'\n'),
});
const observed=[1,2,3,4,5,6],modelled=[4,3,4,5,6,9];
const errors=[],reportRequests=[],checks={browser:engine,version:browser.version()};
try{
  await fs.mkdir(evidenceDir,{recursive:true});
  const context=await browser.newContext({...browserContextOptions(),viewport:{width:1280,height:950},acceptDownloads:true});
  const guard=installPrivacyGuard(context,base,{canaries:['SYNTHETIC-DEX']});
  const page=await context.newPage();
  page.setDefaultTimeout(30000);
  page.on('pageerror',error=>errors.push(error.message));
  let downloads=0;
  page.on('download',()=>downloads++);
  const reportContext=await browser.newContext({offline:true});
  reportContext.on('request',request=>{
    if(/^https?:/.test(request.url()))reportRequests.push(request.url());
  });
  const reportPage=await reportContext.newPage();
  const workspace=name=>page.locator('.pw-primary-nav [data-workspace="'+name+'"]').click();
  const comparison=async()=>{
    await workspace('graphs');
    await page.locator('#pwSecondaryNav button[data-page="comparison"]').click();
  };
  const selectedOption=async(id,scenario)=>page.locator(id+' option')
    .filter({hasText:'SYNTHETIC-DEX-'+scenario}).getAttribute('value');
  const map=async(observedScenario,modelledScenario)=>{
    await workspace('data');
    await page.selectOption('#observedSelect',await selectedOption('#observedSelect',observedScenario));
    await page.selectOption('#modelSelect',[await selectedOption('#modelSelect',modelledScenario)]);
    await page.locator('#applyMappingBtn').click();
    await page.waitForFunction(()=>!document.body.classList.contains('operation-busy'));
  };
  const comparisonCard=page.locator('#reportReadinessGrid [data-result="comparison"]');
  const reports=async()=>{
    await workspace('reports');
    const select=page.getByLabel('Report template',{exact:true});
    if(await select.inputValue()!=='verification')await select.selectOption('verification');
  };
  const exportReport=async(label)=>{
    await reports();
    const [download]=await Promise.all([
      page.waitForEvent('download',{timeout:90000}),
      page.locator('#downloadReportBtn').click(),
    ]);
    const destination=path.join(evidenceDir,engine+'-'+label+'.html');
    await download.saveAs(destination);
    await reportPage.goto(pathToFileURL(destination).href,{waitUntil:'load'});
    assert.match(await reportPage.title(),/Engineering Assessment/);
    const audit=JSON.parse(await reportPage.locator('details').filter({hasText:'Calculation snapshot and workspace state'}).locator('pre').textContent());
    return audit;
  };
  const staleReport=async(label)=>{
    await reports();
    assert.equal(await comparisonCard.locator('strong').innerText(),'Stale');
    const before=downloads;
    await page.locator('#downloadReportBtn').click();
    const error=page.locator('#pwReportStatusMirror').getByText(/Comparison results are stale/);
    await error.waitFor();
    await page.waitForFunction(()=>!document.body.classList.contains('operation-busy'));
    assert.equal(downloads,before);
    checks[label]=await error.innerText();
  };
  const calculate=async()=>{
    await comparison();
    await page.locator('#runCompareBtn').click();
    await page.waitForFunction(()=>!document.body.classList.contains('operation-busy'));
  };
  const checkReport=async(label,start,end)=>{
    const snapshot=(await exportReport(label)).comparison;
    const result=snapshot.results[0].result;
    const count=end-start+1;
    const seconds=(end-start)*60;
    const diffs=observed.slice(start,end+1).map((value,index)=>modelled[start+index]-value);
    const bias=diffs.reduce((sum,error)=>sum+error,0)/count;
    const rmse=Math.sqrt(diffs.reduce((sum,error)=>sum+error**2,0)/count);
    assert.equal(result.coverage.common_support_seconds,seconds);
    assert.equal(result.coverage.requested_seconds,seconds);
    assert.equal(result.coverage.requested_start,timestamp(start));
    assert.equal(result.coverage.requested_end,timestamp(end));
    assert.equal(result.metrics.pairs,count);
    assert(Math.abs(result.metrics.mean_bias-bias)<1e-12,'Expected sample bias '+bias+'; received '+result.metrics.mean_bias);
    assert(Math.abs(result.metrics.rmse-rmse)<1e-12,'Expected sample RMSE '+rmse+'; received '+result.metrics.rmse);
    await reportPage.getByText(new RegExp(seconds+' / '+seconds+' s common / requested')).waitFor();
    const {data}=JSON.parse(await reportPage.locator('#assessment-scatter-report-data').textContent());
    const points=data.find(trace=>trace.mode==='markers');
    assert.deepEqual(points.x,observed.slice(start,end+1));
    assert.deepEqual(points.y,modelled.slice(start,end+1));
    checks[label]={start:timestamp(start),end:timestamp(end),seconds,pairs:count,bias,rmse};
  };

  await guard.navigate(page,base);
  await workspace('data');
  await page.setInputFiles('#fileInput',[
    file('observed','Flow (L/s)',observed.map(value=>value*1000)),
    file('model','Flow (m3/s)',modelled),
    file('depth','Depth (m)',observed),
    file('level','Level (m)',modelled),
  ]);
  await page.waitForFunction(()=>window.__ICM_WORKBENCH__.stateSummary().readyFiles===4,null,{timeout:120000});
  await map('observed','model');
  await confirmReviewedClock(page);
  await calculate();
  await checkReport('full',0,5);
  console.log(engine+' opened the full-window export');
  await comparison();
  await page.locator('#analysisStart').fill(timestamp(1).slice(0,16));
  await page.locator('#analysisEnd').fill(timestamp(4).slice(0,16));
  await staleReport('narrowing');
  await calculate();
  await checkReport('narrowed',1,4);
  console.log(engine+' blocked the old report and opened the narrowed export');
  await comparison();
  await page.locator('#clearPeriodBtn').click();
  assert.equal(await page.locator('#analysisStart').inputValue(),'');
  assert.equal(await page.locator('#analysisEnd').inputValue(),'');
  await staleReport('clearing');
  await calculate();
  await checkReport('restored',0,5);
  console.log(engine+' cleared the period and restored the full-window export');

  await map('observed','depth');
  await calculate();
  const metricGrid=page.locator('#metricGrid');
  const flowDepth=await metricGrid.innerText();
  checks.flowDepth=flowDepth;
  assert.match(flowDepth,/Comparison could not be calculated/);
  assert.doesNotMatch(flowDepth,/RMSE/);
  const mismatched=await exportReport('incompatible');
  assert.equal(mismatched.comparison.results[0].result,undefined);
  assert.equal(await reportPage.locator('#assessment-scatter-report').count(),0);
  await reportPage.getByText('No selected comparison scenario has a current authoritative result.',{exact:true}).waitFor();
  await map('depth','level');
  await calculate();
  const depthLevel=await metricGrid.innerText();
  checks.depthLevel=depthLevel;
  assert.match(depthLevel,/Depth and absolute level have different physical references/);
  assert.doesNotMatch(depthLevel,/RMSE/);
  assert.deepEqual(errors,[]);
  assert.deepEqual(reportRequests,[]);
  guard.assertClean();
  if(process.env.DEX_BASELINE!=='1'){
    assert.match(flowDepth,/Observed flow \(L\/s\).*modelled depth \(m\)/);
    assert.doesNotMatch(flowDepth,/physical references/);
    assert.match(depthLevel,/Observed depth \(m\).*modelled absolute level \(m\)/);
  }
  await fs.writeFile(path.join(evidenceDir,engine+'-checks.json'),JSON.stringify(checks,null,2)+'\n');
}finally{await browser.close();}
