/* SPDX-FileCopyrightText: 2026 Anzar Sajid and other applicable rights holders
 * SPDX-License-Identifier: AGPL-3.0-only */
(() => {
"use strict";

const SESSION_KEYS=['icm-pw-recent-pages-v1','icm-pw-route-scroll','icm-pw-focus-canvas','icm-pw-rail-collapsed'];
const node=(tag,text)=>{const result=document.createElement(tag);if(text!==undefined)result.textContent=text;return result;};
const showBytes=value=>new Intl.NumberFormat(undefined,{maximumFractionDigits:1}).format(value/1024)+' KiB';
const countLabel=(count,singular,plural=singular+'s')=>count+' '+(count===1?singular:plural);
let open;

function mount(navigate){
  const dialog=node('dialog');dialog.id='hbLocalSecurity';dialog.setAttribute('aria-labelledby','hbLocalSecurityTitle');
  dialog.innerHTML=`<article class="panel"><div class="panel-head"><div><h2 id="hbLocalSecurityTitle">Local data and browser diagnostics</h2>
    <p>Inspect this tab’s resident data, Hydra Bench’s saved browser copies and browser-reported storage.</p></div><button type="button" class="btn" id="hbLocalSecurityClose">Close diagnostics</button></div>
    <section aria-labelledby="hbLocalSecurityInventory"><h3 id="hbLocalSecurityInventory">Local data inventory</h3><div class="table-wrap"><table class="data-table"><thead><tr>
    <th scope="col">Data</th><th scope="col">Observed in this browser</th><th scope="col">Scope</th></tr></thead><tbody id="hbLocalSecurityRows"></tbody></table></div></section>
    <div class="actions"><button type="button" class="btn" id="hbLocalSecuritySources">Manage current sources</button>
      <button type="button" class="btn" id="hbLocalSecurityResults">Manage indexed simulation results</button>
      <button type="button" class="btn" id="hbLocalSecuritySchematic">Manage schematic</button>
      <button type="button" class="btn" id="hbLocalSecuritySaved">Manage saved workspaces</button>
      <button type="button" class="btn" id="hbLocalSecurityRemove">Remove saved workspace copies</button></div>
    <section aria-labelledby="hbLocalSecurityRuntime"><h3 id="hbLocalSecurityRuntime">Browser capabilities</h3><div id="hbLocalSecurityCapabilities"></div>
      <p id="hbLocalSecurityStorage" role="status"></p><button type="button" class="btn" id="hbLocalSecurityRefresh">Refresh diagnostics</button></section>
    <p id="hbLocalSecurityAction" role="status"></p></article>`;
  document.body.append(dialog);
  const $=id=>dialog.querySelector('#'+id),body=$('hbLocalSecurityRows'),capabilities=$('hbLocalSecurityCapabilities');
  const action=$('hbLocalSecurityAction'),remove=$('hbLocalSecurityRemove');
  let generation=0, inventoryGeneration=0, selected=null, removing=false;

  async function inventory(){
    const id=++inventoryGeneration;
    const files=[...state.files.values()],ready=files.filter(file=>file.status==='ready');
    const results=window.HydraResultsWorkspace?.session?.sources()||[];
    const readyBytes=ready.reduce((sum,item)=>sum+(Number.isFinite(item.file?.size)?item.file.size:0),0);
    const indexBytes=results.reduce((sum,result)=>sum+(Number.isFinite(result.allocationBytes)?result.allocationBytes:0),0);
    let navigation='Unavailable';
    try{navigation=countLabel(SESSION_KEYS.filter(key=>window.sessionStorage.getItem(key)!==null).length,'navigation entry','navigation entries');}catch{}
    remove.disabled=true;
    let saved;
    try{saved=await window.HBWorkspaceSession?.inspectStorage();}
    catch{}
    if(id!==inventoryGeneration||!dialog.open)return;
    selected=saved?.state==='saved'&&saved.named>0?saved.generation:null;
    const known=Number.isSafeInteger(saved?.generation);
    const description=saved?.state==='saved'?
      'Generation '+saved.generation+' · Configuration only. Source files are held in the tab.':
      saved?.state==='superseded'?'Generation '+saved.generation+' saved · This tab is viewing generation '+saved.viewing+'. Reload before making changes.':
      saved?.state==='session'?'Session only · No workspace generation saved.':
      'Storage recovery required. Check browser storage access and reload the workspace.';
    const network=known&&saved.network?countLabel(saved.network.nodes,'node')+', '+countLabel(saved.network.links,'link'):
      known||saved?.state==='session'?'No stored schematic':'Unavailable';
    const legacy=Number.isSafeInteger(saved?.legacy)?
      countLabel(saved.legacy,'entry','entries')+' · Migration or recovery input only.'+(saved.migrated?' Current generation came from legacy storage.':''):
      'Presence could not be verified.';
    const rows=[['Ready source files',`${ready.length} ready / ${files.length} total · ${showBytes(readyBytes)} selected file size`,'Current tab'],
      ['Indexed simulation results',`${countLabel(results.length,'source')} · ${showBytes(indexBytes)} typed sample allocation`,'Current tab worker'],
      ['Workspace storage',description,'Browser IndexedDB'],
      ['Named workspace copies',known||saved?.state==='session'?countLabel(saved.named,'saved configuration'):'Unavailable','Browser IndexedDB'],
      ['Active source fingerprints',known||saved?.state==='session'?countLabel(saved.fingerprints,'reference'):'Unavailable','Browser IndexedDB'],
      ['Schematic autosave',network,'Browser IndexedDB'],['Legacy settings',legacy,'Legacy browser storage'],
      ['Navigation state',navigation,'Tab session storage']];
    body.replaceChildren();
    for(const row of rows){const tr=body.insertRow();for(const value of row)tr.insertCell().textContent=value;}
    remove.disabled=removing||selected===null;
  }
  async function refresh(){
    void inventory();const id=++generation;
    const available=[['Secure context',globalThis.isSecureContext===true],['Web Workers',typeof Worker==='function'],
      ['Web Crypto digest',typeof globalThis.crypto?.subtle?.digest==='function'],['Storage estimate API',typeof navigator.storage?.estimate==='function']];
    const list=node('ul');for(const [label,found] of available)list.append(node('li',label+' · '+(found?'available':'unavailable')));
    capabilities.replaceChildren(list);
    const quota=$('hbLocalSecurityStorage');
    if(typeof navigator.storage?.estimate!=='function'){quota.textContent='Origin storage estimate unavailable.';return;}
    quota.textContent='Reading the browser’s origin storage estimate…';
    try{
      const estimate=await navigator.storage.estimate();if(id!==generation)return;
      quota.textContent=Number.isFinite(estimate.usage)&&Number.isFinite(estimate.quota)?
        `This origin reports ${showBytes(estimate.usage)} used and ${showBytes(estimate.quota)} quota. It can include other pages on the origin.`:
        'The browser did not provide an origin usage and quota estimate.';
    }catch{if(id===generation)quota.textContent='The browser declined to report origin storage usage.';}
  }
  $('hbLocalSecurityRefresh').onclick=()=>void refresh();
  $('hbLocalSecurityClose').onclick=()=>dialog.close();
  for(const [id,workspace,page] of [['Sources','data','time-series'],['Results','network','simulation-results'],
    ['Schematic','network','schematic'],['Saved','reports','workspace']])$('hbLocalSecurity'+id).onclick=()=>{dialog.close();navigate(workspace,page,true);};
  remove.onclick=async()=>{
    if(removing||selected===null)return;
    const target=selected;
    if(!window.confirm('Remove all named Hydra Bench workspace copies from generation '+target+'? Export any setup you need first.'))return;
    removing=true;remove.disabled=true;
    try{
      await window.HBWorkspaceSession.removeNamedCopies(target);
      action.textContent='Removed the named workspace copies. The active configuration and legacy migration inputs are retained.';
    }catch{
      action.textContent='Could not verify removal. Refresh diagnostics, then reload if the workspace changed in another tab.';
    }finally{removing=false;void inventory();}
  };
  for(const event of ['icm:source-pool-changed','icm:simulation-sources-changed','icm:workspace-authority-changed'])
    window.addEventListener(event,()=>{if(dialog.open)void inventory();});
  window.addEventListener('icm:route-changed',({detail})=>{if(detail.page!=='security'&&dialog.open)dialog.close();});
  return ()=>{action.textContent='';if(!dialog.open)dialog.showModal();void refresh();};
}

window.HydraLocalSecurity={open(navigate){open??=mount(navigate);open();}};
})();
