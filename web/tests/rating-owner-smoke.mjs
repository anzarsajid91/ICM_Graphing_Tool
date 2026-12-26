import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {browserContextOptions,browserLaunchOptions} from './browser-environment.mjs';
import {installPrivacyGuard} from './privacy-network.mjs';

const base=process.env.ICM_BASE_URL;
const browser=await chromium.launch(browserLaunchOptions());
try{
  const context=await browser.newContext({...browserContextOptions(),acceptDownloads:true,viewport:{width:1440,height:1000}});
  const guard=installPrivacyGuard(context,base);
  const page=await context.newPage(),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await guard.navigate(page,base);
  const route=(area,section)=>page.evaluate(([a,s])=>__ICM_PRECISION_WORKBENCH__.navigate(a,s,true),[area,section]);
  await route('data','time-series');
  const content='Timestamp,Depth (m),Flow (m3/s)\n'+[1,2,3,4,5,6].map((h,i)=>'2026-01-01T00:'+String(i*5).padStart(2,'0')+':00,'+h+','+0.2*h*h).join('\n');
  await page.setInputFiles('#fileInput',{name:'synthetic-rating.csv',mimeType:'text/csv',buffer:Buffer.from(content)});
  await page.waitForFunction(()=>__ICM_WORKBENCH__.stateSummary().readyFiles===1&&!document.body.classList.contains('operation-busy'));
  await route('graphs','rating');
  await page.evaluate(()=>{
    for(const [id,label] of [['ratingObsDepth','Depth'],['ratingObsFlow','Flow']]){
      const select=$(id);
      select.value=[...select.options].find(option=>option.textContent.includes(label)).value;
      select.dispatchEvent(new Event('change',{bubbles:true}));
    }
  });
  const run=()=>page.locator('#runRatingBtn').click();
  const ready=()=>page.waitForFunction(()=>state.rating?.kind==='flow-depth'&&$('ratingChart').data?.length&&!document.body.classList.contains('operation-busy'));
  await run();await ready();
  const result=await page.evaluate(()=>state.rating.result.observed);
  assert.equal(result.n,6);
  assert.ok(Math.abs(result.a-.2)<1e-8&&Math.abs(result.b-2)<1e-8);
  console.log('PASS mounted Rating known answer and Q–H plot');

  await page.evaluate(()=>{
    const original=engine.call;
    engine.call=async function(name,...args){
      const value=await original.call(this,name,...args);
      if(name==='rating_sources_result'){
        engine.call=original;
        await new Promise((resolve,reject)=>{window.rejectRating=()=>reject(Error('Synthetic stale Rating'));});
      }
      return value;
    };
  });
  await run();
  await page.waitForFunction(()=>window.rejectRating);
  await page.evaluate(()=>{window.oldRating=state.rating;});
  await run();
  await page.waitForFunction(()=>state.rating!==window.oldRating);
  await page.evaluate(()=>{window.newRating=state.rating;window.rejectRating();});
  await ready();
  assert.equal(await page.evaluate(()=>state.rating===window.newRating&&!$('ratingSummary').querySelector('.operation-failure')),true);
  console.log('PASS delayed real Rating RPC rejection cannot replace a newer identical-input run');

  await page.evaluate(()=>{
    const original=Plotly.react;
    Plotly.react=async function(target,...args){
      const result=await original.call(this,target,...args);
      if(target.previousElementSibling?.id==='ratingChart'){
        Plotly.react=original;
        window.stagedRating=target;
        await new Promise(resolve=>{window.releaseRatingPlot=resolve;});
      }
      return result;
    };
  });
  await run();
  await page.waitForFunction(()=>window.releaseRatingPlot);
  await run();
  await page.waitForFunction(()=>state.rating!==window.newRating);
  await page.evaluate(()=>{window.newRating=state.rating;window.releaseRatingPlot();});
  await ready();
  assert.equal(await page.evaluate(()=>state.rating===window.newRating&&!window.stagedRating.isConnected),true);
  console.log('PASS delayed Plotly completion leaves the newer Rating chart mounted');

  await page.evaluate(()=>{
    const original=Plotly.toImage;
    Plotly.toImage=async function(chart,...args){
      const data=await original.call(this,chart,...args);
      if(chart.id==='ratingChart'){
        Plotly.toImage=original;
        await new Promise(resolve=>{window.releaseRatingImage=resolve;});
      }
      return data;
    };
  });
  let downloads=0;
  page.on('download',()=>downloads++);
  const camera=()=>page.locator('#ratingChart [data-title="Download plot as a png"]').click();
  await camera();
  await page.waitForFunction(()=>window.releaseRatingImage);
  await run();await ready();
  await page.evaluate(()=>window.releaseRatingImage());
  await page.getByText('The chart changed before download. Recalculate for the current inputs.',{exact:true}).waitFor();
  assert.equal(downloads,0);
  const download=page.waitForEvent('download');
  await camera();
  const png=await readFile(await (await download).path());
  assert.equal(png.subarray(1,4).toString(),'PNG');
  assert.equal(downloads,1);
  assert.deepEqual(errors,[]);
  console.log('PASS actual Rating camera emits zero stale bytes and downloads a fresh PNG');
  guard.assertClean();
}finally{await browser.close();}
