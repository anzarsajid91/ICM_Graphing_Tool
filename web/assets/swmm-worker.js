// SPDX-License-Identifier: AGPL-3.0-only
// One disposable dedicated worker. Accept only the bounded single-route model.
const token=new URL(import.meta.url).searchParams.get('v');
const suffix='?v='+encodeURIComponent(token);
let used=false;
self.onmessage=async event=>{
  if(used||!(self instanceof DedicatedWorkerGlobalScope)||event.origin!==''||event.source!==null)return;
  used=true;
  const {run,bytes,datum,hash,solverHash,engine}=event.data;
  try{
    if(!/^(?:[a-f0-9]{40}|local)$/.test(token)||!Number.isSafeInteger(run))throw Error();
    if(!['epanet','swmm'].includes(engine))throw Error();
    const eps=engine==='epanet';
    const core=eps?await import('./epanet-core.js'+suffix):await import('./swmm-core.js'+suffix);
    const prepared=await core.prepareRoute(bytes,datum);
    if(prepared.sourceHash!==hash||prepared.solverHash!==solverHash)throw Error();
    const model=eps?prepared.source:core.inspect(prepared.solverBytes,datum);
    const {default:create}=eps?await import('../vendor/epanet-2.2/epanet.js'+suffix):await import('../vendor/swmm-5.2.4/swmm-5.2.4.js'+suffix);
    const path=eps?'../vendor/epanet-2.2/epanet.wasm':'../vendor/swmm-5.2.4/swmm-5.2.4.wasm';
    const response=await fetch(path+suffix,{
      mode:'same-origin',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'
    });
    if(!response.ok)throw Error();
    const wasmBinary=await response.arrayBuffer();
    const digest=eps?'381da92e890ebe9794461120c35f84923768f71fb12bf96adf8013d4a76c6fec':
      'f1e9dfcd40c1fddd041787dbe30c05487e1f5316a3fa01bb408a7fc9b5acff50';
    if(await core.fingerprint(wasmBinary)!==digest)throw Error();
    const api=await create({wasmBinary,print(){},printErr(){}});
    const result=core.solve(api,eps?bytes:prepared.solverBytes,model);
    if(eps){
      const reply={...result,run,solverHash};
      const indexed=core.indexReply(reply,run,model);
      try{core.validateRoute(indexed,model);}
      catch{
        self.postMessage({run,hash,solverHash,error:true,reason:'hydraulic-screen'});
        return;
      }
      self.postMessage(reply,[result.time.buffer,...result.columns.map(c=>c.values.buffer)]);
      return;
    }
    core.indexReply({...result,run,hash:solverHash},run,{...model,hash:solverHash});
    const columns=result.columns.map((col,i)=>{
      const map=prepared.mapping[i];
      if(col.kind!==map.kind||col.id!==map.solverId)throw Error();
      return {...prepared.source.assets[i],values:col.values};
    });
    self.postMessage({...result,columns,run,hash,solverHash},[result.time.buffer,...columns.map(c=>c.values.buffer)]);
  }catch{self.postMessage({run,error:true});}
};
