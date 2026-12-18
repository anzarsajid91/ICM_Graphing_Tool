// SPDX-License-Identifier: AGPL-3.0-only
import {settings,validateInputs} from './input-contract.mjs';
// Reviewed synthetic files only. Hash the exact bytes, including line endings.
const controls=new Set([
  'a8bffe38ac15f83201b24d60740be38c9481f95da5d28682823292ee25a4fac3', // dynamic-control
  '26de0e6a77e4a8b03bd6ce3c32e407260bd604f8e299b61165403e4ced9495a2', // reversal
  '8ed4bec6853558c5c23fc57d409178cf390a7d728bfeee89e29597b5f3276dee', // branched
  '239096bf2b099c14b7dbc6e495f86e8ad9cdc207919b1d9a97c0fb8908fa23ec', // rain
  'ce91329282431f0469a666c1ae0951029799348f213d084728a780f4ab8dd02a', // pervious
]);
const diagnostic='2e58ad88677f79a9bbe4833cd86b9c51ac9c0326641486ff717b915a033ab0e1';
export async function fingerprint(bytes){
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),
    b=>b.toString(16).padStart(2,'0')).join('');
}
export function isProfileControl(hash){return controls.has(hash);}
export async function qualify(bytes,datum){
  const model=inspect(bytes,datum);
  const hash=await fingerprint(bytes);
  if(!isProfileControl(hash)&&hash!==diagnostic)throw Error('Unqualified SWMM control');
  return {...model,hash,expectFailure:hash===diagnostic};
}

// Development harness. One worker and one owned byte copy per run.
export function indexReply(reply,run,model){
  if(reply?.error)throw Error('Failed simulation');
  const {time,columns}=reply;
  if(!model.hash||reply.hash!==model.hash||(model.expectFailure&&reply.failedSteps===0)||
     (model.rain&&!Number.isFinite(reply.runoffError))||reply.run!==run||reply.engine!==52004||reply.datum!==model.datum||
     !(time instanceof Float64Array)||!time.length||time.length>86400||
     !Array.isArray(columns)||columns.length!==model.assets.length||
     !Number.isSafeInteger(reply.steps)||reply.steps<=0||reply.steps>model.maxSteps||
     !Number.isSafeInteger(reply.failedSteps)||reply.failedSteps<0||reply.failedSteps>reply.steps||
     !Number.isFinite(reply.continuity)||!Number.isInteger(reply.warnings)||reply.warnings<0)throw Error('Unexpected simulation response');
  const index=new Map();
  time.forEach((stamp,i)=>{
    if(!Number.isSafeInteger(stamp)||stamp!==model.first+i*model.step)throw Error('Invalid model clock');
    index.set(stamp,i);
  });
  if(time.length!==model.count&&time.length!==model.count-1)throw Error('Incomplete results');
  const series=new Map();
  for(let i=0;i<model.assets.length;i++){
    if(!Object.hasOwn(columns,i)||!columns[i])throw Error('Missing simulation series');
    const {kind,id,units,quantity,values}=columns[i];
    const expected=model.assets[i];
    if(id!==expected.id||expected.from!==columns[i].from||expected.to!==columns[i].to||kind!==expected.kind||units!==expected.units||quantity!==expected.quantity||
       !(values instanceof Float64Array)||values.length!==time.length||!values.every(Number.isFinite))
      throw Error('Invalid simulation series');
    series.set(JSON.stringify([kind,id]),values.slice());
  }
  if(model.rain){
    const runoff=series.get(JSON.stringify(['runoff','S']));
    const rate=series.get(JSON.stringify(['rainfall','S']));
    if(!runoff.every(q=>q>=0)||!rate.every(x=>x>=0&&x<=12))
      throw Error('Invalid saved surface results');
  }
  if(model.mixed){
    const rates=series.get(JSON.stringify(['rainfall','S']));
    const losses=series.get(JSON.stringify(['infiltration','S']));
    // Supply limited on half the surface with no initial ponding or run-on.
    if(!losses.every((loss,i)=>loss>=0&&Math.abs(loss-rates[i]/2)<=1e-5))
      throw Error('Unexpected infiltration balance for reference surface');
  }
  return Object.freeze({run,rain:model.rain,hash:model.hash,engine:reply.engine,datum:model.datum,runoffError:reply.runoffError,steps:reply.steps,failedSteps:reply.failedSteps,converged:reply.failedSteps===0,continuity:reply.continuity,warnings:reply.warnings,count:time.length,
    sample(kind,id,stamp){
      const i=index.get(stamp);
      return i===undefined?null:series.get(JSON.stringify([kind,id]))?.[i]??null;
    }});
}

