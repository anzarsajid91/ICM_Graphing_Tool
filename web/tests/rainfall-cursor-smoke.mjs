import assert from 'node:assert/strict';
import {chromium,firefox} from 'playwright';
import {browserLaunchOptions,browserContextOptions} from './browser-environment.mjs';
import {installPrivacyGuard} from './privacy-network.mjs';

const base=process.env.ICM_BASE_URL||'http://127.0.0.1:8000/',engine=process.env.ICM_BROWSER||'chromium';
const browser=await (engine==='firefox'?firefox:chromium).launch(browserLaunchOptions());
const context=await browser.newContext({...browserContextOptions(),acceptDownloads:true,viewport:{width:1280,height:960}});
const guard=installPrivacyGuard(context,base,{canaries:['SYNTHETIC-SPATIAL-GAUGE','SYNTHETIC-INTERVAL-DEPTH','SYNTHETIC-SITE-REVIEW']});
const page=await context.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
const dialog=page.getByRole('dialog',{name:'Compare rain gauges'}),status=dialog.getByRole('status');
const suitability=page.getByRole('dialog',{name:'Review verification suitability'});
const suitabilityLauncher=page.getByRole('button',{name:'Review verification suitability',exact:true});
const open=async()=>{await page.locator('button[data-workspace="survey"]').click();
  await page.getByRole('tab',{name:'Rainfall check',exact:true}).click();await page.getByRole('button',{name:'Compare rain gauges',exact:true}).click();};
const upload=(name,header,values)=>({name,mimeType:'text/csv',buffer:Buffer.from('Timestamp,'+header+'\n'+values.map((value,i)=>
  new Date(Date.UTC(2025,0,1,0,i)).toISOString().slice(0,19)+','+value).join('\n'))});

try{
  await guard.navigate(page,base);await open();
  await status.getByText('Import at least two observed rainfall channels',{exact:false}).waitFor();
  await dialog.getByRole('button',{name:'Close comparison'}).click();
  await suitabilityLauncher.click();
  await suitability.getByRole('status').getByText('Run a current complete Flow Survey assessment',{exact:false}).waitFor();
  await suitability.getByRole('button',{name:'Close review',exact:true}).click();
  await page.locator('button[data-workspace="data"]').click();
  await page.setInputFiles('#fileInput',[
    upload('=SYNTHETIC-SPATIAL-GAUGE.csv','Rainfall (mm/h)',Array(241).fill(60)),
    upload('SYNTHETIC-INTERVAL-DEPTH.csv','Rainfall (mm)',Array.from({length:241},(_,i)=>i===119?'':2)),
    upload('SYNTHETIC-partial-gauge.csv','Rainfall (mm/h)',[0,120,-30,'',0]),
  ]);
  await page.waitForFunction(()=>window.__ICM_WORKBENCH__.stateSummary().readyFiles===3,null,{timeout:90000});
  await open();
  const select=(i)=>dialog.getByRole('combobox',{name:'Gauge '+i,exact:true});
  const pick=async (i,name)=>select(i).selectOption(await select(i).locator('option').filter({hasText:name}).getAttribute('value'));
  await pick(1,'=SYNTHETIC-SPATIAL-GAUGE.csv');await pick(2,'SYNTHETIC-INTERVAL-DEPTH.csv');
  assert.equal(await select(2).locator('option').filter({hasText:'=SYNTHETIC-SPATIAL-GAUGE.csv'}).evaluate(option=>option.disabled),true);
  await dialog.getByLabel('Project-clock start').fill('2025-01-01T00:00');
  await dialog.getByLabel('Project-clock end').fill('2025-01-01T04:00');
  await dialog.getByLabel('Comparison interval (s)',{exact:true}).fill('60');
  await dialog.getByLabel('Maximum source gap (s)',{exact:true}).fill('60');
  await dialog.getByLabel('Review intensities above (mm/h, optional)',{exact:true}).fill('300');
  await dialog.getByRole('checkbox',{name:/Confirm all gauges/}).check();
  const run=dialog.getByRole('button',{name:'Compare rainfall',exact:true});
  await run.click();await status.getByText('Rainfall comparison ready.',{exact:false}).waitFor({timeout:90000});
  const chart=dialog.locator('#hbRainSpatialPlot');
  await chart.scrollIntoViewIfNeeded();
  for(const i of [119,120,121]){
    const point=await chart.evaluate((plot,i)=>{
      const r=plot.getBoundingClientRect(),a=plot._fullLayout.xaxis,b=plot._fullLayout.yaxis;
      return {x:r.x+a._offset+a.d2p(plot.data[0].x[i]),y:r.y+b._offset+b._length/2,time:plot.data[0].x[i],truth:plot.data.map(t=>t.y[i])};
    },i);
    await page.mouse.move(point.x,point.y);
    const seek=dialog.locator('#hbRainTime'),values=dialog.locator('#hbRainValues');
    await page.waitForFunction(i=>Number(document.querySelector('#hbRainTime').value)===i,i);
    const label=await values.innerText();
    assert(label.includes(['01:59','02:00','02:01'][i-119]),label);
    assert(label.includes(i+' mm'),label);
    assert(label.endsWith(['238 mm','Missing support','240 mm'][i-119]),label);
    assert.equal(await seek.getAttribute('aria-valuetext'),label);
    assert.equal(await chart.locator('.hoverlayer').textContent(),'');
  }
  const seek=dialog.locator('#hbRainTime');
  await seek.press('ArrowLeft');
  assert.match(await seek.getAttribute('aria-valuetext'),/02:00.*Missing support/);
  await seek.press('Home');
  assert.match(await seek.getAttribute('aria-valuetext'),/00:00.*0 mm/);
  await seek.press('End');
  assert.match(await seek.getAttribute('aria-valuetext'),/04:00.*240 mm.*478 mm/);
  await dialog.getByLabel('Comparison interval (s)',{exact:true}).fill('120');
  await dialog.getByLabel('Comparison interval (s)',{exact:true}).press('Tab');
  assert(await seek.isHidden());
  guard.assertClean();assert.deepEqual(errors,[]);
}finally{await browser.close()}
