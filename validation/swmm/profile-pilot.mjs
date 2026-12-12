// SPDX-License-Identifier: AGPL-3.0-only
// Fixture-only qualification view. Never installed by the Pages build.
import {session,inspect} from './session.mjs';
export function install({drawProfile,longSection,settings}){
  const runner=session(()=>new Worker(new URL('./worker.mjs',import.meta.url),{type:'module'}));
  const entry=document.createElement('button');
  entry.textContent='Simulation setup';
  document.querySelector('#nsStartImport').after(entry);
  const dialog=document.createElement('dialog');
  dialog.setAttribute('aria-label','Simulation setup');
  Object.assign(dialog.style,{border:'1px solid #8b9aa8',borderRadius:'8px',padding:'20px',width:'min(934px,94vw)',maxHeight:'94vh',overflow:'auto'});
  dialog.innerHTML=`<h2>Simulation setup · SWMM 5.2.4</h2>
    <p>Validation workspace · Two verified controls only. The current network stays unchanged.</p>
    <label>Local model <input type="file" accept=".inp"></label>
    <p role="status">Select the synthetic dynamic-wave INP.</p>
    <div class="actions"><button class="primary" disabled>Run simulation</button><button disabled>Cancel run</button>
    <button disabled>Open long section</button><button>Close</button></div>
    <section hidden><h3></h3><label>Saved frame <input type="range" min="0" step="1"></label>
    <p></p><div></div><button>Download SVG</button></section>`;
  document.body.append(dialog);
  const [run,cancel,open,close,save]=dialog.querySelectorAll('button');
  const [file,time]=dialog.querySelectorAll('input');
  const note=dialog.querySelector('[role=status]'),panel=dialog.querySelector('section'),plot=panel.querySelector('div');
  let revision=0,source,result,model;
  const datum='Synthetic local datum';
  entry.onclick=()=>dialog.showModal();
  close.onclick=()=>dialog.close();
  function invalidate(){
    revision++;runner.cancel();result=null;plot.replaceChildren();panel.hidden=true;
    cancel.disabled=open.disabled=true;run.disabled=!source;
  }
  dialog.onclose=()=>{if(!cancel.disabled)cancel.click();};
  file.onchange=async()=>{
    source=null;invalidate();
    const token=revision,input=file.files[0];
    note.textContent='Validating local model…';
    try{
      if(!input||input.size>1048576)throw Error();
      const bytes=new Uint8Array(await input.arrayBuffer());
      const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
      if(token!==revision)return;
      if(digest!=="26de0e6a77e4a8b03bd6ce3c32e407260bd604f8e299b61165403e4ced9495a2"&&digest!=='a8bffe38ac15f83201b24d60740be38c9481f95da5d28682823292ee25a4fac3')throw Error();
      model=inspect(bytes,datum);source=bytes;run.disabled=false;
      note.textContent='Validated · '+(model.pipes.length+1)+' nodes · '+model.pipes.length+' conduit(s) · DYNWAVE · m³/s · '+datum;
    }catch{if(token===revision)note.textContent='Unsupported input. Select the dynamic-control.inp or reversal.inp fixture.';}
  };
  run.onclick=async()=>{
    invalidate();const token=revision;
    run.disabled=true;cancel.disabled=false;note.textContent='Running locally…';
    try{
      const next=await runner.start(source,datum);
      if(token!==revision)return;
      if(!next.converged)throw Error('Convergence unconfirmed');
      result=next;open.disabled=false;
      note.textContent=next.count+' frames · all steps converged · '+next.warnings+' warnings · routing continuity error '+next.continuity.toFixed(3)+'%';
    }catch{if(token===revision)note.textContent='Run failed. Review the local model before retrying.';}
    finally{if(token===revision){run.disabled=false;cancel.disabled=true;}}
  };
  cancel.onclick=()=>{invalidate();note.textContent='Run cancelled. Ready to retry.';};
  function draw(){
    const stamp=model.first+Number(time.value)*model.step;
    const pipes=model.pipes;
    const ids=[pipes[0].from,...pipes.map(p=>p.to)];
    const values=ids.map(node=>({node,level:result.sample('node',node,stamp)}));
    const flows=pipes.map(pipe=>{
      const flow=result.sample('link',pipe.id,stamp);
      return pipe.id+' flow '+(flow>0?'+':'')+flow.toFixed(8)+' m³/s'+(flow<0?' (reverse)':'');
    }).join(' · ');
    const clock=new Date(stamp).toISOString().slice(0,19).replace('T',' ');
    const title='SWMM 5.2.4 · Run '+result.run+' · '+clock+' model clock · '+datum;
    const heads=values.map(v=>v.node+' head '+v.level.toFixed(6)+' m').join(' · ');
    const route='Nominal '+ids.join(' → ')+' · node heads only · no internal water surface inferred';
    panel.querySelector('h3').textContent=title;
    const summary=panel.querySelector('p');
    summary.style.whiteSpace='pre-line';
    summary.textContent=[heads,flows,route].join('\n');
    const steps=longSection({nodes:[]},pipes);
    plot.replaceChildren();
    drawProfile(plot,steps,settings,{values},'swmm');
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
    graph.setAttribute('font-size','13');
    const legend=document.createElementNS(graph.namespaceURI,'text');
    legend.setAttribute('x','116');legend.setAttribute('y','18');
    legend.textContent='Solid  Invert     ·     Dashed  Soffit     ·     Dots  Node head';
    graph.append(legend);
    graph.setAttribute('width','100%');graph.setAttribute('height','auto');
    plot.replaceChildren(graph);
    save.onclick=()=>{
      if(panel.hidden||!result)return;
      const svg=document.createElementNS(graph.namespaceURI,'svg');
      svg.setAttribute('viewBox','0 0 930 407');svg.setAttribute('font-family','sans-serif');
      const background=document.createElementNS(svg.namespaceURI,'rect');
      background.setAttribute('width','100%');background.setAttribute('height','100%');background.setAttribute('fill','white');svg.append(background);
      for(const [i,text] of [title,heads,flows,route].entries()){
        const label=document.createElementNS(svg.namespaceURI,'text');
        label.setAttribute('x','20');label.setAttribute('y',25+i*23);label.setAttribute('font-size',i?14:17);
        label.textContent=text;svg.append(label);
      }
      const copy=graph.cloneNode(true);copy.setAttribute('width','890');copy.setAttribute('height','285');copy.setAttribute('x','20');copy.setAttribute('y','105');svg.append(copy);
      const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)],{type:'image/svg+xml'}));
      a.download='swmm-profile.svg';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
    };
  }
  open.onclick=()=>{panel.hidden=false;time.max=result.count-1;time.value=0;draw();};
  time.oninput=draw;
}
