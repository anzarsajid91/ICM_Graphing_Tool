// Synthetic, real source import and native graph/report calculation. Full period
// includes the last recorded sample; adjacent calendar-report partitions do not
// duplicate a boundary sample. Keep interval support distinct from sample mean.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {chromium,firefox,webkit} from 'playwright';
import {browserLaunchOptions,browserContextOptions} from './browser-environment.mjs';
import {installPrivacyGuard} from './privacy-network.mjs';
const engine=process.env.ICM_BROWSER||'chromium',base=process.env.ICM_BASE_URL||'http://127.0.0.1:8020/';
// Firefox's browser updater is unrelated to application requests. This isolated
// test profile turns automatic browser updates off; app privacy guard stays on.
const launch=browserLaunchOptions();
if(engine==='firefox')launch.firefoxUserPrefs={'app.update.enabled':false,'app.update.auto':false,'app.update.background.enabled':false,'app.update.service.enabled':false};
const browser=await {chromium,firefox,webkit}[engine].launch(launch),failures=[];
const verify=(name,actual,expected)=>{const pass=Object.is(actual,expected);console.log(JSON.stringify({name,actual,expected,pass}));if(!pass)failures.push(name);};
try{
 const context=await browser.newContext({...browserContextOptions(),viewport:{width:1440,height:1000},acceptDownloads:true});
 const page=await context.newPage(),guard=installPrivacyGuard(context,base),errors=[];
 page.on('pageerror',e=>errors.push(e.message));await guard.navigate(page,base);
 const route=(w,s)=>page.evaluate(([w,s])=>__ICM_PRECISION_WORKBENCH__.navigate(w,s,true),[w,s]);await route('data','time-series');
 const file=(name,values)=>({name,mimeType:'text/csv',buffer:Buffer.from(['Timestamp,Depth (m),Hydra Bench fixed model clock',...values.map((v,i)=>'2026-01-01T00:'+String(i*15).padStart(2,'0')+':00,'+v+',synthetic-clock')].join('\n'))});
 await page.setInputFiles('#fileInput',[file('Endpoint-observed.csv',[.1,.2,.3,1.4]),file('Endpoint-model.csv',[.11,.22,.33,1.54])]);
 await page.waitForFunction(()=>state.files.size===2&&[...state.files.values()].every(x=>x.status==='ready')&&!document.body.classList.contains('operation-busy'),null,{timeout:480000});
 const option=async(sel,name)=>page.locator(sel+' option').filter({hasText:name}).first().getAttribute('value');
 await page.selectOption('#observedSelect',await option('#observedSelect','Endpoint-observed'));await page.selectOption('#modelSelect',await option('#modelSelect','Endpoint-model'));await page.locator('#applyMappingBtn').click();
 await page.waitForFunction(()=>__ICM_WORKBENCH__.lastGraphStatistics?.length>=2&&state.comparisonSnapshot?.signature===comparisonInputSignature(),null,{timeout:180000});
 const visible=await page.evaluate(()=>{const r=__ICM_WORKBENCH__.lastGraphStatistics.find(x=>x.role.startsWith('Observed'));const c=state.comparisonSnapshot.results[0].result;return {sampleCount:r.statistics.valid_count,mean:r.statistics.mean,peak:r.statistics.maximum,rmse:c.metrics.rmse,support:r.statistics.valid_support_seconds};});
 verify('native visible final sample included',visible.sampleCount,4);
 verify('native visible independent arithmetic mean',Math.abs(visible.mean-.5)<1e-12,true);
 verify('native visible final peak',visible.peak,1.4);
 verify('verification RMSE includes final paired sample',Math.abs(visible.rmse-Math.sqrt((.01**2+.02**2+.03**2+.14**2)/4))<1e-9,true);
 verify('valid interval support does not invent extra interval',visible.support,2700);
 await route('reports','report-generation');
 const builder=page.locator('#pwReportBuilderSurface');
 await builder.getByLabel('Report template',{exact:true}).selectOption('');
 for(const box of await builder.locator('#reportSectionList input[type=checkbox]').all())if(await box.isChecked())await box.uncheck();
 await builder.getByRole('checkbox',{name:'Full-period time series',exact:true}).check();
 await builder.getByRole('button',{name:'Preview assessment report',exact:true}).click();
 const preview=builder.getByRole('dialog',{name:'Assessment report preview'}),frame=preview.frameLocator('iframe');
 const table=frame.locator('.graph-stats-compact').first();await table.waitFor({timeout:180000});
 const report=await table.locator('tbody tr').evaluateAll(rows=>rows.map(r=>[...r.cells].map(c=>c.textContent.trim())));
 const observed=report.find(r=>r[0].includes('Endpoint-observed'));
 verify('report observed row exists',Boolean(observed),true);
 verify('report full period includes final sample peak',Number(observed?.[3]),1.4);
 verify('report full period independent arithmetic mean',Number(observed?.[4]),.5);
 verify('report full-period support unchanged',observed?.[7]?.startsWith('0.75 h'),true);
 verify('report visible native finite sample count',Number(observed?.[9]),4);
 const root=process.env.ICM_EVIDENCE_DIR||'./test-results';await fs.mkdir(root,{recursive:true});
 const html=await frame.locator('html').evaluate(node=>node.outerHTML);
 await fs.writeFile(root+'/assessment-report.html',html);await fs.writeFile(root+'/endpoint-actual.json',JSON.stringify({visible,report},null,2));
 await table.scrollIntoViewIfNeeded();await preview.screenshot({path:root+'/full-period-report.png'});
 verify('report explicitly states sample and interval boundary basis',await frame.locator('figcaption').filter({hasText:'includes recorded samples at both bounds'}).count(),1);
 const readDownloaded=async(button,label)=>{
   const pending=page.waitForEvent('download',{timeout:180000});await button.click();const file=await pending;const bytes=await fs.readFile(await file.path(),'utf8');
   const rows=await page.evaluate(html=>Array.from(new DOMParser().parseFromString(html,'text/html').querySelectorAll('.graph-stats-compact tbody tr')).map(r=>[...r.cells].map(c=>c.textContent.trim())),bytes);
   const row=rows.find(r=>r[0].includes('Endpoint-observed'));verify(label+' actual HTML peak',Number(row?.[3]),1.4);verify(label+' actual HTML mean',Number(row?.[4]),.5);verify(label+' actual HTML native sample count',Number(row?.[9]),4);
   verify(label+' actual HTML provenance',bytes.includes('includes recorded samples at both bounds')&&bytes.includes('Endpoint-observed.csv'),true); await fs.writeFile(root+'/'+label+'.html',bytes);
 };
 await readDownloaded(preview.getByRole('button',{name:'Download preview',exact:true}),'preview-download');
 await preview.getByRole('button',{name:'Close',exact:true}).click();
 await readDownloaded(builder.getByRole('button',{name:'Export assessment report',exact:true}),'direct-export');
 // Call the actual full native report-traces provider for adjacent period
 // boundaries without altering its provenance or native arithmetic.
 const bounds=await page.evaluate(async()=>{const a=await reportTraces(['2026-01-01T00:00:00','2026-01-01T00:30:00'],{endExclusive:true});const b=await reportTraces(['2026-01-01T00:30:00','2026-01-01T01:00:00'],{endExclusive:true});const pick=x=>x.statistics.find(r=>r.role==='Observed').statistics.valid_count;return [pick(a),pick(b)];});
 verify('adjacent calendar partitions own each boundary once',JSON.stringify(bounds),'[2,2]');
 assert.deepEqual(errors,[]);guard.assertClean();assert.deepEqual(failures,[]);console.log('REPORT_PERIOD_ENDPOINT_PASS '+engine);
}finally{await browser.close();}
