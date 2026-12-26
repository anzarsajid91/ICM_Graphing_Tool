// SPDX-License-Identifier: AGPL-3.0-only
const suffix=new URL(import.meta.url).search;
let sequence=0;

function profileSvg(graph,lines,description,basis){
  const svg=document.createElementNS(graph.namespaceURI,'svg');
  // Reserve width for long source IDs and arbitrary named vertical datums.
  // Keep each endpoint and the complete datum together in the exported text.
  const measure=document.createElement('canvas').getContext('2d');
  const lengths=lines.map((line,i)=>{
    measure.font=(i?'14':'18')+'px sans-serif';
    return Math.ceil(measure.measureText(line).width);
  });
  const width=Math.max(1060,...lengths.map(length=>length+48));
  const top=24+lines.length*23;
  svg.setAttribute('viewBox','0 0 '+width+' '+(top+348));
  svg.setAttribute('font-family','sans-serif');
  function add(tag,attributes,text){
    const el=document.createElementNS(svg.namespaceURI,tag);
    for(const [key,value] of Object.entries(attributes))el.setAttribute(key,value);
    if(text)el.textContent=text;
    svg.append(el);
  }
  add('desc',{},description);
  add('metadata',{},JSON.stringify(basis));
  add('rect',{width:'100%',height:'100%',fill:'white'});
  lines.forEach((line,i)=>add('text',{x:20,y:28+i*23,'font-size':i?14:18,fill:'#173549',textLength:lengths[i],lengthAdjust:'spacingAndGlyphs'},line));
  const copy=graph.cloneNode(true);
  copy.setAttribute('width',1020);copy.setAttribute('height',330);
  copy.setAttribute('x',(width-1020)/2);copy.setAttribute('y',top);
  svg.append(copy);
  return new XMLSerializer().serializeToString(svg);
}
function download(svg,eps){
  const link=document.createElement('a');
  link.href=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'}));
  link.download=eps?'epanet-profile.svg':'swmm-profile.svg';link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),1000);
}

