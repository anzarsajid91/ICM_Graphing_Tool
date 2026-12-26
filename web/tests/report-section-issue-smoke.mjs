import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {browserContextOptions,browserLaunchOptions} from './browser-environment.mjs';
import {installPrivacyGuard} from './privacy-network.mjs';

const base=process.env.ICM_BASE_URL;
const browser=await chromium.launch(browserLaunchOptions());
try{
  const context=await browser.newContext({...browserContextOptions(),acceptDownloads:true,viewport:{width:1440,height:1000}});
  const page=await context.newPage(),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  const guard=installPrivacyGuard(context,base);
  const route=(target,area,section)=>target.evaluate(([a,s])=>__ICM_PRECISION_WORKBENCH__.navigate(a,s,true),[area,section]);
  await guard.navigate(page,base);
  await route(page,'network','schematic');
  await page.locator('#nsDetailed').waitFor();
  await page.evaluate(()=>{
    const graph=ICMNetworkCore.empty();
    graph.nodes=[{id:'A',name:'Synthetic receipt inflow',type:'manhole',colour:'blue',x:150,y:90,bindings:[],exclusions:[]}];
    ICMNetworkSchematic.restore(graph);
  });
  await page.waitForFunction(()=>HBWorkspaceSession.generation()>0);
  await route(page,'reports','report-generation');
  await page.getByLabel('Report template',{exact:true}).selectOption('network');
  await page.locator('#reportIncludeCalculations').check();
  await page.getByRole('button',{name:'Preview assessment report',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Assessment report preview'});
  const frame=dialog.frameLocator('iframe');
  const suggested=dialog.getByText(/^Suggested filename: /);
  const snapshot=async state=>{
    await frame.locator('meta[name="hb-report-state"]').waitFor({state:'attached'});
    const doc=await frame.locator('html').evaluate(el=>({
      state:el.querySelector('meta[name="hb-report-state"]').content,
      issue:el.querySelector('meta[name="hb-report-issue"]').content,
      filename:el.querySelector('meta[name="hb-report-filename"]').content,
      sections:JSON.parse(el.querySelector('meta[name="hb-report-sections"]').content),
      title:el.querySelector('title').textContent,
      text:el.querySelector('body').textContent,
    }));
    assert.equal(doc.state,state);
    assert.equal(await suggested.textContent(),'Suggested filename: '+doc.filename);
    assert(doc.title.includes(state)&&doc.title.includes(doc.issue));
    assert(doc.filename.endsWith(doc.issue+'-'+state+'.html')&&doc.text.includes(doc.filename));
    return doc;
  };
  const download=async doc=>{
    const expected=await dialog.locator('iframe').getAttribute('srcdoc');
    const next=page.waitForEvent('download');
    await dialog.getByRole('button',{name:'Download preview'}).click();
    const file=await next;
    assert.equal(file.suggestedFilename(),doc.filename);
    assert.equal(await readFile(await file.path(),'utf8'),expected);
  };
  const draft=await snapshot('DRAFT');
  assert(draft.text.includes('Engineering calculation sheets · Withheld'));
  assert.equal(draft.sections.find(item=>item.key==='calculations').state,'withheld');
  assert(draft.text.includes('Synthetic receipt inflow'));
  assert(draft.text.includes('Comparison diagnostics · never selected'));
  await download(draft);
  console.log('PASS mixed report issues an exact DRAFT filename and identical preview bytes with an explicit withheld heading');

  await dialog.getByRole('button',{name:'Omit Engineering calculation sheets and refresh',exact:true}).click();
  await frame.locator('meta[name="hb-report-state"][content="CURRENT"]').waitFor({state:'attached'});
  const current=await snapshot('CURRENT');
  assert.notEqual(draft.issue,current.issue);
  assert(current.text.includes('Engineering calculation sheets · intentionally omitted'));
  assert.equal(current.sections.find(item=>item.key==='calculations').state,'intentionally omitted');
  assert(current.text.includes('Synthetic receipt inflow'));
  await download(current);
  console.log('PASS one-click omission produces a distinct CURRENT network issue with receipt and exact bytes');

  const other=await context.newPage();
  await guard.navigate(other,base);
  await route(other,'reports','workspace');
  const oldGeneration=await other.evaluate(()=>HBWorkspaceSession.generation());
  await other.locator('#workspaceName').fill('Synthetic new receipt scope');
  await other.locator('#saveNamedWorkspaceBtn').click();
  await other.waitForFunction(g=>HBWorkspaceSession.generation()>g,oldGeneration);
  let extra=0;
  page.on('download',()=>extra++);
  await dialog.getByRole('button',{name:'Download preview'}).click();
  await dialog.getByText(/export withheld/i).waitFor();
  assert.equal(extra,0);
  assert.deepEqual(errors,[]);
  console.log('PASS changed committed generation withholds the existing preview without bytes');
  await route(other,'data','time-series');
  await other.setInputFiles('#fileInput',{name:'synthetic-sole-series.csv',mimeType:'text/csv',
    buffer:Buffer.from('Timestamp,Depth (m)\n2026-01-01T00:00:00,1\n2026-01-01T00:05:00,2\n2026-01-01T00:10:00,3\n')});
  await other.waitForFunction(()=>__ICM_WORKBENCH__.stateSummary().readyFiles===1&&!document.body.classList.contains('operation-busy'),null,{timeout:90000});
  const observed=await other.locator('#observedSelect option').filter({hasText:'synthetic-sole-series'}).first().getAttribute('value');
  await other.selectOption('#observedSelect',observed);
  await other.locator('#applyMappingBtn').click();
  await other.waitForFunction(()=>state.mapping.observed&&!document.body.classList.contains('operation-busy'));
  await route(other,'reports','report-generation');
  await other.getByLabel('Report template',{exact:true}).selectOption('network');
  await other.locator('#reportIncludeNetwork').uncheck();
  await other.locator('#reportIncludeTimeSeries').check();
  const output=other.waitForEvent('download');
  await other.locator('#downloadReportBtn').click();
  const sole=await output;
  const html=await readFile(await sole.path(),'utf8');
  assert.match(sole.suggestedFilename(),/-CURRENT\.html$/);
  assert.match(html,/Full time-period graph/);
  assert.match(html,/synthetic-sole-series/);
  console.log('PASS sole time series with real mapped samples issues CURRENT');

  await other.getByLabel('Report template',{exact:true}).selectOption('calculations');
  const missing=other.waitForEvent('download');
  await other.locator('#downloadReportBtn').click();
  const withheld=await missing;
  assert.match(withheld.suggestedFilename(),/-DRAFT\.html$/);
  assert.match(await readFile(await withheld.path(),'utf8'),/Engineering calculation sheets · Withheld/);
  console.log('PASS only an unsupported section yields an explicit DRAFT issue');

  await other.locator('[data-workspace="hydraulics"]').click();
  await other.getByRole('tab',{name:'System curve',exact:true}).click();
  const system=other.locator('#tab-pipe-system');
  for(const [key,value] of Object.entries({static_head_m:-1,flow_m3_s:.05,curve_max_m3_s:.15,diameter_m:.3,length_m:1000,
    darcy_factor:.02,minor_k:2,entrance_k:.5,exit_k:1}))
    await system.locator('[name="'+key+'"]').fill(String(value));
  await system.getByRole('button',{name:'Calculate',exact:true}).click();
  await system.getByRole('status').filter({hasText:'System curve calculated'}).waitFor();
  await route(other,'reports','report-generation');
  await other.getByLabel('Report template',{exact:true}).selectOption('calculations');
  await other.getByRole('checkbox',{name:'Pipe head loss and system curves calculation sheet',exact:true}).check();
  const calculation=other.waitForEvent('download');
  await other.locator('#downloadReportBtn').click();
  const qualified=await calculation;
  assert.match(qualified.suggestedFilename(),/-CURRENT\.html$/);
  assert.match(await readFile(await qualified.path(),'utf8'),/Total required head/);
  console.log('PASS sole calculation with a current sheet issues CURRENT');
  guard.assertClean();
}finally{await browser.close();}
