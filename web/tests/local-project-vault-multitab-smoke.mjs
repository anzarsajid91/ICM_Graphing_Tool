// Two real native IDB browser pages on one origin; no app integration claim.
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
 const [one,two]=await Promise.all([context.newPage(),context.newPage()]);
 for(const page of [one,two]){await page.goto(base);await page.addScriptTag({path:path.resolve('web/assets/local-project-vault-core.js')});await page.evaluate(()=>window.vault=new HydraLocalVaultCore());}
 const lease=await one.evaluate(async()=>{const id=crypto.randomUUID();return vault.enable({projectId:id,kind:'real',expiresAt:Date.now()+120000,categories:['time-series'],maxBytes:1024,consentVersion:'synthetic-cross-tab'},true)});
 const id=lease.projectId,token=lease.token;
 const attempt=(page,sourceId)=>page.evaluate(async({id,token,sourceId})=>{
   const file=new File(['synthetic '+sourceId],'same-name.csv'),sha=[...new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer()))].map(b=>b.toString(16).padStart(2,'0')).join('');
   try{return {ok:true,result:await vault.retain(id,token,[{sourceId,category:'time-series',file,sha256:sha}],true)};}
   catch(e){return {ok:false,reason:e.message};}
 },{id,token,sourceId});
 const outcomes=await Promise.all([attempt(one,'tab1'),attempt(two,'tab2')]);
 assert.equal(outcomes.filter(x=>x.ok).length,1);
 const failed=outcomes.find(x=>!x.ok);assert.match(failed.reason,/stale|pending|interrupted/i);
 const inventory=await one.evaluate(id=>vault.inspect(id),id);assert.equal(inventory.files,1);
 const fromOtherTab=await two.evaluate(id=>vault.preparePurge(id),id);
 const purged=await one.evaluate(({id,plan})=>vault.confirmPurge(id,plan,true),{id,plan:fromOtherTab});assert.equal(purged.files,0);
 const stale=await two.evaluate(async({id,token})=>{try{await vault.restore(id,token,'tab1');return false;}catch(e){return e.message;}},{id,token:inventory.token});assert.match(stale,/off|stale|inactive/i);
 const staleWrite=await attempt(two,'resurrection');assert.equal(staleWrite.ok,false);
 assert.equal((await two.evaluate(id=>vault.inspect(id),id)).files,0);
 assert.equal(requests.some(url=>!url.startsWith(base)),false);
 console.log(JSON.stringify({outcomes,inventory:inventory.files,purged:purged.files,staleRead:stale,staleWrite}));
 console.log('VAULT_MULTITAB_CAS_PASS '+name+'; two actual native pages, single committed write and no stale resurrection; UI single-writer banner still owed.');
}finally{await browser.close();}
