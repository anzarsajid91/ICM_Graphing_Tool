import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {writeFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {browserContextOptions,browserLaunchOptions} from './browser-environment.mjs';
import {installPrivacyGuard} from './privacy-network.mjs';

const base=process.env.ICM_BASE_URL, receipt=process.env.ICM_CRASH_RECEIPT;
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const csv='Timestamp,Value\n2026-01-01T00:00:00,100\n2026-01-01T00:05:00,200\n2026-01-01T00:10:00,300';
const filename='synthetic-restore-crash.csv';
const notes='Synthetic durable prior';
const nextNotes='Synthetic durable replacement';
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
  await page.locator('#workspaceName').fill('Synthetic crash baseline');
  await page.locator('#saveNamedWorkspaceBtn').click();
  await page.waitForFunction(()=>Object.hasOwn(HBWorkspaceSession.named(),'Synthetic crash baseline'));
  const prior=await read(page);
  assert.equal(prior.record.generation,prior.generation);
  assert.equal(prior.notes,notes);
  assert.equal(prior.files,1);
  assert.equal(prior.mapped,true);
  const candidate=structuredClone(prior.record.configuration.workspace);
  candidate.review_notes=nextNotes;
  candidate.analysis.max_gap_seconds=1200;

  for(const boundary of ['before-put','after-complete']){
    await route(page,'reports','workspace');
    const client=await context.newCDPSession(page);
    await client.send('Debugger.enable');
    await page.evaluate(boundary=>{
      const put=IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put=function(record,key,...rest){
        if(this.transaction.db.name==='hydra-workspace-generations'&&key==='current'){
          IDBObjectStore.prototype.put=put;
          const mark=()=>({boundary,record,liveGeneration:HBWorkspaceSession.generation(),
            liveNotes:$('reviewNotes').value,liveFiles:state.files.size,dialog:document.querySelector('dialog[open]').textContent});
          if(boundary==='before-put'){
            window.crashMarker=mark();
            debugger;
          }else this.transaction.addEventListener('complete',()=>{
            window.crashMarker=mark();
            debugger;
          },{once:true});
        }
        return put.call(this,record,key,...rest);
      };
    },boundary);
    await page.setInputFiles('#workspaceInput',{name:'synthetic-crash-replacement.json',
      mimeType:'application/json',buffer:Buffer.from(JSON.stringify(candidate))});
    const confirm=page.getByRole('dialog',{name:'Restore workspace'}).getByRole('button',{name:'Replace workspace'});
    await confirm.waitFor();
    const paused=new Promise(resolve=>client.once('Debugger.paused',resolve));
    const click=confirm.click().catch(error=>{if(!page.isClosed()&&!/crash/i.test(error.message))throw error;});
    const event=await Promise.race([paused,click.then(()=>paused),new Promise((_,reject)=>{
      const timer=setTimeout(()=>reject(Error('Restore did not reach '+boundary)),15000);
      timer.unref();
    })]);
    const {result:{value:marker}}=await client.send('Debugger.evaluateOnCallFrame',{
      callFrameId:event.callFrames[0].callFrameId,expression:'window.crashMarker',returnByValue:true});
    assert.equal(marker.boundary,boundary);
    assert.match(marker.dialog,/Finishing/);
    assert.equal(marker.liveGeneration,prior.generation);
    assert.equal(marker.liveNotes,notes);
    assert.equal(marker.liveFiles,boundary==='before-put'?1:0);
    assert.equal(marker.record.generation,prior.generation+1);
    assert.equal(marker.record.configuration.workspace.review_notes,nextNotes);
    const crashed=page.waitForEvent('crash');
    const crash=client.send('Page.crash').catch(()=>{});
    await crashed;
    await page.close();
    await Promise.all([click,crash]);
    page=await open();
    await page.waitForFunction(()=>$('workspaceStatus').textContent.includes('Source files must be reattached'));
    const reopened=await read(page);
    const expected=boundary==='before-put'?prior.record:marker.record;
    assert.deepEqual(reopened.record,expected);
    assert.equal(reopened.generation,expected.generation);
    assert.equal(reopened.notes,expected.configuration.workspace.review_notes);
    assert.equal(reopened.binary,false);
    assert(!JSON.stringify(reopened.record).includes('2026-01-01T00:10:00,300'));
    assert.equal(reopened.files,0);
    assert.equal(reopened.mapped,false);
    assert.equal(reopened.qualifiedResults,false);
    await page.locator('#workspaceGenerationNotice').getByRole('button',{name:'Reattach'}).waitFor();
    receipts.push({boundary,crashObserved:true,priorGeneration:prior.generation,priorSha256:digest(prior.record),
      priorWorkerValues:nativeValues,crashLiveGeneration:marker.liveGeneration,crashLiveFiles:marker.liveFiles,
      intendedGeneration:marker.record.generation,intendedSha256:digest(marker.record),
      reopenedGeneration:reopened.generation,reopenedSha256:digest(reopened.record),
      reopenedNotes:reopened.notes,reopenedFiles:reopened.files,qualifiedResults:reopened.qualifiedResults});
    if(receipt)await writeFile(receipt,JSON.stringify(receipts,null,2)+'\n');
    console.log('PASS mounted renderer crash '+boundary+' recovers exact generation '+reopened.generation);
  }
  guard.assertClean();
}finally{await browser.close();}
