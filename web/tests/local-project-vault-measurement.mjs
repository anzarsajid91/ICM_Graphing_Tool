// Measured synthetic storage capability; NOT production quotas/lease durations.
import assert from 'node:assert/strict';
import path from 'node:path';
import {chromium,firefox} from 'playwright';
import {browserLaunchOptions,browserContextOptions} from './browser-environment.mjs';
const name=process.env.ICM_BROWSER||'chromium',base=process.env.ICM_BASE_URL;
const launch=browserLaunchOptions();if(name==='firefox')launch.firefoxUserPrefs={'app.update.enabled':false,'app.update.auto':false,'app.update.background.enabled':false,'app.update.service.enabled':false};
const browser=await {chromium,firefox}[name].launch(launch);
try{
 const context=await browser.newContext(browserContextOptions()),requests=[];
 await context.route('**/*',route=>{requests.push(route.request().url());return route.request().url().startsWith(base)?route.continue():route.abort();});
 const page=await context.newPage();await page.goto(base);await page.addScriptTag({path:path.resolve('web/assets/local-project-vault-core.js')});
 const measurements=await page.evaluate(async()=>{
   const core=new HydraLocalVaultCore(),results=[];
   for(const size of [1024**2,16*1024**2]){
     const before=await navigator.storage?.estimate?.();
     const body=new Uint8Array(size);for(let i=0;i<size;i+=65536)crypto.getRandomValues(body.subarray(i,Math.min(size,i+65536)));
     const file=new File([body],'synthetic-local-measurement.bin');
     const start=performance.now(),sha=[...new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer()))].map(b=>b.toString(16).padStart(2,'0')).join(''),hashMs=performance.now()-start;
     const id=crypto.randomUUID(),v=await core.enable({projectId:id,kind:'real',expiresAt:Date.now()+120000,categories:['time-series'],maxBytes:size,consentVersion:'measurement-only'},true);
     const begin=performance.now(),held=await core.retain(id,v.token,[{sourceId:'one',category:'time-series',file,sha256:sha}],true),retainMs=performance.now()-begin;
     const after=await navigator.storage?.estimate?.(),r0=performance.now(),restore=await core.restore(id,held.token,'one'),restoreMs=performance.now()-r0;
     const purgeStart=performance.now(),plan=await core.preparePurge(id),purged=await core.confirmPurge(id,plan,true),purgeMs=performance.now()-purgeStart;
     results.push({synthetic_bytes:size,actual_committed_bytes:held.bytes,restored_bytes:restore.file.size,exact_hash:restore.sha256===sha,hash_ms:hashMs,retain_ms:retainMs,restore_verify_ms:restoreMs,purge_ms:purgeMs,quota_estimate_before:before,quota_estimate_after:after,post_purge_files:purged.files});
   }
   return results;
 });
 for(const m of measurements){assert.equal(m.actual_committed_bytes,m.synthetic_bytes);assert.equal(m.restored_bytes,m.synthetic_bytes);assert.equal(m.exact_hash,true);assert.equal(m.post_purge_files,0);}
 assert.equal(requests.some(x=>!x.startsWith(base)),false);
 console.log(JSON.stringify({engine:name,environment:'cloud headless synthetic; no production-limit inference',measurements},null,2));
 console.log('VAULT_MEASUREMENT_PASS '+name);
}finally{await browser.close();}
