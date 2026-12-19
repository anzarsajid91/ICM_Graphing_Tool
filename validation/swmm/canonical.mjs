// SPDX-License-Identifier: AGPL-3.0-only
// Validation-only adapter. Never pass original file text to a solver.
import {hourlyPatterns} from './input-contract.mjs';
import {fingerprint,inspect,inspectInput} from './session.mjs';

function bounded(text,min,max){
  if(!/^[+-]?\d{1,6}(?:\.\d{1,8})?$/.test(text)||Number(text)<min||Number(text)>max)
    throw Error('Value outside the qualified interval');
  return text;
}

export async function prepareRoute(input,datum){
  if(!(input instanceof Uint8Array)||input.length>65536)throw Error('Expected at most 64 KiB');
  const bytes=new Uint8Array(input);
  const {model:source,sections:rows}=inspectInput(bytes,datum);
  const route=source.routes[0];
  const direct=rows.get('INFLOWS');
  const dry=rows.get('DWF'),patterns=hourlyPatterns(rows);
  const validSource=source.rain?route.pipes[0].from==='J1':
    (dry||direct).some(([id])=>id===route.pipes[0].from);
  const outfalls=rows.get('OUTFALLS');
  const boundary=outfalls.find(row=>row[2]==='TIMESERIES');
  if(!validSource||rows.get('CONDUITS').length>12)
    throw Error('Expected upstream input and at most twelve conduits');
  if(boundary&&(outfalls.length!==1||!direct?.length||source.rain||dry))
    throw Error('Inline stage requires one direct-flow route');
  const stage=boundary?{node:boundary[0],series:boundary[3],invert:Number(boundary[1])}:null;
  if(route.merge){
    if(!dry||source.routes.some(r=>!dry.some(([id])=>id===r.pipes[0].from)))
      throw Error('Both inlet paths require an upstream dry-weather load');
  }else if(source.routes.length>1){
    // A split requires a shared trunk and loads on the common path.
    const other=source.routes[1];
    const common=new Set(route.pipes.map(p=>p.from));
    const shared=new Set(other.pipes.map(p=>p.from).filter(id=>common.has(id)));
    if(!dry||other.pipes[0].id!==route.pipes[0].id||dry.some(([id])=>!shared.has(id)))
      throw Error('Require a shared trunk with DWF confined to the common path');
  }
  const opts=new Map(rows.get('OPTIONS'));
  if(source.count*source.step>6*3600000||source.step<10000||
     !/^\d\d\/\d\d\/20\d\d$/.test(opts.get('START_DATE'))||
     !/^\d\d\/\d\d\/20\d\d$/.test(opts.get('END_DATE'))||
     !['00:00:01','00:00:05'].includes(opts.get('ROUTING_STEP'))||
     opts.get('WET_STEP')!=='00:00:05'||opts.get('DRY_STEP')!=='00:00:05')
    throw Error('Unsupported study period or step');
  const series=rows.get('TIMESERIES')||[];
  // Each validated series has a distinct owner. Do not rely on row order
  // or let a complete final table conceal another series with excess support.
  if(stage){
    const start=source.first-source.step;
    stage.samples=series.filter(([name])=>name===stage.series).map(([,clock,value])=>{
      const [hour,minute]=clock.split(':').map(Number);
      return {stamp:start+(hour*60+minute)*60000,value};
    });
  }
  const ends=new Map(series.map(([name,clock])=>[name,clock]));
  for(const clock of ends.values()){
    if(Number(clock.slice(0,2))*3600000+Number(clock.slice(3))*60000!==source.step*source.count)
      throw Error('Require complete, bounded inline inflow');
  }
  const inflows=(direct||[]).map(([node,,series],i)=>({node,series,solverId:'Q'+(i+1)}));
  const nodes=new Map(),links=new Map();
  const mapping=source.assets.map(({kind,id})=>{
    // The validated surface references S and drains to J1. No free-form
    // identifiers are forwarded from the hydrology sections.
    if(kind!=='node'&&kind!=='link'){
      if(!source.rain||id!=='S')throw Error('Unknown hydrology identity');
      return {kind,id,solverId:'S'};
    }
    const ids=kind==='node'?nodes:links;
    const solverId=source.rain&&kind==='node'&&id==='J1'?'J1':(kind==='node'?'N':'L')+(ids.size+1);
    ids.set(id,solverId);
    return {kind,id,solverId};
  });
  const output=[];
  function section(name,convert){
    output.push('['+name+']');
    for(const row of rows.get(name))output.push(convert(...row).join(' '));
  }
  // Options and report fields have already passed the strict directive tables.
  section('OPTIONS',(key,value)=>[key,value]);
  section('JUNCTIONS',(id,z,depth)=>[nodes.get(id),bounded(z,-100,2000),bounded(depth,0.1,50),0,0,0]);
  section('OUTFALLS',(id,z,type)=>[nodes.get(id),bounded(z,-100,2000),type,
    ...(type==='TIMESERIES'?['S1']:[]),'NO']);
  section('CONDUITS',(id,from,to,length,n,us,ds)=>[links.get(id),nodes.get(from),nodes.get(to),
    bounded(length,10,5000),bounded(n,0.008,0.04),bounded(us,0,10),bounded(ds,0,10),0,0]);
  section('XSECTIONS',(id,shape,d)=>[links.get(id),'CIRCULAR',bounded(d,0.1,5),0,0,0,1]);
  if(source.rain){
    // validateInputs already requires the exact independently tested rows.
    for(const name of ['RAINGAGES','SUBCATCHMENTS','SUBAREAS','INFILTRATION'])
      section(name,(...fields)=>fields);
    if(source.mixed)section('EVAPORATION',()=>['CONSTANT',0]);
    section('TIMESERIES',(id,clock,q)=>['RAIN',clock,bounded(q,0,12)]);
  }else if(dry){
    section('DWF',(id,quantity,rate,name)=>[nodes.get(id),'FLOW',bounded(rate,0.000001,10),
      ...(name?[patterns.get(name.toUpperCase()).solverId]:[])]);
    if(patterns.size){
      output.push('[PATTERNS]');
      for(const {solverId,factors} of patterns.values()){
        for(let i=0;i<24;i+=6)
          output.push([solverId,...(i?[]:['HOURLY']),...factors.slice(i,i+6)].join(' '));
      }
    }
  }else{
    const names=new Map(inflows.map(item=>[item.series,item.solverId]));
    section('INFLOWS',(id,quantity,name)=>[nodes.get(id),'FLOW',names.get(name),'FLOW',1,1,0]);
    // Stage is an absolute elevation in the declared datum, never a FLOW series.
    section('TIMESERIES',(id,clock,value)=>id===stage?.series?
      ['S1',clock,bounded(value,stage.invert,Math.min(2000,stage.invert+50))]:
      [names.get(id),clock,bounded(value,0,10)]);
  }
  section('REPORT',(key,value)=>[key,value]);
  const solverBytes=new TextEncoder().encode(output.join('\n')+'\n');
  const solver=inspect(solverBytes,datum);
  if(solver.routes.length!==source.routes.length)throw Error('Route count changed');
  for(const [index,path] of source.routes.entries()){
    const normalized=solver.routes[index];
    if(normalized.destination!==nodes.get(path.destination)||normalized.merge!==nodes.get(path.merge)||
       normalized.pipes.length!==path.pipes.length)
      throw Error('Route destination changed');
    for(const [i,pipe] of path.pipes.entries()){
      const converted=normalized.pipes[i];
      if(converted.id!==links.get(pipe.id)||converted.from!==nodes.get(pipe.from)||converted.to!==nodes.get(pipe.to)||
         Object.keys(pipe.icm).some(key=>pipe.icm[key]!==converted.icm[key]))throw Error('Route geometry changed');
    }
  }
  return {source,solverBytes,mapping,inflows,stage,dryLoads:(dry||[]).map(([node,,rate,name])=>({node,rate,pattern:name?patterns.get(name.toUpperCase()):null})),sourceHash:await fingerprint(bytes),solverHash:await fingerprint(solverBytes)};
}
