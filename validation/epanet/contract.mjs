// SPDX-License-Identifier: AGPL-3.0-only
// These exact synthetic inputs share one declared project clock and datum.
const hashes=[
  '8619b7187640068445c9f7f185ade9aa027803b6d3e5bbd936f8b20be4f1b45b',
  '3450f71271655685cf3b6ffdae63985d2eac04cf89357c9ceb2ebaae561ff847'
];
export const origin=Date.UTC(2000,0,1); // neutral encoding, no timezone inference
export async function identify(bytes){
  if(!(bytes instanceof Uint8Array)||bytes.byteLength>4096)throw Error('Expected an EPS control');
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),
    b=>b.toString(16).padStart(2,'0')).join('');
  if(!hashes.includes(hash))throw Error('Unqualified input');
  const reverse=hash===hashes[1];
  const nodes=['R','A','B'].map(id=>({kind:'node',id,quantity:'head',unit:'m'}));
  const links=[['RA','R','A'],reverse?['AB','B','A']:['AB','A','B']]
    .map(([id,from,to])=>({kind:'link',id,from,to,quantity:'flow',unit:'L/s'}));
  return {hash,assets:[...nodes,...links],datum:'Synthetic'};
}

export function indexReply(data,run,model){
  if(data?.run!==run||data.error||data.engine!==20200||data.hash!==model.hash||
     data.datum!==model.datum||!Array.isArray(data.columns)||data.columns.length!==model.assets.length||
     !(data.time instanceof Float64Array)||data.time.length!==3||
     !data.time.every((stamp,i)=>stamp===origin+i*3600000))throw Error('Rejected EPS result');
  const values=new Map();
  for(const [i,asset] of model.assets.entries()){
    const column=data.columns[i];
    if(!column||!Object.keys(asset).every(key=>column[key]===asset[key])||
       !(column.values instanceof Float64Array)||column.values.length!==3||
       !column.values.every(Number.isFinite))throw Error('Rejected EPS series');
    values.set(asset.kind+':'+asset.id,column.values.slice());
  }
  const index=new Map(Array.from(data.time,(t,i)=>[t,i]));
  return Object.freeze({run,count:data.time.length,engine:data.engine,hash:model.hash,datum:model.datum,
    assets:Object.freeze(model.assets.map(Object.freeze)),
    sample(kind,id,stamp){return values.get(kind+':'+id)?.[index.get(stamp)]??null;}});
}

export function session(){
  let active,serial=0;
  function cancel(){active?.abort(new DOMException('Cancelled','AbortError'));}
  function start(input){
    cancel();
    const run=++serial;
    return new Promise((resolve,reject)=>{
      if(!(input instanceof Uint8Array)||input.length>4096)throw Error('Expected an EPS control');
      const bytes=new Uint8Array(input);
      let worker;
      function finish(callback,value){
        if(active?.run!==run)return;
        active=null;clearTimeout(timer);worker?.terminate();callback(value);
      }
      const abort=error=>finish(reject,error);
      const timer=setTimeout(()=>abort(Error('Simulation timeout')),15000);
      active={run,abort};
      identify(bytes).then(model=>{
        if(active?.run!==run)return;
        worker=new Worker(new URL('./worker.mjs',import.meta.url),{type:'module'});
        worker.onerror=worker.onmessageerror=()=>abort(Error('EPS worker failed'));
        worker.onmessage=({data})=>{
          if(active?.run!==run)return;
          try{finish(resolve,indexReply(data,run,model));}catch(error){abort(error);}
        };
        worker.postMessage({run,bytes},[bytes.buffer]);
      }).catch(abort);
    });
  }
  return {start,cancel};
}
