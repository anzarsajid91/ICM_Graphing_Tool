/* SPDX-FileCopyrightText: 2026 Anzar Sajid and other applicable rights holders
 * SPDX-License-Identifier: AGPL-3.0-only
 * Isolated prototype only: not mounted until project lifecycle and consent UI exist. */
(() => {
"use strict";
const DB="hydra-project-vault-v1",VERSION=1;
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const SHA=/^[a-f0-9]{64}$/i,ID=/^[A-Za-z0-9_-]{1,160}$/;
const CATEGORIES=new Set(["time-series","network","survey","simulation","other-engineering"]);
const fail=message=>{throw new Error(message);};
const request=req=>new Promise((resolve,reject)=>{req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
const complete=tx=>new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error||Error("Local storage transaction aborted."));tx.onerror=()=>reject(tx.error||Error("Local storage transaction failed."));});
const validProject=id=>{if(typeof id!=="string"||!UUID.test(id))fail("A stable opaque project UUID is required.");return id;};
const sha256=async blob=>[...new Uint8Array(await crypto.subtle.digest("SHA-256",await blob.arrayBuffer()))].map(b=>b.toString(16).padStart(2,"0")).join("");
const tokenFor=lease=>({projectId:lease.projectId,epoch:lease.epoch,revision:lease.revision});
const sameToken=(lease,token)=>Boolean(lease&&token&&token.projectId===lease.projectId&&token.epoch===lease.epoch&&token.revision===lease.revision);
const assertActive=(lease,token)=>{
  if(!lease||lease.state==="off")fail("Local vault is off; explicit opt-in required.");
  if(lease.state==="expired"||Date.now()>=lease.expiresAt||Date.now()<lease.lastSeenAt)fail("Vault lease expired or clock uncertain; locked pending purge.");
  if(!sameToken(lease,token))fail("Stale project token; reload the current inventory.");
};
class HydraLocalVaultCore {
  constructor(){this.opening=null;}
  async db(){
    if(!globalThis.indexedDB||!globalThis.crypto?.subtle)fail("Vault unavailable in this browser session.");
    if(!this.opening)this.opening=new Promise((resolve,reject)=>{
      const req=indexedDB.open(DB,VERSION);
      req.onupgradeneeded=()=>{const db=req.result;
        if(!db.objectStoreNames.contains("leases"))db.createObjectStore("leases",{keyPath:"projectId"});
        for(const name of ["entries","payloads"]){if(!db.objectStoreNames.contains(name)){const store=db.createObjectStore(name,{keyPath:["projectId","sourceId"]});store.createIndex("projectId","projectId");}}
        if(!db.objectStoreNames.contains("intents")){const store=db.createObjectStore("intents",{keyPath:"id"});store.createIndex("projectId","projectId");}
      };
      req.onsuccess=()=>{const db=req.result;db.onversionchange=()=>{db.close();this.opening=null;};resolve(db);};
      req.onerror=()=>{this.opening=null;reject(Error(req.error?.name==="VersionError"?"Newer vault schema; this app cannot safely write or downgrade it.":"Vault unavailable in this browser session: "+(req.error?.name||"storage error")));};
      req.onblocked=()=>{this.opening=null;reject(Error("Vault unavailable: another tab has an incompatible storage schema."));};
    });
    return this.opening;
  }
  async tx(stores,mode,fn){
    const db=await this.db(),tx=db.transaction(stores,mode),done=complete(tx);
    // Attach rejection handler immediately; a later await still receives failure.
    done.catch(()=>{});
    try{const result=await fn(tx);await done;return result;}
    catch(error){try{tx.abort();}catch{}try{await done;}catch{}throw error;}
  }
  async inspect(projectId){
    validProject(projectId);
    return this.tx(["leases","entries","intents"],"readwrite",async tx=>{
      const leases=tx.objectStore("leases"),lease=await request(leases.get(projectId)),entries=await request(tx.objectStore("entries").index("projectId").getAll(projectId)),intents=await request(tx.objectStore("intents").index("projectId").getAll(projectId));
      if(lease&&lease.state==="on"&&(Date.now()>=lease.expiresAt||Date.now()<lease.lastSeenAt)){
        lease.state="expired";lease.epoch++;lease.revision++;await request(leases.put(lease));
      }
      const categories=Object.entries(entries.reduce((acc,r)=>{const v=acc[r.category]||{count:0,bytes:0};v.count++;v.bytes+=r.size;acc[r.category]=v;return acc;},{})).sort(([a],[b])=>a.localeCompare(b)).map(([category,x])=>({category,...x}));
      return {projectId,status:!lease||lease.state==="off"?"off":lease.state==="expired"?"expired-pending-purge":entries.length?"on-holding":"on-empty",files:entries.length,bytes:entries.reduce((sum,r)=>sum+r.size,0),categories,expiresAt:lease?.state==="on"||lease?.state==="expired"?lease.expiresAt:null,token:lease?tokenFor(lease):null,pendingIntents:intents.length};
    });
  }
  async enable(plan,confirmed){
    if(confirmed!==true)fail("Enable requires explicit confirmation.");
    const projectId=validProject(plan?.projectId);
    if(plan.kind!=="real")fail("Demo vault is disabled.");
    if(!Number.isSafeInteger(plan.expiresAt)||plan.expiresAt<=Date.now())fail("Choose an explicit future expiry.");
    if(!Number.isSafeInteger(plan.maxBytes)||plan.maxBytes<=0)fail("An explicitly assessed local quota is required.");
    if(!Array.isArray(plan.categories)||!plan.categories.length||plan.categories.some(c=>!CATEGORIES.has(c))||typeof plan.consentVersion!=="string"||!plan.consentVersion)fail("Choose explicit source categories and consent.");
    const observed=await this.inspect(projectId);
    if(observed.status==="expired-pending-purge")fail("Expired vault cannot renew; confirmed purge is required.");
    if(observed.status!=="off"||observed.files)fail("Existing vault consent cannot be replaced by enabling again.");
    await this.tx(["leases","entries"],"readwrite",async tx=>{
      const leaseStore=tx.objectStore("leases"),prior=await request(leaseStore.get(projectId));
      const count=await request(tx.objectStore("entries").index("projectId").count(projectId));
      if(count||prior&&prior.state!=="off"||prior&&!sameToken(prior,observed.token))fail("Project changed; review current vault inventory.");
      const lease={projectId,state:"on",epoch:(prior?.epoch||0)+1,revision:(prior?.revision||0)+1,expiresAt:plan.expiresAt,maxBytes:plan.maxBytes,categories:[...new Set(plan.categories)],consentVersion:plan.consentVersion,lastSeenAt:Date.now()};
      await request(leaseStore.put(lease));
    });
    return this.inspect(projectId);
  }
  async writeIntent(projectId,operation,token){
    const id=crypto.randomUUID();
    await this.tx(["leases","intents"],"readwrite",async tx=>{
      const lease=await request(tx.objectStore("leases").get(projectId));
      if(!sameToken(lease,token))fail("Stale project token; review current inventory.");
      if(await request(tx.objectStore("intents").index("projectId").count(projectId)))fail("An interrupted or pending vault transaction requires recovery before another write.");
      await request(tx.objectStore("intents").put({id,projectId,operation,epoch:token.epoch,revision:token.revision,startedAt:Date.now()}));
    });
    return id;
  }
  async removeIntent(id){try{await this.tx(["intents"],"readwrite",tx=>request(tx.objectStore("intents").delete(id)));}catch{/* Inspect surfaces unresolved content-free intent. */}}
  async retain(projectId,token,rows,confirmed){
    validProject(projectId);
    if(confirmed!==true)fail("Retaining source copies requires explicit confirmation.");
    const observed=await this.inspect(projectId);
    if(observed.status==="off")fail("Local vault is off; explicit opt-in required.");
    if(observed.pendingIntents)fail("An interrupted or pending vault transaction requires recovery before another write.");
    if(observed.status==="expired-pending-purge")fail("Vault expired; locked pending purge.");
    const lease=await this.tx(["leases"],"readonly",tx=>request(tx.objectStore("leases").get(projectId)));
    assertActive(lease,token);
    if(!Array.isArray(rows)||!rows.length)fail("Select source copies explicitly.");
    const ids=new Set(),prepared=[];let bytes=0;
    for(const row of rows){
      if(!ID.test(row?.sourceId||"")||ids.has(row.sourceId)||!lease.categories.includes(row.category)||!(row.file instanceof Blob)||!SHA.test(row.sha256||""))fail("Source selection is invalid or outside the consented categories.");
      ids.add(row.sourceId);bytes+=row.file.size;
      if(bytes>lease.maxBytes)fail("Selected source copies exceed the project's quota; no files retained.");
      const actual=await sha256(row.file);
      if(actual!==row.sha256.toLowerCase())fail("SHA-256 fingerprint mismatch; source not retained.");
      prepared.push({entry:{projectId,sourceId:row.sourceId,category:row.category,sha256:actual,size:row.file.size,name:String(row.file.name||"source"),type:row.file.type||"",lastModified:Number(row.file.lastModified)||0},blob:row.file});
    }
    const intent=await this.writeIntent(projectId,"retain",token);
    try{
      await this.tx(["leases","entries","payloads","intents"],"readwrite",async tx=>{
        const leases=tx.objectStore("leases"),entries=tx.objectStore("entries"),payloads=tx.objectStore("payloads"),current=await request(leases.get(projectId));
        assertActive(current,token);
        const pending=await request(tx.objectStore("intents").get(intent));if(!pending||pending.epoch!==token.epoch||pending.revision!==token.revision)fail("Stale interrupted write intent; recover before retrying.");
        const prior=await request(entries.index("projectId").getAll(projectId));
        const old=new Map(prior.map(x=>[x.sourceId,x]));
        if(prepared.some(x=>old.has(x.entry.sourceId)))fail("A source ID already exists; deliberate replacement is not supported by this prototype.");
        if(prior.reduce((sum,x)=>sum+x.size,0)+bytes>current.maxBytes)fail("Project quota full; no selected source copies retained.");
        for(const {entry,blob} of prepared){await request(entries.add(entry));await request(payloads.add({projectId,sourceId:entry.sourceId,blob}));}
        current.revision++;current.lastSeenAt=Date.now();await request(leases.put(current));await request(tx.objectStore("intents").delete(intent));
      });
    }catch(error){await this.removeIntent(intent);throw error;}
    return this.inspect(projectId);
  }
  async restore(projectId,token,sourceId){
    validProject(projectId);if(!ID.test(sourceId||""))fail("A valid local source identity is required.");
    const observed=await this.inspect(projectId); // persist observed expiry before any Blob access
    if(observed.pendingIntents)fail("An interrupted or pending vault transaction requires recovery before reattachment.");
    const result=await this.tx(["leases","entries","payloads"],"readonly",async tx=>{
      const lease=await request(tx.objectStore("leases").get(projectId));assertActive(lease,token);
      const entry=await request(tx.objectStore("entries").get([projectId,sourceId]));
      if(!entry||entry.quarantined)fail("Source missing or quarantined; explicitly re-import the original.");
      const payload=await request(tx.objectStore("payloads").get([projectId,sourceId]));
      if(!payload||!(payload.blob instanceof Blob))fail("Source bytes missing; restore is incomplete.");
      return {entry,blob:payload.blob};
    });
    const actual=await sha256(result.blob);
    await this.inspect(projectId);
    await this.tx(["leases","entries"],"readwrite",async tx=>{
      const leases=tx.objectStore("leases"),lease=await request(leases.get(projectId));assertActive(lease,token);
      if(actual!==result.entry.sha256||result.blob.size!==result.entry.size){const entries=tx.objectStore("entries"),entry=await request(entries.get([projectId,sourceId]));if(entry){entry.quarantined=true;await request(entries.put(entry));}lease.revision++;await request(leases.put(lease));}
      else {lease.lastSeenAt=Date.now();await request(leases.put(lease));}
    });
    if(actual!==result.entry.sha256||result.blob.size!==result.entry.size)fail("SHA-256 mismatch; source quarantined, no reattachment.");
    return {file:new File([result.blob],result.entry.name,{type:result.entry.type,lastModified:result.entry.lastModified}),sha256:actual,sourceId,projectId};
  }
  async recoverInterrupted(projectId,token,confirmed){
    validProject(projectId);
    if(confirmed!==true)fail("Confirm recovery of the interrupted local operation.");
    await this.tx(["leases","intents"],"readwrite",async tx=>{
      const leases=tx.objectStore("leases"),lease=await request(leases.get(projectId)),intents=tx.objectStore("intents");
      if(!sameToken(lease,token))fail("Stale project token; review pending recovery.");
      const pending=await request(intents.index("projectId").getAll(projectId));
      if(!pending.length||pending.some(i=>!["retain","purge"].includes(i.operation)))fail("No safely recognised interrupted transaction to recover.");
      // Mutation and deletion of intent commit together. A remaining intent
      // means the mutation did not commit. Fencing revokes any active writer.
      for(const i of pending)await request(intents.delete(i.id));
      lease.epoch++;lease.revision++;await request(leases.put(lease));
    });
    return {...await this.inspect(projectId),recoveryOutcome:"No interrupted raw-source transaction committed"};
  }
  async preparePurge(projectId){
    const state=await this.inspect(projectId);
    return {projectId,files:state.files,bytes:state.bytes,categories:state.categories,token:state.token};
  }
  async confirmPurge(projectId,plan,confirmed){
    validProject(projectId);if(confirmed!==true)fail("Purge requires explicit confirmation; nothing removed.");
    if(!plan||plan.projectId!==projectId||!plan.token)fail("Purge plan is missing or stale.");
    const current=await this.preparePurge(projectId);
    if(JSON.stringify(current)!==JSON.stringify(plan))fail("Purge inventory changed; refresh the sheet and confirm again.");
    const intent=await this.writeIntent(projectId,"purge",plan.token);
    try{
      await this.tx(["leases","entries","payloads","intents"],"readwrite",async tx=>{
        const leases=tx.objectStore("leases"),lease=await request(leases.get(projectId));if(!sameToken(lease,plan.token))fail("Stale purge plan; review current inventory.");
        const pending=await request(tx.objectStore("intents").get(intent));if(!pending||pending.epoch!==plan.token.epoch||pending.revision!==plan.token.revision)fail("Stale interrupted purge intent; review storage.");
        const entries=tx.objectStore("entries"),payloads=tx.objectStore("payloads");
        for(const key of await request(entries.index("projectId").getAllKeys(projectId)))await request(entries.delete(key));
        for(const key of await request(payloads.index("projectId").getAllKeys(projectId)))await request(payloads.delete(key));
        // Content-free tombstone, never source names or hashes.
        await request(leases.put({projectId,state:"off",epoch:lease.epoch+1,revision:lease.revision+1,purgedAt:Date.now(),lastSeenAt:Date.now()}));
        const intents=tx.objectStore("intents");
        for(const key of await request(intents.index("projectId").getAllKeys(projectId)))await request(intents.delete(key));
      });
    }catch(error){await this.removeIntent(intent);throw error;}
    const remaining=await this.tx(["entries","payloads"],"readonly",async tx=>({entries:await request(tx.objectStore("entries").index("projectId").count(projectId)),payloads:await request(tx.objectStore("payloads").index("projectId").count(projectId))}));
    if(remaining.entries||remaining.payloads)fail("Purge committed; subsequent inventory changed. Review current storage before claiming zero copies.");
    return this.inspect(projectId);
  }
}
window.HydraLocalVaultCore=HydraLocalVaultCore;
})();