// Workbench qualification screen, independent of native convergence status.
export function profileEligible(result){
  return result.warnings===0&&result.converged===true&&Math.abs(result.continuity)<1&&
    (!result.rain||Math.abs(result.runoffError)<0.5);
}

export function session(createWorker){
  let active=null,serial=0;
  function cancel(){active?.fail(new DOMException('Cancelled','AbortError'));}
  function start(input,datum){
    cancel();
    return new Promise((resolve,reject)=>{
      if(!(input instanceof Uint8Array)||input.byteLength>1024*1024)throw Error('Select an INP up to 1 MiB');
      const bytes=new Uint8Array(input);
      const run=++serial;
      let worker;
      function finish(callback,value){
        if(active?.run!==run)return;
        active=null;clearTimeout(timer);worker?.terminate();callback(value);
      }
      const fail=error=>finish(reject,error);
      const timer=setTimeout(()=>fail(Error('Simulation time limit reached')),30000);
      active={run,fail};
      qualify(bytes,datum).then(model=>{
        if(active?.run!==run)return;
        worker=createWorker();
        worker.onerror=worker.onmessageerror=()=>fail(Error('Solver worker failed'));
        worker.onmessage=({data})=>{
          if(active?.run!==run)return;
          try{
            if(data?.run!==run||data.error)throw Error('Solver rejected this model or returned a stale result');
            finish(resolve,indexReply(data,run,model));
          }catch(error){fail(error);}
        };
        try{worker.postMessage({run,bytes,datum},[bytes.buffer]);}catch(error){fail(error);}
      }).catch(fail);
    });
  }
  return {start,cancel};
}

// Bounded qualification subset. Reject other sections rather than passing file
// directives through to the native parser or guessing a missing boundary.
export function inspect(bytes,datum){
  return inspectInput(bytes,datum).model;
}

export function inspectInput(bytes,datum){
  if(!(bytes instanceof Uint8Array)||bytes.length>1048576||typeof datum!=='string'||!datum.trim()||datum.length>80)
    throw Error('Provide local INP bytes and a named vertical datum');
  const sections=readSections(bytes);
  return {model:inspectSections(sections,datum),sections};
}

function readSections(bytes){
  const sections=new Map();
  let rows;
  for(const raw of new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes).split(/\r?\n/)){
    if(raw.length>512||/[^\x20-\x7e\t]/.test(raw))throw Error('Unsupported input encoding or record length');
    const line=raw.split(';')[0].trim();
    if(!line)continue;
    if(line.startsWith('[')){
      const name=line.slice(1,-1).toUpperCase();
      if(!line.endsWith(']')||sections.has(name)||!['TITLE','OPTIONS','REPORT','JUNCTIONS','OUTFALLS','CONDUITS','XSECTIONS','DWF','PATTERNS','INFLOWS','TIMESERIES','COORDINATES','RAINGAGES','SUBCATCHMENTS','SUBAREAS','INFILTRATION','EVAPORATION'].includes(name))
        throw Error('Unsupported or duplicate model section');
      rows=[];sections.set(name,rows);
    }else{
      if(!rows||/\bFILE\b/i.test(line))throw Error('External references are unsupported');
      rows.push(line.split(/\s+/));
    }
  }
  return sections;
}

