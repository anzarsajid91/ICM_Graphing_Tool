// Actual local four-period HTML export, calendar-boundary sample ownership and
// compact report provenance. Synthetic fixed model clock, including DST day.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {chromium,firefox,webkit} from 'playwright';
import {browserLaunchOptions,browserContextOptions} from './browser-environment.mjs';
import {installPrivacyGuard} from './privacy-network.mjs';
const engine=process.env.ICM_BROWSER||'chromium',base=process.env.ICM_BASE_URL||'http://127.0.0.1:8030/';
const launch=browserLaunchOptions();
if(engine==='firefox')launch.firefoxUserPrefs={'app.update.enabled':false,'app.update.auto':false,'app.update.background.enabled':false,'app.update.service.enabled':false};
const browser=await {chromium,firefox,webkit}[engine].launch(launch),failures=[];
const verify=(name,actual,expected)=>{const pass=Object.is(actual,expected);console.log(JSON.stringify({name,actual,expected,pass}));if(!pass)failures.push(name);};
const samples=[
 ['2025-12-31T23:45:00',8],['2026-01-01T00:00:00',5],['2026-01-01T00:15:00',.2],
 ['2026-03-29T01:30:00',.8],['2026-04-30T23:45:00',.3],
 ['2026-05-01T00:00:00',9],['2026-05-01T00:15:00',.4],['2026-08-31T23:45:00',.5],
 ['2026-09-01T00:00:00',7],['2026-09-01T00:15:00',.6],['2026-12-31T23:45:00',1.2],
 ['2027-01-01T00:00:00',99],
];
try{
 const context=await browser.newContext({...browserContextOptions(),timezoneId:'Europe/London',viewport:{width:1440,height:1000},acceptDownloads:true});
 const page=await context.newPage(),guard=installPrivacyGuard(context,base),errors=[];
 page.on('pageerror',e=>errors.push(e.message));await guard.navigate(page,base);
 const route=(w,s)=>page.evaluate(([w,s])=>__ICM_PRECISION_WORKBENCH__.navigate(w,s,true),[w,s]);await route('data','time-series');
 const file=(name,factor)=>({name,mimeType:'text/csv',buffer:Buffer.from(['Timestamp,Depth (m),Hydra Bench fixed model clock',...samples.map(([t,v])=>t+','+Number((v*factor).toFixed(6))+',synthetic-clock')].join('\n'))});
 await page.setInputFiles('#fileInput',[file('Calendar-observed.csv',1),file('Calendar-model.csv',.9)]);
 await page.waitForFunction(()=>state.files.size===2&&[...state.files.values()].every(x=>x.status==='ready')&&!document.body.classList.contains('operation-busy'),null,{timeout:480000});
 const opt=async(sel,name)=>page.locator(sel+' option').filter({hasText:name}).first().getAttribute('value');
 await page.selectOption('#observedSelect',await opt('#observedSelect','Calendar-observed'));await page.selectOption('#modelSelect',await opt('#modelSelect','Calendar-model'));await page.locator('#applyMappingBtn').click();
 await page.waitForFunction(()=>__ICM_WORKBENCH__.lastGraphStatistics?.length>=2&&state.comparisonSnapshot?.signature===comparisonInputSignature(),null,{timeout:180000});
 const single=await page.evaluate(async()=>{const a=mappingObject(state.mapping.observed);return (await engine.call('series_data',{path:a.item.virtualPath,column:a.col,start:'2026-05-01T00:00:00',end:'2026-05-01T00:00:00',end_exclusive:false,max_gap_seconds:900})).statistics;});
 verify('single recorded boundary sample count',single.valid_count,1);verify('single recorded boundary sample peak',single.maximum,9);verify('single sample invents no interval',single.valid_support_seconds,0);
 const gap=await page.evaluate(async()=>{const a=mappingObject(state.mapping.observed);return (await engine.call('series_data',{path:a.item.virtualPath,column:a.col,start:'2026-04-30T23:30:00',end:'2026-05-01T00:00:00',end_exclusive:true,max_gap_seconds:900})).statistics;});
 verify('gap then valid interval clipped exactly at end',gap.valid_support_seconds,900);verify('half-open end excludes sample but not interval support',gap.valid_count,1);verify('half-open sample maximum not end spike',gap.maximum,.3);
 await route('reports','report-generation');
 const builder=page.locator('#pwReportBuilderSurface');await builder.locator('#reportYear').fill('2026');
 const pending=page.waitForEvent('download',{timeout:180000});await builder.getByRole('button',{name:'Export four-period report',exact:true}).click();const fileDownload=await pending;
 const html=await fs.readFile(await fileDownload.path(),'utf8');
 const payloads=await page.evaluate(html=>{const d=new DOMParser().parseFromString(html,'text/html');return [...d.querySelectorAll('.report-page')].map(section=>{const s=section.querySelector('script[type="application/json"]');return {title:section.querySelector('h2')?.textContent,caption:section.querySelector('figcaption')?.textContent??'',payload:s?JSON.parse(s.textContent):null};}).filter(x=>x.payload);},html);
 const bounds=[['2026-01-01T00:00:00','2027-01-01T00:00:00'],['2026-01-01T00:00:00','2026-05-01T00:00:00'],['2026-05-01T00:00:00','2026-09-01T00:00:00'],['2026-09-01T00:00:00','2027-01-01T00:00:00']];
 const expected=bounds.map(([a,b])=>samples.filter(([t])=>t>=a&&t<b));
 verify('four emitted report sections',payloads.length,4);
 verify('generation timestamp has explicit UTC offset',/Generated [^<]*Z \(UTC\)/.test(html),true);
 for(let i=0;i<4;i++){
  const {payload,caption}=payloads[i]??{},trace=payload?.data.find(t=>t.name?.startsWith('Observed')),table=payload?.data.find(t=>t.type==='table');
  const expectedVals=expected[i].map(x=>x[1]); const actualT=trace?.x?.filter(x=>x!==null)??[];
  verify('period '+i+' exact source timestamp ownership',JSON.stringify(actualT),JSON.stringify(expected[i].map(x=>x[0])));
  verify('period '+i+' actual emitted observed count',trace?.y?.filter(Number.isFinite).length,expectedVals.length);
  const headers=table?.header?.values??[],values=table?.cells?.values??[],seriesIndex=values[0]?.findIndex(x=>x.includes('Observed'))??-1;
  const read=label=>values[headers.indexOf(label)]?.[seriesIndex];
  const close=(a,b)=>Math.abs(Number(a)-b)<=.001;
  verify('period '+i+' actual emitted observed maximum',close(read('Max'),Math.max(...expectedVals)),true);
  verify('period '+i+' actual emitted observed mean',close(read('Sample avg.'),expectedVals.reduce((x,y)=>x+y,0)/expectedVals.length),true);
  verify('period '+i+' visible native sample count column',Number(read('Samples')),expectedVals.length);
  verify('period '+i+' explicitly distinguishes valid interval support',headers.includes('Valid support'),true);
  verify('period '+i+' sparse support explicitly partial',String(read('Valid support')).includes('Partial'),true);
  verify('period '+i+' depth total not applicable',read('Total'),'N/A');
  verify('period '+i+' sample mean not time-weighted',caption.includes('arithmetic sample mean, not time-weighted'),true);
  verify('period '+i+' states half-open model-clock bounds',caption.includes('start inclusive')&&caption.includes('end exclusive')&&caption.includes(bounds[i][0])&&caption.includes(bounds[i][1]),true);
  verify('period '+i+' no redundant time title over table',Object.entries(payload.layout).filter(([key])=>/^xaxis\d*$/.test(key)).every(([,axis])=>!axis.title?.text),true);
 }
 const root=process.env.ICM_EVIDENCE_DIR||'./test-results';await fs.mkdir(root,{recursive:true});
 await fs.writeFile(root+'/four-period.html',html);await fs.writeFile(root+'/four-period-payload.json',JSON.stringify({expected,payloads,single,gap},null,2));
 const reportPage=await context.newPage();await reportPage.setContent(html);await reportPage.locator('#period-graph-0').waitFor();await reportPage.waitForFunction(()=>document.querySelector('#period-graph-0')?.data?.some(t=>t.type==='table'));await reportPage.locator('#period-graph-0').scrollIntoViewIfNeeded();await reportPage.screenshot({path:root+'/four-period-full-year.png'});if(engine==='chromium'){const pdf=await reportPage.pdf({format:'A4',landscape:true,printBackground:true,preferCSSPageSize:true});await fs.writeFile(root+'/four-period.pdf',pdf);verify('browser generated actual four-period PDF',pdf.subarray(0,5).toString(),'%PDF-');verify('four periods fit four A4 sheets without title-only or blank page',pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)?.length,4);}await reportPage.close();
 assert.deepEqual(errors,[]);guard.assertClean();assert.deepEqual(failures,[]);console.log('FOUR_PERIOD_BOUNDARY_PASS '+engine);
}finally{await browser.close();}
