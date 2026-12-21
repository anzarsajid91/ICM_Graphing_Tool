// SPDX-License-Identifier: AGPL-3.0-only
// These exact synthetic inputs share one declared project clock and datum.
const hashes=[
  '8619b7187640068445c9f7f185ade9aa027803b6d3e5bbd936f8b20be4f1b45b',
  '3450f71271655685cf3b6ffdae63985d2eac04cf89357c9ceb2ebaae561ff847',
  '7437848f5e71e94ee39027e40343cf0979a7cf22c9c3e70a3afb608cfdc4d1b1'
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
  const tank=hash===hashes[2];
  const assets=[...nodes,...links];
  const series=tank?[...assets,
    {kind:'node',id:'B',quantity:'volume',unit:'m³'},
    {kind:'link',id:'RA',quantity:'status',unit:'open flag'}
  ]:assets;
  return {hash,assets,series,tank,seconds:tank?[0,1500,3600,5700,7200]:[0,3600,7200],datum:'Synthetic'};
}

export function indexReply(data,run,model){
  if(data?.run!==run||data.error||data.engine!==20200||data.hash!==model.hash||
     data.datum!==model.datum||!Array.isArray(data.columns)||data.columns.length!==model.series.length||
     !(data.time instanceof Float64Array)||data.time.length!==model.seconds.length||
     !data.time.every((stamp,i)=>stamp===origin+model.seconds[i]*1000))throw Error('Rejected EPS result');
  const values=new Map();
  for(const [i,asset] of model.series.entries()){
    const column=data.columns[i];
    if(!column||!Object.keys(asset).every(key=>column[key]===asset[key])||
       !(column.values instanceof Float64Array)||column.values.length!==model.seconds.length||
       !column.values.every(Number.isFinite))throw Error('Rejected EPS series');
    if(asset.quantity==='status'&&!column.values.every(x=>x===0||x===1))throw Error('Invalid link status');
    if(asset.quantity==='volume'&&!column.values.every(x=>x>=0))throw Error('Invalid tank volume');
    values.set(asset.kind+':'+asset.id+':'+asset.quantity,column.values.slice());
  }
  // Fixture-specific physical checks. The tank has no other connections,
  // overflow, or leakage. Integrate the flow before each hydraulic event.
  if(model.tank){
    const storage=values.get('node:B:volume'),head=values.get('node:B:head');
    const status=values.get('link:RA:status'),supply=values.get('link:RA:flow'),inflow=values.get('link:AB:flow');
    model.seconds.forEach((seconds,i)=>{
      const open=seconds<1500||seconds>=5700;
      if(status[i]!==Number(open)||(!open&&Math.abs(supply[i])>0.001)||
         Math.abs(supply[i]-inflow[i]-5)>0.001)throw Error('Invalid EPS isolation or demand balance');
      if((!i&&Math.abs(head[i]-83)>1e-6)||Math.abs(storage[i]-Math.PI*100*(head[i]-80))>0.02)
        throw Error('Invalid EPS tank geometry');
      if(i&&Math.abs(storage[i]-storage[i-1]-inflow[i-1]*(seconds-model.seconds[i-1])/1000)>0.002)
        throw Error('Invalid EPS storage balance');
    });
  }
  const times=data.time.slice();
  const index=new Map(Array.from(times,(t,i)=>[t,i]));
  return Object.freeze({run,count:data.time.length,engine:data.engine,hash:model.hash,datum:model.datum,
    assets:Object.freeze(model.assets.map(Object.freeze)),
    timeAt(i){return Number.isInteger(i)?times[i]??null:null;},
    sample(kind,id,stamp,quantity=kind==='node'?'head':'flow'){
      return values.get(kind+':'+id+':'+quantity)?.[index.get(stamp)]??null;
    }});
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
