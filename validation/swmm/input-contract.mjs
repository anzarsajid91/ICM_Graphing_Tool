// SPDX-License-Identifier: AGPL-3.0-only
// Narrow DYNWAVE qualification contract. Never use SWMM defaults to fill omitted fields.
const options={
  FLOW_UNITS:'CMS',FLOW_ROUTING:'DYNWAVE',LINK_OFFSETS:'DEPTH',ALLOW_PONDING:'YES',THREADS:'1',
  START_DATE:null,START_TIME:null,REPORT_START_DATE:null,REPORT_START_TIME:null,
  END_DATE:null,END_TIME:null,REPORT_STEP:null,WET_STEP:null,DRY_STEP:null,ROUTING_STEP:null
};
const reporting={INPUT:'YES',CONTROLS:'YES',SUBCATCHMENTS:'NONE',NODES:'ALL',LINKS:'ALL'};
function directives(rows,allowed){
  const found=new Map();
  for(const [key,value,...extra] of rows||[]){
    if(!Object.hasOwn(allowed,key)||found.has(key)||!value||extra.length||
       (allowed[key]!==null&&allowed[key]!==value))throw Error('Unsupported or repeated solver directive');
    found.set(key,value);
  }
  if(found.size!==Object.keys(allowed).length)throw Error('Missing required solver directive');
  return found;
}
function scalar(value){
  if(typeof value!=='string'||!/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value)||
     value.length>24||!Number.isFinite(Number(value)))throw Error('Expected a finite decimal input');
  return Number(value);
}
function empty(value){return scalar(value)===0;}
function unique(rows){
  const seen=new Set();
  for(const [key] of rows){
    if(seen.has(key.toUpperCase()))throw Error('Duplicate record');
    seen.add(key.toUpperCase());
  }
}
export function settings(sections){
  directives(sections.get('REPORT'),sections.has('RAINGAGES')?{...reporting,SUBCATCHMENTS:'ALL'}:reporting);
  const mixed=sections.has('EVAPORATION');
  if(mixed){
    if(!sections.has('RAINGAGES'))throw Error('Missing gauge');
    directives(sections.get('EVAPORATION'),{CONSTANT:'0'});
  }
  return directives(sections.get('OPTIONS'),mixed?{...options,INFILTRATION:'HORTON'}:options);
}
// A DWF pattern is a model-clock multiplier, never an interpolated series.
// SWMM accepts short patterns and ignores surplus factors. Require explicit support.
export function hourlyPatterns(sections){
  const patterns=new Map();
  if(!sections.has('PATTERNS'))return patterns;
  const loads=sections.get('DWF');
  if(!loads?.length)throw Error('Patterns require DWF');
  for(const [name,...fields] of sections.get('PATTERNS')){
    if(!/^[A-Za-z0-9_.-]{1,31}$/.test(name))throw Error('Invalid pattern ID');
    const key=name.toUpperCase();
    if(!patterns.has(key)){
      if(fields.shift()!=='HOURLY')throw Error('Require an hourly pattern');
      patterns.set(key,{name,solverId:'H'+(patterns.size+1),factors:[]});
    }
    const pattern=patterns.get(key);
    if(name!==pattern.name||!fields.length||fields.length+pattern.factors.length>24)
      throw Error('Invalid hourly continuation');
    for(const token of fields){
      if(!/^[+]?\d{1,6}(?:\.\d{1,8})?$/.test(token)||scalar(token)<0.01||scalar(token)>10)
        throw Error('Hourly multiplier outside supported range');
      pattern.factors.push(token);
    }
  }
  if(!patterns.size)throw Error('Empty hourly pattern section');
  const used=new Set(loads.map(row=>row[3]));
  for(const {name,factors} of patterns.values())
    if(factors.length!==24||!used.has(name))throw Error('Incomplete or unused hourly pattern');
  return patterns;
}

