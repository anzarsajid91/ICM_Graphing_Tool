import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {chromium,firefox} from 'playwright';
import {browserLaunchOptions,browserContextOptions} from './browser-environment.mjs';
import {installPrivacyGuard} from './privacy-network.mjs';

const engine=process.env.ICM_BROWSER||'chromium';
const coldWaitMs=Number(process.env.ICM_COLD_WAIT_MS||120000);
const base=process.env.ICM_BASE_URL||'http://127.0.0.1:8000/';
const baseline=process.env.ICM_SPILL_BASELINE==='1';
const evidence=process.env.ICM_EVIDENCE_DIR;
if(evidence)await mkdir(evidence,{recursive:true});
const browser=await (engine==='firefox'?firefox:chromium).launch(browserLaunchOptions());
const context=await browser.newContext({...browserContextOptions(),viewport:{width:1280,height:900},acceptDownloads:true,reducedMotion:'reduce'});
const guard=installPrivacyGuard(context,base,{canaries:['SYNTH-SPILL-YEAR-EDGE']});
const page=await context.newPage();
const errors=[];
page.on('pageerror',error=>errors.push(error.message));
const timestamps=['2023-12-31T23:30:00','2023-12-31T23:45:00','2024-01-01T00:00:00',
  '2024-01-01T00:15:00','2024-01-01T00:30:00'];

function input(name,values,unit,clock){
  const header='Timestamp,Depth ('+unit+')'+(clock?',Hydra Bench fixed model clock':'');
  const rows=timestamps.map((time,index)=>time+','+values[index]+(clock?','+clock:''));
  return {name:'SYNTH-SPILL-YEAR-EDGE-'+name+'.csv',mimeType:'text/csv',buffer:Buffer.from([header,...rows].join('\n'))};
}

const observed=input('observed',[0,1000,1000,0,0],'mm','synth-fixed-clock');
const nominal=input('model-baseline',[0,1,1,0,0],'m','synth-fixed-clock');
const unknown=input('model-review',[0,1,0,0,0],'m');
const incompatible=input('model-incompatible',[0,1,1,0,0],'m','synth-other-clock');
const sourceFiles=[observed,nominal,unknown,incompatible];
const selectSource=(id,text)=>page.locator(id+' option').filter({hasText:text}).first().getAttribute('value');
const route=(workspace,subpage)=>page.evaluate(([workspace,subpage])=>__ICM_PRECISION_WORKBENCH__.navigate(workspace,subpage,true),[workspace,subpage]);

async function waitReady(count){
  await page.waitForFunction(count=>__ICM_WORKBENCH__.stateSummary().readyFiles===count,count,{timeout:coldWaitMs});
}
async function readiness(id){
  const box=page.locator(id);
  if(!await box.locator('details').evaluate(el=>el.open))await box.locator('summary').click();
  return box;
}
async function calculate(){
  const before=await page.evaluate(()=>{
    if(window.__testSpillCompletions===undefined){
      window.__testSpillCompletions=0;
      window.addEventListener('icm:spill-assessment-complete',()=>window.__testSpillCompletions++);
    }
    return window.__testSpillCompletions;
  });
  await page.locator('#runSpillsBtn').click();
  const status=page.locator('#spillRunStatus');
  try{
    await page.waitForFunction(before=>{
      const text=document.getElementById('spillRunStatus').textContent,button=document.getElementById('runSpillsBtn');
      return !button.disabled&&(/Calculation failed|Operation failed/.test(text)||window.__testSpillCompletions>before);
    },before,{timeout:coldWaitMs});
  }catch(error){
    console.error('Spill operation status:',await status.textContent(), 'Page errors:',errors);
    throw error;
  }
  assert.match(await status.textContent(),/Completed in/);
  assert.equal(await page.evaluate(()=>state.spillSnapshot?.signature===spillInputSignature()),true,'Each explicit calculation must produce current input signature');
}
function closeTo(actual,expected,message){assert.ok(Math.abs(actual-expected)<1e-9,message+' · '+actual);}