// Only explain an existing rejection. Never edit the INP, retry a subset or
// display parser errors, source records or file paths.
function rejectionHint(bytes,eps){
  const raw=new TextDecoder().decode(bytes).split(/\r?\n/);
  const icm=!eps&&raw.some(line=>/^\s*;;\s*Exported from InfoWorks ICM\b/i.test(line));
  const lines=raw.map(line=>line.split(';')[0].trim());
  const populated=new Set();
  let currentSection='',stage=false;
  for(const line of lines){
    if(/^\[[^\]]+\]$/.test(line))currentSection=line.toUpperCase();
    else if(line&&currentSection){
      populated.add(currentSection);
      if(currentSection==='[OUTFALLS]'&&/^\S+\s+\S+\s+TIMESERIES\s+/i.test(line))stage=true;
    }
  }
  const finish=hint=>(icm?'This file is marked as an InfoWorks ICM SWMM export. ':'')+hint;
  const headers=new Set(lines.filter(line=>line.startsWith('[')).map(line=>line.toUpperCase()));
  const rain=!eps&&['[RAINGAGES]','[SUBCATCHMENTS]','[SUBAREAS]','[INFILTRATION]'].some(key=>populated.has(key));
  const external=populated.has('[FILES]')||lines.some(line=>/^(?:\S+\s+FILE\s+|HYDRAULICS\s+(?:USE|SAVE)\s+|MAP\s+\S+|\S+\s+(?:INTENSITY|VOLUME|CUMULATIVE)\s+\S+\s+\S+\s+FILE\s+)/i.test(line));
  if(eps&&headers.has('[CONDUITS]'))return 'Check the hydraulic engine. Select SWMM for a drainage route with conduits.';
  if(!eps&&headers.has('[PIPES]'))return finish('Check the hydraulic engine. Select EPANET for a reservoir and pipes in series.');
  const hasAny=(...sections)=>sections.some(section=>populated.has('['+section+']'));
  const blockers=[];
  if(external)blockers.push('External files are unsupported.');
  if(!eps){
    let section='';
    for(const line of lines){
      if(line.startsWith('['))section=line.toUpperCase();
      if(section==='[OPTIONS]'&&/^FLOW_UNITS\s+(?:CFS|GPM|MGD|LPS|MLD)$/i.test(line)){
        blockers.push('Only CMS (m³/s) models are supported. Changing the unit label alone would misinterpret the input values.');
        break;
      }
    }
    if(icm&&!populated.has('[CONDUITS]'))blockers.push('No conduit records were found. This route requires conduits.');
    if([...headers].some(section=>section.startsWith('[INNOVYZE_')))
      blockers.push('ICM-specific INNOVYZE sections are unsupported, including empty sections.');
    if(hasAny('LID_CONTROLS','LID_USAGE'))
      blockers.push('Low-impact development (LID) controls and their runoff effects are unsupported.');
  }
  if(!eps&&hasAny('DWF'))blockers.push('Dry-weather flow requires one FLOW rate per loaded junction including the upstream end. Use constant rates or one named HOURLY pattern per load with 24 factors (0.01–10). Check matching IDs, base and scaled rates (0.000001–10 m³/s). No rainfall or inline series. For two free outfalls, load only the shared trunk up to the split. For a merge, supply both inlets.');
  if(!eps&&stage)
    blockers.push('Use a single inline outfall stage series with a distinct ID, direct FLOW loading and complete model-clock support. Enter elevations in metres in the model datum from invert to 50 m above it (maximum 2000 m). No flap gate.');
  if(!eps&&hasAny('RDII','HYDROGRAPHS'))blockers.push('RDII hydrographs are unsupported.');
  if(!eps&&hasAny('STORAGE','WEIRS','ORIFICES','OUTLETS'))
    blockers.push('Storage, weirs, orifices and outlet structures are unsupported.');
  if(hasAny('CONTROLS','RULES','PUMPS','TANKS','VALVES'))
    blockers.push('This route cannot model controls, pumps, tanks or valves.');
  if(blockers.length)return finish(blockers.join(' ')+' Use a solver that preserves the complete model. Do not remove required inputs to run here.');
  if(rain)return finish('Rainfall and catchments must match the supported one-hour surface and gauge settings. Check for missing five-minute samples and additional inflows.');
  const required=eps?['[JUNCTIONS]','[RESERVOIRS]','[PIPES]','[PATTERNS]','[OPTIONS]','[TIMES]','[END]']:
    ['[JUNCTIONS]','[OUTFALLS]','[CONDUITS]','[XSECTIONS]','[OPTIONS]','[REPORT]','[INFLOWS]','[TIMESERIES]'];
  const missing=required.filter(key=>!headers.has(key));
  if(missing.length)return finish('Check the INP format. Required sections missing or unrecognised: '+missing.join(', ')+'.');
  return finish(eps?'Check the INP format, uppercase sections, OPEN pipes, a terminal demand and one shared pattern for every positive demand. Include one pattern factor per hour from hour zero through the final hour.':
    'Check the INP format, OPTIONS and REPORT settings. Use distinct inline FLOW series, one per loaded junction including the upstream end. Each must span 00:00 to the exact end with increasing HH:MM samples.');
}

