import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { chromium } from 'playwright';
import { browserLaunchOptions, browserContextOptions } from './browser-environment.mjs';
import { installPrivacyGuard } from './privacy-network.mjs';

const base=process.env.ICM_BASE_URL, dest=process.env.ICM_EVIDENCE_DIR;
const browser=await chromium.launch(browserLaunchOptions());
const receipts=[];
const idle=page=>page.waitForFunction(()=>window.HBWorkspaceSession&&!HBWorkspaceSession.locked());
const workspaceRoute=page=>page.evaluate(()=>__ICM_PRECISION_WORKBENCH__.navigate('reports','workspace',true));
const setFile=(page,candidate)=>page.setInputFiles('#workspaceInput',{
  name:'Synthetic storage recovery.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(candidate)),
});
const read=page=>page.evaluate(()=>HBWorkspaceSession.read());
try {
  const context=await browser.newContext({...browserContextOptions(),viewport:{width:900,height:900}});
  const guard=installPrivacyGuard(context,base);
  const page=await context.newPage();
  await fs.mkdir(dest,{recursive:true});
  await guard.navigate(page,base);
  await idle(page);
  await workspaceRoute(page);
  await page.locator('#workspaceName').fill('Synthetic working configuration');
  await page.locator('#saveNamedWorkspaceBtn').click();
  await page.waitForFunction(()=>HBWorkspaceSession.generation()===1);
  const before=await read(page);
  const priorGap=await page.locator('#gapInput').inputValue();
  const candidate=structuredClone(before.configuration.workspace);
  candidate.analysis.max_gap_seconds=1800;

  await page.evaluate(()=>{
    const put=IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put=function(...args){
      if(this.name==='workspace'){
        IDBObjectStore.prototype.put=put;
        window.injectedQuota=true;
        throw new DOMException('Synthetic quota denial','QuotaExceededError');
      }
      return put.apply(this,args);
    };
  });
  await setFile(page,candidate);
  const dialog=page.getByRole('dialog',{name:'Restore workspace'});
  await dialog.getByRole('button',{name:'Close',exact:true}).waitFor();
  const quota=await dialog.getByRole('status').innerText();
  assert.match(quota,/storage quota prevented the save.*Nothing changed/i);
  assert.doesNotMatch(quota,/Synthetic quota denial/);
  assert.equal(await page.evaluate(()=>window.injectedQuota),true);
  assert.deepEqual(await read(page),before);
  assert.equal(await page.locator('#gapInput').inputValue(),priorGap);
  receipts.push({fault:'quota',reached:true,before,after:await read(page),receipt:quota});
  await dialog.getByRole('button',{name:'Close',exact:true}).click();
  console.log('PASS mounted quota rejection preserves durable record and live inputs');

  await page.evaluate(()=>{
    const prototype=IDBTransaction.prototype, original=Object.getOwnPropertyDescriptor(prototype,'oncomplete');
    const timer=window.setTimeout;
    window.setTimeout=(fn,delay,...args)=>timer(fn,delay===15000?250:delay,...args);
    Object.defineProperty(prototype,'oncomplete',{
      ...original,
      set(listener){
        if(this.mode==='readwrite'&&this.objectStoreNames.contains('workspace')){
          Object.defineProperty(prototype,'oncomplete',original);
          this.addEventListener('complete',()=>{
            window.actualCommitWithoutAck=true;
            window.setTimeout=timer;
          });
          return;
        }
        original.set.call(this,listener);
      },
    });
  });
  await setFile(page,candidate);
  await page.waitForFunction(()=>HBWorkspaceSession.generation()===2&&!HBWorkspaceSession.locked());
  assert.equal(await page.evaluate(()=>window.actualCommitWithoutAck),true);
  const verified=await read(page);
  assert.equal(verified.generation,2);
  assert.equal(verified.configuration.workspace.analysis.max_gap_seconds,1800);
  assert.equal(await page.locator('#gapInput').inputValue(),'1800');
  receipts.push({fault:'lost-ack',reached:true,before,after:verified});
  await page.reload();
  await idle(page);
  assert.deepEqual(await read(page),verified);
  console.log('PASS mounted lost acknowledgment reconciles an actual commit and reloads that generation');
  guard.assertClean();
  await context.close();

  const denied=await browser.newContext(browserContextOptions());
  await denied.addInitScript(()=>{
    localStorage.setItem('hydra-network-schematic-v1','{"synthetic":true}');
    Object.defineProperty(window,'indexedDB',{value:undefined});
  });
  const deniedGuard=installPrivacyGuard(denied,base);
  const deniedPage=await denied.newPage();
  await deniedGuard.navigate(deniedPage,base);
  await idle(deniedPage);
  await workspaceRoute(deniedPage);
  const beforeDenied=await deniedPage.evaluate(()=>({
    gap:document.getElementById('gapInput').value,nodes:state.networkSchematicWorkspace,
    legacy:localStorage.getItem('hydra-network-schematic-v1'),
  }));
  await setFile(deniedPage,candidate);
  const deniedDialog=deniedPage.getByRole('dialog',{name:'Restore workspace'});
  await deniedDialog.getByRole('button',{name:'Close',exact:true}).waitFor();
  assert.match(await deniedDialog.getByRole('status').innerText(),/Restore rejected before staging/);
  assert.match(await deniedPage.locator('#workspaceGenerationStatus').innerText(),/recovery required.*storage is unavailable/i);
  const afterDenied=await deniedPage.evaluate(()=>({
    gap:document.getElementById('gapInput').value,nodes:state.networkSchematicWorkspace,
    legacy:localStorage.getItem('hydra-network-schematic-v1'),
  }));
  assert.deepEqual(afterDenied,beforeDenied);
  receipts.push({fault:'storage-unavailable',before:beforeDenied,after:afterDenied});
  await deniedPage.screenshot({path:dest+'/storage-unavailable.png'});
  console.log('PASS unavailable IndexedDB rejects restore with recovery feedback and leaves legacy bytes and live state untouched');
  deniedGuard.assertClean();
} finally {
  if(dest){await fs.mkdir(dest,{recursive:true});await fs.writeFile(dest+'/storage-receipts.json',JSON.stringify(receipts,null,2)+'\n');}
  await browser.close();
}
