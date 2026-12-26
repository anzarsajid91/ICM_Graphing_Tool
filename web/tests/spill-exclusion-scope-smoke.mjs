// Synthetic different asset identities + same declared clock. Independent raw
// spill counts are useful, but physical site/trigger equivalence is not proven.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {chromium,firefox} from 'playwright';
import {browserLaunchOptions,browserContextOptions} from './browser-environment.mjs';
import {installPrivacyGuard} from './privacy-network.mjs';
const base=process.env.ICM_BASE_URL||'http://127.0.0.1:8113/';
const browserName=process.env.ICM_BROWSER||'chromium';
const coldWaitMs=Number(process.env.ICM_COLD_WAIT_MS||180000);
const browser=await {chromium,firefox}[browserName].launch(browserLaunchOptions());
const failures=[];
const verify=(name,actual,expected)=>{const pass=Object.is(actual,expected);console.log(JSON.stringify({name,actual,expected,pass}));if(!pass)failures.push(name);};
try{
  const context=await browser.newContext({...browserContextOptions(),viewport:{width:1440,height:1000},acceptDownloads:true});
  const page=await context.newPage(),guard=installPrivacyGuard(context,base),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await guard.navigate(page,base);
  const route=(workspace,subpage)=>page.evaluate(([workspace,subpage])=>__ICM_PRECISION_WORKBENCH__.navigate(workspace,subpage,true),[workspace,subpage]);
  await route('data','time-series');
  const timestamps=['2026-01-05T00:00:00','2026-01-05T00:05:00','2026-01-05T00:10:00','2026-01-05T00:15:00','2026-01-05T00:20:00'];
  const file=(name,values)=>({name,mimeType:'text/csv',buffer:Buffer.from(['Timestamp,Depth (m),Hydra Bench fixed model clock',
    ...timestamps.map((time,i)=>time+','+values[i]+',synth-shared-clock')].join('\n'))});
  await page.setInputFiles('#fileInput',[file('Observed-Site-A.csv',[0,1,1,0,0]),file('Model-Site-B.csv',[0,.5,.5,0,0])]);
  await page.waitForFunction(()=>__ICM_WORKBENCH__.stateSummary().readyFiles===2,null,{timeout:coldWaitMs});
  const obs=await page.locator('#observedSelect option').filter({hasText:'Observed-Site-A'}).first().getAttribute('value');
  const model=await page.locator('#modelSelect option').filter({hasText:'Model-Site-B'}).first().getAttribute('value');
  await page.selectOption('#observedSelect',obs);await page.selectOption('#modelSelect',model);await page.locator('#applyMappingBtn').click();
  await page.waitForFunction(()=>state.mapping.observed&&state.mapping.models.length===1);
  await route('graphs','comparison');
  await page.locator('#runCompareBtn').click();
  await page.waitForFunction(()=>state.comparisonSnapshot?.results?.[0]?.result?.coverage?.common_support_seconds===1200,null,{timeout:120000});
  const analysis=await page.evaluate(()=>({sourceA:comparisonSource(mappingObject(state.mapping.observed)),
    sourceB:comparisonSource(currentModels()[0]),audit:comparisonAudit(),snapshot:state.comparisonSnapshot.results[0]}));
  verify('actual pair has different registry identities',analysis.sourceA.interpretation.asset!==analysis.sourceB.interpretation.asset,true);
  verify('actual clock verified',analysis.audit[0].conditions.clock,'Verified');
  verify('actual full support retains raw numerical result',analysis.snapshot.result.coverage.common_support_seconds,1200);
  await route('spills','assessment');
  await page.locator('#spillModelSelect').selectOption(model);
  await page.locator('#obsThreshold').fill('0.5');await page.locator('#modelThreshold').fill('0.75');
  await page.evaluate(()=>{window.spillInputTrace=[];for(const kind of ['pointerdown','pointerup','click','change','focusout'])document.addEventListener(kind,e=>{if(e.target.id==='runSpillsBtn'||e.target.closest?.('#exclusionRows'))window.spillInputTrace.push({kind,id:e.target.id,field:e.target.dataset?.field,tag:e.target.tagName,text:e.target.textContent?.slice(0,35),rect:document.querySelector('#runSpillsBtn').getBoundingClientRect().toJSON(),at:performance.now(),scrollY:window.scrollY,header:document.querySelector('.topbar')?.getBoundingClientRect().height,inner:window.innerHeight});},true);});
  const run=async()=>{await page.locator('#runSpillsBtn').click();
    await page.waitForFunction(()=>!document.querySelector('#runSpillsBtn').disabled&&/Completed in|Calculation failed|Operation failed/.test(document.querySelector('#spillRunStatus').textContent),null,{timeout:coldWaitMs});
    console.log('RUN_STATUS',await page.locator('#spillRunStatus').innerText());console.log('INPUT_TRACE',JSON.stringify(await page.evaluate(()=>window.spillInputTrace.splice(0))));
    verify('explicit spill calculation completed with current signature',await page.evaluate(()=>state.spillSnapshot?.signature===spillInputSignature()),true);
  };
  const evidence=()=>page.evaluate(()=>({signature:state.spillSnapshot?.signature,now:spillInputSignature(),exclusions:state.exclusions.map(x=>({...x})),applied:state.spillSnapshot?.config?.applied_exclusions,stale:document.querySelector('.spill-matrix-stale')?.textContent??null,status:document.getElementById('spillRunStatus').textContent,evidenceHidden:document.getElementById('spillMatrixEvidence')?.hidden,exportDisabled:document.getElementById('spillMatrixExport')?.disabled}));
  await run();
  const baseline=await evidence();
  const yearly=page.locator('#spillAnnualComparison');
  const checkYearly=async label=>{
    const actual=await page.evaluate(()=>{
      const section=document.getElementById('spillAnnualComparison'),row=section?.querySelector('[data-annual-year="2026"]');
      return {present:Boolean(row),after:section?Array.from(document.querySelectorAll('.spill-matrix-block')).every(matrix=>Boolean(matrix.compareDocumentPosition(section)&Node.DOCUMENT_POSITION_FOLLOWING)):false,
        partial:row?.innerText.includes('Partial source window')??false,values:row?Object.fromEntries([...row.querySelectorAll('[data-annual-value]')].map(cell=>[cell.dataset.annualValue,cell.textContent])):{},
        expected:[state.spills.observed.yearly_summary[0],state.spills.model.yearly_summary[0]].map(r=>[r.spill_count,r.duration_hours])};
    });
    verify(label+' annual comparison directly below monthly matrices',actual.present&&actual.after,true);
    verify(label+' partial source window explicitly labelled',actual.partial,true);
    for(const [key,expected] of [['observed-count',actual.expected[0][0]],['model-count',actual.expected[1][0]],['observed-duration',actual.expected[0][1]],['model-duration',actual.expected[1][1]]])
      verify(label+' canonical '+key,Math.abs(Number(actual.values[key])-expected)<.005000001,true);
    verify(label+' unqualified physical delta withheld',/Withheld/.test(actual.values['count-delta']||'')&&/Withheld/.test(actual.values['duration-delta']||''),true);
  };
  await checkYearly('baseline');
  const advanced=page.getByText('Exclusions and interpolation',{exact:true});
  if(!await advanced.evaluate(el=>el.parentElement.open))await advanced.click();
  await page.locator('#addExclusionBtn').click();
  const exclusions=page.locator('#exclusionRows');
  await exclusions.locator('[data-field=start]').fill('2026-01-05T00:01');await exclusions.locator('[data-field=end]').fill('2026-01-05T00:03');await exclusions.locator('[data-field=reason]').fill('Synthetic deliberate exclusion');
  const draft=await evidence();console.log('DRAFT_SCOPE',JSON.stringify(draft));
  verify('annual comparison withholds previous year rows after draft edit',await yearly.locator('[data-annual-year]').count(),0);
  await run();const applied=await evidence();console.log('APPLIED_SCOPE',JSON.stringify(applied));
  verify('actual new exclusion reaches both native calculation roles',applied.applied?.observed?.length===1&&applied.applied?.model?.length===1,true);
  verify('actual applied signature differs from original',applied.signature!==baseline.signature,true);
  await checkYearly('applied exclusion');
  const cell=page.locator('[data-matrix-field="spill_count"][data-matrix-year="2026"][data-matrix-month="1"]');
  await cell.click();if(!await advanced.evaluate(el=>el.parentElement.open))await advanced.click();
  await exclusions.getByRole('button',{name:'Remove',exact:true}).click();
  const removed=await evidence();console.log('REMOVED_SCOPE',JSON.stringify(removed));
  verify('removed exclusion withdraws applied canonical signature',removed.signature!==removed.now,true);
  verify('removed exclusion visibly stale',Boolean(removed.stale),true);
  verify('removed exclusion withdraws cell evidence',removed.evidenceHidden,true);
  verify('removed exclusion withholds stale annual rows',await yearly.locator('[data-annual-year]').count(),0);
  let staleDownloads=0;page.on('download',()=>staleDownloads++);
  const exportButton=page.locator('#spillMatrixExport');
  if(!await exportButton.isDisabled())await exportButton.click();
  await page.waitForTimeout(250);
  verify('stale export rejected without file',staleDownloads===0&&(await exportButton.isDisabled()||/Calculate spills for the current inputs/.test(await page.locator('#spillMatrixStatus').innerText())),true);
  await page.getByRole('button',{name:'Undo removal',exact:true}).click();
  const restored=await evidence();console.log('RESTORED_SCOPE',JSON.stringify(restored));
  verify('undo restores exact prior signature and current result',restored.signature===restored.now&&!restored.stale,true);
  await checkYearly('restored exclusion');
  const root=process.env.ICM_EVIDENCE_DIR||'./test-results';await fs.mkdir(root,{recursive:true});await fs.writeFile(root+'/spill-exclusion-actual.json',JSON.stringify({baseline,draft,applied,removed,restored},null,2));await page.screenshot({path:root+'/spill-exclusion.png'});
  assert.deepEqual(errors,[]);guard.assertClean();assert.deepEqual(failures,[]);console.log('SPILL_EXCLUSION_SCOPE_PASS '+browserName);
}finally{await browser.close();}
