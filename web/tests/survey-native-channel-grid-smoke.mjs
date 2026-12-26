// Actual browser local-worker boundary after ordinary synthetic FDV / .R imports.
// Explicit split channel mapping is supported by the native API; the complete
// survey workspace's workbook mapper still chooses a single matched FDV source.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {chromium,firefox} from 'playwright';
import {browserLaunchOptions,browserContextOptions} from './browser-environment.mjs';
import {installPrivacyGuard} from './privacy-network.mjs';
const base=process.env.ICM_BASE_URL||'http://127.0.0.1:8112/';
const browserName=process.env.ICM_BROWSER||'chromium';
const browser=await {chromium,firefox}[browserName].launch(browserLaunchOptions());
const fails=[];
const verify=(name,actual,expected)=>{const pass=Object.is(actual,expected);console.log(JSON.stringify({name,actual,expected,pass}));if(!pass)fails.push(name);};
try{
  const context=await browser.newContext({...browserContextOptions(),viewport:{width:1440,height:1000}});
  const guard=installPrivacyGuard(context,base),page=await context.newPage(),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await guard.navigate(page,base);
  await page.waitForFunction(()=>window.__ICM_WORKBENCH__?.workflow26);
  assert.equal(await page.locator('meta[name="icm-build-sha"]').getAttribute('content'),process.env.GITHUB_SHA);
  await page.locator('.pw-primary-nav [data-workspace="data"]').click();
  const fdv=(name,field,units,start,step,body)=>({name:name+'.fdv',mimeType:'text/plain',buffer:Buffer.from(
    '**IDENTIFIER: 1,'+name+'\n**FIELD: '+field+'\n**UNITS: '+units+'\n**CONSTANTS: 2,START,INTERVAL\n*CSTART\n'+start+' '+step+'\n*CEND\n'+body.join('\n')+'\n')});
  const flow=Array.from({length:3*288+1},(_,i)=>[(i===2*288+4?1:.1).toFixed(6),'0.2',
    (.5+.12*Math.cos(2*Math.PI*i/288)+(i>=2*288&&i<2*288+24?.2:0)).toFixed(6)].join(' '));
  const depth=Array.from({length:3*144+1},(_,i)=>(i===2*144+2?.35:.2+.025*Math.sin(2*Math.PI*i/144)).toFixed(6));
  const rainfall=(name,value)=>({name:name+'.R',mimeType:'text/plain',buffer:Buffer.from(
    '**FIELD: 1,RAINFALL\n**UNITS: 1,mm/h\n*CSTART\n2601010000 2601040000 5\n*CEND\n'+
    Array.from({length:3*288},(_,i)=>i>=2*288&&i<2*288+24?String(value):'0').join(' ')+'\n')});
  await page.setInputFiles('#fileInput',[fdv('FM01','3,FLOW,DEPTH,VELOCITY','3,m3/s,m,m/s','2601010000',5,flow),
    fdv('DM01','1,DEPTH','1,m','2601010002',10,depth),rainfall('RG01',12),rainfall('RG02',10)]);
  await page.waitForFunction(()=>state.files.size===4&&[...state.files.values()].every(f=>f.status==='ready')&&!document.body.classList.contains('operation-busy'),null,{timeout:240000});
  const result=await page.evaluate(async()=>{
    const files=[...state.files.values()],find=name=>files.find(f=>String(f.displayName).toUpperCase().includes(name));
    const primary=find('FM01'),depth=find('DM01'),g1=find('RG01'),g2=find('RG02');
    const spec={path:primary.virtualPath,flow_col:'flow',depth_col:'depth',velocity_col:'velocity',depth_path:depth.virtualPath};
    const associations=[{monitor:'FM01',rain_gauge:'RG01',diameter_mm:600,upstream:[]},{monitor:'FM02',rain_gauge:'RG02',diameter_mm:600,upstream:['FM01']}];
    const sources=[{...spec,monitor:'FM01'},{...spec,monitor:'FM02'}];
    const rain=[{name:'RG01',gauge:'RG01',path:g1.virtualPath,column:'rainfall'},{name:'RG02',gauge:'RG02',path:g2.virtualPath,column:'rainfall'}];
    const common={association_json:JSON.stringify(associations),monitor_sources_json:JSON.stringify(sources),start:'2026-01-01',end:'2026-01-04'};
    const full=await engine.call('professional_survey_batch_result',{...common,rain_sources_json:JSON.stringify(rain)},'advanced_bridge');
    const limited=await engine.call('professional_survey_batch_result',{...common,rain_sources_json:JSON.stringify(rain),max_gap_seconds:120},'advanced_bridge');
    const independent=await engine.call('survey_volume_balance_result',{...common,monitor_sources_json:JSON.stringify(sources.map(s=>({...s,path:depth.virtualPath,flow_path:primary.virtualPath})))},'advanced_bridge');
    return {full,limited,independent,sources:files.map(f=>({name:f.displayName,hash:f.hash}))};
  });
  verify('all four actual sources have byte fingerprints',result.sources.every(x=>/^[0-9a-f]{64}$/.test(x.hash)),true);
  verify('true network event count',result.full.network.qualified_wapug_events.length,1);
  for(const m of result.full.monitors){
    const r=m.event_response.rows[0];
    verify(m.monitor+' full source grid support',r.response_window_support_complete,true);
    verify(m.monitor+' actual primary flow peak value',r.q_peak_m3s,1);
    verify(m.monitor+' original primary flow peak time',r.q_peak_time,'2026-01-03T00:20:00');
    verify(m.monitor+' actual separate depth sample time',r.depth_at_peak_sample_time,'2026-01-03T00:22:00');
    verify(m.monitor+' exact depth time offset seconds',r.depth_at_peak_offset_seconds,120);
    verify(m.monitor+' valid depth at peak',r.min_depth_at_peak_flow_m,.35);
    verify(m.monitor+' evaluated minimum-depth criterion',r.min_depth_pass,true);
    verify(m.monitor+' independently calculated ratio 9',Math.round(r.response_ratio*1e6)/1e6,9);
    verify(m.monitor+' evaluated ratio criterion',r.response_ratio_pass,true);
  }
  for(const [mode,rows] of [['complete',result.full.volume_balance.rows],['independent explicit flow path',result.independent.rows]]){
    for(const key of ['upstream_sum_m3','downstream_volume_m3'])
      verify(mode+' '+key,Math.round(rows.reduce((sum,r)=>sum+r[key],0)*1e6)/1e6,26190);
  }
  verify('standalone explicit flow source no issues',result.independent.source_issues.length,0);
  for(const m of result.limited.monitors){
    const r=m.event_response.rows[0];
    verify(m.monitor+' raw peak retained after stricter gap',r.q_peak_m3s,1);
    verify(m.monitor+' 120 s gap limits 5-min flow support',r.q_peak_window_support_complete,false);
    verify(m.monitor+' 120 s gap limits D/V support',r.depth_velocity_support_complete,false);
    verify(m.monitor+' 120 s gap withholds DWF',r.q_dwf_support_complete,false);
    verify(m.monitor+' formal peak-derived criteria withheld',r.min_depth_pass===null&&r.response_ratio_pass===null,true);
  }
  const root=process.env.ICM_EVIDENCE_DIR||'./test-results';await fs.mkdir(root,{recursive:true});await fs.writeFile(root+'/actual-mixed-channel-grid.json',JSON.stringify(result,null,2));
  assert.deepEqual(errors,[]);guard.assertClean();assert.deepEqual(fails,[],'Mixed-source grid failures');
  console.log('SURVEY_NATIVE_CHANNEL_GRID_PASS '+browserName);
}finally{await browser.close();}
