// SPDX-License-Identifier: AGPL-3.0-only
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {chromium,firefox} from 'playwright';
import {browserLaunchOptions,browserContextOptions} from './browser-environment.mjs';
import {installPrivacyGuard} from './privacy-network.mjs';

const base=process.env.ICM_BASE_URL||'http://127.0.0.1:8000/';
const engine=process.env.ICM_BROWSER||'chromium';
const browser=await ({chromium,firefox}[engine]).launch(browserLaunchOptions());
const context=await browser.newContext({...browserContextOptions(),viewport:{width:1440,height:1050}});
const guard=installPrivacyGuard(context,base,{canaries:['SYNTHETIC-CLOCK-FM','SYNTHETIC-CLOCK-RG']});
const page=await context.newPage(),errors=[];
page.on('pageerror',error=>errors.push(error.message));
const series=fn=>Array.from({length:81},(_,i)=>fn(i+80)).join('\n')+'\n';
const timestamp=(i,seconds=0)=>new Date(Date.UTC(2026,0,1,0,2*i,seconds)).toISOString().slice(0,19);
const fdv='**IDENTIFIER: 1,SYNTHETIC-CLOCK-FM\n**FIELD: 3,FLOW,DEPTH,VELOCITY\n**UNITS: 3,m3/s,m,m/s\n**CONSTANTS: 2,START,INTERVAL\n*CSTART\n2601010240 2\n*CEND\n'+
  series(i=>(i===120?'9999':(0.1+i/1000).toFixed(3))+' 0.25 0.65');
