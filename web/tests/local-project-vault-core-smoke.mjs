// Synthetic-only, native browser IndexedDB. Isolated core, not integrated application.
import assert from 'node:assert/strict';
import path from 'node:path';
import {chromium,firefox} from 'playwright';
import {browserLaunchOptions,browserContextOptions} from './browser-environment.mjs';
const name=process.env.ICM_BROWSER||'chromium',base=process.env.ICM_BASE_URL||'http://127.0.0.1:8094/';
const launch=browserLaunchOptions();if(name==='firefox')launch.firefoxUserPrefs={'app.update.enabled':false,'app.update.auto':false,'app.update.background.enabled':false,'app.update.service.enabled':false};
const browser=await {chromium,firefox}[name].launch(launch);
const errors=[];
try{
 const context=await browser.newContext(browserContextOptions());
 const requests=[];await context.route('**/*',route=>{requests.push(route.request().url());return route.request().url().startsWith(base)?route.continue():route.abort();});
 const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));await page.goto(base);
 const present=await page.evaluate(()=>typeof window.HydraLocalVaultCore==='function');
 if(!present){
   try{await page.addScriptTag({path:path.resolve('web/assets/local-project-vault-core.js')});}
   catch{assert.fail('RED: project-local native vault core is missing');}
 }
 assert.equal(await page.evaluate(()=>typeof window.HydraLocalVaultCore),'function');
 const evidence=await page.evaluate(async()=>{
   const core=new HydraLocalVaultCore(),results=[];
   const check=(label,actual)=>{results.push({label,pass:Boolean(actual)});if(!actual)throw Error(label);};
   const reject=async(label,fn,reason)=>{let message='';try{await fn()}catch(e){message=e.message;}check(label,reason.test(message));};
   const a=crypto.randomUUID(),b=crypto.randomUUID(),demo=crypto.randomUUID();
   const blob=new File(['synthetic,only\n1,2'],'same.csv',{type:'text/csv',lastModified:1234});
   const digest=async value=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',await value.arrayBuffer()))].map(x=>x.toString(16).padStart(2,'0')).join('');
   const sha=await digest(blob),row={sourceId:'one',category:'time-series',file:blob,sha256:sha};
   const future=Date.now()+60000; // tiny synthetic lease; not proposed product duration
   const plan=(projectId,kind='real',expiresAt=future,maxBytes=1024)=>({projectId,kind,expiresAt,categories:['time-series'],maxBytes,consentVersion:'synthetic-approved-policy-v1'});
   check('default off metadata-only', (await core.inspect(a)).status==='off'&&(await core.inspect(a)).files===0);
   await reject('default off cannot retain',()=>core.retain(a,null,[row],true),/off|inactive/i);
   await reject('explicit enable confirmation required',()=>core.enable(plan(a),false),/confirm/i);
   await reject('demo vault disabled outright',()=>core.enable(plan(demo,'demo'),true),/demo/i);
   let av=await core.enable(plan(a),true),bv=await core.enable(plan(b),true);
   check('active empty project',av.status==='on-empty'&&av.files===0);
   await reject('tampered SHA refuses write',()=>core.retain(a,av.token,[{...row,sha256:'0'.repeat(64)}],true),/fingerprint|SHA/i);
   check('hash reject preserves prior inventory',(await core.inspect(a)).files===0);
   av=await core.retain(a,av.token,[row],true);bv=await core.retain(b,bv.token,[row],true);
   check('same name and SHA separate project scopes',av.files===1&&bv.files===1&&av.token.projectId!==bv.token.projectId&&av.bytes===blob.size);
   await reject('cross project token rejected',()=>core.restore(b,av.token,'one'),/token|project|stale/i);
   const restored=await core.restore(a,av.token,'one');check('canonical original bytes restored',restored.sha256===sha&&await restored.file.text()===await blob.text());
   const quotaProject=crypto.randomUUID(),qv=await core.enable(plan(quotaProject,'real',future,blob.size),true);
   await reject('quota hard stop atomic batch',()=>core.retain(quotaProject,qv.token,[row,{...row,sourceId:'two'}],true),/quota/i);
   check('quota rejection retained zero',(await core.inspect(quotaProject)).files===0);
   const expired=crypto.randomUUID(),ev=await core.enable(plan(expired,'real',Date.now()+3000),true);
   const exHeld=await core.retain(expired,ev.token,[row],true);
   const realNow=Date.now;Date.now=()=>realNow()+4000;
   try{
     check('expired locked pending purge with count',(await core.inspect(expired)).status==='expired-pending-purge'&&(await core.inspect(expired)).files===1);
     await reject('expired read blocked before return',()=>core.restore(expired,exHeld.token,'one'),/expired/i);
     await reject('expired cannot renew',()=>core.enable(plan(expired,'real',realNow()+60000),true),/expired|purge/i);
   }finally{Date.now=realNow;}
   const purge=await core.preparePurge(a);
   await reject('cancel confirmation leaves records',()=>core.confirmPurge(a,purge,false),/confirm/i);
   check('cancel preserved copies',(await core.inspect(a)).files===1);
   const changed=await core.retain(a,av.token,[{...row,sourceId:'two'}],true);
   await reject('stale purge receipt rejected',()=>core.confirmPurge(a,purge,true),/stale|changed/i);
   const finalPlan=await core.preparePurge(a);
   check('purge sheet exact categories and counts',finalPlan.files===2&&finalPlan.categories[0].category==='time-series'&&finalPlan.categories[0].count===2);
   const purged=await core.confirmPurge(a,finalPlan,true);
   check('purge verified project records absent',purged.status==='off'&&purged.files===0&&purged.bytes===0);
   await reject('stale generation cannot resurrect purged data',()=>core.retain(a,changed.token,[row],true),/off|stale|inactive/i);
   check('other project untouched',(await core.inspect(b)).files===1);
   // Direct browser IDB mutation is a controlled corrupt-storage fixture,
   // never an application or a user file operation.
   const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('hydra-project-vault-v1',1);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
   const mutate=async(stores,fn)=>new Promise((resolve,reject)=>{const tx=db.transaction(stores,'readwrite');tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);fn(tx);});
   const tamperId=crypto.randomUUID(),tv=await core.enable(plan(tamperId),true),th=await core.retain(tamperId,tv.token,[row],true);
   await mutate(['payloads'],tx=>tx.objectStore('payloads').put({projectId:tamperId,sourceId:'one',blob:new Blob(['tampered'])}));
   await reject('actual stored hash mismatch quarantines',()=>core.restore(tamperId,th.token,'one'),/mismatch|quarantine/i);
   const quarantined=await core.inspect(tamperId);
   await reject('quarantined same-name cannot restore',()=>core.restore(tamperId,quarantined.token,'one'),/quarantin/i);
   const crash=crypto.randomUUID(),cv=await core.enable(plan(crash),true);
   await mutate(['intents'],tx=>tx.objectStore('intents').put({id:'synthetic-interrupted',projectId:crash,operation:'retain',epoch:cv.token.epoch,revision:cv.token.revision,startedAt:Date.now()}));
   const pending=await core.inspect(crash);
   check('interrupted content-free intent visible and no raw copies',pending.pendingIntents===1&&pending.files===0);
   await reject('pending interrupted transaction blocks new writes',()=>core.retain(crash,pending.token,[row],true),/recover|interrupted|pending/i);
   await reject('recovery requires explicit confirmation',()=>core.recoverInterrupted(crash,pending.token,false),/confirm/i);
   const recovered=await core.recoverInterrupted(crash,pending.token,true);
   check('recovery reports fully before and clears intent',recovered.pendingIntents===0&&recovered.files===0&&recovered.recoveryOutcome==='No interrupted raw-source transaction committed');
   await reject('old intent generation cannot write',()=>core.retain(crash,pending.token,[row],true),/stale|token/i);
   db.close();
   window.__vaultTestProject=b;window.__vaultTestHash=sha;
   return {results,b,sha};
 });
 for(const row of evidence.results)console.log(JSON.stringify(row));
 await page.reload();await page.addScriptTag({path:path.resolve('web/assets/local-project-vault-core.js')});
 const receipt=await page.evaluate(async({b,sha})=>{const core=new HydraLocalVaultCore(),v=await core.inspect(b),file=await core.restore(b,v.token,'one');return {files:v.files,sha:file.sha256,match:await file.file.text()==='synthetic,only\n1,2'};},evidence);
 assert.deepEqual(receipt,{files:1,sha:evidence.sha,match:true});
 console.log('actual reloaded canonical source receipt',JSON.stringify(receipt));
 const downgrade=await page.evaluate(async(b)=>{
   const upgraded=await new Promise((resolve,reject)=>{const request=indexedDB.open('hydra-project-vault-v1',2);request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});
   let reason='';try{await new HydraLocalVaultCore().inspect(b);}catch(e){reason=e.message;}
   const count=await new Promise((resolve,reject)=>{const request=upgraded.transaction('payloads','readonly').objectStore('payloads').index('projectId').count(b);request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});
   upgraded.close();return {reason,count};
 },evidence.b);
 assert.match(downgrade.reason,/Newer vault schema/i);assert.equal(downgrade.count,1);
 console.log('schema downgrade refusal preserves raw payload',JSON.stringify(downgrade));
 assert.equal(requests.some(url=>!url.startsWith(base)),false);assert.deepEqual(errors,[]);
 console.log('VAULT_CORE_PASS '+name+' (isolated synthetic core, not integration or release qualification)');
}finally{await browser.close();}