export function openSetup({drawProfile,longSection,settings}){
  const dialog=document.createElement('dialog');
  dialog.className='ns-simulation';
  dialog.setAttribute('aria-labelledby','sim-title');
  dialog.innerHTML=`<h2 id="sim-title">Simulation setup</h2>
    <p>Run a local route without changing the open network.</p>
    <label>Hydraulic engine<select><option value="swmm">SWMM 5.2.4 · Dynamic wave</option>
    <option value="epanet">EPANET 2.2 · Extended period</option></select></label>
    <details><summary>Supported INP inputs</summary>
      Use 1–12 circular conduits to a free outfall with an upstream inflow or the rainfall case below.
      Two free outfalls are supported for a split after a shared trunk with DWF only on the common path.
      Alternatively, two loaded DWF inlets may join before one free outfall.
      Both branches run together. Choose the inlet or destination in the long section.
      Additional inline FLOW series may enter other junctions. Use distinct names and one series per loaded junction,
      0–10 m³/s with unit factors and zero baseline. Each must span the same full period.
      With inline FLOW on one path, the outfall may use TIMESERIES instead of FREE.
      Supply a distinct full-period inline stage series in metres on the model datum, from invert
      to 50 m above it (maximum 2000 m), with no flap gate.
      Alternatively use dry-weather flow alone. In [DWF], supply a junction ID, FLOW and a rate
      of 0.000001–10 m³/s once per loaded junction including the upstream end. Optionally append one
      pattern ID to each rate. In [PATTERNS], give the same ID, HOURLY and 24 factors
      (0.01–10) from midnight. Repeat the ID on continuation lines. Scaled rates must stay in range.
      DYNWAVE, CMS, midnight start, up to six hours, routing step 1 or 5 s, wet and dry steps 5 s, report step at least 10 s.
      Maximum 64 KiB. No file references or controls.
      Rainfall case only: one hour, one 1 ha surface S draining to upstream J1,
      100% impervious or the supported 50% impervious Horton configuration.
      Gauge G uses inline RAIN intensities of 0–12 mm/h every 5 minutes including zeros
      through 01:00. No additional inflows. Absolute runoff continuity error must be below 0.5%. Only saved model times are shown.
      Results require no warnings, all steps converged and absolute routing continuity error below 1%
      (a conservative workbench screening limit).</details>
    <div class="sim-row"><label>Local model (.inp)<input type="file" accept=".inp"></label>
    <label>Vertical datum (m)<input type="text" maxlength="80" autocomplete="off" placeholder="Enter the model datum"></label></div>
    <p role="status">Choose a local model and enter its vertical datum.</p>
    <div class="sim-row"><button class="sim-run" disabled>Run simulation</button><button disabled>Cancel run</button>
    <button disabled>Open long section</button><button>Close</button></div>
    <section hidden><h3></h3><p></p><div class="sim-row"><label><span class="sim-times" aria-hidden="true"><span></span><strong></strong><span></span></span>
    <input aria-label="Saved frame" type="range"  min="0" step="1"></label>
    <button>Download SVG</button><button aria-describedby="sim-issue-status">Use in report</button><small id="sim-issue-status" aria-live="polite"></small></div>
    <div class="sim-scroll" tabindex="0" role="region" aria-label="Route profile"></div>
    <p>Solid invert · Dashed soffit · Squares show node heads only. Flow is signed from → to. No internal water surface inferred.</p>
    <div class="sim-scroll" tabindex="0" role="region" aria-label="Saved hydraulic results">
    <table><thead><tr><th>Conduit</th><th>From → to</th><th>From head (m)</th><th>To head (m)</th><th>Flow (m³/s)</th></tr></thead><tbody></tbody></table></div></section>`;
  const engine=dialog.querySelector('select');
  const help=dialog.querySelector('details');
  const swmmHelp=help.lastChild.textContent;
  const epsHelp='One reservoir and 1–12 open pipes in series. The last junction must have a demand. Intermediate withdrawals are optional. Use one shared pattern for all positive demands (each at least 0.1 L/s, total base up to 500 L/s), with a factor per saved hour including the final hour. LPS, Hazen–Williams, 1–6 hours, hourly pattern and hydraulic steps. Maximum 4 KiB. No external files, controls, local losses or tanks. Times are elapsed from hydraulic start. A valid input may still fail pressure, head-loss or demand checks.';
  const [file,datum,slider]=dialog.querySelectorAll('input');
  const [run,cancel,open,close,save,attach]=dialog.querySelectorAll('button');
  const status=dialog.querySelector('[role=status]'),panel=dialog.querySelector('section');
  const plot=panel.querySelector('.sim-scroll'),body=panel.querySelector('tbody');
  const destination=document.createElement('select');
  const pathControl=document.createElement('label');
  const pathLabel=document.createTextNode('');
  pathControl.append(pathLabel,destination);
  const session=window.HBWorkspaceSession;
  let revision=0,source,result,worker,timer,runScope,attachment,activeFrame,issuing=false;
  const receipt=panel.querySelector('small');
  function clearAttachment(){
    if(attachment)window.__ICM_WORKBENCH__.clearProfileSnapshot(attachment);
    attachment=null;
    receipt.textContent='';
  }
  function stop(){
    clearTimeout(timer);worker?.terminate();worker=null;
    cancel.disabled=true;run.disabled=!source;
  }
  function reset(){
    revision++;stop();result=null;open.disabled=true;panel.hidden=true;
    runScope=null;activeFrame=null;
    pathControl.remove();destination.replaceChildren();
    plot.replaceChildren();body.replaceChildren();save.onclick=attach.onclick=null;
  }
  close.onclick=()=>dialog.close();
  dialog.onclose=()=>{
    window.removeEventListener('icm:workspace-authority-changed',syncActions);
    source=null;reset();dialog.remove();
  };
  window.addEventListener('icm:workspace-authority-changed',syncActions);
  engine.onchange=()=>{
    help.lastChild.textContent=engine.value==='epanet'?epsHelp:swmmHelp;
    file.onchange();
  };
  file.onchange=datum.oninput=async()=>{
    clearAttachment();source=null;reset();
    const current=revision,input=file.files[0],name=datum.value.trim();
    if(!input||!name){status.textContent='Choose a local model and enter its vertical datum.';return;}
    status.textContent='Validating model…';
    const eps=engine.value==='epanet';
    const limit=eps?4:64;
    function reject(hint){
      if(current===revision)status.textContent='Unsupported input. '+hint;
    }
    if(!input.size)return reject('The file is empty. Choose a complete local INP.');
    if(input.size>limit*1024)return reject('This route accepts at most '+limit+' KiB. Choose a complete model within that limit.');
    if(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(name))return reject('Enter a vertical datum without control or direction characters.');
    let core,bytes,prepared;
    try{
      core=eps?await import('./epanet-core.js'+suffix):await import('./swmm-core.js'+suffix);
      bytes=new Uint8Array(await input.arrayBuffer());
    }catch{
      if(current===revision)status.textContent=core?'Could not read the local file. Select it again.':'Could not load the model validator. Reload the workbench and try again.';
      return;
    }
    try{
      prepared=await core.prepareRoute(bytes,name);
    }catch{
      if(current===revision)reject(rejectionHint(bytes,eps));
      return;
    }
    if(current!==revision)return;
    source={core,bytes,...prepared};
    const model=source.source;
    status.textContent=eps?'Validated · '+model.routes[0].pipes.length+' pipes · '+(model.count-1)+' h · hourly · L/s':
      'Validated · '+model.assets.filter(a=>a.kind==='link').length+' conduit(s) · '+(model.routes[0].merge?'2 inlets · ':model.routes.length>1?'2 free outfalls · ':'')+model.step/1000+' s reports · '+model.count*model.step/60000+' min · m³/s'+
        (model.rain?' · S → J1 · '+(model.mixed?'50% impervious · Horton':'100% impervious')+' · rainfall in mm/h':prepared.dryLoads.length?
          (prepared.dryLoads.some(item=>item.pattern)?' · Hourly DWF · ':' · Constant DWF · ')+prepared.dryLoads.length+' loaded junction(s)':' · '+prepared.inflows.length+' inline flow series'+(prepared.stage?' · Inline stage (m)':''));
    run.disabled=false;
  };
  cancel.onclick=()=>{reset();status.textContent='Run cancelled. Ready to run again.';run.focus();};
  run.onclick=()=>{
    if(!source||run.disabled)return;
    clearAttachment();reset();
    const current=revision,id=++sequence;
    const generation=session?.currentView()&&!session.locked()?session.generation():null;
    runScope=Object.freeze({generation,revision:current,source});
    const {core,bytes,source:model,sourceHash:hash,solverHash}=source;
    function fail(){
      if(current!==revision)return;
      reset();status.textContent='Run failed or timed out. No validated results available.';
    }
    try{
      worker=new Worker(new URL('./swmm-worker.js'+suffix,import.meta.url),{type:'module'});
      run.disabled=true;cancel.disabled=false;status.textContent=model.eps?'Running extended period locally…':'Running dynamic wave locally…';
      worker.onerror=worker.onmessageerror=fail;timer=setTimeout(fail,30000);
      worker.onmessage=({data})=>{
        if(current!==revision||!worker)return;
        try{
          if(data.solverHash!==solverHash||data.run!==id||data.hash!==hash)throw Error();
          if(model.eps&&data.error===true&&data.reason==='hydraulic-screen'){
            stop();
            status.textContent='Results withheld. Check pressure, falling head, demand balance (0.000001 L/s) and Hazen–Williams head difference (0.01 m). Very low flows may fail these limits.';
            return;
          }
          const checked=core.indexReply(data,id,{...model,hash});
          stop();
          if(model.eps){
            result=core.validateRoute(checked,model);
            open.disabled=false;
            status.textContent=checked.count+' saved frames · demand and head checks passed';
            return;
          }
          const diagnostics=checked.warnings+' warnings · '+checked.failedSteps+' unconverged steps · routing continuity error '+checked.continuity.toFixed(5)+'%'+
            (model.rain?' · runoff continuity error '+checked.runoffError.toFixed(5)+'%':'');
          if(!core.profileEligible(checked)){
            status.textContent='Results withheld · '+diagnostics;return;
          }
          result=checked;open.disabled=false;
          status.textContent=checked.count+' saved frames · '+diagnostics;
        }catch{fail();}
      };
      const copy=bytes.slice();
      worker.postMessage({engine:model.eps?'epanet':'swmm',bytes:copy,run:id,datum:model.datum,hash,solverHash},[copy.buffer]);
    }catch{fail();}
  };
  function workspaceMatches(scope){
    return scope.generation!==null&&session.currentView()&&!session.locked()&&scope.generation===session.generation();
  }
  function frameMatches(frame){
    return dialog.open&&activeFrame===frame&&runScope===frame.scope&&source===frame.scope.source&&result===frame.result&&
      revision===frame.scope.revision&&Number(slider.value)===frame.index&&destination.selectedIndex===frame.route;
  }
  function syncActions(){
    if(!activeFrame)return;
    const scope=activeFrame.scope;
    const attachable=workspaceMatches(scope);
    save.disabled=issuing;
    attach.disabled=issuing||!attachable;
    if(!attachable){
      if(attachment)clearAttachment();
      receipt.textContent=scope.generation===null?
        'Independent diagnostic. Restore workspace access and rerun to attach this profile.':
        'Workspace changed. Download the frozen independent SVG, or reload the workspace and rerun to attach.';
    }else if(!attachment){
      receipt.textContent='Independent diagnostic. The selected frame can be attached as supporting material.';
    }
  }
  function draw(){
    if(!result||panel.hidden)return;
    clearAttachment();save.onclick=attach.onclick=null;
    const model=source.source,multiple=model.routes.length>1;
    const path=model.routes[multiple?destination.selectedIndex:0],pipes=path.pipes;
    const stamp=model.first+Number(slider.value)*model.step;
    const eps=model.eps,unit=eps?'L/s':'m³/s';
    const clock=new Date(stamp).toISOString().slice(eps?11:0,19).replace('T',' ');
    const timeBasis=eps?' elapsed':' model clock';
    const title=(eps?'EPANET 2.2':'SWMM 5.2.4')+' · Run '+result.run+' · '+clock+timeBasis+' · '+result.hash.slice(0,12);
    const basis='Head datum (m) · '+model.datum+(path.merge?
      ' · Route from '+pipes[0].from+' · Both inlets simulated · Join at '+path.merge:multiple?
      ' · Route to '+path.destination+' · Both outfalls simulated · Loads shared before split':'');
    slider.setAttribute('aria-valuetext',clock+timeBasis+', frame '+(+slider.value+1)+' of '+result.count);
    const [start,selected,end]=panel.querySelector('.sim-times').children;
    const hhmmss=ms=>new Date(ms).toISOString().slice(11,19);
    start.textContent=hhmmss(model.first);
    selected.textContent=hhmmss(stamp)+' · Frame '+(+slider.value+1)+' of '+result.count;
    end.textContent=hhmmss(model.first+(result.count-1)*model.step);
    panel.querySelector('h3').textContent=title;panel.querySelector('p').textContent=basis;
    const values=[pipes[0].from,...pipes.map(p=>p.to)].map(node=>({node,level:result.sample('node',node,stamp)}));
    panel.querySelector('th:last-child').textContent='Flow ('+unit+')';
    const legend=panel.querySelectorAll('p')[1];
    legend.textContent=eps?'Squares show node heads only. No pipe elevations supplied. Flows signed against source endpoints.':
      'Solid invert · Dashed soffit · Squares show node heads only. Flow is signed from → to. No internal water surface inferred.';
    // The last requested SWMM report can fall outside the saved frames.
    // Use the validated result index for coverage, never extend the hydrograph.
    const coverage='Saved '+start.textContent+' to '+end.textContent+timeBasis+' · every '+model.step/1000+' s';
    const requestedEnd=hhmmss(model.first+(model.count-1)*model.step);
    const support=coverage+(result.count<model.count?' · No saved frame at model end '+requestedEnd:'');
    const lines=[title,'Standalone diagnostic · independent of workspace scenarios',basis,
      'Saved frame '+(+slider.value+1)+' of '+result.count,status.textContent,support,legend.textContent];
    legend.textContent+=' '+support;
    if(source.dryLoads?.length){
      const inputs=[],patterns=new Set();
      const onPath=new Set(pipes.map(pipe=>pipe.from));
      if(path.merge){
        const sibling=model.routes.find(route=>route!==path);
        const inlet=sibling.pipes.find(pipe=>pipe.to===path.merge);
        const discharge=result.sample('link',inlet.id,stamp);
        const label='Other branch · '+inlet.id+' · '+inlet.from+' → '+inlet.to+
          ' · Signed model flow '+discharge.toFixed(8)+' m³/s';
        inputs.push(label);lines.push(label);
      }
      for(const {rate,node,pattern} of source.dryLoads){
        const input=(onPath.has(node)?'':'Off profile · ')+(pattern?
          'Hourly DWF base (m³/s) · '+rate+' → '+node+' × '+pattern.name:
          'Constant DWF (m³/s) · '+rate+' → '+node);
        inputs.push(input);lines.push(input);
        if(pattern)patterns.add(pattern);
      }
      const hours=Math.ceil(model.count*model.step/3600000);
      for(const {name,factors} of patterns){
        const label=name+' · hourly factors from 00:00';
        const schedule=label+' · '+factors.slice(0,hours).join(', ');
        inputs.push(schedule);lines.push(schedule);
      }
      panel.querySelector('p').textContent=basis+' · '+inputs.join(' · ');
    }
    if(source.inflows?.length){
      const byNode=new Map(source.inflows.map(item=>[item.node,item.series]));
      const inputs=pipes.filter(pipe=>byNode.has(pipe.from)).map(pipe=>byNode.get(pipe.from)+' → '+pipe.from);
      panel.querySelector('p').textContent=basis+' · Inflows (m³/s) · '+inputs.join(' · ');
      for(const input of inputs)lines.push('Inflow (m³/s) · '+input);
    }
    if(source.stage){
      const {series,node,samples}=source.stage;
      // The input covers every saved frame. Show only actual input records,
      // independently of the hydraulic solution at the outlet.
      const right=samples.findIndex(sample=>sample.stamp>=stamp);
      const exact=samples[right].stamp===stamp;
      const records=exact?[samples[right]]:[samples[right-1],samples[right]];
      const declared=records.map(sample=>hhmmss(sample.stamp)+' · '+sample.value+' m');
      const boundary='Stage boundary (m, model datum) · '+series+' → '+node;
      const input=(exact?'Declared stage · ':'Bracketing stage inputs · ')+declared.join(' / ');
      const saved='Saved outlet head '+result.sample('node',node,stamp).toFixed(6)+' m at '+hhmmss(stamp);
      panel.querySelector('p').textContent+=' · '+[boundary,input,saved].join(' · ');
      lines.push(boundary,input,saved);
    }
    if(model.rain){
      const surface='S → J1 · '+(model.mixed?'50% impervious · Horton':'100% impervious')+
        ' · Rain '+result.sample('rainfall','S',stamp).toFixed(3)+' mm/h'+
        ' · Runoff '+result.sample('runoff','S',stamp).toFixed(8)+' m³/s'+
        (model.mixed?' · Area-average infiltration '+result.sample('infiltration','S',stamp).toFixed(3)+' mm/h':'');
      panel.querySelector('p').textContent=basis+' · '+surface;
      lines.push(surface);
    }
    if(eps){
      lines.push('Station order from reservoir · '+pipes[0].from+' to '+pipes.at(-1).to+' · Hazen–Williams');
      const factor=model.multipliers[Number(slider.value)];
      const schedule='Demand pattern '+model.pattern+' · Factor '+factor;
      const inputs=pipes.filter(p=>model.demands.has(p.to)).map(p=>
        p.to+' · Base '+model.demands.get(p.to)+' L/s · Requested '+(model.demands.get(p.to)*factor).toFixed(6)+' L/s');
      panel.querySelector('p').textContent=[basis,schedule,...inputs].join(' · ');
      lines.push(schedule,...inputs);
    }
    body.replaceChildren();
    pipes.forEach((pipe,i)=>{
      const flow=result.sample('link',pipe.id,stamp);
      const reversed=eps&&pipe.sourceFrom!==pipe.from;
      const from=eps?pipe.sourceFrom:pipe.from,to=eps?pipe.sourceTo:pipe.to;
      const cells=[pipe.id,from+' → '+to,values[reversed?i+1:i].level.toFixed(6),values[reversed?i:i+1].level.toFixed(6),
        (flow>0?'+':'')+flow.toFixed(8)+(flow<0?' reverse':'')];
      const row=body.insertRow();
      for(const text of cells)row.insertCell().textContent=text;
      lines.push(cells[0]+' · '+cells[1], 'Heads '+cells[2]+' → '+cells[3]+' m     Flow '+cells[4]+' '+unit);
    });
    plot.replaceChildren();
    drawProfile(plot,longSection({nodes:[]},pipes),settings,{values},'swmm-route');
    const graph=plot.querySelector('svg').cloneNode(true);
    for(const el of graph.querySelectorAll('[role=button]')){
      el.removeAttribute('role');el.removeAttribute('tabindex');
    }
    graph.querySelector('[clip-path]')?.removeAttribute('clip-path');
    // Hide an inline ID only when its segment is too short. The complete
    // ordered IDs and values remain in both the table and the download.
    for(const link of graph.querySelectorAll('[data-ns-profile-link]')){
      const label=link.querySelector('text'),path=link.querySelector('path');
      if(!label||!path)continue;
      label.setAttribute('font-size','13');
      const endpoints=[path.getPointAtLength(0),path.getPointAtLength(path.getTotalLength())];
      if(Math.abs(endpoints[1].x-endpoints[0].x)<label.textContent.length*12+10)label.remove();
      const paths=link.querySelectorAll('path');
      if(paths.length===2){
        const mid=Array.from(paths,p=>p.getPointAtLength(p.getTotalLength()/2).y);
        if(Math.abs(mid[0]-mid[1])>28)label.setAttribute('y',(mid[0]+mid[1])/2+4);
      }
    }
    if(eps){
      // Keep labels within the space halfway to neighbouring stations.
      const markers=Array.from(graph.querySelectorAll('rect > title'),el=>el.parentElement);
      const x=el=>Number(el.getAttribute('x'))+Number(el.getAttribute('width'))/2;
      markers.forEach((marker,i)=>{
        const name=marker.textContent.split(' · ')[0];
        const left=i?(x(markers[i-1])+x(marker))/2:76;
        const right=i+1<markers.length?(x(marker)+x(markers[i+1]))/2:850;
        const size=name.length*12+4;
        if(size>right-left)return;
        const label=document.createElementNS(graph.namespaceURI,'text');
        label.setAttribute('x',Math.min(right-size,Math.max(left,x(marker)-size/2)));
        const y=Number(marker.getAttribute('y'));
        label.setAttribute('y',y>60?y-6:y+25);
        label.setAttribute('font-size',13);label.setAttribute('fill','#075d71');
        label.setAttribute('stroke','white');label.setAttribute('stroke-width',3);
        label.setAttribute('paint-order','stroke');label.textContent=name;
        graph.append(label);
      });
    }
    plot.replaceChildren(graph);
    const provenance='Source SHA-256 '+result.hash+(eps?'':' · Normalized SHA-256 '+source.solverHash);
    const issueBasis=Object.freeze({qualification:'INDEPENDENT DIAGNOSTIC',engine:eps?'EPANET 2.2':'SWMM 5.2.4',run:result.run,
      frame:Number(slider.value)+1,frame_count:result.count,clock,basis:timeBasis.trim(),datum:model.datum,
      route_from:pipes[0].from,route_to:pipes.at(-1).to,source_sha256:result.hash,normalized_sha256:source.solverHash??null,
      run_workspace_generation:runScope.generation,scenario:null,role:null});
    const serialize=()=>profileSvg(graph,lines,provenance,issueBasis);
    const frame=activeFrame=Object.freeze({scope:runScope,result,index:Number(slider.value),route:destination.selectedIndex});
    const issue=async forReport=>{
      if(issuing||!frameMatches(frame))return;
      const {scope}=frame;
      const bound=workspaceMatches(scope);
      if(forReport&&!bound)return;
      issuing=true;syncActions();
      try{
        const svg=serialize();
        const publish=()=>{
          if(!frameMatches(frame)||(bound&&!workspaceMatches(scope)))throw Error();
          if(!forReport){download(svg,eps);return;}
          const attachedAt=new Date().toISOString();
          attachment=Object.freeze({title,provenance,description:lines.join(' · '),svg,basis:issueBasis,standaloneDiagnostic:true,
            attachmentGeneration:scope.generation,attachedAt,current:()=>workspaceMatches(scope)});
          window.__ICM_WORKBENCH__.setProfileSnapshot(attachment);
          receipt.textContent='Attached in Reports as an independent diagnostic. Changing the frame or inputs clears it.';
        };
        if(bound)await session.publish(scope.generation,publish);
        else if(!forReport)publish();
      }catch{
        if(frameMatches(frame)){
          syncActions();
          if(workspaceMatches(scope))receipt.textContent='Profile issue could not be verified. Refresh the workspace and try again.';
        }
      }finally{issuing=false;syncActions();}
    };
    save.onclick=()=>void issue(false);
    attach.onclick=()=>void issue(true);
    syncActions();
  }
  open.onclick=()=>{
    const paths=source.source.routes;
    if(paths.length>1){
      pathLabel.data=paths[0].merge?'Profile inlet':'Profile destination';
      destination.replaceChildren(...paths.map(({destination:id,pipes,merge},i)=>
        new Option((merge?pipes[0].from:id)+' · '+pipes.length+' conduits',String(i))));
      panel.querySelector('.sim-row').prepend(pathControl);
    }
    panel.hidden=false;slider.max=result.count-1;slider.value=0;draw();slider.focus();
    // Reveal the chart without scrolling the focused controls out of short displays.
    const bottom=plot.getBoundingClientRect().bottom;
    const tools=panel.querySelector('.sim-row').getBoundingClientRect().top;
    if(bottom-tools<dialog.clientHeight-32)plot.scrollIntoView({block:'nearest'});
  };
  destination.onchange=draw;
  slider.oninput=draw;
  document.body.append(dialog);dialog.showModal();
}
