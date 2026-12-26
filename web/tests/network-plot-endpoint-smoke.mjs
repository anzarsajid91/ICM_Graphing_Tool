// Actual network asset source graph: calendar half-open, zoom inclusive at
// recorded bounds within the selected year, and no change to native spill result.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {chromium} from 'playwright';
import {browserLaunchOptions,browserContextOptions} from './browser-environment.mjs';
import {installPrivacyGuard} from './privacy-network.mjs';
const base=process.env.ICM_BASE_URL||'http://127.0.0.1:8040/';
const browser=await chromium.launch(browserLaunchOptions()),failures=[];
const verify=(name,actual,expected)=>{const pass=Object.is(actual,expected);console.log(JSON.stringify({name,actual,expected,pass}));if(!pass)failures.push(name);};
try{
 const context=await browser.newContext({...browserContextOptions(),viewport:{width:1440,height:1000}});
 const page=await context.newPage(),guard=installPrivacyGuard(context,base),errors=[];page.on('pageerror',e=>errors.push(e.message));await guard.navigate(page,base);
 const dates=['2025-12-31T23:45:00','2026-01-01T00:00:00','2026-01-01T00:15:00','2026-01-01T00:30:00','2026-12-31T23:45:00','2027-01-01T00:00:00'],values=[0,.1,.2,1.4,.3,99];
 const file=(name,k)=>({name,mimeType:'text/csv',buffer:Buffer.from(['Timestamp,Depth (m),Hydra Bench fixed model clock',...dates.map((d,i)=>d+','+Number((values[i]*k).toFixed(6))+',synthetic-network-clock')].join('\n'))});
 await page.setInputFiles('#fileInput',[file('Network-Observed2026.csv',1),file('Network-Model2026.csv',.9)]);
 await page.waitForFunction(()=>[...state.files.values()].filter(x=>x.status==='ready').length===2,null,{timeout:480000});
 await page.evaluate(()=>__ICM_PRECISION_WORKBENCH__.navigate('spills','network',true));await page.waitForSelector('#nsStartImport');await page.click('#nsEdit');await page.click('#nsAddAsset');
 async function field(id,value){await page.locator('#'+id).fill(value);await page.locator('#'+id).dispatchEvent('change');}
 async function assign(role,name){await page.click('[data-ns-add-sources="'+role+'"]');await page.locator('#nsPicker .ns-file-list label').filter({hasText:name}).locator('input').check();await page.click('#nsAddSelected');}
 await field('nsName','Synthetic endpoint CSO');await field('nsObservedDefault','0.5');await assign('observed','Network-Observed2026.csv');await field('nsModelDefault','0.5');await assign('model','Network-Model2026.csv');
 await page.locator('#nsDrawer details summary').first().click();await field('nsGap','900');await page.locator('#nsConfirmed').check();
 await page.click('#nsCalculate');await page.waitForFunction(()=>ICMNetworkSchematic.snapshot().nodes[0].applied,null,{timeout:180000});const asset=await page.evaluate(()=>ICMNetworkSchematic.snapshot().nodes[0]);
 await page.click('#nsEdit');await page.locator('[data-ns-node="'+asset.id+'"] [data-ns-frame]').click();await page.selectOption('#nsYear','2026');
 await page.click('[data-ns-open-analysis="series"]');await page.waitForFunction(()=>document.getElementById('nsAnalysisPlot')?.data?.length===2,null,{timeout:180000});
 const read=()=>page.locator('#nsAnalysisPlot').evaluate(el=>{const trace=el.data.find(t=>t.name==='Observed');return {x:trace.x.filter(Boolean),y:trace.y.filter(Number.isFinite),range:el.layout.xaxis.range,message:document.getElementById('nsAnalysisMessage').textContent};});
 const annual=await read();verify('calendar-year plot owns no next-year endpoint',JSON.stringify(annual.x),JSON.stringify(dates.slice(1,5)));
 verify('annual raw recorded maximum excludes next-year spike',asset.applied.rows.find(r=>r.role==='observed')?.value_max,1.4);
 await page.locator('#nsAnalysisPlot').evaluate(el=>Plotly.relayout(el,{'xaxis.range[0]':'2026-01-01T00:15:00','xaxis.range[1]':'2026-01-01T00:30:00'}));
 await page.waitForFunction(()=>{const el=document.getElementById('nsAnalysisPlot'),t=el?.data?.find(x=>x.name==='Observed');return t?.x?.filter(Boolean)?.[0]==='2026-01-01T00:15:00'&&document.getElementById('nsAnalysisMessage').textContent.startsWith('Dashed lines');},null,{timeout:180000});
 const zoom=await read();verify('arbitrary zoom includes both recorded endpoints',JSON.stringify(zoom.x),JSON.stringify(dates.slice(2,4)));
 verify('zoom last sample is preserved',zoom.y.at(-1),1.4);
 verify('zoom does not alter applied network result',JSON.stringify(await page.evaluate(()=>ICMNetworkSchematic.snapshot().nodes[0].applied)),JSON.stringify(asset.applied));
 const root=process.env.ICM_EVIDENCE_DIR||'./test-results';await fs.mkdir(root,{recursive:true});await fs.writeFile(root+'/network-plot-boundary.json',JSON.stringify({annual,zoom},null,2));await page.screenshot({path:root+'/network-zoom.png'});
 await page.locator('#nsCloseAnalysis').click();
 const getEvidence=async file=>{let menu=page.locator('.ns-export-menu');if(!await menu.evaluate(el=>el.open))await menu.locator('summary').click();const d=page.waitForEvent('download');await page.locator('#nsCsv').click();const bytes=await fs.readFile(await (await d).path(),'utf8');await fs.writeFile(root+'/'+file,bytes);return bytes;};
 const csv=await getEvidence('network-current.csv');verify('actual evidence CSV includes raw range provenance',csv.includes('value_range_basis')&&csv.includes('calendar-year end exclusive; partial source end inclusive'),true);
 verify('actual observed annual value max current',asset.applied.rows.find(r=>r.role==='observed').value_max,1.4);
 const legacy=await page.evaluate(()=>ICMNetworkSchematic.snapshot());
 const old=legacy.nodes[0].applied;const prior=JSON.parse(old.signature);prior.methodVersion=2;old.signature=JSON.stringify(prior);for(const r of old.rows){delete r.value_range_basis;r.value_max=99;}
 await page.evaluate(n=>ICMNetworkSchematic.restore(n),legacy);
 verify('legacy range method marked stale after restore',await page.evaluate(()=>ICMNetworkSchematic.debug().fresh[0].fresh),false);
 const history=await getEvidence('network-legacy-stale.csv');verify('legacy export names unqualified historical raw range',history.includes('Legacy range boundary not qualified; recalculate.'),true);
 verify('legacy export explicitly names unqualified timestamp policy',history.includes('Legacy timestamp policy not qualified; recalculate.'),true);
 guard.assertClean();assert.deepEqual(errors,[]);assert.deepEqual(failures,[]);console.log('NETWORK_PLOT_ENDPOINT_PASS');
}finally{await browser.close();}