export function validateInputs(sections,get,start,span,duration){
  const routing=duration(get('ROUTING_STEP')),wet=duration(get('WET_STEP')),dry=duration(get('DRY_STEP'));
  const report=duration(get('REPORT_STEP'));
  const links=sections.get('CONDUITS')||[];
  // The pinned engine's default adaptive floor is 0.5 s. Include a final partial step.
  const maxSteps=Math.ceil(span/500)+1;
  if(!routing||!wet||!dry||!report||routing>wet||wet>dry||routing>report||
     span<=0||maxSteps*links.length>1000000||span/wet>1000000)
    throw Error('Unsupported timing or routing work limit');
  const junctions=sections.get('JUNCTIONS')||[],outfalls=sections.get('OUTFALLS')||[];
  if(!junctions.length||!outfalls.length||outfalls.length>2||!links.length)throw Error('Incomplete drainage route');
  const ids=new Set(junctions.map(row=>row[0]));
  for(const [,z,depth,initial,surcharge,ponding,...extra] of junctions){
    scalar(z);
    if(extra.length||scalar(depth)<=0||![initial,surcharge,ponding].every(empty))
      throw Error('Expected a positive junction depth and zero initial, surcharge and ponding inputs');
  }
  const outlets=new Set(outfalls.map(row=>row[0]));
  const series=new Map();
  function requireSeries(id){
    if(!/^[-A-Za-z0-9_.]{1,31}$/.test(id)||series.has(id.toUpperCase()))
      throw Error('Expected distinct inline series IDs');
    series.set(id.toUpperCase(),{id,last:null});
  }
  for(const [,z,type,...args] of outfalls){
    scalar(z);
    if(type==='TIMESERIES'&&args.length===2&&args[1]==='NO')requireSeries(args[0]);
    else if(type!=='FREE'||args.length!==1||args[0]!=='NO')throw Error('Unsupported outfall boundary');
  }
  for(const [,from,to,length,n,us,ds,initial,limit,...extra] of links){
    if(extra.length||!ids.has(from)||(!ids.has(to)&&!outlets.has(to))||from===to||
       scalar(length)<=0||scalar(n)<=0||scalar(us)<0||scalar(ds)<0||!empty(initial)||!empty(limit))
      throw Error('Incomplete or unsupported conduit');
  }
  for(const [,shape,diameter,b,c,d,barrels,...extra] of sections.get('XSECTIONS')||[]){
    if(extra.length||shape!=='CIRCULAR'||scalar(diameter)<=0||![b,c,d].every(empty)||barrels!=='1')
      throw Error('Expected a single circular barrel');
  }
  const points=sections.get('COORDINATES')||[];
  unique(points);
  for(const [id,x,y,...extra] of points){
    if(extra.length||(!ids.has(id)&&!outlets.has(id)))throw Error('Unknown coordinate owner');
    scalar(x);scalar(y);
  }
  const inflows=sections.get('INFLOWS')||[];
  const rain=sections.has('RAINGAGES');
  const mixed=sections.has('EVAPORATION');
  // Two reviewed synthetic surfaces only. No distributed or external sources.
  const surface={
    RAINGAGES:'G INTENSITY 0:05 1.0 TIMESERIES RAIN',
    SUBCATCHMENTS:mixed?'S G J1 1 50 100 1 0':'S G J1 1 100 100 1 0',
    SUBAREAS:'S 0.012 0.10 0 0 100 OUTLET',
    INFILTRATION:mixed?'S 15 15 4 7 0':'S 75 5 4 7 0'
  };
  for(const [section,expected] of Object.entries(surface)){
    const rows=sections.get(section);
    if(rain?(rows?.length!==1||rows[0].join(' ')!==expected):rows!==undefined)
      throw Error('Unsupported rainfall or surface configuration');
  }
  if(rain){
    if(!ids.has('J1')||span!==3600000||wet!==5000||dry!==5000||sections.has('INFLOWS'))
      throw Error('Unsupported rainfall timing or outlet');
    requireSeries('RAIN');
  }else if(!inflows.length&&!sections.has('DWF'))throw Error('Missing inflow');
  const patterns=hourlyPatterns(sections);
  if(sections.has('DWF')){
    const loads=sections.get('DWF');
    if(!loads.length||rain||sections.has('INFLOWS')||sections.has('TIMESERIES'))
      throw Error('Use DWF alone');
    unique(loads);
    for(const [node,quantity,rate,name,...other] of loads){
      // Stay above the engine's negligible-flow cutoff. Never drop a pattern.
      if(!ids.has(node)||quantity!=='FLOW'||other.length||scalar(rate)<0.000001||scalar(rate)>10)
        throw Error('Require a positive DWF at each loaded junction');
      if(name){
        const pattern=patterns.get(name.toUpperCase());
        if(pattern?.name!==name||pattern.factors.some(f=>rate*f<0.000001||rate*f>10))
          throw Error('Unknown pattern or unsupported scaled load');
      }
    }
  }
  unique(inflows);
  for(const [id,quantity,name,kind,conversion,factor,base,...extra] of inflows){
    if(extra.length||!ids.has(id)||quantity!=='FLOW'||kind!=='FLOW'||
       scalar(conversion)!==1||scalar(factor)!==1||!empty(base))throw Error('Unsupported inflow');
    requireSeries(name);
  }
  // The pilot supports undated inline series on a midnight model clock only.
  if(start%86400000!==0)throw Error('Undated series require midnight start');
  for(const [name,clock,value,...extra] of sections.get('TIMESERIES')||[]){
    const entry=series.get(name.toUpperCase());
    if(extra.length||entry?.id!==name||!/^\d\d:[0-5]\d$/.test(clock))
      throw Error('Expected inline model-clock samples');
    const time=duration(clock+':00');
    if(entry.last===null?time!==0:time<=entry.last)throw Error('Missing start or unordered sample');
    const amount=scalar(value);
    if(rain&&(amount<0||amount>12||time>span||(entry.last!==null&&time-entry.last!==300000)))
      throw Error('Require explicit five-minute rainfall including dry intervals');
    entry.last=time;
  }
  for(const entry of series.values())if(entry.last===null||entry.last<span)
    throw Error('Incomplete time-series support');
  return maxSteps;
}