try{
  await guard.navigate(page,base);
  await route('data','time-series');
  await page.setInputFiles('#fileInput',sourceFiles);
  await waitReady(4);
  const obsKey=await selectSource('#observedSelect','-observed');
  const modelKeys=await Promise.all(['-model-baseline','-model-review','-model-incompatible'].map(name=>selectSource('#modelSelect',name)));
  await page.selectOption('#observedSelect',obsKey);
  await page.selectOption('#modelSelect',modelKeys);
  if(baseline)await page.locator('#timeBasisConfirmed').check();
  await page.locator('#applyMappingBtn').click();
  await page.waitForFunction(()=>__ICM_WORKBENCH__.stateSummary().modelCount===3);
  if(!baseline){
    const calibration=page.locator('#v2CalibrationMetricsBody');
    const verifiedRow=calibration.getByRole('row').filter({hasText:'-model-baseline'});
    await verifiedRow.getByRole('cell').nth(3).waitFor({timeout:120000});
    const verifiedMetrics=await verifiedRow.getByRole('cell').allTextContents();
    assert.equal(Number(verifiedMetrics[0]),1,'Identical supported series have R² = 1');
    assert.match(verifiedMetrics[2],/^≈?0 m$/,'An identical pair must not show a negative zero intercept');
    assert.equal(Number.parseFloat(verifiedMetrics[3]),0,'Identical mm/m series have RMSE = 0');
    assert.equal(Number(verifiedMetrics[6]),1,'Identical series have NSE = 1');
    const reviewRow=calibration.getByRole('row').filter({hasText:'-model-review'});
    await reviewRow.getByText(/Matching timestamps alone/).waitFor();
    assert.equal(await reviewRow.getByRole('cell').count(),1,'Unverified pairs show a reason in place of numerical statistics');
    // Reflow at the CSS viewport of a 1024px window at 200% zoom.
    await page.setViewportSize({width:512,height:330});
    await page.evaluate(()=>document.fonts.ready);
    await page.waitForFunction(()=>document.documentElement.scrollWidth===innerWidth,null,{timeout:5000});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),512);
    assert.equal(await page.locator('.topbar').evaluate(el=>getComputedStyle(el).position),'static');
    assert(await page.locator('#observedSelect').evaluate(el=>el.clientWidth>300));
    assert.equal(await page.locator('#observedSelectChannel').innerText(),'Column: Depth (mm) · Calculation unit: m');
    const scroller=calibration.getByRole('region',{name:'Model scenario diagnostics table'});
    const reviewAction=reviewRow.getByRole('button',{name:'Review comparison basis'});
    for(const end of [false,true]){
      await scroller.evaluate((el,end)=>el.scrollLeft=end?el.scrollWidth:0,end);
      const visible=await reviewAction.evaluate(button=>{
        const box=button.closest('[role=region]').getBoundingClientRect();
        const heading=button.closest('tr').querySelector('th').getBoundingClientRect();
        const action=button.getBoundingClientRect();
        return heading.left>=box.left-1&&action.left>=heading.right-1&&action.right<=box.right+1;
      });
      assert(visible,'Scenario identity and clock review must remain visible together');
    }
    await reviewAction.focus();
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('#comparisonBasisNotice summary').evaluate(el=>el===document.activeElement),true);
    await scroller.evaluate(el=>el.scrollLeft=0);
    await page.setViewportSize({width:1280,height:900});
    const setupToggle=page.locator('#pwDataSetupSurface .tool-collapse-toggle').first();
    await setupToggle.click();
    assert.equal(await page.locator('#comparisonBasisNotice').isVisible(),false);
    await reviewRow.getByRole('button',{name:'Review comparison basis'}).click();
    assert.equal(await page.locator('#comparisonBasisNotice summary').evaluate(el=>el===document.activeElement),true);
    const view=await readiness('#comparisonBasisNotice');
    const scenario=view.getByLabel('Comparison scenario');
    assert.equal(await scenario.inputValue(),modelKeys[1],'Calibration opens the shared readiness panel for the affected comparison');
    await scenario.selectOption(modelKeys[0]);
    assert.equal(await view.locator('[data-readiness-confirm]').count(),0,'Explicit fixed project clocks need no attestation');
    assert.match(await view.innerText(),/Time basis · Verified/);
    await scenario.selectOption(modelKeys[2]);
    assert.match(await view.innerText(),/different project clocks/);
    assert.equal(await view.locator('[data-readiness-confirm]').count(),0,'Conflicting clocks cannot be confirmed away');
    await scenario.selectOption(modelKeys[1]);
    await view.locator('[data-readiness-confirm="clock"]').click();
    assert.match(await view.innerText(),/Time basis · Engineer confirmed/);
    await reviewRow.getByRole('cell').nth(3).waitFor({timeout:120000});
    assert.ok(Number.parseFloat(await reviewRow.getByRole('cell').nth(3).textContent())>0,'Statistics refresh after confirmation for the exact pair');
    await page.setInputFiles('#fileInput',input('unrelated',[0,0,0,0,0],'m','synth-unrelated'));
    await waitReady(5);
    assert.match(await view.innerText(),/Time basis · Engineer confirmed/,'An unrelated source preserves the exact-pair record');
    const saved=await page.evaluate(()=>workspaceObject(false));
    assert.equal(saved.comparison_readiness_confirmations.length,1);
    assert.equal(Object.hasOwn(saved,'time_basis_confirmed'),false);
    assert.equal(await page.evaluate(()=>{
      const original=comparisonInputSignature();
      const storage=document.getElementById('storageThreshold');
      const previous=storage.value;
      storage.value='11';
      const fresh=comparisonInputSignature()===original;
      storage.value=previous;
      return fresh;
    }),true,'Unrelated storage settings preserve the authoritative paired assessment scope');
  }
  await route('spills','assessment');
  await page.locator('#spillModelSelect').selectOption(modelKeys[0]);
  await page.locator('#obsThreshold').fill('0.5');
  await page.locator('#modelThreshold').fill('0.5');
  if(!baseline){
    const basis=await readiness('#spillComparisonReadiness');
    await basis.locator('[data-physical-confirm="site"]').click();
    assert.match(await basis.innerText(),/Physical site · Engineer confirmed/);
    assert.match(await basis.innerText(),/Physical trigger equivalence · Engineer confirmed/);
  }
  await calculate();
  const results=await page.evaluate(()=>({observed:state.spills.observed,model:state.spills.model}));
  for(const result of [results.observed,results.model]){
    const annual=new Map(result.yearly_summary.map(row=>[row.year,row]));
    // Threshold crossings at 23:37:30 and 00:07:30 give 22.5 min in
    // 2023 and 7.5 min in 2024. The first 12/24 count starts in 2023.
    closeTo(annual.get(2023).duration_hours,.375,'2023 clipped physical duration');
    closeTo(annual.get(2024).duration_hours,.125,'2024 clipped physical duration');
    assert.equal(annual.get(2023).spill_count,1);
    assert.equal(annual.get(2024).spill_count,0);
  }
  if(baseline){
    if(evidence)await page.screenshot({path:evidence+'/'+engine+'-before-1280.png',fullPage:true});
  }else{
    const matrices=page.locator('#spillComparison .spill-matrix-table');
    assert.equal(await matrices.count(),2);
    for(const table of await matrices.all()){
      assert.equal(await table.locator('thead th').count(),14);
      assert.equal(await table.locator('tbody tr').count(),2,'One row per assessed year contains paired values');
      assert.match(await table.locator('tbody').innerText(),/2023/);
      assert.match(await table.locator('tbody').innerText(),/2024/);
    }
    const signature=await page.evaluate(()=>state.spillSnapshot.signature);
    for(const mode of ['deviation','coverage','values']){
      await page.locator('#spillMatrixMode').selectOption(mode);
      assert.equal(await page.evaluate(()=>state.spillSnapshot.signature),signature,'View changes do not recalculate');
    }
    const cell=page.locator('[data-matrix-field="spill_count"][data-matrix-year="2023"][data-matrix-month="12"]');
    assert.equal(await page.locator('#spillMatrixEvidence').isVisible(),false,'Evidence is closed by default');
    await page.setViewportSize({width:768,height:850});
    const region=page.locator('.spill-matrix-scroll').first();
    const visibleMonth=async month=>{
      const focus=await region.evaluate(el=>{
        const active=document.activeElement,rect=active.getBoundingClientRect();
        const left=el.querySelector('tbody th').getBoundingClientRect().right;
        const right=el.getBoundingClientRect().left+el.clientLeft+el.clientWidth;
        return {month:active.dataset.matrixMonth,clear:rect.left>=left-1&&rect.right<=right+1};
      });
      assert.deepEqual(focus,{month:String(month),clear:true},'Focused period clears the sticky year and right edge');
    };
    await region.evaluate(el=>el.scrollIntoView({block:'center'}));
    await cell.focus();
    await page.keyboard.press('End');await visibleMonth(0);
    for(let month=12;month>=1;month--){
      await page.keyboard.press('ArrowLeft');await visibleMonth(month);
    }
    for(let month=2;month<=12;month++){
      await page.keyboard.press('ArrowRight');await visibleMonth(month);
    }
    assert(await region.evaluate(el=>[...el.querySelectorAll('button span')].every(span=>span.scrollWidth<=span.parentElement.clientWidth+1)));
    if(evidence)await page.screenshot({path:evidence+'/'+engine+'-keyboard-matrix.png'});
    await cell.press('Enter');
    if(evidence)await page.screenshot({path:evidence+'/'+engine+'-keyboard-evidence.png'});
    assert.match(await page.locator('#spillMatrixEvidence').innerText(),/2023/);
    const linked=page.locator('[data-matrix-field="duration_hours"][data-matrix-year="2023"][data-matrix-month="12"]');
    assert.equal(await linked.getAttribute('aria-pressed'),'true','The matching duration cell shares the selected period');
    await page.locator('#spillEvidencePlot').click();
    await page.locator('#spillMatrixEvidence canvas').first().waitFor({timeout:30000});
    await page.locator('#spillMatrixEvidenceClose').press('Escape');
    assert.equal(await page.locator('#spillMatrixEvidence').isVisible(),false);
    assert.equal(await cell.evaluate(el=>el===document.activeElement),true,'Closing evidence returns to the selected cell');
    await visibleMonth(12);
    const priorLeft=await region.evaluate(el=>el.scrollLeft);
    await region.hover();await page.mouse.wheel(-120,0);
    await page.waitForFunction(left=>document.querySelector('.spill-matrix-scroll').scrollLeft<left,priorLeft);
    await page.setViewportSize({width:1280,height:900});
    await cell.click();
    await page.locator('#obsThreshold').fill('0.6');
    assert.equal(await page.locator('#spillMatrixEvidence').isVisible(),false,'Editing a threshold withdraws the previous evidence');
    assert.match(await page.locator('.spill-matrix-stale').innerText(),/Results are stale/);
    await page.locator('#obsThreshold').fill('0.5');
    assert.equal(await page.locator('.spill-matrix-stale').count(),0,'Restoring the exact threshold restores freshness');

    const advanced=page.getByText('Exclusions and interpolation',{exact:true});
    await advanced.click();
    await page.locator('#addExclusionBtn').click();
    const exclusions=page.locator('#exclusionRows');
    await exclusions.locator('[data-field=start]').fill('2023-12-31T23:31');
    await exclusions.locator('[data-field=end]').fill('2023-12-31T23:33');
    await exclusions.locator('[data-field=reason]').fill('SYNTH-SPILL-YEAR-EDGE maintenance window');
    await calculate();
    await cell.click();
    if(!await advanced.evaluate(el=>el.parentElement.open))await advanced.click();
    await exclusions.getByRole('button',{name:'Remove',exact:true}).click();
    assert.equal(await page.locator('#spillMatrixEvidence').isVisible(),false,'Removing an applied exclusion withdraws evidence');
    assert.match(await page.locator('.spill-matrix-stale').innerText(),/Results are stale/);
    await page.getByRole('button',{name:'Undo removal',exact:true}).click();
    assert.equal(await page.locator('.spill-matrix-stale').count(),0,'Restoring the applied exclusion restores freshness');
    if(!await advanced.evaluate(el=>el.parentElement.open))await advanced.click();
    await exclusions.getByRole('button',{name:'Remove',exact:true}).click();
    await calculate();
    if(await advanced.evaluate(el=>el.parentElement.open))await advanced.click();

    const csvDownload=page.waitForEvent('download');
    await page.locator('#spillMatrixExport').click();
    const csv=await readFile(await (await csvDownload).path(),'utf8');
    assert.match(csv,/spill_count/);
    assert.match(csv,/duration_hours/);
    const pngDownload=page.waitForEvent('download');
    await page.locator('#spillMatrixPng').click();
    const png=await readFile(await (await pngDownload).path());
    assert.equal(png.subarray(1,4).toString(),'PNG');
    if(evidence)await writeFile(evidence+'/'+engine+'-matrix.png',png);
    await page.locator('#spillMatrixDensity').selectOption('comfortable');
    assert.equal(await page.locator('#spillComparison').evaluate(root=>root.classList.contains('spill-matrix-comfortable')),true);
    await page.locator('#spillMatrixExpand').click();
    assert.equal(await page.locator('#spillMatrixExpand').getAttribute('aria-pressed'),'true');
    await page.locator('#spillMatrixExpand').click();
    assert.equal(await page.locator('#spillMatrixExpand').getAttribute('aria-pressed'),'false');
    await page.locator('#spillMatrixDiscrepancies').check();
    assert.equal(await matrices.count(),0,'Identical results disappear from the discrepancy-only view');
    await page.locator('#spillMatrixDiscrepancies').uncheck();
    assert.equal(await matrices.count(),2);
    await page.getByText('Comparison criteria',{exact:true}).click();
    await page.locator('#spillMatrixGreen').fill('4');
    await page.locator('#spillMatrixGreen').press('Tab');
    assert.equal(await page.locator('#spillMatrixGreen').inputValue(),'4');
    await page.locator('#spillMatrixAmber').fill('3');
    await page.locator('#spillMatrixAmber').press('Tab');
    assert.match(await page.locator('#spillMatrixStatus').innerText(),/green no greater than amber/);
    await page.locator('#spillMatrixAmber').fill('10');
    await page.locator('#spillMatrixAmber').press('Tab');

    // Prepare the normal print document without invoking the native print dialog.
    await page.evaluate(()=>{window.print=()=>{};});
    await page.locator('#spillMatrixPrint').click();
    const printDocument=page.locator('#spillMatrixPrintDocument');await printDocument.waitFor({state:'attached'});
    assert.equal(await printDocument.locator('.spill-matrix-table').count(),2);
    assert.equal(await printDocument.locator('.spill-matrix-toolbar').count(),0);
    if(engine==='chromium'){
      const pdf=await page.pdf({format:'A4',landscape:true,printBackground:true});
      assert.equal(pdf.subarray(0,5).toString(),'%PDF-');
      if(evidence)await writeFile(evidence+'/'+engine+'-matrix.pdf',pdf);
      // The pinned Chromium writer emits one page dictionary per physical sheet.
      assert.equal(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)?.length,1,
        'The two-year A4 landscape fixture must fit one sheet without a trailing blank page');
    }
    await page.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
    assert.equal(await printDocument.count(),0);
    await page.locator('#spillMatrixDensity').selectOption('compact');
    assert.equal(await page.evaluate(()=>state.spillSnapshot.signature),signature,'Presentation changes preserve canonical calculation');
    const widths=evidence?[1024,1280,1440,1920,390]:[1024,1440];
    for(const width of widths){
      await page.setViewportSize({width,height:900});
      const view=await page.locator('#spillComparison').boundingBox();
      assert.ok(view.width<=width,'Matrix scroll remains contained at '+width);
      if(evidence)await page.screenshot({path:evidence+'/'+engine+'-after-'+width+'.png',fullPage:true});
    }
  }
  if(!baseline){
    await route('spills','assessment');
    const configuration=page.locator('details.spill-assessment-configuration');
    if(!await configuration.evaluate(el=>el.open))await configuration.locator(':scope>summary').click();
    await page.selectOption('#spillModelSelect',modelKeys[2]);
    await page.locator('#modelThreshold').fill('0.5');
    await calculate();
    const unavailable=page.locator('[data-matrix-field="spill_count"][data-matrix-year="2023"][data-matrix-month="12"]');
    assert.match(await unavailable.getAttribute('aria-label'),/different project clocks/);
    assert.match(await unavailable.innerText(),/O 1[\s\S]*M 1/,'Independent canonical results remain visible');
    assert.doesNotMatch(await unavailable.innerText(),/Green|Amber|Red/);

    await route('reports','report-generation');
    await page.locator('#reportIncludeSpillsStorage').check();
    await page.locator('#reportIncludeTimeSeries').uncheck();
    await page.locator('#reportIncludeComparison').uncheck();
    const reportDownload=page.waitForEvent('download');
    await page.locator('#downloadReportBtn').click();
    const report=await readFile(await (await reportDownload).path(),'utf8');
    const comparison=report.split('<h3>Observed vs modelled monthly spill comparison</h3>')[1]?.split('</table>')[0];
    assert.ok(comparison,'Exported report includes monthly comparison evidence');
    assert.match(comparison,/<td>2023<\/td><td>Dec<\/td><td>1<\/td><td>1<\/td><td>—<\/td><td>Withheld · The selected sources declare different project clocks/);
    assert.doesNotMatch(comparison,/<td>Matching|<td>Over-predicting|<td>Under-predicting/);

    const opened=await context.newPage();
    await opened.setContent(report,{waitUntil:'domcontentloaded'});
    const durations=opened.locator('table.spill-matrix[data-metric="duration_hours"]');
    assert.equal(await durations.count(),2);
    for(const matrix of await durations.all()){
      const calendar=await matrix.evaluate(table=>[...table.tBodies[0].rows].map(r=>[...r.cells].map(c=>c.textContent)));
      assert.deepEqual(calendar.map(row=>[row[0],row[1],row[12],row[13]]),
        [['2023','—','0.375','0.375'],['2024','0.125','—','0.125']]);
    }
    const durationAssessment=opened.locator('table').filter({hasText:'Observed duration (h)'});
    assert.match(await durationAssessment.innerText(),/Withheld · The selected sources declare different project clocks/);
    assert.doesNotMatch(await durationAssessment.innerText(),/Green|Amber|Red/);
    const audit=opened.locator('details.audit-snapshot');
    assert.equal(await audit.isVisible(),true);
    await opened.emulateMedia({media:'print'});
    assert.equal(await audit.isVisible(),false);
    await opened.emulateMedia({media:'screen'});
    await audit.locator('summary').focus();
    await opened.keyboard.press('Enter');
    await opened.emulateMedia({media:'print'});
    assert.equal(await audit.locator('pre').isVisible(),true);
    assert.match(await audit.locator('pre').textContent(),/"report_options"/);
    await opened.close();
    await route('reports','workspace');
    const workspaceDownload=page.waitForEvent('download');
    await page.locator('#downloadWorkspaceBtn').click();
    const workspaceFile=await readFile(await (await workspaceDownload).path());
    const saved=JSON.parse(workspaceFile);
    assert.equal(saved.comparison_readiness_confirmations.length,1);
    assert.equal(saved.spill_matrix.green,4);
    await page.locator('#workspaceInput').setInputFiles({name:'synthetic-pair-review.json',mimeType:'application/json',buffer:workspaceFile});
    await page.waitForFunction(()=>__ICM_WORKBENCH__.workspaceRestore?.completedAt,null,{timeout:30000});
    await route('data','time-series');
    const view=await readiness('#comparisonBasisNotice');
    await view.getByLabel('Comparison scenario').selectOption(modelKeys[1]);
    assert.match(await view.innerText(),/Time basis · Engineer confirmed/);
  }
  if(!baseline&&process.env.ICM_SPILL_SCALE==='1'){
    const start=Date.UTC(2022,0,1),end=Date.UTC(2025,0,1),hour=3600000;
    const header='Timestamp,Depth (m),Hydra Bench fixed model clock';
    const data=[[header],[header]];
    for(let stamp=start;stamp<=end;stamp+=hour){
      const date=new Date(stamp),time=date.toISOString().slice(0,19),h=date.getUTCHours();
      for(const [index,stop] of [[0,7],[1,8]]){
        const value=date.getUTCDate()===15&&h>=6&&h<=stop?1:0;
        data[index].push(time+','+value+',synth-three-year-clock');
      }
    }
    await route('data','time-series');
    await page.setInputFiles('#fileInput',data.map((lines,index)=>({name:'SYNTH-SPILL-YEAR-EDGE-'+(index?'model-scale':'observed-scale')+'.csv',
      mimeType:'text/csv',buffer:Buffer.from(lines.join('\n'))})));
    await waitReady(7);
    await page.selectOption('#observedSelect',await selectSource('#observedSelect','-observed-scale'));
    const model=await selectSource('#modelSelect','-model-scale');
    await page.selectOption('#modelSelect',model);
    await page.locator('#gapInput').fill('3600');
    await page.locator('#applyMappingBtn').click();
    await route('spills','assessment');
    const configuration=page.locator('details.spill-assessment-configuration');
    if(!await configuration.evaluate(el=>el.open))await configuration.locator(':scope>summary').click();
    await page.selectOption('#spillModelSelect',model);
    await page.locator('#obsThreshold').fill('0.5');
    await page.locator('#modelThreshold').fill('0.5');
    await calculate();
    const annual=await page.evaluate(()=>[state.spills.observed.yearly_summary,state.spills.model.yearly_summary]);
    // Each month has one event. Linear interpolation contributes half an
    // hour at each end, so two observed high samples give two hours and
    // three model high samples give three hours per event.
    for(const [index,hours] of [[0,24],[1,36]])for(const year of [2022,2023,2024]){
      const row=annual[index].find(item=>item.year===year);
      assert.equal(row.spill_count,12);
      closeTo(row.duration_hours,hours,'Three-year fixture annual duration in '+year);
    }
    const count=page.locator('[data-matrix-field="spill_count"][data-matrix-year="2022"][data-matrix-month="0"]');
    const duration=page.locator('[data-matrix-field="duration_hours"][data-matrix-year="2022"][data-matrix-month="0"]');
    // Equal units/thresholds do not prove that differently named files
    // refer to the same overflow. Preserve independent raw annual values,
    // withhold paired RAG until the genuine synthetic basis is reviewed.
    assert.doesNotMatch(await count.innerText(),/Green|Amber|Red/i);
    assert.doesNotMatch(await duration.innerText(),/Green|Amber|Red/i);
    assert.match(await page.locator('.spill-matrix-comparison-note').innerText(),/Paired comparison withheld/i);
    console.log('SPILL_SCALE_RAW_PASS',data[0].length-1,'samples per channel, each year 12/12 counts and 24/36 h, RAG withheld before physical basis');
    const scaleBasis=await readiness('#spillComparisonReadiness');
    await scaleBasis.locator('[data-physical-confirm="site"]').click();
    assert.match(await scaleBasis.innerText(),/Physical site · Engineer confirmed/);
    assert.match(await scaleBasis.innerText(),/Physical trigger equivalence · Engineer confirmed/);
    assert.deepEqual(await page.evaluate(()=>[state.spills.observed.yearly_summary,state.spills.model.yearly_summary]),annual,'Basis review must not alter independently computed annual evidence');
    assert.match(await count.innerText(),/Green/i);
    assert.match(await duration.innerText(),/Red/i);
    const yearly=page.locator('#spillAnnualComparison');
    const ordering=await yearly.evaluate(el=>[...document.querySelectorAll('.spill-matrix-block')].every(matrix=>Boolean(matrix.compareDocumentPosition(el)&Node.DOCUMENT_POSITION_FOLLOWING)));
    assert.equal(ordering,true,'Yearly comparison follows both monthly matrices');
    for(const year of [2022,2023,2024]){
      const row=yearly.locator('[data-annual-year="'+year+'"]');
      for(const [role,expected] of [['observed-count',12],['model-count',12],['observed-duration',24],['model-duration',36]])
        assert.equal(Number(await row.locator('[data-annual-value="'+role+'"]').textContent()),expected);
      assert.match(await row.locator('[data-annual-value="count-delta"]').innerText(),/Green/);
      assert.match(await row.locator('[data-annual-value="duration-delta"]').innerText(),/Red/);
    }
    if(evidence){
      await page.screenshot({path:evidence+'/'+engine+'-three-year-matrix.png',fullPage:true});
      await page.setViewportSize({width:1440,height:1000});
      await yearly.scrollIntoViewIfNeeded();
      await page.screenshot({path:evidence+'/'+engine+'-three-year-annual-desktop.png'});
    }
    console.log('SPILL_SCALE_PASS',data[0].length-1,'samples per channel');
  }
  if(!baseline){
    const level=(name,low,datum)=>{
      const header='Timestamp,Level (m),Hydra Bench fixed model clock,Hydra Bench vertical datum';
      const lines=timestamps.map((stamp,index)=>[stamp,low+(index===1||index===2?1:0),'synth-level-clock',datum].join(','));
      return {name:'SYNTH-SPILL-YEAR-EDGE-'+name+'.csv',mimeType:'text/csv',buffer:Buffer.from([header,...lines].join('\n'))};
    };
    await route('data','time-series');
    await page.setInputFiles('#fileInput',[
      level('observed-level',10,'Project datum A'),
      level('first-level-scenario',10,'Project datum A'),
      level('second-level-scenario',20,'Project datum B'),
    ]);
    // The first model and observed level fixture share exact bytes. The
    // source identity policy must withhold a renamed alias rather than
    // treating identical bytes as separate evidence without declaration.
    const expectedReady=process.env.ICM_SPILL_SCALE==='1'?10:8;
    await waitReady(expectedReady-1);
    await page.waitForFunction(()=>[...state.files.values()].some(item=>item.displayName.includes('-first-level-scenario')&&item.status==='duplicate'));
    const alias=await page.evaluate(()=>{
      const files=[...state.files.values()],a=files.find(item=>item.displayName.includes('-first-level-scenario')),o=files.find(item=>item.displayName.includes('-observed-level'));
      return {id:a.id,matching:a.hash===o.hash,selectable:allSeries().some(x=>x.item.id===a.id)};
    });
    assert.equal(alias.matching,true,'Synthetic separately intended source is byte-identical');
    assert.equal(alias.selectable,false,'Undeclared byte-identical alias must be withheld');
    const duplicate=page.locator('[data-source-id="'+alias.id+'"]');
    if(!await duplicate.isVisible()){
      const toggle=page.locator('#sourcePoolToggle');
      if(await toggle.isVisible()&&/Show all/.test(await toggle.innerText()))await toggle.click();
    }
    await duplicate.getByText('Review duplicate',{exact:true}).click();
    await duplicate.getByLabel('Distinct source context').fill('Synthetic independent first model scenario intentionally identical to observed values; separate engineering interpretation.');
    await duplicate.getByRole('button',{name:'Declare distinct source'}).click();
    await waitReady(expectedReady);
    console.log('SPILL_DISTINCT_LEVEL_ALIAS_PASS');
    const observedLevel=await selectSource('#observedSelect','-observed-level');
    const firstLevel=await selectSource('#modelSelect','-first-level-scenario');
    const secondLevel=await selectSource('#modelSelect','-second-level-scenario');
    await page.selectOption('#observedSelect',observedLevel);
    await page.selectOption('#modelSelect',[firstLevel,secondLevel]);
    await page.locator('#applyMappingBtn').click();

    await route('spills','assessment');
    const openConfiguration=async()=>{
      const configuration=page.locator('details.spill-assessment-configuration');
      if(!await configuration.evaluate(el=>el.open))await configuration.locator(':scope>summary').click();
    };
    async function checkSingleSource(label,series,hasPlotMapping=true){
      await route('reports','report-generation');
      await page.locator('#reportIncludeSpillsStorage').check();
      await page.locator('#reportIncludeTimeSeries').uncheck();
      await page.locator('#reportIncludeComparison').uncheck();
      const [file]=await Promise.all([page.waitForEvent('download'),page.locator('#downloadReportBtn').click()]);
      const view=await context.newPage();
      try{
        await view.setContent(await readFile(await file.path(),'utf8'),{waitUntil:'domcontentloaded'});
        const summary=view.locator('.spill-summary');
        assert.equal(await summary.locator('.card').count(),1);
        assert.equal(await summary.locator('h3').innerText(),label);
        const text=await summary.locator('.spill-source').innerText();
        for(const value of [series,'Threshold 10.5 m','Project datum A','2023-12-31T23:30:00','2024-01-01T00:30:00'])
          assert(text.includes(value),value);
        assert.equal(await view.locator('.spill-matrix').count(),2);
        assert.equal(await view.getByText('Monthly spill duration comparison',{exact:true}).count(),0);
        for(const width of [1280,1024,390]){
          await view.setViewportSize({width,height:800});
          const widths=await view.locator('.report-config .table-wrap').evaluateAll(items=>
            items.map(item=>item.scrollWidth-item.clientWidth));
          assert.deepEqual(widths,hasPlotMapping?[0,0]:[0]);
          assert.equal(await view.getByText('No mapped series.',{exact:true}).count(),hasPlotMapping?0:1);
        }
      }finally{await view.close();}
      await route('spills','assessment');
    }
    const observedOnly=page.locator('#spillObservedSelect'),modelOnly=page.locator('#spillModelSelect');
    const count=page.locator('[data-matrix-field="spill_count"][data-matrix-year="2023"][data-matrix-month="12"]');
    await openConfiguration();
    await observedOnly.selectOption(observedLevel);
    await modelOnly.selectOption('');
    await page.locator('#obsThreshold').fill('10.5');
    await calculate();
    assert.match(await count.getAttribute('aria-label'),/Observed 1, modelled —/);
    assert.doesNotMatch(await count.innerText(),/Green|Amber|Red/);
    assert.deepEqual(await page.evaluate(()=>[Boolean(state.spills.observed),Boolean(state.spills.model)]),[true,false]);
    await checkSingleSource('Observed / EDM','observed-level');

    await openConfiguration();
    await observedOnly.selectOption('');
    await modelOnly.selectOption(firstLevel);
    await page.locator('#modelThreshold').fill('10.5');
    await calculate();
    assert.match(await count.getAttribute('aria-label'),/Observed —, modelled 1/);
    assert.doesNotMatch(await count.innerText(),/Green|Amber|Red/);
    assert.deepEqual(await page.evaluate(()=>[Boolean(state.spills.observed),Boolean(state.spills.model)]),[false,true]);
    await checkSingleSource('Modelled','first-level-scenario');

    await openConfiguration();
    await modelOnly.selectOption(secondLevel);
    assert.equal(await page.locator('#modelThreshold').inputValue(),'','Changing named vertical datum requires a fresh threshold');
    assert.match(await page.locator('#spillRunStatus').innerText(),/enter the model threshold.*reference/i);
    await observedOnly.selectOption(observedLevel);
    await page.locator('#obsThreshold').fill('10.5');
    await page.locator('#modelThreshold').fill('20.5');
    await calculate();
    assert.match(await count.getAttribute('aria-label'),/Observed 1, modelled 1/);
    assert.match(await count.getAttribute('aria-label'),/different vertical datums/i);
    assert.match(await page.locator('.spill-matrix-comparison-note').innerText(),/Paired comparison withheld.*different vertical datums/i);
    assert.match(await page.locator('#spillComparisonReadiness summary').innerText(),/Incompatible/);
    assert.doesNotMatch(await count.innerText(),/Green|Amber|Red/);

    // A rejected empty assignment must not destroy active mappings or results.
    await route('verification','rating');
    await page.selectOption('#ratingObsDepth',observedLevel);
    await page.selectOption('#ratingModelDepth',firstLevel);
    for(const role of ['Obs','Model']){
      await page.selectOption('#rating'+role+'DepthUnit','m');
      await page.selectOption('#rating'+role+'Flow','');
    }
    await page.locator('#runRatingBtn').click();
    await page.waitForFunction(()=>state.rating?.kind==='depth-agreement',null,{timeout:12000});
    const rated=await page.evaluate(()=>JSON.stringify(state.rating));
    await route('data','time-series');
    const before=await page.evaluate(()=>JSON.stringify(state.mapping));
    await page.selectOption('#observedSelect','');
    await page.selectOption('#modelSelect',[]);
    await page.selectOption('#rainSelect','');
    await page.locator('#applyMappingBtn').click();
    await page.locator('#mappingStatus').getByText(/Select at least one observed/).waitFor({timeout:5000});
    assert.equal(await page.evaluate(()=>JSON.stringify(state.mapping)),before);

    assert.equal(await page.evaluate(()=>JSON.stringify(state.rating)),rated,'Rejected assignment lost the depth fit');
    await page.selectOption('#observedSelect',observedLevel);
    await page.selectOption('#modelSelect',[firstLevel]);
    await page.locator('#applyMappingBtn').click();
    await page.waitForFunction(()=>state.mapping.models.length===1&&!state.rating);

    // A saved pool without a plot mapping can still support an independent spill report.
    const blank=await page.evaluate(()=>({...workspaceObject(),mapping:{observed:null,models:[],rain:null}}));
    const previous=await page.evaluate(()=>__ICM_WORKBENCH__.workspaceRestore?.completedAt);
    await page.locator('#workspaceInput').setInputFiles({name:'pool-only.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(blank))});
    await page.waitForFunction(last=>__ICM_WORKBENCH__.workspaceRestore?.completedAt&&__ICM_WORKBENCH__.workspaceRestore.completedAt!==last,previous);
    await route('spills','assessment');
    await openConfiguration();
    await observedOnly.selectOption(observedLevel);
    await modelOnly.selectOption('');
    await page.locator('#obsThreshold').fill('10.5');
    await calculate();
    assert.equal(await page.evaluate(()=>!!(state.mapping.observed||state.mapping.models.length||state.mapping.rain)),false);
    await checkSingleSource('Observed / EDM','observed-level',false);
  }
  if(evidence)await writeFile(evidence+'/'+engine+'-'+(baseline?'baseline':'candidate')+'-numeric.json',
    JSON.stringify({observed:results.observed.yearly_summary,model:results.model.yearly_summary},null,2)+'\n');
  assert.deepEqual(errors,[]);
  guard.assertClean();
  console.log('SPILL_COMPARISON_READINESS_PASS',engine,baseline?'baseline':'candidate');
}catch(error){
  console.error('SPILL_FAILURE_STATE',JSON.stringify(await page.evaluate(()=>({summary:__ICM_WORKBENCH__.stateSummary(),files:[...state.files.values()].map(file=>({name:file.displayName,status:file.status,error:file.error})),engineReady:globalThis.__ICM_WORKBENCH__?.status,route:globalThis.__ICM_PRECISION_WORKBENCH__?.route?.(),busy:document.body.classList.contains('operation-busy')})).catch(()=>null)));
  throw error;
}finally{
  if(evidence&&errors.length)await writeFile(evidence+'/'+engine+'-errors.json',JSON.stringify(errors));
  await browser.close();
}
