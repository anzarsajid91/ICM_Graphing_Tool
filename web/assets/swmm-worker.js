// SPDX-License-Identifier: AGPL-3.0-only
// One disposable dedicated worker. Accept only the bounded single-route model.
const token=new URL(import.meta.url).searchParams.get('v');
const suffix='?v='+encodeURIComponent(token);
let used=false;
self.onmessage=async event=>{
  if(used||!(self instanceof DedicatedWorkerGlobalScope)||event.origin!==''||event.source!==null)return;
  used=true;
  const {run,bytes,datum,hash,solverHash}=event.data;
  try{
    if(!/^(?:[a-f0-9]{40}|local)$/.test(token)||!Number.isSafeInteger(run))throw Error();
    const core=await import('./swmm-core.js'+suffix);
    const prepared=await core.prepareRoute(bytes,datum);
    if(prepared.sourceHash!==hash||prepared.solverHash!==solverHash)throw Error();
    const model=core.inspect(prepared.solverBytes,datum);
    const {default:create}=await import('../vendor/swmm-5.2.4/swmm-5.2.4.js'+suffix);
    const response=await fetch('../vendor/swmm-5.2.4/swmm-5.2.4.wasm'+suffix,{
      mode:'same-origin',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'
    });
    if(!response.ok)throw Error();
    const wasmBinary=await response.arrayBuffer();
    if(await core.fingerprint(wasmBinary)!=='f1e9dfcd40c1fddd041787dbe30c05487e1f5316a3fa01bb408a7fc9b5acff50')throw Error();
    const api=await create({wasmBinary,print(){},printErr(){}});
    const result=core.solve(api,prepared.solverBytes,model);
    core.indexReply({...result,run,hash:solverHash},run,{...model,hash:solverHash});
    const columns=result.columns.map((col,i)=>{
      const map=prepared.mapping[i];
      if(col.kind!==map.kind||col.id!==map.solverId)throw Error();
      return {...prepared.source.assets[i],values:col.values};
    });
    self.postMessage({...result,columns,run,hash,solverHash},[result.time.buffer,...columns.map(c=>c.values.buffer)]);
  }catch{self.postMessage({run,error:true});}
};
