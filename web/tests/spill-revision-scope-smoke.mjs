// Actual isolated, independent Spill threshold revision capture/replay.
// No synthetic screenshot assertion substitutes for the local worker result.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {chromium,firefox} from 'playwright';
import {browserLaunchOptions,browserContextOptions} from './browser-environment.mjs';
import {installPrivacyGuard} from './privacy-network.mjs';
const engine=process.env.ICM_BROWSER||'chromium',base=process.env.ICM_BASE_URL||'http://127.0.0.1:8137/';
const browser=await {chromium,firefox}[engine].launch(browserLaunchOptions());
const failures=[];
const verify=(name,actual,expected)=>{const pass=Object.is(actual,expected);console.log(JSON.stringify({name,actual,expected,pass}));if(!pass)failures.push(name);};
try{
 const context=await browser.newContext({...browserContextOptions(),viewport:{width:1440,height:1000},acceptDownloads:true});
 const page=await context.newPage(),guard=installPrivacyGuard(context,base),errors=[];
 page.on('pageerror',e=>errors.push(e.message));await guard.navigate(page,base);
 const route=(workspace,subpage)=>page.evaluate(([w,s])=>__ICM_PRECISION_WORKBENCH__.navigate(w,s,true),[workspace,subpage]);
 await route('data','time-series');
 const source=['Timestamp,Depth (m),Hydra Bench fixed model clock',...[0,1,1,0,0].map((v,i)=>'2026-01-05T00:'+String(i*5).padStart(2,'0')+':00,'+v+',synthetic-clock')].join('\n');
 await page.setInputFiles('#fileInput',{name:'Observed-Synthetic-CSO.csv',mimeType:'text/csv',buffer:Buffer.from(source)});
 await page.waitForFunction(()=>__ICM_WORKBENCH__.stateSummary().readyFiles===1,null,{timeout:180000});
 const obs=await page.locator('#observedSelect option').filter({hasText:'Observed-Synthetic-CSO'}).first().getAttribute('value');
 await page.selectOption('#observedSelect',obs);await page.locator('#applyMappingBtn').click();
 const revision=page.locator('#tab-assessment-revision'),button=n=>revision.getByRole('button',{name:n,exact:true});
 const status=pattern=>revision.locator('#hbAssessmentStatus').filter({hasText:pattern}).waitFor();
 const open=async()=>{await page.locator('button[data-workspace="reports"]').click();await page.getByRole('tab',{name:'Revision comparison',exact:true}).click();await revision.getByLabel('Revision name',{exact:true}).waitFor();};
 const read=async n=>{const pending=page.waitForEvent('download');await button(n).click();const file=await pending;return {filename:file.suggestedFilename(),body:await fs.readFile(await file.path(),'utf8')};};
 const capture=async(side,label)=>{await open();await revision.getByLabel('Revision name',{exact:true}).fill(label);await button('Capture '+side).click();await status(new RegExp(side[0].toUpperCase()+side.slice(1)+' assessment captured'));return read('Download '+side+' snapshot');};
 async function calculate(threshold,count){
  await route('spills','assessment');await page.locator('#obsThreshold').fill(String(threshold));await page.locator('#runSpillsBtn').click();
  await page.waitForFunction(({threshold,count})=>state.spillSnapshot?.signature===spillInputSignature()&&state.spillSnapshot.results.observed?.threshold===threshold&&state.spillSnapshot.results.observed?.total_spill_count===count,{threshold,count},{timeout:120000});
 }
 await calculate(.5,1);const first=await capture('baseline','Threshold 0.5 m');
 await calculate(1.5,0);const second=await capture('proposed','Threshold 1.5 m');
 const a=JSON.parse(first.body),b=JSON.parse(second.body),rec=p=>p.records.find(r=>r.id.startsWith('spill:observed:'));
 const field=(r,group,key)=>r[group].find(f=>f.key===key)?.value;
 verify('independent raw first count retained',field(rec(a),'results','12/24 count'),1);
 verify('independent raw second count retained',field(rec(b),'results','12/24 count'),0);
 verify('first independent recorded evidence not DRAFT',/DRAFT/.test(first.filename),false);
 verify('second independent recorded evidence not DRAFT',/DRAFT/.test(second.filename),false);
 await button('Compare assessment snapshots').click();await status(/Compared Threshold 0.5 m/);
 const comparison=await read('Download revision audit CSV');
 verify('changed threshold revision withheld as DRAFT',/DRAFT/.test(comparison.filename),true);
 const evaluated=await page.evaluate(([a,b])=>HydraAssessmentRevision.compareSnapshots(HydraAssessmentRevision.readSnapshot(JSON.stringify(a)),HydraAssessmentRevision.readSnapshot(JSON.stringify(b))),[a,b]);
 const count=evaluated.find(r=>r.group==='Result'&&r.field==='12/24 count'),duration=evaluated.find(r=>r.group==='Result'&&r.field==='Physical duration');
 verify('count comparison withheld across trigger change',count.status,'Not comparable');
 verify('duration comparison withheld across trigger change',duration.status,'Not comparable');
 verify('count raw values preserved in review',count.baseline===1&&count.current===0,true);
 verify('actual downloaded CSV retains raw 1/0 and withholds count',comparison.body.includes('"12/24 count","1","0","Not comparable"'),true);
 verify('actual downloaded CSV retains both raw durations',comparison.body.includes('"Physical duration","0.16666666666666666 h","0 h","Not comparable"'),true);
 const upload=(side,packet)=>revision.getByLabel('Open '+side+' snapshot',{exact:true}).setInputFiles({name:'synthetic-'+side+'.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(packet))});
 await upload('proposed',a);await status(/Proposed snapshot opened locally/);await button('Compare assessment snapshots').click();
 const same=await read('Download revision audit CSV');verify('unchanged exact independent spill basis current',/DRAFT/.test(same.filename),false);
 verify('captured actual current timestamp policy',a.timestamp_record_policy,'stable-original-last-retained-v1');
 const historical=structuredClone(a);historical.name='Legacy timestamp policy';delete historical.timestamp_record_policy;
 await upload('proposed',historical);await status(/Proposed snapshot opened locally/);await button('Compare assessment snapshots').click();
 const historicalAudit=await read('Download revision audit CSV');verify('legacy timestamp policy withheld as DRAFT',/DRAFT/.test(historicalAudit.filename),true);
 verify('legacy raw count retained and reason explicit',/Historical timestamp retention policy/i.test(historicalAudit.body)&&historicalAudit.body.includes('"12/24 count","1","1","Not comparable"'),true);
 const legacy=structuredClone(a);legacy.name='Legacy missing spill threshold basis';
 const r=rec(legacy);r.basis=r.basis.filter(f=>!['Spill source identity','Hydraulic threshold basis','Source-specific exclusions','Count basis'].includes(f.key));
 await upload('proposed',legacy);await status(/Proposed snapshot opened locally/);await button('Compare assessment snapshots').click();
 const legacyAudit=await read('Download revision audit CSV');verify('legacy missing exact spill basis withheld as DRAFT',/DRAFT/.test(legacyAudit.filename),true);
 const tampered=structuredClone(a);tampered.name='Contradictory support state';
 const tamperedRecord=rec(tampered);const get=key=>tamperedRecord.basis.find(f=>f.key===key);
 if(get('Requested time')){get('Unknown time').value=.1;get('Valid time').value=get('Requested time').value-.1;}
 await upload('proposed',tampered);await status(/Proposed snapshot opened locally/);await button('Compare assessment snapshots').click();
 const contradictory=await read('Download revision audit CSV');verify('contradictory definitive coverage withheld as DRAFT',/DRAFT/.test(contradictory.filename),true);
 verify('actual audit explains incomplete or inconsistent support',/count support incomplete or inconsistent/i.test(contradictory.body),true);
 const root=process.env.ICM_EVIDENCE_DIR||'./test-results';await fs.mkdir(root,{recursive:true});
 for(const [name,body] of [['first.json',first.body],['second.json',second.body],['changed-threshold.csv',comparison.body],['same-threshold.csv',same.body],['legacy-timestamp.csv',historicalAudit.body],['legacy.csv',legacyAudit.body],['contradictory-support.csv',contradictory.body],['comparability.json',JSON.stringify(evaluated,null,2)]]) await fs.writeFile(root+'/'+name,body);
 assert.deepEqual(errors,[]);guard.assertClean();assert.deepEqual(failures,[]);console.log('SPILL_REVISION_SCOPE_PASS '+engine);
}finally{await browser.close();}
