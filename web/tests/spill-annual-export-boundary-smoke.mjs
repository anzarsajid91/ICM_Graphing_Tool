// Synthetic 3-year reporting span with partial first/last calendar years.
// Native canonical counts and duration remain distinct; actual CSV, PNG and
// browser-generated print PDF must state partial-window scope.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {chromium,firefox} from 'playwright';
import {browserLaunchOptions,browserContextOptions} from './browser-environment.mjs';
import {installPrivacyGuard} from './privacy-network.mjs';
const engine=process.env.ICM_BROWSER||'chromium',base=process.env.ICM_BASE_URL||'http://127.0.0.1:8032/';
const launch=browserLaunchOptions();if(engine==='firefox')launch.firefoxUserPrefs={'app.update.enabled':false,'app.update.auto':false,'app.update.background.enabled':false,'app.update.service.enabled':false};
const browser=await {chromium,firefox}[engine].launch(launch),failures=[];
const verify=(name,actual,expected)=>{const pass=Object.is(actual,expected);console.log(JSON.stringify({name,actual,expected,pass}));if(!pass)failures.push(name);};
function csvRows(text){
 const rows=[];let row=[],part='',quoted=false;
 for(let i=0;i<text.length;i++){const c=text[i];if(c==='"'){if(quoted&&text[i+1]==='"'){part+='"';i++;}else quoted=!quoted;}else if(c===','&&!quoted){row.push(part);part='';}else if(c==='\n'&&!quoted){row.push(part.replace(/\r$/,''));rows.push(row);row=[];part='';}else part+=c;}
 row.push(part.replace(/\r$/,''));if(row.some(Boolean))rows.push(row);
 const headers=rows.shift();return rows.map(r=>Object.fromEntries(headers.map((h,i)=>[h,r[i]])));
}
try{
 const context=await browser.newContext({...browserContextOptions(),viewport:{width:1440,height:1000},acceptDownloads:true});
 const page=await context.newPage(),guard=installPrivacyGuard(context,base),errors=[];page.on('pageerror',e=>errors.push(e.message));await guard.navigate(page,base);page.setDefaultTimeout(Number(process.env.ICM_ACTION_WAIT_MS||30000));
 const route=(w,s)=>page.evaluate(([w,s])=>__ICM_PRECISION_WORKBENCH__.navigate(w,s,true),[w,s]);await route('data','time-series');
 const scenario=Number(process.env.ICM_SPILL_YEARS||3),a=scenario===1?Date.UTC(2023,0,1):scenario===10?Date.UTC(2015,0,1):Date.UTC(2022,6,1),b=scenario===1?Date.UTC(2023,11,31,23):scenario===10?Date.UTC(2024,11,31,23):Date.UTC(2024,6,1),sampleCount=(b-a)/3600000+1,header='Timestamp,Depth (m),Hydra Bench fixed model clock',data=[[header],[header]];
 for(let t=a;t<=b;t+=3600000){const date=new Date(t),h=date.getUTCHours();for(const [i,stop] of [[0,7],[1,8]])data[i].push(date.toISOString().slice(0,19)+','+(date.getUTCDate()===15&&h>=6&&h<=stop?1:0)+',synth-annual-export');}
 await page.setInputFiles('#fileInput',data.map((lines,i)=>({name:i?'Model-Synthetic-Annual.csv':'Observed-Synthetic-Annual.csv',mimeType:'text/csv',buffer:Buffer.from(lines.join('\n'))})));
 await page.waitForFunction(()=>__ICM_WORKBENCH__.stateSummary().readyFiles===2&&!document.body.classList.contains('operation-busy'),null,{timeout:480000});
 const option=async(sel,name)=>page.locator(sel+' option').filter({hasText:name}).first().getAttribute('value');
 const obs=await option('#observedSelect','Observed-Synthetic'),model=await option('#modelSelect','Model-Synthetic');
 await page.selectOption('#observedSelect',obs);await page.selectOption('#modelSelect',model);await page.locator('#gapInput').fill('3600');await page.locator('#applyMappingBtn').click();
 await route('spills','assessment');const settings=page.locator('details.spill-assessment-configuration');if(!await settings.evaluate(el=>el.open))await settings.locator(':scope>summary').click();
 await page.selectOption('#spillModelSelect',model);await page.locator('#obsThreshold').fill('0.5');await page.locator('#modelThreshold').fill('0.5');await page.locator('#runSpillsBtn').click();
 await page.waitForFunction(()=>state.spillSnapshot?.signature===spillInputSignature()&&/Completed in/.test(document.getElementById('spillRunStatus').textContent),null,{timeout:480000});
 const native=await page.evaluate(()=>[state.spills.observed.yearly_summary,state.spills.model.yearly_summary]);
 const years=Array.from({length:new Date(b).getUTCFullYear()-new Date(a).getUTCFullYear()+1},(_,i)=>new Date(a).getUTCFullYear()+i),n=years.map(y=>Array.from({length:12},(_,m)=>Date.UTC(y,m,15,6)).filter(t=>t>=a&&t<=b).length),partial=years.map(y=>a>Date.UTC(y,0,1)||b<Date.UTC(y+1,0,1)),expected=[n.map(v=>v*2),n.map(v=>v*3)];
 for(let k=0;k<2;k++)for(let i=0;i<years.length;i++){const r=native[k].find(x=>x.year===years[i]);verify('native annual count '+k+' '+years[i],r?.spill_count,n[i]);verify('native annual duration '+k+' '+years[i],r?.duration_hours,expected[k][i]);}
 const comparison=page.locator('#spillComparisonReadiness');
 if(!await comparison.locator('details').evaluate(el=>el.open))await comparison.locator('summary').click();
 await comparison.locator('[data-physical-confirm="site"]').click();
 verify('physical basis reviewed',/Physical site · Engineer confirmed/.test(await comparison.innerText()),true);
 verify('review does not alter raw native results',JSON.stringify(await page.evaluate(()=>[state.spills.observed.yearly_summary,state.spills.model.yearly_summary])),JSON.stringify(native));
 const annual=page.locator('#spillAnnualComparison');
 for(let i=0;i<years.length;i++){
  const r=annual.locator('[data-annual-year="'+years[i]+'"]');
  verify('screen '+years[i]+' partial source label',/Partial source window/.test(await r.innerText()),partial[i]);
 }
 const root=process.env.ICM_EVIDENCE_DIR||'./test-results';await fs.mkdir(root,{recursive:true});
 const get=async(id,n)=>{const pending=page.waitForEvent('download');await page.locator(id).click();const d=await pending;const b=await fs.readFile(await d.path());await fs.writeFile(root+'/'+n,b);return {b,name:d.suggestedFilename()};};
 const {b:csv,name:filename}=await get('#spillMatrixExport','annual.csv');const rows=csvRows(csv.toString('utf8')).filter(r=>r.month==='Annual');
 verify('current reviewed CSV not marked DRAFT',!/DRAFT/.test(filename),true);
 verify('CSV has exactly twelve independent annual raw rows',rows.length,years.length*4);
 for(const r of rows){
  const i=years.indexOf(Number(r.year)),k=r.role==='observed'?0:1;
  verify('CSV '+r.role+' '+r.year+' '+r.metric+' canonical value',Number(r.value),r.metric==='spill_count'?n[i]:expected[k][i]);
  verify('CSV '+r.role+' '+r.year+' '+r.metric+' explicit calendar extent',r.calendar_window,partial[i]?'Partial source window':'Full calendar year');
  verify('CSV '+r.role+' '+r.year+' '+r.metric+' source-scope samples',Number(r.source_scope_recorded_samples),sampleCount);
  verify('CSV '+r.role+' '+r.year+' '+r.metric+' source-scope finite samples',Number(r.source_scope_finite_samples),sampleCount);
  verify('CSV '+r.role+' '+r.year+' '+r.metric+' source-count basis',r.source_scope_sample_basis,'distinct recorded timestamps, inclusive applied bounds, before exclusions');
  verify('CSV '+r.role+' '+r.year+' '+r.metric+' qualified RAG',r.rag,r.metric==='spill_count'?'Green':'Red');
 }
 const {b:png}=await get('#spillMatrixPng','annual.png');verify('actual PNG signature',png.subarray(1,4).toString(),'PNG');
 await page.evaluate(()=>window.print=()=>{});
 await page.locator('#spillMatrixPrint').click();
 const print=page.locator('#spillMatrixPrintDocument');
 await print.waitFor({state:'attached'});const printText=await print.innerText();await fs.writeFile(root+'/print-dom.txt',printText);
 // The explicit annual-extent caption is shared by PNG and print. The
 // file bytes are retained for separate content/visual inspection.
 verify('print explicit partial source extent',partial.every((flag,i)=>!flag||new RegExp('Partial source window[^\\n]*'+years[i]).test(printText)),true);
 verify('publication labels source-scope recorded samples separately from intervals',new RegExp('Recorded samples '+sampleCount+' \\('+sampleCount+' finite, both bounds, before exclusions\\).*Interval support','i').test(printText),true);
 verify('publication full untruncated source hashes',(await print.locator('.spill-print-sources').innerText()).match(/SHA-256 [a-f0-9]{64}/gi)?.length,2);
 verify('publication named basis, qualification, scope and independent partial row', ['Qualification:','Scope:','Observed source:','Modelled source:','Applied basis:','Partial source window:'].every(x=>printText.includes(x)),true);
 verify('print and CSV share exact scope fingerprint',rows.every(row=>row.publication_scope_sha256&&printText.includes(row.publication_scope_sha256)),true);
 verify('print has static hints only',!/Select a period for evidence|Scroll right/.test(printText),true);
 verify('print includes direct canonical annual table',await print.locator('.spill-annual-table tbody tr').count(),years.length);
 verify('print generation and baseline provenance',printText.includes('Generated')&&printText.includes('Development preview (not release-approved)'),true);
 await page.emulateMedia({media:'print'});
 const craft=await print.evaluate(el=>{
   const tokens=[...el.querySelectorAll('.spill-print-source .spill-print-time,.spill-print-source .spill-print-hash')];
   const annual=el.querySelector('.spill-annual-table'),col=[...annual.querySelectorAll('thead th')],cells=[...annual.querySelectorAll('tbody td')];
   return {tokenCount:tokens.length,nonbreaking:tokens.every(t=>getComputedStyle(t).whiteSpace==='nowrap'),noTokenClip:tokens.every(t=>t.getBoundingClientRect().width<=t.closest('.spill-print-source').getBoundingClientRect().width+1),
     yearWider:col[0].getBoundingClientRect().width>col[1].getBoundingClientRect().width,deltaWider:col[3].getBoundingClientRect().width>col[2].getBoundingClientRect().width,
     numbersRight:cells.every(t=>getComputedStyle(t).textAlign==='right'),deltaEmphasised:cells.filter(t=>t.dataset.annualValue.endsWith('-delta')).every(t=>Number(getComputedStyle(t).fontWeight)>=700),
     annualSpacing:parseFloat(getComputedStyle(annual.closest('.spill-annual-comparison')).marginTop)};
 });
 verify('V3 four timestamps and two complete source digests',craft.tokenCount,6);
 verify('V3 no within-token date or hash wrap',craft.nonbreaking,true);verify('V3 provenance token fits source cell',craft.noTokenClip,true);
 verify('V3 Year column wider than numeric count',craft.yearWider,true);verify('V3 decision delta column wider than count',craft.deltaWider,true);
 verify('V3 numeric annual columns right-aligned',craft.numbersRight,true);verify('V3 delta decision emphasised',craft.deltaEmphasised,true);
 verify('V3 annual breathing room at least four pt',craft.annualSpacing>=5.33,true);
 await page.emulateMedia({media:null});
 verify('print maintains canonical annual note',/Annual values are canonical annual results/.test(printText),true);
 if(engine==='chromium'){const pdf=await page.pdf({format:'A4',landscape:true,printBackground:true,preferCSSPageSize:true});await fs.writeFile(root+'/annual.pdf',pdf);verify('actual PDF signature',pdf.subarray(0,5).toString(),'%PDF-');const pages=pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)?.length;verify('compact 1/3-year landscape PDF no orphan note page',scenario===10?pages>=2:pages===1,true);console.log('actual PDF pages '+pages);}
 await page.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
 await fs.writeFile(root+'/annual-native.json',JSON.stringify(native,null,2));
 await annual.scrollIntoViewIfNeeded();await page.screenshot({path:root+'/annual-screen.png'});
 assert.deepEqual(errors,[]);guard.assertClean();assert.deepEqual(failures,[]);console.log('ANNUAL_EXPORT_BOUNDARY_PASS '+engine);
}finally{await browser.close();}
