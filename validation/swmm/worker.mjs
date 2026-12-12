// SPDX-License-Identifier: AGPL-3.0-only
import createSwmm from './artifacts/swmm-5.2.4.mjs';
import {inspect} from './session.mjs';

function solve(api,bytes,model){
  function check(code){if(code!==0)throw Error('Solver error');}
  const ptr=api._malloc(16);
  if(!ptr||api._swmm_getVersion()!==52004)throw Error('Solver unavailable');
  api.FS.writeFile('/model.inp',bytes);
  check(api.ccall('swmm_open','number',['string','string','string'],['/model.inp','/model.rpt','/model.out']));
  try{
    check(api._swmm_start(1));
    const value=api._swmm_getValue;
    if(value(8,0)!==3||value(5,0)*1000!==model.step||value(7,0))throw Error('Invalid output configuration');
    const columns=model.assets.map(asset=>{
      const node=asset.kind==='node';
      const index=api.ccall('swmm_getIndex','number',['number','string'],[node?2:3,asset.id]);
      if(index<0||!value(node?309:414,index))throw Error('Missing asset output');
      if(!node){
        for(const [property,id] of [[401,asset.from],[402,asset.to]]){
          const endpoint=api.ccall('swmm_getIndex','number',['number','string'],[2,id]);
          if(endpoint<0||value(property,index)!==endpoint)throw Error('Link orientation mismatch');
        }
      }
      return {...asset,index,values:new Float64Array(model.count)};
    });
    do{check(api._swmm_step(ptr));}while(api.HEAPF64[ptr/8]>0);
    check(api._swmm_end());
    check(api._swmm_getMassBalErr(ptr,ptr+4,ptr+8));
    const continuity=api.HEAPF32[ptr/4+1];
    const periods=value(6,0);
    if(periods!==model.count&&periods!==model.count-1)throw Error('Incomplete output');
    // The engine may stop just short of a reporting boundary. Never pad it.
    for(const col of columns)col.values=col.values.subarray(0,periods);
    const time=new Float64Array(periods);
    for(let i=0;i<periods;i++){
      // SWMM stores decimal days from 1899-12-30. Report steps have whole-second resolution.
      const days=api._swmm_getSavedValue(1,0,i+1);
      time[i]=Math.round((days-25569)*86400)*1000;
      for(const col of columns)col.values[i]=api._swmm_getSavedValue(col.kind==='node'?304:410,col.index,i+1);
    }
    check(api._swmm_report());
    const report=api.FS.readFile('/model.rpt',{encoding:'utf8'});
    const converged=report.includes('Convergence obtained at all time steps.');
    return {time,columns,converged,continuity,warnings:api._swmm_getWarnings(),engine:api._swmm_getVersion(),datum:model.datum};
  }finally{api._swmm_close();api._free(ptr);}
}
self.onmessage=async event=>{
  if(!(self instanceof DedicatedWorkerGlobalScope)||event.source!==null||event.origin!=='')return;
  const {run,bytes,datum}=event.data;
  try{
    const model=inspect(bytes,datum);
    const response=await fetch('./artifacts/swmm-5.2.4.wasm',{mode:'same-origin',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'});
    if(!response.ok)throw Error('Engine unavailable');
    const api=await createSwmm({wasmBinary:await response.arrayBuffer(),print(){},printErr(){}});
    const result=solve(api,bytes,model);
    self.postMessage({run,...result},[result.time.buffer,...result.columns.map(c=>c.values.buffer)]);
  }catch{self.postMessage({run,error:true});}
};
