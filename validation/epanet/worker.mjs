// SPDX-License-Identifier: AGPL-3.0-only
import createEpanet from './artifacts/epanet.mjs';
import {identify,origin} from './contract.mjs';

function solve(api,bytes,model){
  function check(code){if(code!==0)throw Error('EPANET diagnostic');}
  const p=api._malloc(16);
  if(!p)throw Error('No workspace');
  const integer=()=>api.HEAP32[p/4];
  const expect=n=>{if(integer()!==n)throw Error('Unexpected solver metadata');};
  check(api._EN_getversion(p));expect(20200);
  const engine=integer();
  api.FS.writeFile('/input.inp',bytes);
  check(api._EN_createproject(p));
  const project=integer();
  try{
    check(api.ccall('EN_open','number',['number','string','string','string'],[project,'/input.inp','/report.rpt','']));
    check(api._EN_getflowunits(project,p));expect(5); // EN_LPS
    check(api._EN_getcount(project,0,p));expect(model.assets.filter(a=>a.kind==='node').length);
    check(api._EN_getcount(project,2,p));expect(model.assets.filter(a=>a.kind==='link').length);
    function index(kind,id){
      check(api.ccall('EN_get'+kind+'index','number',['number','string','number'],[project,id,p]));
      return integer();
    }
    const columns=model.series.map(asset=>{
      const id=index(asset.kind,asset.id);
      if(asset.quantity==='flow'){
        const from=index('node',asset.from),to=index('node',asset.to);
        check(api._EN_getlinknodes(project,id,p,p+4));expect(from);
        if(api.HEAP32[p/4+1]!==to)throw Error('Direction mismatch');
      }
      return {...asset,index:id,values:new Float64Array(model.seconds.length)};
    });
    const time=new Float64Array(model.seconds.length);
    check(api._EN_openH(project));
    check(api._EN_initH(project,0));
    for(const [i,seconds] of model.seconds.entries()){
      check(api._EN_runH(project,p));expect(seconds);
      time[i]=origin+integer()*1000;
      for(const column of columns){
        if(column.kind==='node')check(api._EN_getnodevalue(project,column.index,column.quantity==='volume'?24:10,p)); // EN_TANKVOLUME / EN_HEAD
        else check(api._EN_getlinkvalue(project,column.index,column.quantity==='status'?11:8,p)); // EN_STATUS / EN_FLOW
        column.values[i]=api.HEAPF64[p/8];
      }
      check(api._EN_nextH(project,p));expect((model.seconds[i+1]??seconds)-seconds);
    }
    check(api._EN_closeH(project));check(api._EN_close(project));
    return {time,columns,engine,datum:model.datum,hash:model.hash};
  }finally{api._free(p);check(api._EN_deleteproject(project));}
}

self.onmessage=async event=>{
  if(!(self instanceof DedicatedWorkerGlobalScope)||event.source!==null||event.origin!=='')return;
  const {run,bytes}=event.data;
  try{
    const model=await identify(bytes);
    const response=await fetch('./artifacts/epanet.wasm',{mode:'same-origin',redirect:'error',credentials:'omit',referrerPolicy:'no-referrer'});
    if(!response.ok)throw Error('Missing engine');
    const api=await createEpanet({wasmBinary:await response.arrayBuffer(),print(){},printErr(){}});
    const result=solve(api,bytes,model);
    self.postMessage({run,...result},[result.time.buffer,...result.columns.map(c=>c.values.buffer)]);
  }catch{self.postMessage({run,error:true});}
};
