import assert from 'node:assert/strict';
import {chromium,firefox} from 'playwright';
import {browserLaunchOptions,browserContextOptions} from './browser-environment.mjs';
import {installPrivacyGuard} from './privacy-network.mjs';

const engine=process.env.ICM_BROWSER||'chromium';
const base=process.env.ICM_BASE_URL||'http://127.0.0.1:8000/';
const timezoneId=process.env.ICM_PREVIEW_TIME_ZONE||'America/New_York';
const browser=await (engine==='firefox'?firefox:chromium).launch(browserLaunchOptions());
try{
  const context=await browser.newContext({...browserContextOptions(),viewport:{width:1440,height:1000},timezoneId});
  const guard=installPrivacyGuard(context,base);
  const page=await context.newPage();
  await guard.navigate(page,base);
  await page.locator('button[data-workspace="data"]').click();
  await page.evaluate(async()=>{
    await loadVendorScript('Plotly');
    const chart=document.getElementById('timeChart');
    await Plotly.newPlot(chart,[],{});
    window.syntheticOtherHover=0;
    chart.on('plotly_hover',()=>window.syntheticOtherHover++);
    const times=['00:00','00:04','00:06','00:09','00:24','00:37','00:46'];
    const stamps=times.map(time=>'2025-07-01T'+time+':00');
    const series=(column,timestamps,values)=>({column,timestamps,values,quantity:'flow',
      canonical_unit:'m³/s',unit_status:'resolved',display_count:values.length});
    window.syntheticPreview={
      id:'synthetic-preview-clock',displayName:'Synthetic preview',
      preview:{eligible:true,series:[
        series('Synthetic sparse flow',stamps.slice(0,6),[1,null,null,24,3,null]),
        series('Synthetic continuous flow',stamps,[2,3,4,5,6,7,8]),
      ]},
    };
    await ICMFastPath.renderPreview(window.syntheticPreview,'combined',false);
  });
  const chart=page.locator('#timeChart');
  await chart.scrollIntoViewIfNeeded();
  const status=page.locator('#fastpathPreviewStatus');
  const move=async time=>{
    const pixel=await chart.evaluate((el,time)=>{
      const position=el.getBoundingClientRect(),x=el._fullLayout.xaxis,y=el._fullLayout.yaxis;
      return [position.left+x._offset+x.d2p('2025-07-01T'+time+':00'),position.top+y._offset+y._length/2];
    },time);
    await page.mouse.move(...pixel);
  };
  await move('00:05');
  await status.getByText(/Missing source value in Synthetic sparse flow.*other series values hidden/).waitFor();
  assert.match(await status.textContent(),/2025-07-01T00:0[46]:00/);
  assert.equal(await chart.locator('.hoverlayer .hovertext').count(),0);
  await move('00:09');
  assert.doesNotMatch(await status.textContent(),/Missing source value/);
  await move('00:46');
  assert.doesNotMatch(await status.textContent(),/Missing source value/);
  await chart.evaluate(el=>Plotly.relayout(el,{'xaxis.range':['2025-07-01T00:02:00','2025-07-01T00:12:00']}));
  await move('00:04');
  await status.getByText(/Missing source value/).waitFor();
  assert.deepEqual(await chart.evaluate(el=>el.data[0].y),[1,null,null,24,3,null]);
  assert.ok(await page.evaluate(()=>window.syntheticOtherHover>0),'Existing hover listener still receives events');
  await page.evaluate(()=>drawTimeChart());
  assert.equal(await chart.evaluate(el=>Boolean(el.__icmFastPathGapHover)),false);
  guard.assertClean();
  console.log(JSON.stringify({engine,browser:browser.version(),timezoneId,explicitGap:true,
    legitimateExtrema:true,unrelatedLaterSample:true,zoom:true,preservedListener:true,canonicalHandoff:true}));
}finally{
  await browser.close();
}
