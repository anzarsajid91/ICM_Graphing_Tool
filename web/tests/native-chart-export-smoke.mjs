// R11 actual browser-local native chart CSV; no Plotly display-data substitution.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {chromium,firefox} from 'playwright';
import {browserLaunchOptions,browserContextOptions} from './browser-environment.mjs';
import {installPrivacyGuard} from './privacy-network.mjs';
const base=process.env.ICM_BASE_URL,root=process.env.ICM_EVIDENCE_DIR,browserName=process.env.ICM_BROWSER||'chromium';
const launch=browserLaunchOptions();if(browserName==='firefox')launch.firefoxUserPrefs={'app.update.enabled':false,'app.update.auto':false,'app.update.background.enabled':false,'app.update.service.enabled':false};
const browser=await {chromium,firefox}[browserName].launch(launch),failures=[];
const verify=(name,actual,expected)=>{const pass=Object.is(actual,expected);console.log(JSON.stringify({name,actual,expected,pass}));if(!pass)failures.push(name);};
function parseCsv(text){
 const rows=[];let row=[],part='',quoted=false;
 for(let i=0;i<text.length;i++){const c=text[i];if(c==='"'){if(quoted&&text[i+1]==='"'){part+='"';i++;}else quoted=!quoted;}else if(c===','&&!quoted){row.push(part);part='';}else if(c==='\n'&&!quoted){row.push(part.replace(/\r$/,''));rows.push(row);row=[];part='';}else part+=c;}
 row.push(part.replace(/\r$/,''));if(row.some(Boolean))rows.push(row);
 const headers=rows.shift();return rows.map(r=>Object.fromEntries(headers.map((h,i)=>[h,r[i]])));
}
try{
 const ctx=await browser.newContext({...browserContextOptions(),viewport:{width:900,height:900},acceptDownloads:true}),page=await ctx.newPage(),guard=installPrivacyGuard(ctx,base),errors=[];
 page.on('pageerror',e=>errors.push(e.message));await guard.navigate(page,base);page.setDefaultTimeout(180000);await fs.mkdir(root,{recursive:true});
 assert.equal(await page.locator('meta[name=icm-build-sha]').getAttribute('content'),process.env.GITHUB_SHA);
 await page.evaluate(()=>__ICM_PRECISION_WORKBENCH__.navigate('data','time-series',true));
 const n=32003,start=Date.UTC(2026,0,1),clock=i=>new Date(start+i*60000).toISOString().slice(0,19),lines=['Timestamp,Depth (m)'];
 for(let i=0;i<n;i++)lines.push(clock(i)+','+(i===10?'':i===123?-1.25:i===n-1?999.125:i%10));
 lines.push(clock(5)+',4.125');
 await page.setInputFiles('#fileInput',{name:'Native-chart-synthetic.csv',mimeType:'text/csv',buffer:Buffer.from(lines.join('\n'))});
 await page.waitForFunction(()=>__ICM_WORKBENCH__.stateSummary().readyFiles===1&&!document.body.classList.contains('operation-busy'),null,{timeout:600000});
 const obs=await page.locator('#observedSelect option').filter({hasText:'Native-chart-synthetic'}).first().getAttribute('value');await page.selectOption('#observedSelect',obs);
 await page.evaluate(([start,end])=>addExclusionRow({start,end,reason:'Synthetic quality exception',scope:'observed',enabled:true}),[clock(9),clock(12)]);
 await page.locator('#applyMappingBtn').click();
 const exportBtn=page.locator('#v2ExportNativeData');await page.waitForFunction(()=>!document.getElementById('v2ExportNativeData').disabled,null,{timeout:600000});
 verify('current mapped chart export enabled',await exportBtn.isEnabled(),true);
 verify('graph adaptive display does not plot every recorded point',await page.evaluate(()=>__ICM_WORKBENCH__.lastGraphPointCounts.observed.shown<__ICM_WORKBENCH__.lastGraphPointCounts.observed.raw),true);
 const open=async()=>{await exportBtn.click();const d=page.getByRole('dialog',{name:'Export native chart data'});await d.waitFor();await page.waitForFunction(()=>!document.getElementById('v2NativeDownload').disabled,null,{timeout:180000});return d;};
 let d=await open();
 verify('sheet exact native record count',/32,003 native records/.test(await page.locator('#v2NativeExportStatus').innerText()),true);
 verify('sheet reports explicit native source bounds',await page.locator('#v2NativeExportSources').innerText().then(t=>t.includes(clock(0))&&t.includes(clock(n-1))&&t.includes('inclusive')),true);
 verify('sheet does not pretend exact size',/estimated .*MiB · estimate only/.test(await page.locator('#v2NativeExportStatus').innerText()),true);
 await page.screenshot({path:root+'/native-chart-export-sheet.png'});
 const pending=page.waitForEvent('download',{timeout:300000});await d.getByRole('button',{name:'Download CSV',exact:true}).click();const got=await pending;
 const csv=await fs.readFile(await got.path(),'utf8');await fs.writeFile(root+'/native-chart.csv',csv);
 const rows=parseCsv(csv);
 verify('actual CSV native full record count',rows.length,n);
 verify('actual CSV retained cohort explicitly discloses duplicate',rows.every(r=>Number(r.parsed_source_rows)===n+1&&Number(r.retained_source_timestamps)===n&&Number(r.duplicate_timestamps_reported)===1&&r.source_index_basis.includes('not original file row')),true);
 verify('actual CSV duplicate last source input retained',Number(rows[5].canonical_or_source_value),4.125);
 verify('actual CSV observed final peak retained',Number(rows.at(-1).canonical_or_source_value),999.125);
 verify('actual CSV retains negative numeric value',Number(rows[123].canonical_or_source_value),-1.25);
 verify('actual CSV zero distinct from missing',rows[0].canonical_or_source_value,'0');
 verify('actual CSV missing retained blank and flag',rows[10].canonical_or_source_value===''&&rows[10].missing==='true',true);
 verify('actual CSV excluded row retained with reason',rows[10].excluded==='true'&&rows[10].exclusion_reasons.includes('Synthetic quality exception'),true);
 verify('actual CSV exclusive exclusion end not masked',rows[12].excluded,'false');
 verify('actual CSV not fake gap separator',rows.every(r=>r.model_clock_timestamp),true);
 verify('actual CSV exact units/source hashes scope',rows.every(r=>r.canonical_unit==='m'&&r.quantity==='depth'&&/^[a-f0-9]{64}$/.test(r.source_sha256)&&/^[a-f0-9]{64}$/.test(r.scope_sha256)),true);
 verify('actual CSV marks development baseline and candidate preview',rows.every(r=>r.build_basis.includes('not release-approved')&&/^[a-f0-9]{64}$/.test(r.candidate_preview_sha256)),true);
 verify('actual CSV schema names source model clock and qualification',rows.every(r=>r.bounds==='inclusive recorded bounds'&&r.qualification.includes('not an engineering approval')),true);
 await page.waitForFunction(()=>document.getElementById('v2NativeExportStatus').textContent.includes('Download requested'));
 await page.screenshot({path:root+'/native-chart-export-complete.png'});await d.getByRole('button',{name:'Close',exact:true}).click();
 // Actual bounded page RPC held at its response boundary for deterministic
 // cancel. The native engine still executes the real page, no fake results.
 d=await open();let unexpected=0;page.on('download',()=>unexpected++);
 await page.evaluate(()=>{window.__realChartCall=engine.call;engine.call=async function(name,args,...rest){const value=await window.__realChartCall.call(this,name,args,...rest);if(name==='series_export_page'&&args.limit===4096){window.__chartPageHeld=true;await new Promise(resolve=>window.__releaseChartPage=resolve);}return value;};});
 await d.getByRole('button',{name:'Download CSV',exact:true}).click();await page.waitForFunction(()=>window.__chartPageHeld===true,null,{timeout:180000});
 await d.getByRole('button',{name:'Cancel export',exact:true}).click();await page.evaluate(()=>{window.__releaseChartPage();engine.call=window.__realChartCall;});await page.waitForFunction(()=>/Export cancelled/.test(document.getElementById('v2NativeExportStatus').textContent));
 verify('cancelled long native export no partial file',unexpected,0);await d.getByRole('button',{name:'Close',exact:true}).click();
 d=await open();
 await page.evaluate(()=>{document.getElementById('observedSelect').value='';document.getElementById('observedSelect').dispatchEvent(new Event('change',{bubbles:true}));});
 await d.getByRole('button',{name:'Download CSV',exact:true}).click();await page.waitForFunction(()=>/changed.*No file created/.test(document.getElementById('v2NativeExportStatus').textContent));
 verify('changed mapping mid-export refuses file',unexpected,0);await d.getByRole('button',{name:'Close',exact:true}).click();
 await page.selectOption('#observedSelect',obs);await page.locator('#applyMappingBtn').click();await page.waitForFunction(()=>!document.getElementById('v2ExportNativeData').disabled,null,{timeout:180000});
 await page.evaluate(([a,b])=>Plotly.relayout('timeChart',{'xaxis.range':[a,b]}),[clock(0),clock(20)]);
 await page.waitForFunction(()=>!__ICM_WORKBENCH__.uiV2.graphRefreshing&&!__ICM_WORKBENCH__.uiV2.graphTimer&&!document.getElementById('v2ExportNativeData').disabled,null,{timeout:180000});
 d=await open();await page.selectOption('#v2NativeExportScope','visible');await page.waitForFunction(()=>!document.getElementById('v2NativeDownload').disabled,null,{timeout:180000});
 console.log('actual visible sheet '+JSON.stringify(await page.evaluate(()=>({graph:document.getElementById('timeChart').layout.xaxis.range,ui:__ICM_WORKBENCH__.uiV2.graphRange,status:document.getElementById('v2NativeExportStatus').textContent,sources:document.getElementById('v2NativeExportSources').textContent}))));
 verify('visible range exact 21 native records',/21 native records/.test(await page.locator('#v2NativeExportStatus').innerText()),true);
 const visible=page.waitForEvent('download',{timeout:180000});await d.getByRole('button',{name:'Download CSV',exact:true}).click();const vis=await visible;const vb=await fs.readFile(await vis.path(),'utf8');await fs.writeFile(root+'/native-chart-visible.csv',vb);
 const vr=parseCsv(vb);verify('visible CSV exact 21 inclusive recorded samples',vr.length,21);verify('visible CSV endpoints exact',vr[0]?.model_clock_timestamp+' '+vr.at(-1)?.model_clock_timestamp,clock(0)+' '+clock(20));
 assert.deepEqual(errors,[]);guard.assertClean();assert.deepEqual(failures,[]);console.log('NATIVE_CHART_CSV_PASS '+browserName);
}finally{await browser.close();}
