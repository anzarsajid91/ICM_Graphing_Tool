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
const receipts=[];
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
  let page=await open();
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
  for(const trigger of ['timer','visibilitychange','pagehide']){
    await route(page,'reports','workspace');
    await page.evaluate(()=>{
      const schedule=window.setTimeout;
      window.setTimeout=function(callback,delay,...args){
        if(callback.name==='flushSave'&&delay===250){
          window.setTimeout=schedule;
          window.releaseScheduledGraphSave=callback;
          return schedule(()=>{},delay);
        }
        return schedule.call(this,callback,delay,...args);
      };
      const graph=ICMNetworkSchematic.snapshot();
      graph.nodes[0].name='Synthetic old generation edit '+crypto.randomUUID();
      ICMNetworkSchematic.restore(graph);
    });
    assert(await page.evaluate(()=>Boolean(window.releaseScheduledGraphSave)));
    await page.locator('#workspaceName').fill('Synthetic saved graph before '+trigger);
    await page.locator('#saveNamedWorkspaceBtn').click();
    await page.waitForFunction(name=>Object.hasOwn(HBWorkspaceSession.named(),name),'Synthetic saved graph before '+trigger);
    const prior=await read(page);
    const candidate=structuredClone(prior.record.configuration.workspace);
    candidate.network_schematic.nodes[0].name='Synthetic rejected candidate';
    candidate.review_notes='Synthetic rejected notes';
    candidate.series_quantity_overrides=[{series:candidate.mapping.observed,quantity:'flow',unit:'L/s'}];
    await page.evaluate(()=>{
      const call=BrowserPythonEngine.prototype.call,save=HBWorkspaceSession.saveNetwork;
      window.graphWriterCalls=0;
      window.restoreLifecycleWriter=()=>{HBWorkspaceSession.saveNetwork=save;};
      HBWorkspaceSession.saveNetwork=async function(...args){
        try{return await save.apply(this,args);}
        finally{window.graphWriterCalls++;}
      };
      BrowserPythonEngine.prototype.call=async function(name,...args){
        const result=await call.call(this,name,...args);
        if(this.detached&&name==='set_series_quantity'){
          BrowserPythonEngine.prototype.call=call;
          await new Promise((_,reject)=>{
            window.rejectLifecycleCandidate=()=>reject(Error('Synthetic interruption after detached worker mutation'));
          });
        }
        return result;
      };
    });
    await page.setInputFiles('#workspaceInput',{name:'synthetic-lifecycle-candidate.json',
      mimeType:'application/json',buffer:Buffer.from(JSON.stringify(candidate))});
    const dialog=page.getByRole('dialog',{name:'Restore workspace'});
    await dialog.getByRole('button',{name:'Replace workspace'}).click();
    await page.waitForFunction(()=>Boolean(window.rejectLifecycleCandidate));
    const blocked=await page.evaluate(async trigger=>{
      if(trigger==='timer')window.releaseScheduledGraphSave();
      else if(trigger==='pagehide')window.dispatchEvent(new PageTransitionEvent('pagehide'));
      else{
        Object.defineProperty(document,'visibilityState',{configurable:true,value:'hidden'});
        try{document.dispatchEvent(new Event('visibilitychange'));}
        finally{delete document.visibilityState;}
      }
      const item=[...state.files.values()].find(file=>file.status==='ready');
      const values=(await engine.call('series_data',{path:item.virtualPath,column:'Value'})).value;
      return {values,generation:HBWorkspaceSession.generation(),liveGraph:ICMNetworkSchematic.snapshot().nodes[0].name,
        durable:await HBWorkspaceSession.read(),writerCalls:window.graphWriterCalls};
    },trigger);
    assert.equal(blocked.writerCalls,1);
    assert.deepEqual(blocked.values,nativeValues);
    assert.equal(blocked.generation,prior.generation);
    assert.equal(blocked.liveGraph,prior.record.configuration.workspace.network_schematic.nodes[0].name);
    assert.deepEqual(blocked.durable,prior.record);
    await page.evaluate(()=>{window.rejectLifecycleCandidate();window.rejectLifecycleCandidate=null;});
    await dialog.getByText(/Nothing changed/).waitFor();
    await dialog.getByRole('button',{name:'Close',exact:true}).click();
    await page.evaluate(()=>{
      window.releaseScheduledGraphSave();
      window.restoreLifecycleWriter();
    });
    const after=await read(page);
    assert.deepEqual(after.record,prior.record);
    assert.equal(after.notes,notes);
    assert.equal(after.generation,prior.generation);
    const reopenedPage=await open();
    await reopenedPage.waitForFunction(()=>$('workspaceStatus').textContent.includes('Source files must be reattached'));
    const reopened=await read(reopenedPage);
    assert.deepEqual(reopened.record,prior.record);
    assert.equal(reopened.generation,prior.generation);
    assert.equal(reopened.notes,notes);
    assert.equal(reopened.files,0);
    assert.equal(reopened.qualifiedResults,false);
    await reopenedPage.close();
    receipts.push({trigger,writerCalls:blocked.writerCalls,detachedWorkerFaultReached:true,oldWorkerValues:blocked.values,
      priorGeneration:prior.generation,priorSha256:digest(prior.record),afterSha256:digest(after.record),
      reopenedSha256:digest(reopened.record)});
    if(receipt)await writeFile(receipt,JSON.stringify(receipts,null,2)+'\n');
    console.log('PASS '+trigger+' writer fenced during detached restore and rejection reopens the exact prior record');
  }
  guard.assertClean();
}finally{await browser.close();}
