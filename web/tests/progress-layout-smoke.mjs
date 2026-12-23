// Visible chart window is a descriptive subset, not the applied comparison.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {chromium,firefox} from 'playwright';
import {browserLaunchOptions,browserContextOptions} from './browser-environment.mjs';
import {installPrivacyGuard} from './privacy-network.mjs';
const engine=process.env.ICM_BROWSER||'chromium',base=process.env.ICM_BASE_URL||'http://127.0.0.1:8166/';
const browser=await {chromium,firefox}[engine].launch(browserLaunchOptions()),failures=[];
const verify=(name,actual,expected)=>{const pass=Object.is(actual,expected);console.log(JSON.stringify({name,actual,expected,pass}));if(!pass)failures.push(name);};
try{
 const context=await browser.newContext({...browserContextOptions(),viewport:{width:1440,height:1000},acceptDownloads:true});
 const page=await context.newPage(),guard=installPrivacyGuard(context,base),errors=[];
 page.on('pageerror',e=>errors.push(e.message));await guard.navigate(page,base);
 const route=(w,s)=>page.evaluate(([w,s])=>__ICM_PRECISION_WORKBENCH__.navigate(w,s,true),[w,s]);await route('data','time-series');
 const file=(name,values)=>({name,mimeType:'text/csv',buffer:Buffer.from(['Timestamp,Depth (m),Hydra Bench fixed model clock',...values.map((v,i)=>'2026-01-01T00:'+String(i*15).padStart(2,'0')+':00,'+v+',synthetic-clock')].join('\n'))});
 await page.setInputFiles('#fileInput',[file('Observed-period.csv',[.1,.2,.3,.4]),file('Model-period.csv',[.11,.22,.33,.44])]);
 await page.waitForFunction(()=>state.files.size===2&&[...state.files.values()].every(x=>x.status==='ready')&&!document.body.classList.contains('operation-busy'),null,{timeout:180000});
 const option=async(sel,name)=>page.locator(sel+' option').filter({hasText:name}).first().getAttribute('value');
 await page.selectOption('#observedSelect',await option('#observedSelect','Observed-period'));await page.selectOption('#modelSelect',await option('#modelSelect','Model-period'));await page.locator('#applyMappingBtn').click();
 const stats=()=>page.evaluate(()=>{const wb=__ICM_WORKBENCH__,r=wb.lastGraphStatistics?.find(x=>x.role.startsWith('Observed')),chart=document.getElementById('timeChart'),metrics=state.comparisonSnapshot?.results?.[0]?.result;return {graph:r?.statistics,range:wb.lastGraphPeriodSummary?.range,annotations:chart.layout?.annotations?.map(x=>x.text),header:chart.data?.find(x=>x.type==='table')?.header?.values,canonicalText:document.getElementById('v2CalibrationMetricsBody')?.innerText,signature:state.comparisonSnapshot?.signature,current:state.comparisonSnapshot?.signature===comparisonInputSignature(),rmse:metrics?.metrics?.rmse,coverage:metrics?.coverage?.common_support_seconds};});
 await page.waitForFunction(()=>__ICM_WORKBENCH__.lastGraphStatistics?.length>=2&&state.comparisonSnapshot?.signature===comparisonInputSignature(),null,{timeout:120000});
 const result=[];
 for(const width of [1440,1024,900]){
  await page.setViewportSize({width,height:900});
  await page.waitForTimeout(350);
  await page.waitForFunction(()=>!document.body.classList.contains('operation-busy'),null,{timeout:120000});
  await page.locator('#timeChart .legend').first().evaluate(el=>{el.scrollIntoView({block:'center'});window.scrollBy(0,el.getBoundingClientRect().top-120);});
  await page.evaluate(()=>operationUpdate('Running analysis',null,'Synthetic held worker progress presentation fixture'));
  const geometry=await page.evaluate(()=>{const root=document.getElementById('globalOperation'),card=root.querySelector('.global-operation-card'),legend=document.querySelector('#timeChart .legend'),rect=el=>{const b=el.getBoundingClientRect();return {left:b.left,right:b.right,top:b.top,bottom:b.bottom,height:b.height};},a=rect(card),b=rect(legend);return {width:innerWidth,card:a,legend:b,overlap:a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top,
     rootPlacement:root.closest('.topbar')!==null,blur:getComputedStyle(root,'::before').backdropFilter,blurDisplay:getComputedStyle(root,'::before').display,
     cancel:card.querySelector('button').getBoundingClientRect().width>0,queue:card.querySelector('summary').getBoundingClientRect().width>0};});
  result.push(geometry);
  verify(width+' progress in reserved header rather than canvas',geometry.rootPlacement,true);
  verify(width+' progress does not overlap chart legend',geometry.overlap,false);
  verify(width+' no overlay blur of engineering work surface',geometry.blurDisplay==='none'||geometry.blur==='none',true);
  verify(width+' cancel and queue controls retained',geometry.cancel&&geometry.queue,true);
  const root=process.env.ICM_EVIDENCE_DIR||'./test-results';await fs.mkdir(root,{recursive:true});
  await page.screenshot({path:root+'/progress-'+width+'.png'});
  await page.locator('#globalOperation summary').click();verify(width+' queue disclosure works',await page.locator('#globalOperation details').evaluate(el=>el.open),true);
  await page.locator('#globalOperation summary').click();await page.evaluate(()=>operationEnd());
  await page.waitForFunction(()=>document.getElementById('globalOperation').hidden);
 }
 const root=process.env.ICM_EVIDENCE_DIR||'./test-results';await fs.writeFile(root+'/progress-geometry.json',JSON.stringify(result,null,2));
 assert.deepEqual(errors,[]);guard.assertClean();assert.deepEqual(failures,[]);console.log('PROGRESS_LAYOUT_PASS '+engine);
}finally{await browser.close();}
