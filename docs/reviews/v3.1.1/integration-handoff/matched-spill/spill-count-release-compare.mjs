import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const root=process.cwd();
const repo=relative=>import(pathToFileURL(path.join(root,relative)));
const require=createRequire(path.join(root,'package.json'));
const {chromium}=require('playwright');
const {installPrivacyGuard}=await repo('web/tests/privacy-network.mjs');
const {browserContextOptions,browserLaunchOptions}=await repo('web/tests/browser-environment.mjs');
const evidence=process.env.HB_SPILL_EVIDENCE_DIR||'/dev/shm/hb311-a2839cb-results';
await mkdir(evidence,{recursive:true});
const canary='SYNTH-SPILL-MATCHED-SOURCE';
const sources={
  sustained:{
    start:'2026-01-31T17:45',end:'2026-02-03T06:30',
    episodes:[['2026-01-31T18:00','2026-02-03T06:00']]
  },
  extended:{
    start:'2026-01-31T17:45',end:'2026-02-03T06:30',
    episodes:[['2026-01-31T18:00','2026-02-03T06:15']]
  },
  close:{
    start:'2026-04-30T11:45',end:'2026-05-04T13:15',
    episodes:[
      ['2026-04-30T12:00','2026-04-30T13:00'],
      ['2026-04-30T23:00','2026-05-01T00:00'],
      ['2026-05-01T01:00','2026-05-01T01:30'],
      ['2026-05-01T12:00','2026-05-01T12:15'],
      ['2026-05-02T00:00','2026-05-02T00:30'],
      ['2026-05-04T00:00','2026-05-04T13:00']
    ]
  },
  gap:{
    start:'2026-06-10T00:00',end:'2026-06-10T06:00',
    episodes:[['2026-06-10T00:30','2026-06-10T01:30'],['2026-06-10T03:30','2026-06-10T04:30']],
    omitted:['2026-06-10T02:00','2026-06-10T03:00']
  },
  equality:{
    start:'2026-07-08T00:00',end:'2026-07-08T01:15',
    values:[0,.5,.5,0,.5,0]
  },
  dry:{
    start:'2026-08-01T00:00',end:'2026-08-01T01:00',
    values:[0,0,0,0,0]
  }
};
const absolute=local=>Date.parse(local+'Z');
const interval=15*60*1000;
const iso=ms=>new Date(ms).toISOString().slice(0,19);
const keyName=key=>canary+'-'+key+'.csv';
const fixture=(key,{start,end,episodes=[],omitted,values})=>{
  const rows=['Timestamp,Depth (m),Hydra Bench fixed model clock'];
  const ranges=episodes.map(item=>item.map(absolute));
  const gap=omitted?.map(absolute);
  for(let t=absolute(start),i=0;t<=absolute(end);t+=interval,i++){
    if(gap&&gap[0]<t&&t<gap[1])continue;
    const value=values?.[i]??(ranges.some(([a,b])=>a===t||b===t)?.5:ranges.some(([a,b])=>a<t&&t<b)?1:0);
    rows.push([iso(t),value,'synthetic-common-clock'].join(','));
  }
  return {name:keyName(key),mimeType:'text/csv',buffer:Buffer.from(rows.join('\n'))};
};
const files=Object.entries(sources).map(([key,source])=>fixture(key,source));
const exclusions=(...ranges)=>ranges.map(([start,end])=>({start,end,reason:canary+' reviewed test mask'}));
const cases={
  '60h ending exactly at third block boundary':{
    source:'sustained',count:3,duration:60,physical:1,status:'definitive',
    stamps:['2026-01-31T18:00','2026-02-01T06:00','2026-02-02T06:00'],
    months:[[2026,1,1,6],[2026,2,2,54]],support:[60.75,60.75,0,0],weights:[3],sequences:[1]
  },
  '15 min beyond third block boundary':{
    source:'extended',count:4,duration:60.25,physical:1,status:'definitive',
    stamps:['2026-01-31T18:00','2026-02-01T06:00','2026-02-02T06:00','2026-02-03T06:00'],
    months:[[2026,1,1,6],[2026,2,3,54.25]],support:[60.75,60.75,0,0],weights:[4],sequences:[1]
  },
  'close episodes, occupied boundaries and a complete dry reset':{
    source:'close',count:5,duration:16.25,physical:6,status:'definitive',
    stamps:['2026-04-30T12:00','2026-05-01T01:00','2026-05-02T00:00','2026-05-04T00:00','2026-05-04T12:00'],
    months:[[2026,4,1,2],[2026,5,4,14.25]],support:[97.5,97.5,0,0],weights:[1,0,1,0,1,2],sequences:[1,1,1,1,1,2]
  },
  'unexcluded 1h source gap':{
    source:'gap',count:1,duration:2,physical:2,status:'partial/unknown-gap',
    stamps:['2026-06-10T00:30'],months:[[2026,6,1,2]],support:[6,5,1,0],weights:[1,0],sequences:[1,1]
  },
  'half of the source gap explicitly excluded':{
    source:'gap',count:1,duration:2,physical:2,status:'partial/unknown-gap',
    stamps:['2026-06-10T00:30'],months:[[2026,6,1,2]],support:[6,5,.5,.5],weights:[1,0],sequences:[1,1],
    exclusions:exclusions(['2026-06-10T02:15','2026-06-10T02:45'])
  },
  'complete gap excluded, coverage remains provisional':{
    source:'gap',count:1,duration:2,physical:2,status:'partial/excluded-window',
    stamps:['2026-06-10T00:30'],months:[[2026,6,1,2]],support:[6,5,0,1],weights:[1,0],sequences:[1,1],
    exclusions:exclusions(['2026-06-10T02:00','2026-06-10T03:00'])
  },
  'overlapping exclusions merge and split a physical discharge':{
    source:'gap',count:1,duration:1.5,physical:3,status:'partial/excluded-window',
    stamps:['2026-06-10T00:30'],months:[[2026,6,1,1.5]],support:[6,4.5,0,1.5],weights:[1,0,0],sequences:[1,1,1],
    exclusions:exclusions(['2026-06-10T00:45','2026-06-10T01:00'],['2026-06-10T00:55','2026-06-10T01:15'],['2026-06-10T02:00','2026-06-10T03:00'])
  },
  'all time excluded does not become measured zero':{
    source:'gap',count:null,duration:0,physical:0,status:'unavailable',
    stamps:[],months:[[2026,6,null,null]],support:[6,0,0,6],weights:[],sequences:[],
    exclusions:exclusions(['2026-06-10T00:00','2026-06-10T06:00'])
  },
  'inclusive threshold plateau and zero-duration single touch':{
    source:'equality',count:1,duration:.25,physical:1,status:'definitive',
    stamps:['2026-07-08T00:15'],months:[[2026,7,1,.25]],support:[1.25,1.25,0,0],weights:[1],sequences:[1]
  },
  'valid zero depths under a positive threshold':{
    source:'dry',count:0,duration:0,physical:0,status:'definitive',
    stamps:[],months:[[2026,8,0,0]],support:[1,1,0,0],weights:[],sequences:[]
  },
  'exact zero qualifies at an inclusive zero threshold':{
    source:'dry',threshold:0,count:1,duration:1,physical:1,status:'definitive',
    stamps:['2026-08-01T00:00'],months:[[2026,8,1,1]],support:[1,1,0,0],weights:[1],sequences:[1]
  }
};
const finalSha=process.env.HB_POST_RELEASE_SHA;
const beforeFile=process.env.HB_SPILL_BEFORE_EVIDENCE;
if(finalSha){
  assert.match(finalSha,/^[a-f0-9]{40}$/);
  assert.ok(beforeFile,'Supply the recorded pre-release comparison JSON');
}
const targets=finalSha?[{label:'deployed',base:'https://anzarsajid91.github.io/ICM_Graphing_Tool/',sha:finalSha}]:[
  {label:'production',base:'https://anzarsajid91.github.io/ICM_Graphing_Tool/',sha:'072c4943f830fe63eeba0ba0c6585a6bd151d208'},
  {label:'candidate',base:'http://127.0.0.1:8806/',sha:'a2839cbe6c19dc39d234409eb8d7cd83b6c3c7d0'}
];
const check=(actual,expected,label)=>assert.deepEqual(actual,expected,label);
const signature=result=>({
  count:result.total_spill_count,
  duration:result.total_spill_duration_hours,
  physical:result.events.length,
  status:result.count_status,
  stamps:result.counting_windows.flatMap(row=>row.count_timestamps),
  months:result.monthly_summary.map(row=>[row.year,row.month,row.spill_count,row.duration_hours]),
  support:[result.analysis_seconds,result.valid_seconds,result.unknown_seconds,result.excluded_seconds].map(seconds=>seconds/3600),
  weights:result.counting_windows.map(row=>row.spills),
  sequences:result.counting_windows.map(row=>row.spill_event)
});
const browser=await chromium.launch(browserLaunchOptions());
const report={browser:'chromium '+browser.version(),fixtureBytes:Object.fromEntries(files.map(file=>[file.name,{bytes:file.buffer.length,sha256:createHash('sha256').update(file.buffer).digest('hex')}])),cases,targets:{},matched:false};
try{
  for(const target of targets){
    const env={...target,pageErrors:[],consoleErrors:[],failedRequests:[],cases:{}};
    report.targets[target.label]=env;
    const context=await browser.newContext({...browserContextOptions(),viewport:{width:1440,height:1000},reducedMotion:'reduce'});
    const guard=installPrivacyGuard(context,target.base,{buildToken:target.sha,canaries:[canary]});
    const page=await context.newPage();
    page.on('pageerror',error=>env.pageErrors.push(error.message));
    page.on('console',message=>{if(message.type()==='error')env.consoleErrors.push(message.text());});
    page.on('requestfailed',request=>env.failedRequests.push({method:request.method(),path:new URL(request.url()).pathname,error:request.failure()?.errorText}));
    console.log('SPILL_MATCHED_START',target.label,target.sha);
    try{
      await guard.navigate(page,target.base,{waitUntil:'domcontentloaded',timeout:45000});
      assert.match(await page.title(),/^Hydra Bench/);
      assert.equal(await page.locator('meta[name=icm-build-sha]').getAttribute('content'),target.sha);
      env.build=await page.evaluate(async()=>(await fetch('build.json')).json());
      assert.equal(env.build.commit,target.sha);
      assert.equal(env.build.asset_version,target.sha);
      if(finalSha){
        const manifest=await page.evaluate(async()=>await (await fetch('release-integrity.json')).json());
        assert.equal(manifest.commit,target.sha);
        env.spillSourceSha256=manifest.files['python/icm_workbench/analysis/spills.py'];
        assert.equal(env.spillSourceSha256,'3eccb010083851c93563711f018d7124b655ea6cbb7e72cab8a38596eeddf1e4');
      }
      await page.evaluate(()=>__ICM_PRECISION_WORKBENCH__.navigate('data','time-series',true));
      await page.setInputFiles('#fileInput',files);
      await page.waitForFunction(count=>__ICM_WORKBENCH__.stateSummary().readyFiles===count,files.length,{timeout:240000});
      for(const [name,expectation] of Object.entries(cases)){
        const {source,threshold=.5,exclusions=[],...expected}=expectation;
        const result=await page.evaluate(async({name,threshold,exclusions})=>{
          const item=[...state.files.values()].find(file=>file.file.name===name);
          const column=item.parsed.columns[0];
          if(seriesUnit(item,column)!=='m')throw new Error('Expected canonical depth in metres.');
          return engine.call('spill_result',{
            path:item.virtualPath,column,threshold,max_gap_seconds:900,exclusions_json:JSON.stringify(exclusions)
          });
        },{name:keyName(source),threshold,exclusions});
        env.cases[name]=result;
        expected.stamps=expected.stamps.map(stamp=>stamp+':00');
        check(signature(result),expected,name);
        for(const year of result.yearly_summary){
          const months=expected.months.filter(row=>row[0]===year.year);
          const value=index=>months.every(row=>row[index]===null)?null:months.reduce((sum,row)=>sum+(row[index]??0),0);
          check(year.spill_count,value(2),name+' annual count');
          check(year.duration_hours,value(3),name+' annual duration');
        }
        const eligible=expected.support[0]-expected.support[3];
        check(result.coverage_fraction,eligible?expected.support[1]/eligible:null,name+' eligible coverage fraction');
        assert.ok(Math.abs(result.requested_coverage_fraction-expected.support[1]/expected.support[0])<1e-12,name+' requested coverage fraction');
        console.log('SPILL_MATCHED_CASE_PASS',target.label,name);
      }
      check(env.pageErrors,[],'Page errors');
      check(env.consoleErrors,[],'Console errors');
      check(env.failedRequests,[],'Failed resource requests');
    }finally{
      guard.assertClean();
      env.privacy='zero network violations';
      await context.close();
    }
  }
  if(finalSha){
    const before=JSON.parse(await readFile(beforeFile,'utf8'));
    assert.equal(before.matched,true);
    check(report.fixtureBytes,before.fixtureBytes,'Fixture byte identity');
    check(report.targets.deployed.cases,before.targets.production.cases,'Deployed worker payload matches the preserved production baseline');
  }else check(report.targets.candidate.cases,report.targets.production.cases,'Complete worker payload comparison on same settings and bytes');
  report.matched=true;
  console.log('SPILL_MATCHED_PASS',Object.keys(cases).length,'paired cases, identical complete worker payloads');
}catch(error){
  report.error=error.stack;
  console.error(error.stack);
  process.exitCode=1;
}finally{
  await browser.close();
  await writeFile(path.join(evidence,finalSha?'spill-count-post-deployment.json':'spill-count-matched-independent.json'),JSON.stringify(report,null,2)+'\n');
}
