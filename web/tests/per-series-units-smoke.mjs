// Independent channel units before assignment, FDV role expansion, real workspace file restore.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {chromium,firefox} from 'playwright';
import {browserLaunchOptions,browserContextOptions} from './browser-environment.mjs';
import {installPrivacyGuard} from './privacy-network.mjs';
import {writeEvidence} from './evidence-output.mjs';
const base=process.env.ICM_BASE_URL||'http://127.0.0.1:8314/';
const name=process.env.ICM_BROWSER||'chromium';
const browser=await ({chromium,firefox}[name]).launch(browserLaunchOptions());
const context=await browser.newContext({...browserContextOptions(),viewport:{width:1440,height:1000},acceptDownloads:true});
const privacy=installPrivacyGuard(context,base),page=await context.newPage(),errors=[],evidence={browser:name,base,checks:[]};
page.on('pageerror',error=>errors.push(error.message));
const nav=route=>page.evaluate(route=>window.__ICM_PRECISION_WORKBENCH__.navigate(...route.split('/'),false),route);
const sourcePanel=page.locator('#sourceSeriesUnits');
async function file(name){
 if(!await sourcePanel.evaluate(el=>el.open))await sourcePanel.locator('summary').press('Enter');
 await page.locator('#sourceSeriesUnitFile').selectOption({label:name});
}
async function unit(column,value,selected=false){
 const attribute=selected?'data-series-unit-key':'data-source-unit-key';
 const controls=page.locator((selected?'#seriesSemanticsRows':'#sourceSeriesUnitRows')+' ['+attribute+']');
 const index=await controls.evaluateAll((els,{column,attribute})=>els.findIndex(el=>JSON.parse(el.getAttribute(attribute))[1]===column),{column,attribute});
 assert.ok(index>=0,'Chooser exists for '+column);
 const select=controls.nth(index),key=await select.getAttribute(attribute);
 await select.selectOption(value);
 await page.waitForFunction(({key,value})=>!state.seriesSemanticsPending.has(key)&&state.seriesUnitOverrides.get(key)===value,{key,value});
 assert.equal(await controls.nth(index).inputValue(),value);
 return key;
}
const values=()=>page.evaluate(async()=>{
 const result={};
 for(const item of state.files.values()){
  if(item.status!=='ready')continue;
  result[item.displayName]={};
  for(const col of item.parsed.columns){
   const payload=await engine.call('series_data',{path:item.virtualPath,column:col,max_points:20});
   result[item.displayName][col]={values:payload.value.filter(v=>v!==null),canonical:seriesUnit(item,col),display:seriesDisplayUnit(item,col)};
  }
 }
 return result;
});
try{
 await privacy.navigate(page,base);await page.waitForFunction(()=>window.__ICM_PRECISION_WORKBENCH__?.navigate);
 await nav('data/time-series');
 const fdv='**IDENTIFIER: 1,FM01\n**FIELD: 3,FLOW,DEPTH,VELOCITY\n**UNITS: 3,L/s,mm,m/s\n**CONSTANTS: 2,START,INTERVAL\n*CSTART\n2601050000 1\n*CEND\n'+'100 200 0.5\n'.repeat(5);
 const csv='timestamp,Flow (L/s),Depth (mm),Velocity (m/s)\n'+Array.from({length:5},(_,i)=>'2026-01-05T00:0'+i+':00,100,200,0.5').join('\n')+'\n';
 await page.setInputFiles('#fileInput',[{name:'Channels-FM01.fdv',mimeType:'text/plain',buffer:Buffer.from(fdv)},{name:'Channels-multiple.csv',mimeType:'text/csv',buffer:Buffer.from(csv)}]);
 await page.waitForFunction(()=>[...state.files.values()].filter(item=>item.status==='ready').length===2,null,{timeout:120000});
 assert.equal(await page.locator('.mapping-panel #sourceSeriesUnits').count(),1);
 assert.equal(await page.locator('.source-panel #sourceSeriesUnits').count(),0);
 assert.equal(await sourcePanel.evaluate(el=>el.open),false);
 // No staged role is required to reach and edit any channel unit.
 await page.selectOption('#observedSelect','');await page.selectOption('#modelSelect',[]);await page.selectOption('#rainSelect','');
 const before=await values();
 for(const filename of ['Channels-FM01.fdv','Channels-multiple.csv']){
  await file(filename);assert.equal(await page.locator('#sourceSeriesUnitRows [data-source-unit-key]').count(),3);
  const cols=await page.locator('#sourceSeriesUnitRows [data-source-unit-key]').evaluateAll(els=>els.map(el=>JSON.parse(el.dataset.sourceUnitKey)[1]));
  const flow=cols.find(col=>/^flow/i.test(col)),depth=cols.find(col=>/^depth/i.test(col)),velocity=cols.find(col=>/^velocity/i.test(col));assert.ok(flow&&depth&&velocity);
  await unit(flow,'m³/s');await unit(depth,'m');await unit(velocity,'m/s');
  assert.equal(await page.inputValue('#observedSelect'),'');assert.deepEqual(await page.locator('#modelSelect option:checked').evaluateAll(els=>els.map(el=>el.value)),[]);
  evidence.checks.push({filename,columns:cols,units:['m³/s','m','m/s'],stage:'before role assignment'});
 }
 const changed=await values();
 for(const filename of Object.keys(before))for(const col of Object.keys(before[filename])){
  assert.deepEqual(changed[filename][col].values,before[filename][col].values,'Canonical values unchanged: '+filename+' '+col);
  const quantity=/^flow/i.test(col)?'flow':/^depth/i.test(col)?'depth':'velocity';
  assert.equal(changed[filename][col].canonical,quantity==='flow'?'m³/s':quantity==='depth'?'m':'m/s');
  assert.equal(changed[filename][col].display,quantity==='flow'?'m³/s':quantity==='depth'?'m':'m/s');
 }
 const fdvKey=await page.locator('#observedSelect option').evaluateAll(els=>els.find(el=>el.textContent.includes('Channels-FM01.fdv'))?.value);assert.ok(fdvKey);
 await page.selectOption('#observedSelect',fdvKey);await page.click('#applyMappingBtn');
 await page.waitForFunction(()=>!document.querySelector('#applyMappingBtn').disabled&&document.querySelector('#mappingStatus').textContent.startsWith('Observed:')&&window.__ICM_WORKBENCH__.uiV2.graphRefreshing===false&&window.__ICM_WORKBENCH__.lastPanelOrder?.length===3,null,{timeout:120000});
 assert.equal(await page.locator('#seriesSemanticsRows [data-series-unit-key]').count(),3,'Every selected FDV hydraulic channel has its own chooser');
 const selected=await page.locator('#seriesSemanticsRows [data-series-unit-key]').evaluateAll(els=>els.map(el=>({column:JSON.parse(el.dataset.seriesUnitKey)[1],unit:el.value})));
 assert.deepEqual(Object.fromEntries(selected.map(x=>[x.column,x.unit])),{depth:'m',flow:'m³/s',velocity:'m/s'});
 assert.deepEqual(await page.locator('#sourceSeriesUnitFile option').allTextContents(),['Channels-multiple.csv']);
 assert.equal(await page.locator('#sourceTools button:visible').count(),4);
 assert.equal(await page.locator('#sourceUnitsPrevious,#sourceUnitsNext').evaluateAll(nodes=>nodes.every(node=>!node.getClientRects().length)),true);
 const selectedPanel=page.locator('#seriesSemanticsRows');
 assert.equal(await selectedPanel.locator('[data-series-quantity-key]:disabled').count(),3,'Native quantities are read-only');
 assert.equal(await selectedPanel.locator('[data-series-unit-key]:enabled').count(),3,'All channel units remain editable');
 await selectedPanel.locator('[data-series-unit-key]').first().focus();
 await page.keyboard.press('Tab');
 assert.equal(await selectedPanel.locator('[data-series-unit-key]').nth(1).evaluate(el=>el===document.activeElement),true);
 const applied=await page.evaluate(()=>JSON.stringify(state.mapping));
 const csvFlow=await page.locator('#modelSelect option').evaluateAll(options=>options.find(option=>option.textContent.includes('Channels-multiple.csv')&&option.textContent.includes('Flow'))?.value);
 assert.ok(csvFlow);
 await page.selectOption('#modelSelect',csvFlow);
 assert.equal(await page.locator('#pendingAssignmentNotice').isVisible(),true);
 const appliedHeading=page.getByRole('heading',{name:'Currently applied',exact:true});
 assert(await appliedHeading.isVisible());
 assert(await appliedHeading.evaluate(el=>el.nextElementSibling===document.getElementById('mappingStatus')));
 assert.match(await page.locator('#mappingStatus').innerText(),/^Observed: .*0 comparison scenario/);
 assert.equal(await page.evaluate(()=>JSON.stringify(state.mapping)),applied);
 const channels=await page.locator('[data-series-unit-key],[data-source-unit-key]').evaluateAll(nodes=>nodes.map(node=>node.dataset.seriesUnitKey||node.dataset.sourceUnitKey));
 assert.equal(new Set(channels).size,6);
 assert.equal(channels.length,6,'One chooser per channel across selected and unassigned lists');
 for(const width of [1440,1024,768,640,390]){
  await page.setViewportSize({width,height:900});
  if(width===390){
   const first=page.locator('#seriesSemanticsRows [data-series-unit-key]').first();
   await first.focus();
   await page.keyboard.press('Tab');
   const next=page.locator('#seriesSemanticsRows [data-series-unit-key]').nth(1);
   assert(await next.evaluate(node=>node===document.activeElement));
   await next.evaluate(node=>node.scrollIntoView({block:'center'}));
   if(process.env.ICM_EVIDENCE_DIR)await page.screenshot({path:process.env.ICM_EVIDENCE_DIR+'/'+name+'-mapping-mobile.png'});
   assert(await next.evaluate(node=>{
    const rect=node.getBoundingClientRect();
    return rect.left>=0&&rect.right<=innerWidth&&document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2)===node;
   }),'The focused second unit is fully on screen and unobstructed');
  }
  assert.equal(await page.locator('.mapping-panel,#sourceTools,.series-semantics-row').evaluateAll(nodes=>nodes.every(node=>node.scrollWidth<=node.clientWidth+1)),true,'Controls fit at '+width+'px');
 }
 await page.setViewportSize({width:1440,height:1000});
 assert.equal(await page.locator('#seriesSemanticsRows [data-series-unit-key]').count(),4);
 assert.equal(await page.locator('#sourceSeriesUnitRows [data-source-unit-key]').count(),2);
 await page.selectOption('#modelSelect',[]);
 assert.equal(await page.locator('#sourceSeriesUnitRows [data-source-unit-key]').count(),3);

 assert.equal(await page.locator('#pendingAssignmentNotice').isVisible(),false);
 assert.equal(await page.evaluate(()=>JSON.stringify(state.mapping)),applied);
 const plotted=await page.locator('#timeChart').evaluate(el=>el.data.filter(t=>t.type!=='table').map(t=>({name:t.name,first:t.y.find(v=>v!==null)})));
 assert.equal(plotted.find(t=>/flow/i.test(t.name)).first,.1);assert.equal(plotted.find(t=>/depth/i.test(t.name)).first,.2);assert.equal(plotted.find(t=>/velocity/i.test(t.name)).first,.5);
 evidence.plotted=plotted;
 // Restore the exact source/channel choices via the user's local JSON export/intake.
 await nav('reports/workspace');const pending=page.waitForEvent('download');await page.locator('#downloadWorkspaceBtn').click();const download=await pending;
 const bytes=await fs.readFile(await download.path()),snapshot=JSON.parse(bytes.toString());assert.equal(snapshot.series_unit_overrides.length,6);
 await nav('data/time-series');await unit('flow','L/s',true);await unit('depth','mm',true);
 await nav('reports/workspace');await page.setInputFiles('#workspaceInput',{name:'channel-units-workspace.json',mimeType:'application/json',buffer:bytes});
 await page.waitForFunction(()=>state.seriesUnitOverrides.size===6&&[...state.seriesUnitOverrides.values()].filter(v=>v==='m³/s').length===2&&[...state.seriesUnitOverrides.values()].filter(v=>v==='m').length===2,null,{timeout:120000});
 await page.waitForFunction(()=>window.__ICM_WORKBENCH__.workspaceRestore?.matched===2&&Boolean(window.__ICM_WORKBENCH__.workspaceRestore?.completedAt),null,{timeout:120000});
 await nav('data/time-series');const restored=await values();assert.deepEqual(restored,changed);
 assert.deepEqual(await page.locator('#seriesSemanticsRows [data-series-unit-key]').evaluateAll(els=>els.map(el=>({column:JSON.parse(el.dataset.seriesUnitKey)[1],unit:el.value}))),selected);
 evidence.before=before;evidence.changed=changed;evidence.restored=restored;evidence.workspaceEntries=snapshot.series_unit_overrides;
 evidence.screenshot=await writeEvidence((process.env.ICM_EVIDENCE_DIR||'/tmp/hydra-channel-units')+'/'+name+'.png',await page.screenshot({fullPage:false}));
 privacy.assertClean();assert.deepEqual(errors,[]);evidence.status='PASS';console.log(name+' CHANNEL_UNITS_PASS');
}catch(error){evidence.status='FAIL';evidence.error=error.stack;evidence.errors=errors;console.error(error);process.exitCode=1;}
finally{console.log('EVIDENCE '+await writeEvidence((process.env.ICM_EVIDENCE_DIR||'/tmp/hydra-channel-units')+'/'+name+'.json',JSON.stringify(evidence,null,2)));await browser.close();}
