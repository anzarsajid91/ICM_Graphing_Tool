import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import { chromium } from 'playwright';
import { browserLaunchOptions, browserContextOptions } from './browser-environment.mjs';
import { installPrivacyGuard } from './privacy-network.mjs';

const base=process.env.ICM_BASE_URL, dest=process.env.ICM_EVIDENCE_DIR;
const browser=await chromium.launch(browserLaunchOptions());
const receipts=[];
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const timeout=60000;
try{
  const context=await browser.newContext({...browserContextOptions(),viewport:{width:900,height:900}});
  const page=await context.newPage();
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  const guard=installPrivacyGuard(context,base,{canaries:['HB-R1-SYNTHETIC-CANARY']});
  page.setDefaultTimeout(timeout);
  await fs.mkdir(dest,{recursive:true});
  await guard.navigate(page,base);
  const idle=async target=>target.waitForFunction(()=>window.HBWorkspaceSession&&!HBWorkspaceSession.locked(),null,{timeout});
  await idle(page);
  const fileRestore=async (candidate,name)=>{
    await page.setInputFiles('#workspaceInput',{name:name+'.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(candidate))});
    return page.getByRole('dialog',{name:'Restore workspace'});
  };
  await page.evaluate(()=>__ICM_PRECISION_WORKBENCH__.navigate('reports','workspace',true));
  const pristine=await page.evaluate(()=>JSON.parse(JSON.stringify(workspaceObject(false))));
  const dirtyWithoutMapping=await page.evaluate(()=>{
    $('reviewNotes').value='Synthetic draft review notes';
    $('gapInput').value='1800';
    return {notes:$('reviewNotes').value,gap:$('gapInput').value,mapping:state.mapping};
  });
  const dirtySheet=await fileRestore(pristine,'synthetic-clean-config');
  await dirtySheet.getByRole('button',{name:'Replace workspace'}).waitFor();
  assert.deepEqual(await dirtySheet.locator('li').allTextContents(),['Review notes','Analysis settings']);
  assert.equal(await page.evaluate(()=>document.activeElement.textContent),'Cancel');
  for(const width of [320,390,900]){
    await page.setViewportSize({width,height:844});
    const fit=await dirtySheet.evaluate(el=>({width:el.clientWidth,scroll:el.scrollWidth,
      left:el.getBoundingClientRect().left,right:el.getBoundingClientRect().right,viewport:innerWidth}));
    assert.ok(fit.scroll<=fit.width+1&&fit.left>=0&&fit.right<=width+1,JSON.stringify(fit));
    receipts.push({route:'unmapped-dirty-preview',width,fit});
    await page.screenshot({path:dest+'/unmapped-dirty-'+width+'.png'});
  }
  await page.keyboard.press('Escape');
  assert.deepEqual(await page.evaluate(()=>({notes:$('reviewNotes').value,gap:$('gapInput').value,mapping:state.mapping})),dirtyWithoutMapping);
  assert.equal(await page.evaluate(()=>HBWorkspaceSession.read()),null);
  const matching=await page.evaluate(()=>JSON.parse(JSON.stringify(workspaceObject(false))));
  await fileRestore(matching,'synthetic-same-config');
  await page.waitForFunction(()=>HBWorkspaceSession.generation()===1&&!HBWorkspaceSession.locked(),null,{timeout});
  assert.deepEqual(await page.evaluate(()=>({notes:$('reviewNotes').value,gap:$('gapInput').value,mapping:state.mapping})),dirtyWithoutMapping);
  console.log('PASS unmapped dirty notes and gap get a targeted Cancel-default preview at 320, 390 and 900 px; an unchanged candidate restores in one action');
  await page.evaluate(()=>{$('reviewNotes').value='';$('gapInput').value='900';});
  await page.evaluate(()=>__ICM_PRECISION_WORKBENCH__.navigate('data','time-series',true));
  const content=['Timestamp,Value','2026-01-01T00:00:00,100','2026-01-01T00:05:00,200','2026-01-01T00:10:00,300'].join('\n');
  await page.setInputFiles('#fileInput',{name:'HB-R1-SYNTHETIC-CANARY.csv',mimeType:'text/csv',buffer:Buffer.from(content)});
  await page.waitForFunction(()=>__ICM_WORKBENCH__.stateSummary().readyFiles===1&&!document.body.classList.contains('operation-busy'),null,{timeout});
  const obs=await page.locator('#observedSelect option').filter({hasText:'HB-R1-SYNTHETIC-CANARY'}).first().getAttribute('value');
  await page.selectOption('#observedSelect',obs);
  await page.locator('#applyMappingBtn').click();
  await page.waitForFunction(()=>!document.body.classList.contains('operation-busy')&&state.mapping.observed,null,{timeout});
  await page.evaluate(()=>__ICM_PRECISION_WORKBENCH__.navigate('network','schematic',true));
  await page.locator('#nsDetailed').waitFor();
  const beforeGraph=await page.evaluate(()=>HBWorkspaceSession.generation());
  await page.evaluate(()=>{
    const net=ICMNetworkCore.empty();
    net.nodes=[{id:'a',type:'manhole',colour:'blue',name:'Synthetic A',x:100,y:100,bindings:[],exclusions:[]},
      {id:'b',type:'outfall',colour:'red',name:'Synthetic B',x:250,y:160,bindings:[],exclusions:[]}];
    net.edges=[{id:'e',from:'a',to:'b',colour:'blue'}];
    ICMNetworkSchematic.restore(net);
  });
  await page.waitForFunction(prior=>HBWorkspaceSession.generation()>prior,beforeGraph,{timeout});
  assert.equal(await page.evaluate(async()=>(await HBWorkspaceSession.read()).configuration.workspace.network_schematic.nodes.length),2);
  await page.evaluate(()=>__ICM_PRECISION_WORKBENCH__.navigate('reports','workspace',true));
  await page.locator('#workspaceName').fill('Synthetic baseline');
  await page.locator('#saveNamedWorkspaceBtn').click();
  await page.waitForFunction(()=>Object.hasOwn(HBWorkspaceSession.named(),'Synthetic baseline'),null,{timeout});
  const baseline=await page.evaluate(()=>JSON.parse(JSON.stringify(workspaceObject())));
  const witness=()=>page.evaluate(async()=>{
    const workspace=JSON.parse(JSON.stringify(workspaceObject(false)));
    delete workspace.saved_at;
    const item=[...state.files.values()].find(item=>item.status==='ready');
    const worker=await engine.call('series_data',{path:item.virtualPath,column:'Value'});
    return {workspace,values:worker.value,registry:ICMProjectRegistry.snapshot(),record:await HBWorkspaceSession.read(),
      legacy:{named:localStorage.getItem('icm-workbench-named'),schematic:localStorage.getItem('hydra-network-schematic-v1')},route:__ICM_PRECISION_WORKBENCH__.route()};
  });
  for(const fault of ['mapping','timezone','rain-key','quantity','unit','after-worker','after-survey',
    'detriment-null-slot','after-weekly','after-detriment']){
    const before=await witness();
    assert.equal(before.workspace.network_schematic.nodes.length,2);
    assert.deepEqual(before.values,[100,200,300]);
    const candidate=structuredClone(baseline);
    candidate.network_schematic=null;
    if(fault==='mapping')candidate.mapping.models={malformed:true};
    if(fault==='timezone')candidate.analysis.analysis_start='2026-01-01T00:00:00Z';
    if(fault==='rain-key')candidate.rain_events.manual.gapInput=1800;
    if(fault==='detriment-null-slot'){
      candidate.detriment.spill.a=null;
      await page.evaluate(()=>{
        const original=ICMDetriment.stageWorkspace;
        window.r1Injection={reached:false,cleanup:()=>{ICMDetriment.stageWorkspace=original;}};
        ICMDetriment.stageWorkspace=function(...args){
          window.r1Injection.reached=true;
          return original.apply(this,args);
        };
      });
    }
    if(['quantity','unit','after-worker'].includes(fault))candidate.series_quantity_overrides=[
      {series:candidate.mapping.observed,quantity:fault==='quantity'?'unsupported-test':'flow',unit:fault==='unit'?'unsupported-unit':'L/s'}];
    if(fault==='after-survey')candidate.survey.association={records:[{monitor:'Synthetic monitor',rain_gauge:'Synthetic gauge',diameter_mm:420,upstream:[]}]};
    if(fault.startsWith('after-'))await page.evaluate(which=>{
      if(which==='after-weekly'||which==='after-detriment'){
        const [owner,method]=which==='after-weekly'?[diagnostic,'stageWeeklyWorkspace']:[ICMDetriment,'stageWorkspace'];
        const original=owner[method];
        window.r1Injection={reached:false,cleanup:()=>{owner[method]=original;}};
        owner[method]=function(...args){
          const staged=original.apply(this,args);
          window.r1Injection.reached=Boolean(staged);
          throw Error('Synthetic failure after candidate configuration completed');
        };
        return;
      }
      const original=BrowserPythonEngine.prototype.call;
      window.r1Injection={ reached:false,cleanup:()=>{BrowserPythonEngine.prototype.call=original;} };
      BrowserPythonEngine.prototype.call=async function(method,...args){
        const result=await original.call(this,method,...args);
        if(this.detached&&method===(which==='after-worker'?'set_series_quantity':'survey_association_result')){
          window.r1Injection.reached=true;
          throw Error('Synthetic failure after '+method+' completed');
        }
        return result;
      };
    },fault);
    const dialog=await fileRestore(candidate,fault);
    if(fault==='unit'||fault.startsWith('after-'))await dialog.getByRole('button',{name:'Replace workspace'}).click();
    await dialog.getByRole('button',{name:'Close',exact:true}).waitFor({timeout});
    const reason=await dialog.getByRole('status').innerText();
    assert.match(reason,/Nothing changed/);
    if(fault==='mapping')assert.match(reason,/mapping.models/);
    if(fault==='timezone')assert.match(reason,/timezone-unqualified/);
    if(fault==='rain-key')assert.match(reason,/Rainfall criteria/);
    if(fault==='quantity')assert.match(reason,/interpretation/);
    if(['unit','after-worker'].includes(fault))assert.match(reason,/saved quantity and unit/);
    if(fault==='after-survey')assert.match(reason,/monitor and rainfall associations/);
    if(fault==='detriment-null-slot')assert.match(reason,/rejected before staging.*Invalid detriment configuration/);
    if(fault==='after-weekly')assert.match(reason,/Weekly review could not be prepared/);
    if(fault==='after-detriment')assert.match(reason,/Detriment configuration could not be prepared/);
    assert.doesNotMatch(reason,/gapInput|unsupported-unit|Traceback|\/data\/|Synthetic failure|set_series_quantity/);
    const reached=fault.startsWith('after-')||fault==='detriment-null-slot'?await page.evaluate(()=>{
      const reached=window.r1Injection.reached;window.r1Injection.cleanup();return reached;
    }):null;
    if(fault.startsWith('after-'))assert.equal(reached,true);
    if(fault==='detriment-null-slot')assert.equal(reached,false);
    assert.deepEqual(await witness(),before);
    receipts.push({fault,reached,reason,live:digest(before.workspace),registry:digest(before.registry),
      record:digest(before.record),legacy:digest(before.legacy),values:before.values});
    if(fault==='after-worker')await page.screenshot({path:dest+'/post-worker-reject.png'});
    await dialog.getByRole('button',{name:'Close',exact:true}).click();
    assert.equal(await page.evaluate(()=>document.activeElement.id),'loadWorkspaceBtn');
    console.log('PASS mounted file rejects '+fault+' with verified prior and native values');
  }
  const confirm=async dialog=>{
    await dialog.getByRole('button',{name:'Replace workspace'}).click();
    await dialog.waitFor({state:'hidden',timeout});
    await idle(page);
  };
  const changed=structuredClone(baseline);
  changed.analysis.max_gap_seconds=1200;
  changed.series_quantity_overrides=[{series:changed.mapping.observed,quantity:'flow',unit:'L/s'}];
  changed.series_unit_overrides=[];
  await page.evaluate(()=>{$('gapInput').value='1300';});
  const proposal=await fileRestore(changed,'synthetic-positive');
  await proposal.getByRole('button',{name:'Replace workspace'}).waitFor();
  const beforeCancel=await witness();
  await page.screenshot({path:dest+'/restore-preview.png'});
  await proposal.getByRole('button',{name:'Cancel',exact:true}).click();
  assert.deepEqual(await witness(),beforeCancel);
  console.log('PASS mounted preview Cancel retains complete witness');
  const generation=await page.evaluate(()=>HBWorkspaceSession.generation());
  const competing=await context.newPage();
  competing.on('pageerror',error=>errors.push(error.message));
  await guard.navigate(competing,base);
  await idle(competing);
  await competing.evaluate(()=>{
    __ICM_PRECISION_WORKBENCH__.navigate('reports','workspace',true);
    const original=stageBrowserWorkspaceSources;
    stageBrowserWorkspaceSources=async (...args)=>{
      const staged=await original(...args);
      await new Promise(resolve=>{window.releaseStagedCandidate=resolve;});
      return staged;
    };
  });
  await competing.selectOption('#namedWorkspaceSelect','Synthetic baseline');
  await competing.locator('#loadNamedWorkspaceBtn').click();
  const competingSheet=competing.getByRole('dialog',{name:'Restore workspace'});
  await competing.waitForFunction(()=>typeof window.releaseStagedCandidate==='function',null,{timeout});
  await page.evaluate(()=>{
    const original=engine._request.bind(engine),item=[...state.files.values()][0];
    engine._request=async (type,args,...rest)=>{
      const result=await original(type,args,...rest);
      if(type==='call'&&args.name==='series_data'&&!window.releaseOldWorkerResult)
        await new Promise(resolve=>{window.releaseOldWorkerResult=resolve;});
      return result;
    };
    window.oldWorkerOutcome=engine.call('series_data',{path:item.virtualPath,column:'Value'}).then(
      result=>({applied:true,values:result.value}),error=>({applied:false,error:error.message}));
  });
  await page.waitForFunction(()=>typeof window.releaseOldWorkerResult==='function');
  await confirm(await fileRestore(changed,'synthetic-positive'));
  await page.evaluate(()=>window.releaseOldWorkerResult());
  const oldWorker=await page.evaluate(()=>window.oldWorkerOutcome);
  assert.equal(oldWorker.applied,false);
  assert.match(oldWorker.error,/Workspace changed/);
  receipts.push({route:'old-worker-late-completion',...oldWorker});
  console.log('PASS retired worker cannot deliver a completed result after durable activation');
  await competing.evaluate(()=>window.releaseStagedCandidate());
  await competingSheet.getByRole('button',{name:'Close',exact:true}).waitFor({timeout});
  assert.match(await competingSheet.getByRole('status').innerText(),/updated in another tab/);
  await competingSheet.getByRole('button',{name:'Close',exact:true}).click();
  const losing=await competing.evaluate(async()=>({
    viewed:HBWorkspaceSession.generation(), durable:(await HBWorkspaceSession.read()).generation,
    banner:document.getElementById('workspaceGenerationConflict').textContent,
    focus:document.activeElement.id,
  }));
  assert.equal(losing.viewed,generation);
  assert.equal(losing.durable,generation+1);
  assert.match(losing.banner,/You are viewing generation/);
  assert.equal(losing.focus,'workspaceGenerationConflict');
  await competing.keyboard.press('Tab');
  assert.equal(await competing.evaluate(()=>document.activeElement.textContent),'Reload latest');
  await competing.keyboard.press('Tab');
  assert.equal(await competing.evaluate(()=>document.activeElement.textContent),'Keep viewing');
  await competing.setViewportSize({width:390,height:844});
  await competing.screenshot({path:dest+'/two-tab-loser-narrow.png'});
  await competing.keyboard.press('Enter');
  assert.equal(await competing.evaluate(()=>document.activeElement.id),'workspaceGenerationConflict');
  await competing.keyboard.press('Tab');
  assert.equal(await competing.evaluate(()=>document.activeElement.textContent),'Reload latest');
  let staleDownloads=0;
  competing.on('download',()=>staleDownloads++);
  const exportReason=await competing.evaluate(async generation=>{
    try{
      await downloadAssessmentReport({workspaceGeneration:generation,filename:'synthetic-stale.html',
        html:'<!doctype html><p>Synthetic stale report packet</p>'});
    }catch(error){return error.message;}
  },generation);
  assert.match(exportReason,/Qualified export withheld/);
  const commonExport=await competing.evaluate(()=>downloadBlob('synthetic-stale.csv','one,two','text/csv'));
  assert.equal(commonExport,false);
  assert.equal(staleDownloads,0);
  receipts.push({route:'competing-named',...losing,exportReason,staleDownloads});
  await competing.screenshot({path:dest+'/two-tab-loser.png'});
  console.log('PASS mounted two-tab restore conflict retains old view and withholds prepared report download');
  await competing.close();
  const applied=await witness();
  assert.equal(applied.record.generation,generation+1);
  assert.equal(applied.workspace.analysis.max_gap_seconds,1200);
  assert.deepEqual(applied.values,[0.1,0.2,0.3]);
  receipts.push({route:'file',generation:applied.record.generation,record:digest(applied.record),values:applied.values});
  console.log('PASS mounted file durably commits and projects saved declared interpretation');

  await page.selectOption('#namedWorkspaceSelect','Synthetic baseline');
  await page.locator('#loadNamedWorkspaceBtn').click();
  await confirm(page.getByRole('dialog',{name:'Restore workspace'}));
  const named=await witness();
  assert.equal(named.record.generation,applied.record.generation+1);
  assert.equal(named.workspace.analysis.max_gap_seconds,baseline.analysis.max_gap_seconds);
  assert.deepEqual(named.values,[100,200,300]);
  receipts.push({route:'named',generation:named.record.generation,record:digest(named.record),values:named.values});
  console.log('PASS mounted named restore restores original generic worker basis');
  await page.evaluate(()=>{
    const render=renderPool;
    renderPool=()=>{
      renderPool=render;
      window.renderFaultReached=true;
      throw Error('Synthetic projection failure after worker installation');
    };
  });
  const incomplete=await fileRestore(changed,'committed-display-fault');
  await incomplete.getByRole('button',{name:'Close',exact:true}).waitFor({timeout});
  assert.match(await incomplete.getByRole('status').innerText(),/Workspace saved.*Display recovery is required/);
  assert.equal(await page.evaluate(()=>window.renderFaultReached),true);
  const displayGeneration=await page.evaluate(()=>HBWorkspaceSession.read());
  assert.equal(displayGeneration.generation,named.record.generation+1);
  assert.equal(displayGeneration.configuration.workspace.analysis.max_gap_seconds,1200);
  receipts.push({route:'post-commit-display-fault',generation:displayGeneration.generation,record:digest(displayGeneration),reached:true});
  await page.screenshot({path:dest+'/display-recovery.png'});
  console.log('PASS mounted display failure occurs after durable commit and offers recovery');

  await page.reload();
  await idle(page);
  const reopened=await page.evaluate(async()=>({record:await HBWorkspaceSession.read(),count:state.files.size}));
  assert.deepEqual(reopened.record,displayGeneration);
  assert.equal(reopened.count,0);
  const sourceNotice=page.locator('#workspaceGenerationNotice');
  await sourceNotice.getByRole('button',{name:'Reattach'}).waitFor();
  for(const width of [320,390,900]){
    await page.setViewportSize({width,height:844});
    const fit=await sourceNotice.evaluate(el=>({width:el.clientWidth,scroll:el.scrollWidth,present:/[a-f0-9]{64}/.test(el.textContent)}));
    assert.ok(fit.present&&fit.scroll<=fit.width+1,JSON.stringify(fit));
    receipts.push({route:'cold-fingerprint-fit',width,fit});
    if(width!==900)await page.screenshot({path:dest+'/cold-configuration-'+width+'.png'});
  }
  await page.screenshot({path:dest+'/cold-configuration.png'});
  console.log('PASS mounted cold reopen recovers committed configuration and lists sources for reattachment');
  const reattach=page.locator('#workspaceGenerationNotice').getByRole('button',{name:'Reattach'});
  const picker=page.waitForEvent('filechooser');
  await reattach.click();
  await (await picker).setFiles({name:'HB-R1-SYNTHETIC-CANARY.csv',mimeType:'text/csv',buffer:Buffer.from(content)});
  await page.waitForFunction(()=>__ICM_WORKBENCH__.stateSummary().readyFiles===1,null,{timeout});
  await page.getByRole('button',{name:'Relink saved assignments'}).click();
  await page.waitForFunction(generation=>HBWorkspaceSession.generation()===generation+1&&!HBWorkspaceSession.locked(),displayGeneration.generation,{timeout});
  const relinked=await witness();
  assert.deepEqual(relinked.values,[0.1,0.2,0.3]);
  assert.equal(relinked.record.generation,displayGeneration.generation+1);
  assert.equal(relinked.workspace.mapping.observed.sha256,changed.mapping.observed.sha256);
  receipts.push({route:'cold-exact-reattach',generation:relinked.record.generation,record:digest(relinked.record),values:relinked.values});
  console.log('PASS exact reattachment and explicit relink recover the saved mapping and declared native worker values');
  assert.deepEqual(errors,[]);
  guard.assertClean();
}finally{
  if(dest){await fs.mkdir(dest,{recursive:true});await fs.writeFile(dest+'/mounted-receipts.json',JSON.stringify(receipts,null,2)+'\n');}
  await browser.close();
}
