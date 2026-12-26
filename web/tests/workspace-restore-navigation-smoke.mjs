import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {writeFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {browserContextOptions,browserLaunchOptions} from './browser-environment.mjs';
import {installPrivacyGuard} from './privacy-network.mjs';

const base=process.env.ICM_BASE_URL, receipt=process.env.ICM_RESTORE_LIFECYCLE_RECEIPT;
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const csv='Timestamp,Value\n2026-01-01T00:00:00,100\n2026-01-01T00:05:00,200\n2026-01-01T00:10:00,300';
const filename='synthetic-restore-crash.csv';
const notes='Synthetic durable prior';

const browser=await chromium.launch(browserLaunchOptions());
try{
  const context=await browser.newContext(browserContextOptions());
  const guard=installPrivacyGuard(context,base);
  const route=(page,area,section)=>page.evaluate(([a,s])=>__ICM_PRECISION_WORKBENCH__.navigate(a,s,true),[area,section]);
  const open=async()=>{
    const page=await context.newPage();
    page.setDefaultTimeout(60000);
    await guard.navigate(page,base);
    await page.waitForFunction(()=>HBWorkspaceSession&&HBWorkspaceSession.currentView()&&!HBWorkspaceSession.locked());
    return page;
  };
  const read=page=>page.evaluate(async()=>{
    const record=await HBWorkspaceSession.read();
    function binary(value){
      if(value instanceof Blob||value instanceof ArrayBuffer||ArrayBuffer.isView(value))return true;
      return value&&typeof value==='object'&&Object.values(value).some(binary);
    }
    return {record,binary:binary(record),generation:HBWorkspaceSession.generation(),files:state.files.size,
      notes:$('reviewNotes').value,mapped:Boolean(state.mapping.observed),
      qualifiedResults:Boolean(state.comparisons.length||state.spillSnapshot||state.rating||state.storage),
      status:$('workspaceStatus').textContent};
  });
  const page=await open();
  await route(page,'data','time-series');
  await page.setInputFiles('#fileInput',{name:filename,mimeType:'text/csv',buffer:Buffer.from(csv)});
  await page.waitForFunction(()=>__ICM_WORKBENCH__.stateSummary().readyFiles===1&&!document.body.classList.contains('operation-busy'));
  const observed=await page.locator('#observedSelect option').filter({hasText:filename}).first().getAttribute('value');
  await page.selectOption('#observedSelect',observed);
  await page.locator('#applyMappingBtn').click();
  await page.waitForFunction(()=>state.mapping.observed&&!document.body.classList.contains('operation-busy'));
  const nativeValues=await page.evaluate(async()=>{
    const item=[...state.files.values()].find(file=>file.status==='ready');
    return (await engine.call('series_data',{path:item.virtualPath,column:'Value'})).value;
  });
  assert.deepEqual(nativeValues,[100,200,300]);
  await route(page,'reports','workspace');
  await page.locator('#reviewNotes').fill(notes);
  await route(page,'network','schematic');
  await page.locator('#nsDetailed').waitFor();
  await page.evaluate(()=>{
    const graph=ICMNetworkCore.empty();
    graph.nodes=[{id:'kept',type:'manhole',colour:'blue',name:'Synthetic prior graph',x:140,y:180,bindings:[],exclusions:[]}];
    ICMNetworkSchematic.restore(graph);
  });
  await page.waitForFunction(async()=>(await HBWorkspaceSession.read())?.configuration.workspace.network_schematic?.nodes.length===1);
  await route(page,'reports','workspace');
  await page.locator('#workspaceName').fill('Synthetic navigation baseline');
  await page.locator('#saveNamedWorkspaceBtn').click();
  await page.waitForFunction(()=>Object.hasOwn(HBWorkspaceSession.named(),'Synthetic navigation baseline'));
  const prior=await read(page);
  const winner=await open();
  await route(winner,'reports','workspace');
  await page.evaluate(()=>{
    const schedule=window.setTimeout, save=HBWorkspaceSession.saveNetwork;
    const observe=e=>localStorage.setItem('synthetic-navigation-event-'+e.type,
      JSON.stringify({trusted:e.isTrusted,type:e.type,visibility:document.visibilityState}));
    window.addEventListener('pagehide',observe,true);
    document.addEventListener('visibilitychange',observe,true);
    HBWorkspaceSession.saveNetwork=function(graph){
      localStorage.setItem('synthetic-navigation-writer',JSON.stringify({
        generation:HBWorkspaceSession.generation(),name:graph.nodes[0].name
      }));
      const pending=save.call(this,graph);
      pending.then(()=>localStorage.setItem('synthetic-navigation-save-outcome','resolved'),
        ()=>localStorage.setItem('synthetic-navigation-save-outcome','rejected'));
      return pending;
    };
    window.setTimeout=function(callback,delay,...args){
      if(callback.name==='flushSave'&&delay===250){
        window.setTimeout=schedule;
        window.navigationSaveQueued=true;
        return schedule(()=>{},delay);
      }
      return schedule.call(this,callback,delay,...args);
    };
    const graph=ICMNetworkSchematic.snapshot();
    graph.nodes[0].name='Synthetic stale queued graph';
    ICMNetworkSchematic.restore(graph);
  });
  assert(await page.evaluate(()=>window.navigationSaveQueued));
  const candidate=structuredClone(prior.record.configuration.workspace);
  candidate.review_notes='Synthetic successful navigation replacement';
  candidate.network_schematic.nodes[0].name='Synthetic replacement graph';
  await winner.setInputFiles('#workspaceInput',{name:'synthetic-navigation.json',
    mimeType:'application/json',buffer:Buffer.from(JSON.stringify(candidate))});
  await winner.getByRole('dialog',{name:'Restore workspace'}).getByRole('button',{name:'Replace workspace'}).click();
  await winner.waitForFunction(generation=>HBWorkspaceSession.generation()===generation+1&&!HBWorkspaceSession.locked(),prior.generation);
  const committed=await read(winner);
  assert.equal(committed.notes,candidate.review_notes);
  assert.equal(await winner.evaluate(()=>localStorage.getItem('synthetic-navigation-writer')),null);
  await page.goto('about:blank');
  const {writer,events,saveOutcome}=await winner.evaluate(()=>({
    writer:JSON.parse(localStorage.getItem('synthetic-navigation-writer')),
    events:['pagehide','visibilitychange'].map(type=>JSON.parse(localStorage.getItem('synthetic-navigation-event-'+type))).filter(Boolean),
    saveOutcome:localStorage.getItem('synthetic-navigation-save-outcome')
  }));
  if(receipt)await writeFile(receipt,JSON.stringify({writer,events,saveOutcome,committedGeneration:committed.generation,committedSha256:digest(committed.record)},null,2));
  assert.equal(writer?.generation,prior.generation);
  assert.equal(writer.name,'Synthetic stale queued graph');
  const reopenedPage=await open();
  await reopenedPage.waitForFunction(()=>$('workspaceStatus').textContent.includes('Source files must be reattached'));
  const reopened=await read(reopenedPage);
  assert.deepEqual(reopened.record,committed.record);
  assert.equal(reopened.generation,committed.generation);
  assert.equal(reopened.notes,candidate.review_notes);
  assert.equal(reopened.files,0);
  assert.equal(reopened.binary,false);
  assert.equal(reopened.qualifiedResults,false);
  if(receipt)await writeFile(receipt,JSON.stringify({writer,events,saveOutcome,committedGeneration:committed.generation,
    committedSha256:digest(committed.record),reopenedSha256:digest(reopened.record),files:reopened.files,
    qualifiedResults:reopened.qualifiedResults},null,2));
  console.log('PASS navigation reached the stale writer and cold reopen recovered the exact replacement');
  console.log('Lifecycle observations:',JSON.stringify(events),'save outcome:',saveOutcome);
  guard.assertClean();
}finally{await browser.close();}