const rain='Timestamp,Rainfall (mm/h)\n'+series(i=>timestamp(i,30)+','+(i%13+1));
const chart=page.locator('#timeChart');
async function hover(time,axis){
  await page.waitForFunction(()=>{
    const ui=window.__ICM_WORKBENCH__.uiV2;
    return !ui.graphTimer&&!ui.graphRefreshing;
  });
  await chart.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  const point=await chart.evaluate((plot,{time,axis})=>{
    const rect=plot.getBoundingClientRect(),x=plot._fullLayout.xaxis,y=plot._fullLayout[axis];
    return {x:rect.x+x._offset+x.d2p(time),y:rect.y+y._offset+y._length/2};
  },{time,axis});
  await page.mouse.move(point.x-3,point.y);
  await page.mouse.move(point.x,point.y,{steps:3});
  const readout=chart.locator('.hb-clock-readout');
  await readout.waitFor({state:'visible'});
  await page.waitForFunction(clock=>document.querySelector('#timeChart .hb-clock-readout')?.textContent.includes(clock),time.slice(11));
  const text=await readout.textContent();
  assert.match(text,/Project clock/i);
  assert.equal(await chart.locator('.hoverlayer').textContent(),'','No mixed-clock Plotly tooltip');
  return text;
}
try{
  await guard.navigate(page,base);
  await page.locator('button[data-workspace="data"]').click();
  await page.setInputFiles('#fileInput',[
    {name:'SYNTHETIC-CLOCK-FM.fdv',mimeType:'text/plain',buffer:Buffer.from(fdv)},
    {name:'SYNTHETIC-CLOCK-OTHER.fdv',mimeType:'text/plain',buffer:Buffer.from(fdv.replace('CLOCK-FM','CLOCK-OTHER'))},
    {name:'SYNTHETIC-CLOCK-RG.csv',mimeType:'text/csv',buffer:Buffer.from(rain)},
  ]);
  await page.waitForFunction(()=>window.__ICM_WORKBENCH__.stateSummary().readyFiles===3&&!document.body.classList.contains('operation-busy'),null,{timeout:120000});
  const choose=async (selector,name)=>page.selectOption(selector,await page.locator(selector+' option').filter({hasText:name}).first().getAttribute('value'));
  await choose('#observedSelect','SYNTHETIC-CLOCK-FM.fdv');
  await page.selectOption('#modelSelect',[]);
  await choose('#rainSelect','SYNTHETIC-CLOCK-RG.csv');
  const caption=await page.locator('#observedSelectChannel').textContent();
  for(const quantity of ['flow','depth','velocity'])assert(caption.toLowerCase().includes(quantity),caption);
  assert(!caption.includes('unresolved'),caption);
  await page.click('#applyMappingBtn');
  await page.waitForFunction(()=>window.__ICM_WORKBENCH__.lastPanelOrder?.length===4&&!window.__ICM_WORKBENCH__.uiV2.graphRefreshing,null,{timeout:90000});
  assert.deepEqual(await page.evaluate(()=>window.__ICM_WORKBENCH__.lastPanelOrder),['rainfall','flow','depth','velocity']);
  assert.deepEqual(await chart.evaluate(plot=>plot.data.filter(t=>t.x).map(t=>{
    const i=t.x.indexOf('2026-01-01T04:00:00');
    return [t.name,i<0?'absent':t.y[i]];
  })),[['Rainfall','absent'],['Observed flow',null],['Observed depth',0.25],['Observed velocity',0.65]]);
  const snapshot=()=>chart.evaluate(plot=>plot.data.filter(t=>t.x).map(t=>[t.x,t.y]));
  for(const zoom of [false,true]){
    if(zoom){
      const range=[timestamp(100),timestamp(140)];
      await chart.evaluate(async(p,range)=>{await Plotly.relayout(p,{'xaxis.range':range});},range);
      await page.waitForFunction(range=>{
        const app=window.__ICM_WORKBENCH__;
        return !app.uiV2.graphRefreshing&&JSON.stringify(app.lastGraphRange)===JSON.stringify(range);
      },range);
    }
    const samples=await snapshot();
    const before=await hover(timestamp(119),'yaxis2');
    assert.match(before,/Observed flow · 0[.]2190* m³\/s/);
    assert.match(before,/Rainfall · No plotted sample/);
    const missing=await hover(timestamp(120),'yaxis3');
    assert.match(missing,/Observed flow · Missing/);
    assert.match(missing,/Observed depth · 0[.]250* m/);
    assert.match(missing,/Observed velocity · 0[.]650* m\/s/);
    assert.match(missing,/Rainfall · No plotted sample/);
    if(!zoom){
      if(process.env.ICM_EVIDENCE_DIR)await page.screenshot({path:process.env.ICM_EVIDENCE_DIR+'/'+engine+'-time.png'});
      await page.mouse.down();await page.mouse.up();
      await page.waitForFunction(()=>window.__ICM_WORKBENCH__.lastExactPoint?.index>0);
      const sample=await page.evaluate(()=>window.__ICM_WORKBENCH__.lastExactPoint);
      assert.equal(sample.timestamp,timestamp(120));
      assert.equal(sample.display_value,0.25);
      await hover(timestamp(120),'yaxis2');
      await page.mouse.down();await page.mouse.up();
      await page.waitForFunction(key=>window.__ICM_WORKBENCH__.lastExactPoint&&window.__ICM_WORKBENCH__.lastExactPoint.key!==key,sample.key);
      const gap=await page.evaluate(()=>window.__ICM_WORKBENCH__.lastExactPoint);
      assert.equal(gap.timestamp,timestamp(120));
      assert.equal(gap.display_value,null);
      await chart.evaluate(p=>Plotly.restyle(p,{visible:'legendonly'},[0]));
      assert.doesNotMatch(await hover(timestamp(119),'yaxis2'),/Rainfall/);
      await chart.evaluate(p=>Plotly.restyle(p,{visible:true},[0]));
    }
    if(zoom){
      // At this scale there is no valid neighbour inside Plotly's hit radius.
      await chart.evaluate(p=>Plotly.relayout(p,{'xaxis.range':['2026-01-01T03:50:00','2026-01-01T04:10:00']}));
      await page.waitForFunction(()=>window.__ICM_WORKBENCH__.lastGraphRange?.[0]==='2026-01-01T03:50:00');
      await chart.evaluate(p=>Plotly.restyle(p,{visible:'legendonly'},[0,2,3]));
      await hover(timestamp(119),'yaxis2');
      await page.mouse.down();await page.mouse.up();
      await page.waitForFunction(()=>window.__ICM_WORKBENCH__.lastExactPoint?.timestamp==='2026-01-01T03:58:00');
      assert.match(await hover(timestamp(120),'yaxis2'),/Observed flow · Missing/);
      await page.mouse.down();await page.mouse.up();
      await page.waitForFunction(()=>window.__ICM_WORKBENCH__.lastExactPoint?.timestamp==='2026-01-01T04:00:00',null,{timeout:5000});
      assert.equal(await page.evaluate(()=>window.__ICM_WORKBENCH__.lastExactPoint.display_value),null);
      await chart.evaluate(p=>Plotly.restyle(p,{visible:true},[0,2,3]));
      await chart.evaluate(async(p,range)=>{await Plotly.relayout(p,{'xaxis.range':range});},[timestamp(100),timestamp(140)]);
      await page.waitForFunction(()=>window.__ICM_WORKBENCH__.lastGraphRange?.[0]==='2026-01-01T03:20:00');
    }
    const shifted=await hover(timestamp(120,30),'yaxis');
    assert.match(shifted,/Rainfall · 4(?:[.]0+)? mm\/h/);
    for(const name of ['flow','depth','velocity'])assert(shifted.includes('Observed '+name+' · No plotted sample'),shifted);
    assert.deepEqual(await snapshot(),samples,'Reading the clock must leave every plotted sample unchanged');
  }
  await page.fill('#graphObsThreshold','0.20');
  await page.locator('#graphObsThreshold').press('Tab');
  await page.waitForFunction(()=>document.querySelector('#timeChart').layout.shapes.some(s=>s.yref==='y3'&&s.y0===0.2));
  await page.locator('button[data-workspace="reports"]').click();
  const [download]=await Promise.all([page.waitForEvent('download',{timeout:90000}),page.locator('#downloadReportBtn').click()]);
  const report=await context.newPage();
  report.on('pageerror',e=>errors.push(e.message));
  await report.setContent(await readFile(await download.path(),'utf8'),{waitUntil:'domcontentloaded'});
  const plot=report.locator('#assessment-time-graph');
  await plot.locator('.hb-clock-readout').waitFor({state:'attached'});
  await plot.evaluate(el=>el.scrollIntoView({block:'center'}));
  const structure=await plot.evaluate(el=>({
    thresholds:el.layout.shapes.filter(s=>s.type==='line'&&s.yref!=='paper').map(s=>[s.yref,s.y0,s.y1]),
    titles:el.layout.annotations.map(a=>a.text),anchor:el.layout.xaxis.anchor,
    depth:el.data.find(t=>/depth/i.test(t.name)&&t.x.some(Boolean)).yaxis
  }));
  assert.deepEqual(structure.thresholds,[[structure.depth,0.2,0.2]]);
  assert.equal(structure.anchor,'y4');
  assert(!structure.titles.some(t=>t.includes('Statistics')));
  const point=await plot.evaluate((el,time)=>{
    const rect=el.getBoundingClientRect(),x=el._fullLayout.xaxis,y=el._fullLayout.yaxis;
    return {x:rect.left+x._offset+x.d2p(time),y:rect.top+y._offset+y._length/2,
      extent:[el.data[0].x[0],el.data[0].x.at(-1)]};
  },timestamp(120));
  assert.deepEqual(point.extent,[timestamp(80),timestamp(160)],'Report must keep full period after zoom');
  await report.mouse.move(point.x,point.y);
  const label=plot.locator('.hb-clock-readout');
  await label.waitFor({state:'visible'});
  const text=await label.textContent();
  assert.match(text,/04:00:00.*project clock/);
  assert.match(text,/flow.*Missing/i);
  assert.match(text,/Rainfall.*No plotted sample/);
  assert.match(text,/depth.*0[.]25 m/i);
  assert.match(text,/velocity.*0[.]65 m\/s/i);
  assert.equal(await plot.locator('.hoverlayer').textContent(),'');
  assert(await label.evaluate(el=>{
    const a=el.getBoundingClientRect(),b=el.closest('.report-plot').getBoundingClientRect();
    return a.left>=b.left&&a.right<=b.right+1&&a.top>=b.top&&a.bottom<=b.bottom+1;
  }));
  if(process.env.ICM_EVIDENCE_DIR)await report.screenshot({path:process.env.ICM_EVIDENCE_DIR+'/'+engine+'-report.png'});
  await report.emulateMedia({media:'print'});
  assert(await label.isHidden(),'Do not print the interactive cursor');
  await report.close();
  // A different monitor with identical depth values must never share a line.
  const route=(workspace,subpage)=>page.evaluate(([w,s])=>__ICM_PRECISION_WORKBENCH__.navigate(w,s,true),[workspace,subpage]);
  for(const mode of ['other','none','inherit']){
    await route('spills','assessment');
    const config=page.locator('details.spill-assessment-configuration');
    if(!await config.evaluate(el=>el.open))await config.locator(':scope>summary').click();
    if(mode==='other')await choose('#spillObservedSelect','CLOCK-OTHER');
    else await page.selectOption('#spillObservedSelect',mode==='none'?'':'inherit');
    assert.equal(await page.inputValue('#obsThreshold'),'','Fresh source requires fresh threshold');
    if(mode!=='none'){
      await page.fill('#obsThreshold',mode==='other'?'0.19':'0.20');
      await page.locator('#obsThreshold').press('Tab');
    }
    if(mode==='other'){
      await page.selectOption('#spillModelSelect','');
      const source=await page.inputValue('#spillObservedSelect');
      await page.locator('#runSpillsBtn').click();
      const status=page.locator('#spillRunStatus');
      await status.getByText(/Completed in|Calculation failed|Operation failed/).waitFor({timeout:90000});
      assert.match(await status.textContent(),/Completed in/);
      const evidence=await page.evaluate(()=>({
        key:state.spillSnapshot.evidenceSources.observed,
        annual:state.spills.observed.yearly_summary[0],
        model:Boolean(state.spills.model)
      }));
      assert.equal(evidence.key,source);
      assert.equal(evidence.model,false);
      // 81 observations at two-minute intervals, depth 0.25 m above 0.19 m throughout.
      assert.equal(evidence.annual.spill_count,1);
      assert(Math.abs(evidence.annual.duration_hours-160/60)<1e-8);
    }
    await route('data','time-series');
    await page.waitForFunction(()=>{
      const ui=window.__ICM_WORKBENCH__.uiV2;
      return !ui.graphTimer&&!ui.graphRefreshing;
    });
    const enabled=mode==='inherit';
    assert.equal(await page.locator('#graphObsThreshold').isVisible(),enabled,mode);
    const lines=el=>el.layout.shapes.filter(s=>s.type==='line'&&s.yref!=='paper').map(s=>[s.yref,s.y0]);
    assert.deepEqual(await chart.evaluate(lines),enabled?[['y3',0.2]]:[],mode);
    if(mode!=='other')continue;
    await page.locator('button[data-workspace="reports"]').click();
    const [independent]=await Promise.all([page.waitForEvent('download',{timeout:90000}),page.locator('#downloadReportBtn').click()]);
    const separate=await context.newPage();
    separate.on('pageerror',e=>errors.push(e.message));
    await separate.setContent(await readFile(await independent.path(),'utf8'),{waitUntil:'domcontentloaded'});
    const figure=separate.locator('#assessment-time-graph');
    await figure.locator('.hb-clock-readout').waitFor({state:'attached'});
    assert.deepEqual(await figure.evaluate(lines),[],'No line from a different spill monitor');
    await separate.close();
  }
  guard.assertClean();
  assert.deepEqual(errors,[]);
  console.log('FDV_CLOCK_PASS '+engine);
}finally{await browser.close();}
