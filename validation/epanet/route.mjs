// SPDX-License-Identifier: AGPL-3.0-only
// EPS has no calendar origin. Use elapsed milliseconds from hydraulic start.
const origin=0;
// EPANET 2.2 src/hydcoeffs.c resistance and src/types.h conversion constants.
// Use the same unit basis for the residual test. Rounding this to 10.67
// introduces a cumulative bias in long series pipes.
const hwSI=4.727*0.3048**4.871*(1000/28.317)**1.852;
export async function fingerprint(bytes){
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),
    b=>b.toString(16).padStart(2,'0')).join('');
}

function requireInput(ok){
  if(!ok)throw Error('Unsupported EPANET series route');
}
function number(text,min,max){
  requireInput(/^-?\d{1,6}(?:\.\d{1,6})?$/.test(text));
  const value=Number(text);
  requireInput(value>=min&&value<=max);
  return value;
}
function readSections(bytes){
  requireInput(bytes.every(b=>b===9||b===10||b===13||(b>=32&&b<=126)));
  const sections=new Map();
  let section;
  for(const line of new TextDecoder().decode(bytes).split(/\r?\n/)){
    requireInput(line.length<=240&&!line.includes('\r'));
    const text=line.split(';')[0].trim();
    if(!text)continue;
    requireInput(section!=='END');
    if(text.startsWith('[')){
      requireInput(/^\[(TITLE|JUNCTIONS|RESERVOIRS|PIPES|PATTERNS|OPTIONS|TIMES|END)\]$/.test(text));
      section=text.slice(1,-1);
      requireInput(!sections.has(section));
      sections.set(section,[]);
    }else{
      requireInput(section);
      sections.get(section).push(text.split(/\s+/));
    }
  }
  requireInput(section==='END'&&(sections.get('TITLE')?.length||0)<=3);
  return sections;
}
function id(text){
  requireInput(typeof text==='string'&&/^[-A-Za-z0-9_.]{1,31}$/.test(text));
  return text;
}
export async function prepareRoute(input,datum){
  requireInput(input instanceof Uint8Array&&input.length<=4096&&typeof datum==='string'&&datum.trim()&&datum.length<=80);
  const bytes=new Uint8Array(input);
  const rows=readSections(bytes);
  const options=rows.get('OPTIONS')||[],times=rows.get('TIMES')||[];
  requireInput(options.length===2&&options.some(r=>r.join(' ')==='UNITS LPS')&&options.some(r=>r.join(' ')==='HEADLOSS H-W'));
  requireInput(times.length===3&&['HYDRAULIC','PATTERN'].every(k=>times.some(r=>r.join(' ')===k+' TIMESTEP 1:00')));
  const duration=times.find(r=>r[0]==='DURATION');
  requireInput(duration?.length===2&&/^[1-6]:00$/.test(duration[1]));
  const hours=Number(duration[1][0]);
  const junctions=rows.get('JUNCTIONS')||[],links=rows.get('PIPES')||[];
  requireInput(links.length>=1&&links.length<=12&&junctions.length===links.length);
  requireInput(rows.get('RESERVOIRS')?.length===1&&rows.get('PATTERNS')?.length===1);
  const reservoir=rows.get('RESERVOIRS')[0];
  requireInput(reservoir.length===2);
  const boundary=number(reservoir[1],-500,5000);
  const [pattern,...factors]=rows.get('PATTERNS')[0];
  requireInput(id(pattern)&&factors.length===hours+1);
  const multipliers=factors.map(value=>number(value,0.01,10));
  const nodes=new Map([[id(reservoir[0]),null]]);
  const demands=new Map();
  for(const row of junctions){
    const [name,elevation,base,key]=row;
    const rate=number(base,0,500);
    if(rate>0){
      requireInput(row.length===4&&key===pattern&&rate>=0.1);
      demands.set(name,rate);
    }else requireInput(row.length===3);
    nodes.set(id(name),number(elevation,-500,5000));
  }
  requireInput(demands.size&&new Set([...nodes.keys()].map(n=>n.toUpperCase())).size===links.length+1);
  const remaining=links.map(row=>{
    const [name,from,to,length,diameter,roughness,loss,status]=row;
    requireInput(row.length===8&&nodes.has(from)&&nodes.has(to)&&from!==to&&
      number(loss,0,0)===0&&status==='OPEN');
    const coefficient=number(roughness,50,160);
    const width=number(diameter,25,2500);
    return {id:id(name),sourceFrom:from,sourceTo:to,coefficient,
      icm:{shape:'CIRC',conduit_length:number(length,1,50000),conduit_width:width,conduit_height:width}};
  });
  requireInput(new Set(remaining.map(p=>p.id.toUpperCase())).size===links.length);
  const pipes=[],visited=new Set([reservoir[0]]);
  let from=reservoir[0];
  while(remaining.length){
    const candidates=remaining.filter(p=>p.sourceFrom===from||p.sourceTo===from);
    requireInput(candidates.length===1);
    const pipe=candidates[0],to=pipe.sourceFrom===from?pipe.sourceTo:pipe.sourceFrom;
    requireInput(!visited.has(to));
    visited.add(to);remaining.splice(remaining.indexOf(pipe),1);
    pipes.push({...pipe,from,to});from=to;
  }
  const terminal=from;
  requireInput(demands.has(terminal));
  // Only a single path has been admitted. Each pipe feeds its downstream
  // withdrawals regardless of the direction used in the source PIPES row.
  let downstream=0;
  for(let i=pipes.length-1;i>=0;i--){
    downstream+=demands.get(pipes[i].to)||0;
    pipes[i].downstreamBase=downstream;
  }
  requireInput(downstream<=500);
  const assets=[...Array.from(visited,name=>({id:name,kind:'node',quantity:'head',unit:'m'})),
    ...pipes.map(p=>({kind:'link',id:p.id,from:p.sourceFrom,to:p.sourceTo,quantity:'flow',unit:'L/s'}))];
  const hash=await fingerprint(bytes);
  return {sourceHash:hash,solverHash:hash,source:{eps:true,hash,datum,assets,series:assets,
    seconds:multipliers.map((_,i)=>i*3600),step:3600000,first:0,count:hours+1,
    demands,pattern,multipliers,boundary,nodes,routes:[{destination:terminal,pipes}]}};
}

