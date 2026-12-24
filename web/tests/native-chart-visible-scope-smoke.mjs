// Actual browser chart viewport scope diagnostic, independent of large export performance.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {chromium,firefox} from 'playwright';
import {browserLaunchOptions,browserContextOptions} from './browser-environment.mjs';
import {installPrivacyGuard} from './privacy-network.mjs';
const name=process.env.ICM_BROWSER||'chromium',base=process.env.ICM_BASE_URL,root=process.env.ICM_EVIDENCE_DIR;
const launch=browserLaunchOptions();if(name==='firefox')launch.firefoxUserPrefs={'app.update.enabled':false,'app.update.auto':false,'app.update.background.enabled':false,'app.update.service.enabled':false};
const browser=await {chromium,firefox}[name].launch(launch);
try{
 const ctx=await browser.newContext({...browserContextOptions(),viewport:{width:Number(process.env.ICM_VIEWPORT_WIDTH||900),height:900},acceptDownloads:true}),page=await ctx.newPage(),guard=installPrivacyGuard(ctx,base,{canaries:['SYNTHETIC-MALFORMED-TIME']}),errors=[];page.on('pageerror',e=>errors.push(e.message));await guard.navigate(page,base);await fs.mkdir(root,{recursive:true});page.setDefaultTimeout(180000);
 const start=Date.UTC(2026,0,1),clock=i=>new Date(start+i*60000).toISOString().slice(0,19);
 const inspect=async(label)=>console.log(label,JSON.stringify(await page.evaluate(()=>({graph:document.getElementById('timeChart')?.layout?.xaxis?.range,full:document.getElementById('timeChart')?._fullLayout?.xaxis?.range,ui:__ICM_WORKBENCH__.uiV2.graphRange,gen:__ICM_WORKBENCH__.uiV2.graphGeneration,settled:__ICM_WORKBENCH__.uiV2.graphExportGeneration,timer:!!__ICM_WORKBENCH__.uiV2.graphTimer,refresh:__ICM_WORKBENCH__.uiV2.graphRefreshing,scope:document.getElementById('v2NativeExportScope')?.value,status:document.getElementById('v2NativeExportStatus')?.textContent,sources:document.getElementById('v2NativeExportSources')?.textContent}))));
 const ready=()=>page.waitForFunction(()=>!document.getElementById('v2ExportNativeData').disabled,null,{timeout:600000});
 await page.evaluate(()=>__ICM_PRECISION_WORKBENCH__.navigate('data','time-series',true));
 await page.setInputFiles('#fileInput',{name:'Native-chart-small.csv',mimeType:'text/csv',buffer:Buffer.from(['Timestamp,Depth (m)',...Array.from({length:101},(_,i)=>clock(i)+','+i)].join('\n'))});
 await page.waitForFunction(()=>__ICM_WORKBENCH__.stateSummary().readyFiles===1&&!document.body.classList.contains('operation-busy'),null,{timeout:600000});
 const obs=await page.locator('#observedSelect option').filter({hasText:'Native-chart-small'}).first().getAttribute('value');
 await page.selectOption('#observedSelect',obs);await page.locator('#applyMappingBtn').click();await ready();await inspect('initial');
 const open=async()=>{await page.locator('#v2ExportNativeData').click();const d=page.getByRole('dialog',{name:'Export native chart data'});await d.waitFor();await page.waitForFunction(()=>!document.getElementById('v2NativeDownload').disabled,null,{timeout:180000});return d};
 let d=await open();await inspect('before draft change');
 await page.evaluate(()=>{document.getElementById('observedSelect').value='';document.getElementById('observedSelect').dispatchEvent(new Event('change',{bubbles:true}));});
 await d.getByRole('button',{name:'Download CSV',exact:true}).click();await page.waitForFunction(()=>/changed.*No file created/.test(document.getElementById('v2NativeExportStatus').textContent));await d.getByRole('button',{name:'Close',exact:true}).click();
 await page.selectOption('#observedSelect',obs);await page.locator('#applyMappingBtn').click();
 await inspect('immediate remap action');await ready();await inspect('after remap');
 await page.evaluate(([a,b])=>Plotly.relayout('timeChart',{'xaxis.range':[a,b]}),[clock(0),clock(20)]);await inspect('after relayout requested');
 await page.waitForFunction(()=>!__ICM_WORKBENCH__.uiV2.graphRefreshing&&!__ICM_WORKBENCH__.uiV2.graphTimer&&!document.getElementById('v2ExportNativeData').disabled,null,{timeout:180000});await inspect('settled viewport');
 d=await open();await page.selectOption('#v2NativeExportScope','visible');await page.waitForFunction(()=>!document.getElementById('v2NativeDownload').disabled,null,{timeout:180000});await inspect('visible sheet');await page.screenshot({path:root+'/visible-scope.png'});
 const pending=page.waitForEvent('download');await d.getByRole('button',{name:'Download CSV',exact:true}).click();const download=await pending;await download.saveAs(root+'/visible.csv');
 const csv=await fs.readFile(root+'/visible.csv','utf8');const rows=csv.split(/\r?\n/).filter(Boolean);console.log('actual CSV rows',rows.length-1);assert.equal(rows.length-1,21);
 await d.getByRole('button',{name:'Close',exact:true}).click();
 d=await open();await page.selectOption('#v2NativeExportScope','visible');await page.waitForFunction(()=>!document.getElementById('v2NativeDownload').disabled);
 await page.evaluate(bad=>{const original=engine.call;window.__receiptOriginal=original;engine.call=async function(method,args,...rest){const packet=await original.call(this,method,args,...rest);if(method==='series_export_page'&&args.limit===4096&&packet.rows.length){packet.rows.at(-1).timestamp=bad;}return packet;};},clock(99));
 let wrong=0;const listener=()=>wrong++;page.on('download',listener);
 await d.getByRole('button',{name:'Download CSV',exact:true}).click();
 await page.waitForFunction(()=>/Download requested|No file created|not downloaded/i.test(document.getElementById('v2NativeExportStatus').textContent));
 const status=await page.locator('#v2NativeExportStatus').innerText();await page.screenshot({path:root+'/receipt-mismatch.png'});
 await page.evaluate(()=>{engine.call=window.__receiptOriginal;delete window.__receiptOriginal;});page.off('download',listener);
 console.log('receipt mismatch',JSON.stringify({wrong,status}));
 assert.match(status,/mismatch.*not downloaded|mismatch.*No file created/i);
 assert.equal(wrong,0);
 assert.match(download.suggestedFilename(),/visible-21rows\.csv$/);
 console.log('PASS T2 wrong-file withheld and intended filename scope/count');
 const alert=d.locator('#v2NativeMismatch');assert.equal(await alert.getAttribute('role'),'alert');assert.equal(await alert.isVisible(),true);
 assert.match(await alert.innerText(),/Promised[\s\S]*Generated/);assert.match(await alert.innerText(),/21[\s\S]*2026-01-01T00:20/);
 assert.match(await alert.innerText(),/2026-01-01T01:39/);assert.match(await alert.innerText(),/Scope SHA-256 [a-f0-9]{12}/);
 assert.equal(await page.evaluate(()=>document.activeElement?.id),'v2NativeMismatchTitle');
 assert.equal(await page.locator('#v2NativeExportSources').isVisible(),false);assert.equal(await alert.locator('.scope-receipt-difference').count(),1);
 assert.match(await alert.locator('.scope-receipt-difference').getAttribute('aria-label'),/differs from promised/);
 console.log('PASS T2 mismatch structured bounds/count, scope fingerprint and focused error heading');
 if(name==='chromium'){
   await ctx.grantPermissions(['clipboard-read','clipboard-write']);
   await d.getByRole('button',{name:'Copy diagnostics',exact:true}).click();
   const diagnostic=JSON.parse(await page.evaluate(()=>navigator.clipboard.readText()));
   assert.equal(diagnostic.promised.records,'21');assert.equal(diagnostic.generated.lastReturned,clock(99));
   assert.equal(diagnostic.status,'withheld; no file created');
   assert.ok(!JSON.stringify(diagnostic).includes('Native-chart-small'));assert.ok(!('values' in diagnostic));
   assert.match(await page.locator('#v2NativeExportStatus').innerText(),/copied to local clipboard/);
   console.log('PASS T2 explicit local diagnostics copy, no filenames/raw values');
 }
 assert.equal(await d.getByRole('button',{name:'Download CSV',exact:true}).count(),0);
 const retry=d.getByRole('button',{name:'Retry current scope',exact:true});assert.equal(await retry.isEnabled(),true);
 let interim=0;const interimListener=()=>interim++;page.on('download',interimListener);
 await retry.click();await page.waitForFunction(()=>document.getElementById('v2NativeDownload').textContent==='Download CSV'&&!document.getElementById('v2NativeDownload').disabled);
 assert.equal(interim,0);assert.equal(await alert.isVisible(),false);assert.match(await page.locator('#v2NativeExportStatus').innerText(),/21 native records/);
 await page.screenshot({path:root+'/fresh-retry-receipt.png'});console.log('PASS T2 retry recounted current scope before separate download');
 const retryPending=page.waitForEvent('download');await d.getByRole('button',{name:'Download CSV',exact:true}).click();const retryDownload=await retryPending;
 await retryDownload.saveAs(root+'/retry-visible.csv');assert.match(retryDownload.suggestedFilename(),/visible-21rows\.csv$/);
 assert.equal((await fs.readFile(root+'/retry-visible.csv','utf8')),csv);assert.equal(interim,1);page.off('download',interimListener);
 await d.getByRole('button',{name:'Close',exact:true}).click();assert.equal(await page.evaluate(()=>document.activeElement?.id),'v2ExportNativeData');
 console.log('PASS T2 exact retry bytes, one explicit download, focus returned to Export');
 const injectReceiptFault=async fault=>page.evaluate(fault=>{
   const original=engine.call;
   window.restoreNativeExportEngine=()=>{engine.call=original;};
   engine.call=async function(method,args,...rest){
     const result=await original.call(this,method,args,...rest);
     if(method!=='series_export_page')return result;
     if(fault==='profile'&&args.limit===16)result.count=-1;
     if(args.limit===4096){
       if(fault==='row')result.rows.at(-1).timestamp='SYNTHETIC-MALFORMED-TIME';
       if(fault==='metadata')result.recorded_end='SYNTHETIC-MALFORMED-TIME';
       if(fault==='transport')throw Error('Synthetic transport error');
       if(fault==='cancel')await new Promise(resolve=>{window.releaseNativeExportPage=resolve;});
     }
     return result;
   };
 },fault);
 const restoreReceiptEngine=()=>page.evaluate(()=>window.restoreNativeExportEngine());
 const openVisible=async()=>{
   const sheet=await open();
   await sheet.locator('#v2NativeExportScope').selectOption('visible');
   await page.waitForFunction(()=>!document.getElementById('v2NativeDownload').disabled);
   return sheet;
 };
 let downloads=0;
 page.on('download',()=>downloads++);
 for(const [fault,kind,message] of [
   ['row','invalid-row-time',/generated record has an invalid timestamp/],
   ['metadata','invalid-metadata-time',/metadata has an invalid timestamp/],
 ]){
   d=await openVisible();
   await injectReceiptFault(fault);
   await d.getByRole('button',{name:'Download CSV',exact:true}).press('Enter');
   await alert.waitFor();
   assert.match(await alert.innerText(),message);
   assert.match(await alert.innerText(),/21[\s\S]*Scope SHA-256|Scope SHA-256[\s\S]*21/);
   if(fault==='row')assert.match(await alert.innerText(),/Last recorded timestamp[\s\S]*Unavailable/);
   assert.doesNotMatch(await alert.innerText(),/SYNTHETIC-MALFORMED-TIME/);
   assert.equal(await page.evaluate(()=>document.activeElement?.id),'v2NativeMismatchTitle');
   assert.equal(downloads,0);
   if(name==='chromium'){
     await d.getByRole('button',{name:'Copy diagnostics'}).click();
     const copied=await page.evaluate(()=>navigator.clipboard.readText());
     assert.equal(JSON.parse(copied).fault,kind);
     assert.doesNotMatch(copied,/SYNTHETIC-MALFORMED-TIME/);
     assert.equal(await d.locator('#v2NativeExportStatus').getAttribute('role'),'status');
   }
   await page.screenshot({path:root+'/malformed-'+fault+'.png'});
   await restoreReceiptEngine();
   await d.getByRole('button',{name:'Retry current scope'}).press('Enter');
   await page.waitForFunction(()=>document.activeElement?.id==='v2NativeDownload'&&!document.activeElement.disabled&&document.activeElement.textContent==='Download CSV');
   assert.equal(downloads,0);
   assert.match(await d.locator('#v2NativeExportStatus').innerText(),/21 native records/);
   if(fault==='metadata'){
     const save=page.waitForEvent('download');
     await d.getByRole('button',{name:'Download CSV',exact:true}).press('Enter');
     const recovered=await save;
     await recovered.saveAs(root+'/malformed-retry.csv');
     assert.equal(await fs.readFile(root+'/malformed-retry.csv','utf8'),csv);
     assert.equal(downloads,1);
   }
   await d.getByRole('button',{name:'Close',exact:true}).click();
   console.log('PASS P03 malformed generated '+fault+' receipt, keyboard recount and withheld download');
 }
 d=await openVisible();
 await injectReceiptFault('profile');
 await d.locator('#v2NativeExportScope').selectOption('applied');
 await alert.waitFor();
 assert.match(await alert.innerText(),/count or basis unconfirmed/i);
 assert.match(await alert.innerText(),/No returned cohort was confirmed/);
 assert.equal(await page.evaluate(()=>document.activeElement?.id),'v2NativeMismatchTitle');
 await restoreReceiptEngine();
 await d.getByRole('button',{name:'Retry current scope'}).press('Enter');
 await page.waitForFunction(()=>!document.getElementById('v2NativeDownload').disabled);
 assert.match(await d.locator('#v2NativeExportStatus').innerText(),/101 native records/);
 assert.equal(downloads,1);
 await d.getByRole('button',{name:'Close',exact:true}).click();
 console.log('PASS P03 invalid initial count recovers without inventing a cohort');
 d=await openVisible();
 await injectReceiptFault('row');
 await d.getByRole('button',{name:'Download CSV',exact:true}).click();
 await alert.waitFor();
 await restoreReceiptEngine();
 await page.evaluate(()=>{__ICM_WORKBENCH__.uiV2.graphGeneration++;});
 await d.getByRole('button',{name:'Retry current scope'}).click();
 await page.waitForFunction(()=>document.getElementById('v2NativeExportStatus').role==='status'&&document.activeElement?.id==='v2NativeExportStatus');
 assert.equal(await d.locator('#v2NativeDownload').isDisabled(),true);
 assert.equal(downloads,1);
 await page.evaluate(()=>{__ICM_WORKBENCH__.uiV2.graphGeneration--;});
 await d.getByRole('button',{name:'Close',exact:true}).click();
 console.log('PASS P03 stale retry refuses download and focuses live feedback');
 for(const fault of ['transport','cancel']){
   d=await openVisible();
   await injectReceiptFault(fault);
   await d.getByRole('button',{name:'Download CSV',exact:true}).click();
   if(fault==='cancel'){
     await page.waitForFunction(()=>typeof window.releaseNativeExportPage==='function');
     await d.getByRole('button',{name:'Cancel export'}).click();
     await page.evaluate(()=>window.releaseNativeExportPage());
   }
   await d.getByRole('button',{name:'Close',exact:true}).waitFor();
   assert.match(await d.locator('#v2NativeExportStatus').innerText(),fault==='cancel'?/cancelled.*No file created/i:/Synthetic transport error/);
   assert.equal(await alert.isVisible(),false);
   assert.equal(downloads,1);
   await restoreReceiptEngine();
   await d.getByRole('button',{name:'Close',exact:true}).click();
   console.log('PASS P03 '+fault+' remains distinct from receipt validation');
 }
 guard.assertClean();assert.deepEqual(errors,[]);console.log('NATIVE_CHART_VISIBLE_SCOPE_PASS '+name);
}finally{await browser.close();}
