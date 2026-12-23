// Physical storage evidence must remain independent when flow/level source
// identity changes, even if coverage and threshold are identical.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {chromium,firefox} from 'playwright';
import {browserLaunchOptions,browserContextOptions} from './browser-environment.mjs';
import {installPrivacyGuard} from './privacy-network.mjs';
const engine=process.env.ICM_BROWSER||'chromium',base=process.env.ICM_BASE_URL||'http://127.0.0.1:8145/';
const browser=await {chromium,firefox}[engine].launch(browserLaunchOptions()),failures=[];
const verify=(name,actual,expected)=>{const pass=Object.is(actual,expected);console.log(JSON.stringify({name,actual,expected,pass}));if(!pass)failures.push(name);};
try{
 const context=await browser.newContext({...browserContextOptions(),viewport:{width:1440,height:1000},acceptDownloads:true});
 const page=await context.newPage(),guard=installPrivacyGuard(context,base),errors=[];
 page.on('pageerror',e=>errors.push(e.message));await guard.navigate(page,base);
 const route=(w,s)=>page.evaluate(([w,s])=>__ICM_PRECISION_WORKBENCH__.navigate(w,s,true),[w,s]);
 await route('data','time-series');
 const file=(name,flow)=>({name,mimeType:'text/csv',buffer:Buffer.from('timestamp,Depth (m),Flow (m3/s)\n'+[0,2,2,0,0,0].map((depth,i)=>'2026-01-01T00:'+String(i*2).padStart(2,'0')+':00,'+depth+','+flow).join('\n')+'\n')});
 await page.setInputFiles('#fileInput',[file('Storage-Source-A.csv',.1),file('Storage-Source-B.csv',.2)]);
 await page.waitForFunction(()=>!document.body.classList.contains('operation-busy')&&[...state.files.values()].filter(x=>x.status==='ready').length===2,null,{timeout:180000});
 const source=async(sel,name,quantity)=>page.locator(sel+' option').evaluateAll((options,[name,quantity])=>options.find(o=>o.textContent.includes(name)&&o.textContent.toLowerCase().includes(quantity))?.value,[name,quantity]);
 const run=async name=>{
  await route('spills','storage');await page.selectOption('#storageLevelSelect',await source('#storageLevelSelect','Storage-Source-A','depth'));
  await page.selectOption('#storageFlowSelect',await source('#storageFlowSelect',name,'flow'));
  for(const [sel,unit] of [['#storageLevelUnit','m'],['#storageFlowUnit','m3/s'],['#storageThresholdUnit','m']])await page.selectOption(sel,unit);
  await page.locator('#storageThreshold').fill('1');await page.locator('#targetCount').fill('0');await page.locator('#runStorageBtn').click();
  await page.waitForFunction(()=>state.storage&&state.storageSignature===storageInputSignature()&&!document.body.classList.contains('operation-busy'),null,{timeout:120000});
  return page.evaluate(()=>structuredClone(state.storage));
 };
 const root=process.env.ICM_EVIDENCE_DIR||'./test-results';await fs.mkdir(root,{recursive:true});
 const a=await run('Storage-Source-A');verify('source A raw storage',a.screening[0].required_storage_m3,24);
 await route('reports','report-generation');
 const builder=page.locator('#pwReportBuilderSurface');
 await builder.getByLabel('Report template',{exact:true}).selectOption('spills');
 await builder.getByRole('checkbox',{name:'Full-period time series',exact:true}).uncheck();
 await builder.getByRole('button',{name:'Preview assessment report',exact:true}).click();
 const preview=builder.getByRole('dialog',{name:'Assessment report preview'}),frame=preview.frameLocator('iframe');
 const heading=frame.getByRole('heading',{name:'Storage calculation sheet',exact:true});
 await heading.waitFor();
 const layouts=[];
 for(const width of [1440,1024,900,768]){
   await page.setViewportSize({width,height:900});
   const metrics=await heading.evaluate(el=>({title:el.textContent,viewport:innerHeight,width:innerWidth,body:document.body.scrollHeight}));
   const dialogGeometry=await preview.evaluate(el=>{const r=el.getBoundingClientRect(),frame=el.querySelector('iframe');return {top:r.top,left:r.left,right:r.right,bottom:r.bottom,height:r.height,width:r.width,frameHeight:frame.getBoundingClientRect().height,grid:getComputedStyle(el).gridTemplateRows};});
   layouts.push({width,metrics,dialogGeometry});
   verify(width+' preview document fills ≥80% of dialog',metrics.viewport/dialogGeometry.height>=.8,true);
   verify(width+' dialog fits desktop viewport',dialogGeometry.left>=0&&dialogGeometry.right<=width+1&&dialogGeometry.top>=0&&dialogGeometry.bottom<=901,true);
   await heading.scrollIntoViewIfNeeded();
   await preview.screenshot({path:root+'/storage-preview-'+width+'.png'});
 }
 await fs.writeFile(root+'/responsive-preview-geometry.json',JSON.stringify(layouts,null,2));
 await preview.getByRole('button',{name:'Close',exact:true}).press('Enter');
 verify('keyboard closes preview',await preview.isVisible(),false);
 verify('preview returns keyboard focus to opener',await page.evaluate(()=>document.activeElement?.textContent?.trim()),'Preview assessment report');
 await page.setViewportSize({width:1440,height:1000});
 const revisions=page.locator('#tab-assessment-revision');
 const open=async()=>{await page.locator('button[data-workspace="reports"]').click();await page.getByRole('tab',{name:'Revision comparison',exact:true}).click();await revisions.getByLabel('Revision name',{exact:true}).waitFor();};
 const button=n=>revisions.getByRole('button',{name:n,exact:true});
 const status=p=>revisions.locator('#hbAssessmentStatus').filter({hasText:p}).waitFor();
 const read=async n=>{const d=page.waitForEvent('download');await button(n).click();const f=await d;return {filename:f.suggestedFilename(),body:await fs.readFile(await f.path(),'utf8')};};
 const capture=async(side,label)=>{await open();await revisions.getByLabel('Revision name',{exact:true}).fill(label);await button('Capture '+side).click();await status(new RegExp(side[0].toUpperCase()+side.slice(1)+' assessment captured'));return read('Download '+side+' snapshot');};
 const before=await capture('baseline','Storage source A');
 const b=await run('Storage-Source-B');verify('source B raw storage',b.screening[0].required_storage_m3,48);
 const after=await capture('proposed','Storage source B');
 const snapshots=[before,after].map(x=>JSON.parse(x.body));
 const rows=await page.evaluate(([a,b])=>HydraAssessmentRevision.compareSnapshots(a,b),snapshots);
 const required=rows.find(row=>row.id==='storage:episode:2026'&&row.field==='Required storage');
 verify('distinct flow source change not comparable',required?.status,'Not comparable');
 verify('raw independently valid storage before',required?.baseline,'24 m³');verify('raw independently valid storage after',required?.current,'48 m³');
 await button('Compare assessment snapshots').click();const audit=await read('Download revision audit CSV');verify('actual cross-source audit DRAFT',/DRAFT/.test(audit.filename),true);
 const upload=(side,p)=>revisions.getByLabel('Open '+side+' snapshot',{exact:true}).setInputFiles({name:'synthetic-'+side+'.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(p))});
 await upload('proposed',snapshots[0]);await status(/Proposed snapshot opened locally/);await button('Compare assessment snapshots').click();
 const same=await read('Download revision audit CSV');verify('same exact source snapshot current',/DRAFT/.test(same.filename),false);
 const legacy=structuredClone(snapshots[0]);legacy.name='Legacy unbound episode and calendar';for(const r of legacy.records.filter(r=>r.id.startsWith('storage:')))r.basis=r.basis.filter(f=>f.key!=='Storage source pair');
 await upload('proposed',legacy);await status(/Proposed snapshot opened locally/);await button('Compare assessment snapshots').click();
 const legacyAudit=await read('Download revision audit CSV');verify('legacy source basis absent remains draft',/DRAFT/.test(legacyAudit.filename),true);await fs.writeFile(root+'/legacy-source-audit.csv',legacyAudit.body);
 for(const [n,body] of [['storage-a.json',before.body],['storage-b.json',after.body],['cross-source-audit.csv',audit.body],['same-source-audit.csv',same.body]])await fs.writeFile(root+'/'+n,body);
 assert.deepEqual(errors,[]);guard.assertClean();assert.deepEqual(failures,[]);console.log('STORAGE_REVISION_SOURCE_SCOPE_PASS '+engine);
}finally{await browser.close();}