// Independent contract for a series line with shared-pattern demands. Reject delivery shortfalls,
// low-head solutions and reversed source conventions rather than reporting them.
export function validateRoute(result,model){
  const pipes=model.routes[0].pipes;
  model.seconds.forEach((seconds,i)=>{
    const stamp=seconds*1000;
    const supply=result.sample('node',pipes[0].from,stamp);
    requireInput(Number.isFinite(supply)&&Math.abs(supply-model.boundary)<1e-5);
    let expectedHead=model.boundary,previousHead=supply;
    for(const pipe of pipes){
      const head=result.sample('node',pipe.to,stamp);
      const flow=result.sample('link',pipe.id,stamp);
      const sign=pipe.sourceFrom===pipe.from?1:-1;
      // SI Hazen–Williams screen for positive series demand, no local losses.
      // Compare independently accumulated heads, never replace solver samples.
      const expectedFlow=pipe.downstreamBase*model.multipliers[i];
      const loss=hwSI*pipe.icm.conduit_length*(expectedFlow/1000/pipe.coefficient)**1.852/
        (pipe.icm.conduit_width/1000)**4.871;
      expectedHead-=loss;
      requireInput(Number.isFinite(head)&&head>=model.nodes.get(pipe.to)&&head<previousHead&&
        Math.abs(head-expectedHead)<=0.01&&Number.isFinite(flow)&&
        Math.abs(flow-sign*expectedFlow)<=1e-6);
      previousHead=head;
    }
  });
  return result;
}