function inspectSections(sections,datum){
  const options=settings(sections);
  const get=key=>options.get(key);
  if(get('START_DATE')!==get('REPORT_START_DATE')||get('START_TIME')!==get('REPORT_START_TIME'))
    throw Error('Requires matching report start');
  function duration(text){
    if(!/^\d\d:[0-5]\d:[0-5]\d$/.test(text))throw Error('Expected hh:mm:ss');
    return text.split(':').reduce((sum,v)=>sum*60+Number(v),0)*1000;
  }
  function date(prefix){
    const match=/^(\d\d)\/(\d\d)\/(\d{4})$/.exec(get(prefix+'_DATE'));
    const ms=duration(get(prefix+'_TIME'));
    if(!match||ms>=86400000)throw Error('Invalid model clock');
    const [,m,d,y]=match;
    const stamp=Date.UTC(+y,+m-1,+d);
    if(new Date(stamp).toISOString().slice(0,10)!==y+'-'+m+'-'+d)throw Error('Invalid date');
    return stamp+ms;
  }
  const start=date('START'),step=duration(get('REPORT_STEP')),count=(date('END')-start)/step;
  const maxSteps=validateInputs(sections,get,start,date('END')-start,duration);
  const nodes=[...sections.get('JUNCTIONS')||[],...sections.get('OUTFALLS')||[]];
  const links=sections.get('CONDUITS')||[];
  const assets=[...nodes.map(([id])=>({kind:'node',id,units:'m',quantity:'head'})),
    ...links.map(([id,from,to])=>({kind:'link',id,from,to,units:'m³/s',quantity:'flow'}))];
  const rain=sections.has('RAINGAGES');
  if(rain)assets.push({kind:'rainfall',id:'S',units:'mm/h',quantity:'intensity'},
    {kind:'runoff',id:'S',units:'m³/s',quantity:'runoff'});
  const mixed=sections.has('EVAPORATION');
  if(mixed)assets.push({kind:'infiltration',id:'S',units:'mm/h',quantity:'catchment-average infiltration'});
  if(!links.length||!nodes.length||!Number.isSafeInteger(count)||count<1||count>86400||
     assets.length*count>500000||assets.length>2000||assets.some(a=>!/^[-A-Za-z0-9_.]{1,31}$/.test(a.id))||
     new Set(assets.map(a=>a.kind+':'+a.id.toUpperCase())).size!==assets.length)
    throw Error('Unsupported asset identities or result size');
  // Resolve each terminal route by endpoint identity, never by input order.
  const inverts=new Map(nodes.map(([id,z])=>[id,Number(z)]));
  const shapes=new Map((sections.get('XSECTIONS')||[]).map(row=>[row[0],row]));
  const incoming=new Map(),outgoing=new Map();
  let merge=null;
  if(shapes.size!==links.length||shapes.size!==sections.get('XSECTIONS')?.length)throw Error('Expected unique sections');
  for(const [id,from,to,length,,inlet,outlet] of links){
    const section=shapes.get(id);
    const diameter=Number(section?.[2])*1000;
    const us=inverts.get(from)+Number(inlet),ds=inverts.get(to)+Number(outlet);
    if(section?.[1]!=='CIRCULAR'||!(diameter>0)||!(Number(length)>0)||
       ![diameter,Number(length),us,ds].every(Number.isFinite))throw Error('Unsupported pipe geometry');
    // SWMM link.c uses a 0.001 ft minimum fall and may internally reverse
    // adverse conduits. Do not qualify those cases under this orientation contract.
    if(us-ds<0.001*0.3048||us-ds>=Number(length))throw Error('Unsupported conduit fall');
    if(incoming.has(to)){
      if(merge!==null||!sections.has('DWF')||sections.get('OUTFALLS').length!==1)
        throw Error('Ambiguous upstream route');
      merge=to;
    }
    const pipe={id,name:id,from,to,icm:{shape:'CIRC',conduit_length:Number(length),
      conduit_width:diameter,conduit_height:diameter,us_invert:us,ds_invert:ds}};
    incoming.set(to,pipe);
    outgoing.set(from,pipe);
  }
  const roots=nodes.filter(([id])=>!incoming.has(id));
  if(merge!==null){
    // Exactly two independent inlet paths and a nonempty common tail.
    // Trace forward so the incoming map never chooses a tributary for us.
    const destination=sections.get('OUTFALLS')[0][0];
    if(roots.length!==2||outgoing.size!==links.length||merge===destination)
      throw Error('Expected two inlets and one common outlet path');
    const covered=new Set();
    const routes=roots.map(([origin])=>{
      const pipes=[],seen=new Set();
      let current=origin;
      while(outgoing.has(current)){
        if(seen.has(current))throw Error('Cyclic inlet route');
        seen.add(current);
        const pipe=outgoing.get(current);
        pipes.push(pipe);covered.add(pipe.id);current=pipe.to;
      }
      if(current!==destination||!seen.has(merge))throw Error('Incomplete inlet path');
      return {destination,merge,pipes};
    });
    if(covered.size!==links.length)throw Error('Disconnected inlet route');
    return {first:start+step,step,count,assets,datum,routes,maxSteps,rain,mixed};
  }
  if(roots.length!==1)throw Error('Disconnected or cyclic route');
  const covered=new Set();
  const routes=sections.get('OUTFALLS').map(([destination])=>{
    const pipes=[],seen=new Set();
    let current=destination;
    while(incoming.has(current)){
      if(seen.has(current))throw Error('Cyclic route');
      seen.add(current);
      const pipe=incoming.get(current);
      pipes.push(pipe);covered.add(pipe.id);current=pipe.from;
    }
    if(!pipes.length||current!==roots[0][0])throw Error('Incomplete route');
    return {destination,pipes:pipes.reverse()};
  });
  if(covered.size!==links.length)throw Error('Unreachable or unterminated branch');
  return {first:start+step,step,count,assets,datum,routes,maxSteps,rain,mixed};
}
