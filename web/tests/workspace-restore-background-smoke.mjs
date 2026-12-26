import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {installPrivacyGuard} from './privacy-network.mjs';

const base=process.env.ICM_BASE_URL, receipt=process.env.ICM_RESTORE_LIFECYCLE_RECEIPT;
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const csv='Timestamp,Value\n2026-01-01T00:00:00,100\n2026-01-01T00:05:00,200\n2026-01-01T00:10:00,300';
const filename='synthetic-restore-crash.csv';
const notes='Synthetic durable prior';

const endpoint=process.env.ICM_BACKGROUND_CDP;
const activate=tab=>execFileSync('python3',[process.env.ICM_BACKGROUND_X11_ACTIVATE,tab]);
async function connectBrowserCDP(){
  const {webSocketDebuggerUrl}=await (await fetch(endpoint+'/json/version')).json();
  const socket=new WebSocket(webSocketDebuggerUrl);
  let id=0;
  const calls=new Map();
  socket.onmessage=event=>{
    const message=JSON.parse(event.data),call=calls.get(message.id);
    if(call){calls.delete(message.id);message.error?call.reject(Error(message.error.message)):call.resolve(message.result);}
  };
  await new Promise(resolve=>socket.onopen=resolve);
  const send=(method,params,sessionId)=>new Promise((resolve,reject)=>{
    calls.set(++id,{resolve,reject});socket.send(JSON.stringify({id,method,params,sessionId}));
  });
  return {socket,send};
}
const removalReceipt=process.env.ICM_RESTORE_REMOVAL_RECEIPT;
const browser=await chromium.connectOverCDP(endpoint);
try{
  const [context]=browser.contexts();
  context.setDefaultTimeout(60000);
  const privacy={canaries:[filename,notes]};
  const guard=installPrivacyGuard(context,base,privacy);
  const route=(page,area,section)=>page.evaluate(([a,s])=>__ICM_PRECISION_WORKBENCH__.navigate(a,s,true),[area,section]);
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
  const [page]=context.pages();
  assert.equal(context.pages().length,1,'Start with a fresh Chromium profile and a single tab.');
  await guard.navigate(page,base);
  await page.waitForFunction(()=>HBWorkspaceSession&&!HBWorkspaceSession.locked());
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
  const session=await context.newCDPSession(page);
  const [winner]=await Promise.all([context.waitForEvent('page'),
    session.send('Target.createTarget',{url:'about:blank',newWindow:false})]);
  await guard.navigate(winner,base);
  await winner.waitForFunction(()=>HBWorkspaceSession&&!HBWorkspaceSession.locked());
  activate('31');
  const winnerSession=await context.newCDPSession(winner);
  const {targetInfo:{targetId:winnerTargetId}}=await winnerSession.send('Target.getTargetInfo');
  await route(winner,'reports','workspace');
  await page.evaluate(()=>{
    const schedule=window.setTimeout, save=HBWorkspaceSession.saveNetwork;
    window.backgroundReceipt={events:[],focus:[]};
    document.addEventListener('visibilitychange',event=>{
      window.backgroundReceipt.events.push({trusted:event.isTrusted,visibility:document.visibilityState});
    },true);
    document.addEventListener('focusin',event=>window.backgroundReceipt.focus.push(event.target.id),true);
    const observe=e=>localStorage.setItem('synthetic-navigation-event-'+e.type,
      JSON.stringify({trusted:e.isTrusted,type:e.type,visibility:document.visibilityState}));
    window.addEventListener('pagehide',observe,true);
    document.addEventListener('visibilitychange',observe,true);
    HBWorkspaceSession.saveNetwork=function(graph){
      localStorage.setItem('synthetic-navigation-writer',JSON.stringify({
        generation:HBWorkspaceSession.generation(),name:graph.nodes[0].name,visibility:document.visibilityState
      }));
      const pending=save.call(this,graph);
      const settle=(outcome,reason)=>localStorage.setItem('synthetic-navigation-save-outcome',JSON.stringify({
        outcome,reason,visibility:document.visibilityState,focus:window.backgroundReceipt.focus,events:window.backgroundReceipt.events
      }));
      pending.then(()=>settle('resolved',null),error=>settle('rejected',error.message));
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
  assert.equal(await page.evaluate(()=>document.visibilityState),'visible');
  if(process.env.ICM_BACKGROUND_EVIDENCE)await page.screenshot({path:process.env.ICM_BACKGROUND_EVIDENCE+'/before.png'});
  guard.assertClean();
  // Attached automation forces both targets visible on this Chromium build.
  // Disconnect before the native key action. A browser-level CDP connection
  // can read the new tab's receipt without attaching to the background tab.
  await browser.close();
  activate('32');
  const {socket,send}=await connectBrowserCDP();
  // Both tabs can have the same title/URL. The target ID captured before
  // detaching identifies the replacement tab independently.
  const attached=await send('Target.attachToTarget',{targetId:winnerTargetId,flatten:true});
  let settlement;
  for(let attempt=0;attempt<30&&!settlement;attempt++){
    const reply=await send('Runtime.evaluate',{expression:"localStorage.getItem('synthetic-navigation-save-outcome')",returnByValue:true},attached.sessionId);
    settlement=reply.result.value;
    if(!settlement)await new Promise(resolve=>setTimeout(resolve,100));
  }
  socket.close();
  const resumed=await chromium.connectOverCDP(endpoint);
  try{
    const [resumedContext]=resumed.contexts();
    resumedContext.setDefaultTimeout(60000);
    const readPage=resumedContext.pages()[0];
    const {writer,events,saveOutcome}=await readPage.evaluate(()=>({
      writer:JSON.parse(localStorage.getItem('synthetic-navigation-writer')),
      events:['pagehide','visibilitychange'].map(type=>JSON.parse(localStorage.getItem('synthetic-navigation-event-'+type))).filter(Boolean),
      saveOutcome:JSON.parse(localStorage.getItem('synthetic-navigation-save-outcome'))
    }));
    if(receipt)await writeFile(receipt,JSON.stringify({writer,events,saveOutcome,committedGeneration:committed.generation,committedSha256:digest(committed.record)},null,2));
    assert.equal(writer?.generation,prior.generation);
    assert.equal(writer.name,'Synthetic stale queued graph');
    assert.equal(writer.visibility,'hidden');
    assert.equal(saveOutcome?.visibility,'hidden');
    assert.equal(saveOutcome.outcome,'rejected');
    assert.match(saveOutcome.reason,/updated in another tab/);
    assert(saveOutcome.events.some(event=>event.trusted&&event.visibility==='hidden'));
    assert(!saveOutcome.focus.includes('workspaceGenerationConflict'));
    const old=await Promise.all(resumedContext.pages().map(async p=>({p,id:(await (await resumedContext.newCDPSession(p)).send('Target.getTargetInfo')).targetInfo.targetId}))).then(rows=>rows.find(r=>r.id!==winnerTargetId).p);
    await old.bringToFront();
    const notice=old.locator('#workspaceGenerationNotice');
    await notice.getByRole('heading').filter({hasText:'generation 3'}).waitFor();
    assert.match(await notice.innerText(),/generation 2 read-only.*Schematic autosave was refused.*Qualified export is withheld/s);
    if(process.env.ICM_BACKGROUND_EVIDENCE)await old.screenshot({path:process.env.ICM_BACKGROUND_EVIDENCE+'/refusal.png'});
    const keep=notice.getByRole('button',{name:'Keep viewing'});
    await keep.focus();
    await old.keyboard.press('Enter');
    await old.keyboard.press('Tab');
    assert.equal(await old.evaluate(()=>document.activeElement.textContent),'Reload latest');
    const reopenGuard=installPrivacyGuard(resumedContext,base,privacy);
    let downloads=0;
    old.on('download',()=>downloads++);
    await route(old,'reports','report-generation');
    await old.getByRole('button',{name:'Preview assessment report',exact:true}).click();
    await old.locator('#workspaceStatus').filter({hasText:'Qualified export withheld'}).waitFor({state:'attached'});
    assert(!(await old.getByRole('dialog',{name:'Assessment report preview'}).isVisible()));
    assert.equal(downloads,0);
    const reload=notice.getByRole('button',{name:'Reload latest'});
    assert(await reload.isVisible());
    const reopenedPage=await resumedContext.newPage();
    await reopenGuard.navigate(reopenedPage,base);
    await reopenedPage.waitForFunction(()=>$('workspaceStatus').textContent.includes('Source files must be reattached'));
    const reopened=await read(reopenedPage);
    assert.deepEqual(reopened.record,committed.record);
    assert.equal(reopened.generation,committed.generation);
    assert.equal(reopened.notes,candidate.review_notes);
    assert.equal(reopened.files,0);
    assert.equal(reopened.binary,false);
    assert.equal(reopened.qualifiedResults,false);
    if(receipt)await writeFile(receipt,JSON.stringify({writer,events,saveOutcome,committedGeneration:committed.generation,
      committedSha256:digest(committed.record),reopenedSha256:digest(reopened.record),downloads,files:reopened.files,
      qualifiedResults:reopened.qualifiedResults},null,2));
    console.log('PASS genuine background writer refused, stable read-only receipt and exact generation 3 reopen');
    console.log('Lifecycle observations:',JSON.stringify(events),'save outcome:',saveOutcome);
    reopenGuard.assertClean();
    if(removalReceipt){
      await reopenedPage.close();
      const latest=resumedContext.pages().find(p=>p!==old);
      const previous=await read(latest);
      assert.equal(previous.record.configuration.fingerprints.length,1);
      await old.evaluate(()=>{
        window.removalEvents=[];
        document.addEventListener('visibilitychange',event=>{
          window.removalEvents.push({trusted:event.isTrusted,visibility:document.visibilityState});
        });
        new MutationObserver((_mutations,observer)=>{
          if(HBWorkspaceSession.inspectionAllowed())return;
          localStorage.setItem('synthetic-removal-background',JSON.stringify({
            visibility:document.visibilityState,events:window.removalEvents,
            focus:document.activeElement?.id||null
          }));
          observer.disconnect();
        }).observe(document.body,{childList:true,subtree:true});
      });
      const next=structuredClone(previous.record.configuration.workspace);
      next.source_references=[];
      next.mapping={observed:null,models:[],rain:null};
      next.project_registry=null;
      next.review_notes='Synthetic current configuration after source removal';
      next.network_schematic.nodes[0].name='Synthetic retained authorized geometry';
      await route(latest,'reports','workspace');
      await latest.setInputFiles('#workspaceInput',{name:'synthetic-source-removal.json',mimeType:'application/json',
        buffer:Buffer.from(JSON.stringify(next))});
      const replace=latest.getByRole('dialog',{name:'Restore workspace'}).getByRole('button',{name:'Replace workspace'});
      await replace.scrollIntoViewIfNeeded();
      const target=await replace.boundingBox();
      assert(target);
      activate('31');
      await resumed.close();
      activate('32');
      const native=await connectBrowserCDP();
      try{
        const current=await native.send('Target.attachToTarget',{targetId:winnerTargetId,flatten:true});
        const point={x:target.x+target.width/2,y:target.y+target.height/2,button:'left',clickCount:1};
        await native.send('Input.dispatchMouseEvent',{...point,type:'mousePressed'},current.sessionId);
        await native.send('Input.dispatchMouseEvent',{...point,type:'mouseReleased'},current.sessionId);
        let observed;
        for(let attempt=0;attempt<150&&!observed;attempt++){
          const reply=await native.send('Runtime.evaluate',{
            expression:"localStorage.getItem('synthetic-removal-background')",returnByValue:true
          },current.sessionId);
          observed=reply.result.value;
          if(!observed)await new Promise(resolve=>setTimeout(resolve,100));
        }
        await writeFile(removalReceipt,JSON.stringify({observed:JSON.parse(observed??'null')},null,2));
        assert(observed,'The old browser document must receive and project the verified removal.');
      }finally{native.socket.close();}
      const checkedBrowser=await chromium.connectOverCDP(endpoint);
      try{
        const [checkedContext]=checkedBrowser.contexts();
        checkedContext.setDefaultTimeout(60000);
        const checkedTabs=await Promise.all(checkedContext.pages().map(async p=>({p,id:
          (await (await checkedContext.newCDPSession(p)).send('Target.getTargetInfo')).targetInfo.targetId})));
        const restricted=checkedTabs.find(row=>row.id!==winnerTargetId).p;
        const current=checkedTabs.find(row=>row.id===winnerTargetId).p;
        const observed=await restricted.evaluate(()=>JSON.parse(localStorage.getItem('synthetic-removal-background')));
        assert.equal(observed.visibility,'hidden');
        assert(observed.events.some(event=>event.trusted&&event.visibility==='hidden'));
        assert.notEqual(observed.focus,'workspaceGenerationConflict');
        await current.waitForFunction(prior=>HBWorkspaceSession.generation()===prior+1&&!HBWorkspaceSession.locked(),previous.generation);
        const committedRemoval=await read(current);
        assert.equal(committedRemoval.generation,4);
        assert.deepEqual(committedRemoval.record.configuration.fingerprints,[]);
        assert.equal(committedRemoval.notes,next.review_notes);
        assert.equal(committedRemoval.record.configuration.workspace.network_schematic.nodes[0].name,'Synthetic retained authorized geometry');
        await restricted.bringToFront();
        const receiptPanel=restricted.locator('#workspaceGenerationNotice');
        await receiptPanel.getByRole('heading',{name:/Workspace content withheld.*Generation 4.*removed 1 source fingerprint/}).waitFor();
        assert.equal(await receiptPanel.getByRole('button',{name:'Keep viewing'}).count(),0);
        assert.equal(await restricted.locator('body > :not(#workspaceGenerationNotice)').count(),0);
        const hidden=await restricted.evaluate(()=>({
          generation:HBWorkspaceSession.generation(),files:state.files.size,worker:Boolean(engine.worker),
          receipt:document.body.textContent,announcements:document.querySelectorAll('#workspaceGenerationNotice .hb-sr-only').length
        }));
        assert.equal(hidden.generation,2);
        assert.equal(hidden.files,0);
        assert.equal(hidden.worker,false);
        assert.equal(hidden.announcements,1);
        assert(!hidden.receipt.includes(filename));
        assert(!hidden.receipt.includes(notes));
        const withheldExports=[];
        let prohibitedDownloads=0;
        const countProhibitedDownload=()=>prohibitedDownloads++;
        restricted.on('download',countProhibitedDownload);
        for(const action of await restricted.evaluate(async()=>{
          const attempts=[downloadWorkspace,compileAssessmentReport,()=>HBWorkspaceSession.saveNamed('Synthetic forbidden stale save')];
          const results=await Promise.allSettled(attempts.map(run=>run()));
          return results.map(result=>result.status==='rejected'?result.reason.message:null);
        }))withheldExports.push(action);
        assert.match(withheldExports[0],/export withheld/i);
        assert.match(withheldExports[1],/export withheld/i);
        assert.match(withheldExports[2],/save is unavailable/i);
        assert.equal(prohibitedDownloads,0);
        restricted.off('download',countProhibitedDownload);
        assert.deepEqual((await read(current)).record,committedRemoval.record);
        if(process.env.ICM_BACKGROUND_EVIDENCE)await restricted.screenshot({path:process.env.ICM_BACKGROUND_EVIDENCE+'/removed-source.png'});
        const reload=receiptPanel.getByRole('button',{name:'Reload latest'});
        await reload.focus();
        const reloadGuard=installPrivacyGuard(checkedContext,base,privacy);
        await restricted.keyboard.press('Enter');
        await restricted.waitForFunction(()=>window.HBWorkspaceSession?.generation()===4&&!HBWorkspaceSession.locked());
        const reloaded=await read(restricted);
        assert.deepEqual(reloaded.record,committedRemoval.record);
        assert.equal(reloaded.files,0);
        assert.equal(reloaded.qualifiedResults,false);
        assert.equal(reloaded.binary,false);
        await route(restricted,'reports','workspace');
        const [allowedDownload]=await Promise.all([
          restricted.waitForEvent('download'),
          restricted.locator('#downloadWorkspaceBtn').click()
        ]);
        const authorizedBytes=await readFile(await allowedDownload.path());
        const authorizedConfig=JSON.parse(authorizedBytes);
        assert.equal(authorizedConfig.review_notes,next.review_notes);
        assert.deepEqual(authorizedConfig.source_references,[]);
        assert(!authorizedBytes.includes(Buffer.from(filename)));
        await writeFile(removalReceipt,JSON.stringify({observed,hidden,withheldExports,prohibitedDownloads,
          oldGeneration:prior.generation,oldSha256:digest(prior.record),
          priorGeneration:previous.generation,priorSha256:digest(previous.record),
          committedGeneration:committedRemoval.generation,committedSha256:digest(committedRemoval.record),
          reloadedSha256:digest(reloaded.record),authorizedExportSha256:digest(authorizedConfig),
          authorizedDownloadBytesSha256:createHash('sha256').update(authorizedBytes).digest('hex')},null,2));
        reloadGuard.assertClean();
        console.log('PASS trusted hidden tab lost its historical view on committed fingerprint removal; exports and saves refused and keyboard reload recovered exact gen4');
      }finally{await checkedBrowser.close();}
    }
  }finally{await resumed.close();}
}finally{await browser.close();}
