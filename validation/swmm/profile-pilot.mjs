// SPDX-License-Identifier: AGPL-3.0-only
// Fixture-only qualification view. Never installed by the Pages build.
import {session,inspect} from './session.mjs';
import {session as epsSession} from '../epanet/contract.mjs';
import {inspectEps} from '../epanet/profile.mjs';
export function install({drawProfile,longSection,settings}){
  const swmm=session(()=>new Worker(new URL('./worker.mjs',import.meta.url),{type:'module'}));
  const eps=epsSession();
  let runner=swmm;
  const entry=document.createElement('button');
  entry.textContent='Simulation setup';
  document.querySelector('#nsStartImport').after(entry);
  const dialog=document.createElement('dialog');
  dialog.setAttribute('aria-label','Simulation setup');
  Object.assign(dialog.style,{border:'1px solid #8b9aa8',borderRadius:'8px',padding:'20px',width:'min(934px,94vw)',maxHeight:'94vh',overflow:'auto'});
  dialog.innerHTML=`<h2>Simulation setup</h2>
    <p>Validation only · The current network stays unchanged.</p>
    <p id="pilotFixtureHelp">SWMM 5.2.4 · <strong>dynamic-control.inp</strong>, <strong>reversal.inp</strong>, <strong>branched.inp</strong>, <strong>rain.inp</strong> or <strong>pervious.inp</strong> from
    <code style="overflow-wrap:anywhere">docs/reviews/consolidated-enhancement/evidence/swmm-dynamic-control/</code>.<br>EPANET 2.2 · <strong>control.inp</strong>, <strong>reverse.inp</strong> or <strong>tank.inp</strong> in the adjacent epanet-eps folder.</p>
    <label>Local model <input type="file" accept=".inp" aria-describedby="pilotFixtureHelp"></label>
    <p role="status">Select an unchanged reference file to validate it.</p>
    <label hidden>Profile destination <select></select></label>
    <div class="actions"><button class="primary" disabled>Run simulation</button><button disabled>Cancel run</button>
    <button disabled>Open long section</button><button>Close</button></div>
    <section hidden><h3></h3><label>Saved frame <input type="range" min="0" step="1"></label>
    <p></p><div></div><button>Download SVG</button></section>`;
  document.body.append(dialog);
  const [run,cancel,open,close,save]=dialog.querySelectorAll('button');
  const [file,time]=dialog.querySelectorAll('input');
  const note=dialog.querySelector('[role=status]'),panel=dialog.querySelector('section'),plot=panel.querySelector('div');
  Object.assign(plot.style,{overflowX:'auto',maxWidth:'100%'});
  const hint=document.createElement('small');
  hint.textContent='Scroll the profile horizontally or focus it and use the left and right arrow keys.';
  hint.id='pilotPanHelp';hint.hidden=true;plot.before(hint);
  plot.setAttribute('role','region');plot.setAttribute('aria-label','Long section profile');
  function updatePanHelp(){
    const overflow=plot.scrollWidth>plot.clientWidth;
    hint.hidden=!overflow;plot.tabIndex=overflow?0:-1;
    if(overflow)plot.setAttribute('aria-describedby',hint.id);
    else plot.removeAttribute('aria-describedby');
  }
  new ResizeObserver(updatePanHelp).observe(plot);
  const destination=dialog.querySelector('select');
  function selectedRoute(){
    return model?.routes.find(route=>route.destination===destination.value);
  }
  destination.onchange=()=>{
    open.disabled=!result||!selectedRoute();
    if(!panel.hidden&&!open.disabled)draw();
    else clearProfile();
  };
  function clearProfile(){
    plot.replaceChildren();panel.hidden=true;save.onclick=null;
  }
  let revision=0,source,result,model;
  const swmmDatum='Synthetic local datum';
  entry.onclick=()=>dialog.showModal();
  close.onclick=()=>dialog.close();
  function invalidate(){
    revision++;runner.cancel();result=null;clearProfile();
    cancel.disabled=open.disabled=true;run.disabled=!source;
  }
  dialog.onclose=()=>{if(!cancel.disabled)cancel.click();};
  file.onchange=async()=>{
    source=null;model=null;invalidate();
    destination.replaceChildren();destination.parentElement.hidden=true;
    const token=revision,input=file.files[0];
    note.textContent='Validating local model…';
    try{
      if(!input||input.size>1048576)throw Error();
      const bytes=new Uint8Array(await input.arrayBuffer());
      const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
      if(token!==revision)return;
      const isSwmm=(digest==="26de0e6a77e4a8b03bd6ce3c32e407260bd604f8e299b61165403e4ced9495a2"||digest==='a8bffe38ac15f83201b24d60740be38c9481f95da5d28682823292ee25a4fac3'||
          digest==='ce91329282431f0469a666c1ae0951029799348f213d084728a780f4ab8dd02a'||
          digest==='239096bf2b099c14b7dbc6e495f86e8ad9cdc207919b1d9a97c0fb8908fa23ec'||
          digest==='8ed4bec6853558c5c23fc57d409178cf390a7d728bfeee89e29597b5f3276dee');
      const candidate=isSwmm?inspect(bytes,swmmDatum):await inspectEps(bytes);
      if(token!==revision)return;
      runner=isSwmm?swmm:eps;
      model=candidate;source=bytes;run.disabled=false;
      if(model.routes.length>1){
        destination.add(new Option('Select an outfall…','',true,true));
        destination.options[0].disabled=true;
        destination.parentElement.hidden=false;
      }
      for(const {destination:id,pipes} of model.routes){
        destination.add(new Option([pipes[0].from,...pipes.map(p=>p.to)].join(' → '),id));
      }
      const count=model.assets.filter(asset=>asset.kind==='link').length;
      note.textContent='Validated · '+model.assets.filter(asset=>asset.kind==='node').length+' nodes · '+count+(model.eps?' pipes · EPANET 2.2 · L/s · ':' conduit(s) · DYNWAVE · m³/s · ')+model.datum;
    }catch{if(token===revision)note.textContent='Unsupported input. Choose an unchanged file from the reference folder shown above.';}
  };
  run.onclick=async()=>{
    invalidate();const token=revision;
    run.disabled=true;cancel.disabled=false;note.textContent='Running locally…';
    try{
      const next=await runner.start(source,model.datum);
      if(token!==revision)return;
      if(!model.eps&&!next.converged){
        note.textContent=next.failedSteps+' of '+next.steps+' routing steps did not converge. Profile withheld.';
        return;
      }
      result=next;open.disabled=!selectedRoute();
      note.textContent=model.eps?next.count+' frames · EPANET 2.2 · no engine warnings':next.count+' frames · '+next.steps+' steps converged · '+next.warnings+' warnings · routing continuity error '+next.continuity.toFixed(3)+'%';
    }catch{if(token===revision)note.textContent='Run failed. Review the local model before retrying.';}
    finally{if(token===revision){run.disabled=false;cancel.disabled=true;}}
  };
  cancel.onclick=()=>{invalidate();note.textContent='Run cancelled. Ready to retry.';};
  function draw(){
    const stamp=model.eps?result.timeAt(Number(time.value)):model.first+Number(time.value)*model.step;
    const pipes=selectedRoute().pipes;
    const ids=[pipes[0].from,...pipes.map(p=>p.to)];
    const values=ids.map(node=>({node,level:result.sample('node',node,stamp)}));
    const flows=pipes.map(pipe=>{
      const flow=result.sample('link',pipe.id,stamp);
      if(model.eps)return pipe.id+' ('+pipe.sourceFrom+' → '+pipe.sourceTo+') '+(flow>0?'+':'')+flow.toFixed(3)+' L/s'+(flow<0?' (reverse)':'');
      return pipe.id+' flow '+(flow>0?'+':'')+flow.toFixed(8)+' m³/s'+(flow<0?' (reverse)':'');
    }).join(' · ');
    const clock=new Date(stamp).toISOString().slice(0,19).replace('T',' ');
    time.setAttribute('aria-valuetext',clock+' model clock, frame '+(Number(time.value)+1)+' of '+result.count);
    const title=(model.eps?'EPANET 2.2 · '+result.hash.slice(0,12):'SWMM 5.2.4')+
      ' · Run '+result.run+' · '+clock+' model clock · Datum: '+model.datum;
    const heads=values.map(v=>v.node+' head '+v.level.toFixed(6)+' m').join(' · ');
    const route=model.eps?'Station order '+ids.join(' → ')+' · flows signed against source endpoints · pipe elevations unavailable':
      'Nominal '+ids.join(' → ')+' · node heads only · no internal water surface inferred';
    panel.querySelector('h3').textContent=title;
    const summary=panel.querySelector('p');
    summary.style.whiteSpace='pre-line';
    const lines=[heads,flows,route];
    if(model.rain){
      const rate=result.sample('rainfall','S',stamp);
      const runoff=result.sample('runoff','S',stamp);
      lines.splice(2,0,'Surface S · rain '+rate.toFixed(1)+' mm/h · runoff '+runoff.toFixed(8)+' m³/s · run continuity error '+result.runoffError.toFixed(3)+'% (runoff)');
    }
    if(model.mixed){
      const loss=result.sample('infiltration','S',stamp);
      lines.splice(3,0,'Catchment-average infiltration '+loss.toFixed(1)+' mm/h · 50% pervious · Horton capacity 15 mm/h · zero evaporation');
    }
    if(model.tank){
      const volume=result.sample('node','B',stamp,'volume');
      const status=result.sample('link','RA',stamp,'status');
      lines.splice(2,0,'Tank B · '+volume.toFixed(3)+' m³ stored · RA '+(status?'open':'closed')+' · hydraulic event times, unequal steps');
    }
    summary.textContent=lines.join('\n');
    const steps=longSection({nodes:[]},pipes);
    plot.replaceChildren();
    drawProfile(plot,steps,settings,{values},model.eps?'epanet':'swmm');
    const graph=plot.querySelector('svg').cloneNode(true);
    for(const el of graph.querySelectorAll('[role=button]')){el.removeAttribute('role');el.removeAttribute('tabindex');}
    // Full extent only. Keep endpoint symbols visible beyond the clipping edge.
    graph.querySelector('[clip-path]').removeAttribute('clip-path');
    // Place IDs halfway between the crown and invert for these full-width controls.
    for(const link of graph.querySelectorAll('[data-ns-profile-link]')){
      link.removeAttribute('aria-label');
      const spans=[...link.querySelectorAll('path')].map(path=>path.getPointAtLength(path.getTotalLength()/2));
      const label=link.querySelector('text');
      if(label&&spans.length===2&&Math.abs(spans[0].y-spans[1].y)>30){
        label.setAttribute('y',((spans[0].y+spans[1].y)/2+4).toFixed(3));
        label.setAttribute('font-size','13');
      }
    }
    if(model.eps){
      // Only the qualified three-station, head-only cases have this arrangement.
      const dots=[...graph.querySelectorAll('circle')];
      if(dots.length!==values.length)throw Error('Incomplete head profile');
      dots.forEach((dot,i)=>{
        const label=document.createElementNS(graph.namespaceURI,'text');
        const last=i===dots.length-1;
        label.setAttribute('x',Number(dot.getAttribute('cx'))+(last?-10:10));
        label.setAttribute('y',Number(dot.getAttribute('cy'))+15);
        label.setAttribute('text-anchor',last?'end':'start');
        label.setAttribute('font-weight','600');
        label.setAttribute('fill','#164975');
        label.textContent=values[i].node+' · '+values[i].level.toFixed(3)+' m';
        graph.append(label);
      });
    }
    graph.setAttribute('font-size','13');
    const legend=document.createElementNS(graph.namespaceURI,'text');
    legend.setAttribute('x','116');legend.setAttribute('y','18');
    legend.textContent=model.eps?'Dots  Hydraulic head at nodes · no interpolation':'Solid  Invert     ·     Dashed  Soffit     ·     Dots  Node head';
    graph.append(legend);
    graph.setAttribute('width','100%');graph.setAttribute('height','auto');
    graph.style.minWidth='780px';
    plot.replaceChildren(graph);updatePanHelp();
    save.onclick=()=>{
      if(panel.hidden||!result)return;
      const svg=document.createElementNS(graph.namespaceURI,'svg');
      const plotTop=36+23*lines.length;
      svg.setAttribute('viewBox','0 0 930 '+(plotTop+302));svg.setAttribute('font-family','sans-serif');
      const background=document.createElementNS(svg.namespaceURI,'rect');
      background.setAttribute('width','100%');background.setAttribute('height','100%');background.setAttribute('fill','white');svg.append(background);
      for(const [i,text] of [title,...lines].entries()){
        const label=document.createElementNS(svg.namespaceURI,'text');
        label.setAttribute('x','20');label.setAttribute('y',25+i*23);label.setAttribute('font-size',i?14:17);
        label.textContent=text;svg.append(label);
      }
      const copy=graph.cloneNode(true);copy.removeAttribute('style');copy.setAttribute('width','890');copy.setAttribute('height','285');copy.setAttribute('x','20');copy.setAttribute('y',plotTop);svg.append(copy);
      const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)],{type:'image/svg+xml'}));
      a.download=model.eps?'epanet-profile.svg':'swmm-profile.svg';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
    };
  }
  open.onclick=()=>{panel.hidden=false;time.max=result.count-1;time.value=0;draw();time.focus();panel.scrollIntoView({block:'nearest'});};
  time.oninput=draw;
}
