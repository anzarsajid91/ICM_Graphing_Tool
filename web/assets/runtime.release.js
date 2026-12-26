/* SPDX-FileCopyrightText: 2026 Anzar Sajid and other applicable rights holders
 * SPDX-License-Identifier: AGPL-3.0-only */
const $ = (id) => document.getElementById(id);
const state = {
  files: new Map(), mapping: { observed: '', models: [], rain: '' }, comparisons: [],
  spills: {}, exclusions: [], exclusionHistory: [], rainEvents: [], rainEventResult: null, rainEventSignature: null, rainEventGeneration: 0,
  modelColours: {}, storage: null, storageSignature: null, rating: null,
  dwfResult: null, dwfSignature: null, dwfGeneration: 0,
  healthResult: null, healthSignature: null, healthGeneration: 0,
  seriesQuantityOverrides: new Map(),
  seriesUnitOverrides: new Map(),
  rainfallSemanticsOverrides: new Map(),
  seriesSemanticsModelOrder: [],
  seriesSemanticsPending: new Set(),
};
const diagnostic = {
  status: 'booting', errors: [],
  stateSummary: () => ({
    files: state.files.size,
    readyFiles: [...state.files.values()].filter(x => x.status === 'ready').length,
    observedMapped: Boolean(state.mapping.observed),
    modelCount: state.mapping.models.length,
    rainfallMapped: Boolean(state.mapping.rain),
    exclusions: exclusionPayload(false).length,
  }),
};
window.__ICM_WORKBENCH__ = diagnostic;
diagnostic.sourcePoolRevision = 0;
function notifySourcePoolChanged(reason='changed'){
  const detail={
    reason,
    revision:++diagnostic.sourcePoolRevision,
    fileCount:state.files.size,
    readyFiles:[...state.files.values()].filter(item=>item.status==='ready').length,
  };
  diagnostic.sourcePool=detail;
  window.dispatchEvent(new CustomEvent('icm:source-pool-changed',{detail}));
}
const buildToken=document.querySelector('meta[name="icm-build-sha"]')?.content||'local';
diagnostic.buildToken=buildToken;

const vendorScripts={
  Plotly:{path:'vendor/plotly-3.1.0/plotly.min.js',label:'Chart renderer'},
  XLSX:{path:'vendor/sheetjs-0.20.3/xlsx.full.min.js',label:'Excel reader'},
};
function vendorScriptSource(name){
  return vendorScripts[name].path+'?v='+encodeURIComponent(buildToken);
}
function loadVendorScript(name){
  if(globalThis[name])return Promise.resolve(globalThis[name]);
  const vendor=vendorScripts[name];
  if(!vendor.pending){
    vendor.pending=new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      const unavailable=()=>{
        script.remove();
        reject(new Error(vendor.label+' could not load. Check your connection and retry.'));
      };
      script.src=vendorScriptSource(name);
      script.onload=()=>globalThis[name]?resolve(globalThis[name]):unavailable();
      script.onerror=unavailable;
      document.head.append(script);
    }).catch(error=>{vendor.pending=null;throw error;});
  }
  return vendor.pending;
}

const recognised = (name) => { const n=String(name||'').toLowerCase(); return n.endsWith('.hyd')||n.endsWith('.csv')||n.endsWith('.fdv')||n.endsWith('.fdv.txt')||n.endsWith('.r')||n.endsWith('.r.txt'); };
const esc = (s) => String(s ?? '').replace(/[&<>'\"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','\"':'&quot;'}[c]));
const fmt = (v,digits=4) => (v===null||v===undefined||Number.isNaN(Number(v)))?'—':Number(v).toLocaleString(undefined,{maximumFractionDigits:digits});
const mb = n => {
  const bytes=Number(n);
  if(!Number.isFinite(bytes)||bytes<0)return '—';
  if(bytes<1024)return bytes.toLocaleString('en-GB',{maximumFractionDigits:0})+' B';
  if(bytes<1048576)return (bytes/1024).toLocaleString('en-GB',{maximumFractionDigits:2})+' KiB';
  return (bytes/1048576).toLocaleString('en-GB',{maximumFractionDigits:2})+' MiB';
};
const palette=['#0000ff','#ef7d00','#2e8b57','#7c4dff','#c43d6f','#008b95','#7a5c00','#5b6d7e'];
const nullableNumber=(v)=>v===''?null:Number(v);
function safePlotFilename(name='icm-graph'){
  const stem=String(name||'icm-graph').trim().replace(/[^a-zA-Z0-9._-]+/g,'_').replace(/^_+|_+$/g,'')||'icm-graph';
  return stem+'_'+new Date().toISOString().slice(0,10);
}
function plotConfig(name='icm-graph',extra={}){
  const imageOptions={format:'png',filename:safePlotFilename(name),width:1600,height:900,scale:2,
    ...extra.toImageButtonOptions};
  const excluded=extra.modeBarButtonsToRemove||[];
  const custom=extra.modeBarButtonsToAdd||[];
  const camera=globalThis.Plotly?.Icons?.camera;
  const save={name:'Download plot as a png',icon:camera,click:async chart=>{
    try{
      const rating=chart.id==='ratingChart'?state.rating:undefined;
      const assertChart=()=>{
        if(!chart.isConnected||(rating!==undefined&&(!rating||state.rating!==rating||rating.signature!==ratingInputSignature())))
          throw Error('The chart changed before download. Recalculate for the current inputs.');
      };
      assertChart();
      const workspaceGeneration=await beginWorkspacePublication();
      assertChart();
      const data=await Plotly.toImage(chart,imageOptions);
      const prefix='data:image/png;base64,';
      if(!data.startsWith(prefix))throw Error('The chart did not return a PNG.');
      const bytes=Uint8Array.from(atob(data.slice(prefix.length)),character=>character.charCodeAt(0));
      await publishWorkspaceBlob(workspaceGeneration,imageOptions.filename+'.png',bytes,'image/png',assertChart);
    }catch(error){window.HBWorkspaceSession?.publicationError(error);}
  }};
  return {responsive:true,displaylogo:false,displayModeBar:'hover',scrollZoom:false,...extra,
    toImageButtonOptions:imageOptions,modeBarButtonsToRemove:[...new Set([...excluded,'toImage'])],
    modeBarButtonsToAdd:camera&&!excluded.includes('toImage')?[...custom,save]:custom};
}

const sourceKey=(id,col)=>JSON.stringify([id,col]);
const parseSourceKey=value=>{
  try{
    const parsed=JSON.parse(value);
    if(Array.isArray(parsed)&&parsed.length===2&&parsed.every(part=>typeof part==='string'))return parsed;
  }catch{}
  return ['',''];
};
const sourceDisplayLabel=item=>item.displayName+(item.nameCollision&&item.hash?' [SHA '+item.hash.slice(0,10)+']':'');
const seriesLabel=(item,col)=>`${sourceDisplayLabel(item)} — ${col}`;
const baseFileName=(item)=>String(item?.displayName||item?.file?.name||'source').split(/[\\/]/).pop();
function seriesMetadata(item,col){
  const metadata=item?.parsed?.metadata||{};
  return metadata.channels?.[col]||metadata.series_metadata?.[col]||{};
}
function declaredSeriesQuantity(item,col){
  const metadata=item?.parsed?.metadata||{}, detail=seriesMetadata(item,col);
  const token=String(col||'').trim().toLowerCase().replace(/[^a-z0-9]+/g,'');
  const hinted=token.includes('rain')?'rainfall':(token.includes('velocity')||token==='vel')?'velocity':(token.includes('flow')||token==='q'||token.includes('discharge'))?'flow':token.includes('depth')?'depth':(token.includes('level')||token.includes('stage'))?'level':null;
  return detail.quantity||metadata.quantity_by_column?.[col]||hinted||metadata.quantity||null;
}
function seriesQuantity(item,col){
  const key=item?.id?sourceKey(item.id,col):'';
  return (key&&state.seriesQuantityOverrides.get(key))||declaredSeriesQuantity(item,col);
}
function seriesQuantityIsAuthoritative(item,col){
  const format=String(item?.parsed?.format||'').toLowerCase();
  // Generic/tabular CSV quantity is inferred from column/file names by the
  // parser. Treat that as a helpful default, not an authoritative engineering
  // declaration, so every observed/model CSV series remains independently
  // user-interpretable. Native structured formats retain their declared meaning.
  if(format==='tabular_csv')return false;
  return Boolean(declaredSeriesQuantity(item,col));
}
function seriesUnit(item,col){
  const metadata=item?.parsed?.metadata||{}, detail=seriesMetadata(item,col);
  // Canonical engineering unit used by calculations and the Python worker.
  if(String(detail.unit_status||'').toLowerCase()==='unresolved'&&!detail.canonical_unit)return null;
  return detail.canonical_unit||metadata.canonical_unit||detail.original_unit||metadata.original_unit||null;
}
function unitToCanonicalFactor(quantity,unit){
  const q=String(quantity||'').toLowerCase();
  const u=String(normaliseDisplayUnit(quantity,unit)||'').trim().toLowerCase().replace(/³/g,'3').replace(/\s/g,'');
  if((q==='depth'||q==='level')&&u==='m')return 1;
  if((q==='depth'||q==='level')&&u==='mm')return .001;
  if(q==='flow'&&['m3/s','m3s'].includes(u))return 1;
  if(q==='flow'&&['l/s','ls','lps'].includes(u))return .001;
  if(q==='flow'&&['ml/d','mld'].includes(u))return 1000/86400;
  if(q==='flow'&&['m3/d','m3d'].includes(u))return 1/86400;
  if(q==='velocity'&&['m/s','ms','mps'].includes(u))return 1;
  if(q==='rainfall'&&['mm/h','mmh','mm'].includes(u))return 1;
  return null;
}
function normaliseDisplayUnit(quantity,unit){
  const q=String(quantity||'').toLowerCase();
  const raw=String(unit||'').trim().toLowerCase().replace(/³/g,'3');
  const aliases={millimetre:'mm',millimetres:'mm',millimeter:'mm',millimeters:'mm'};
  const u=aliases[raw]||raw.replace(/per/g,'/').replace(/·/g,'').replace(/\s/g,'')
    .replace(/seconds?|sec/g,'s').replace(/hours?|hr/g,'h').replace(/days?/g,'d')
    .replace(/litres?|liters?/g,'l').replace(/metres?|meters?/g,'m');
  if((q==='depth'||q==='level')&&['m','m_ad','mad','maod'].includes(u))return 'm';
  if((q==='depth'||q==='level')&&['mm','millimetre','millimetres','millimeter','millimeters'].includes(u))return 'mm';
  if(q==='flow'&&['m3/s','m3s','cumec','cumecs'].includes(u))return 'm³/s';
  if(q==='flow'&&['l/s','ls','lps'].includes(u))return 'L/s';
  if(q==='flow'&&['ml/d','mld','megal/d'].includes(u))return 'Ml/d';
  if(q==='flow'&&['m3/d','m3d'].includes(u))return 'm³/d';
  if(q==='velocity'&&['m/s','ms','mps'].includes(u))return 'm/s';
  if(q==='rainfall'&&['mm/h','mmh'].includes(u))return 'mm/h';
  if(q==='rainfall'&&u==='mm')return 'mm';
  return unit||null;
}
function seriesDisplayUnit(item,col){
  const key=item?.id?sourceKey(item.id,col):'';
  const detail=seriesMetadata(item,col),metadata=item?.parsed?.metadata||{};
  const quantity=seriesQuantity(item,col);
  const authoritative=seriesQuantityIsAuthoritative(item,col);
  const sourceUnit=detail.detected_unit||(detail.unit_source==='column_header'?detail.original_unit:null)||
    (authoritative?(detail.original_unit||metadata.original_unit):null);
  const selected=(key&&state.seriesUnitOverrides.get(key))||detail.display_unit||sourceUnit||seriesUnit(item,col)||null;
  return normaliseDisplayUnit(quantity,selected);
}
function rainfallSemanticsFor(item,col){
  if(!item)return 'unresolved';
  const key=item?.id?sourceKey(item.id,col):'';
  const detail=seriesMetadata(item,col),metadata=item?.parsed?.metadata||{};
  const override=key&&state.rainfallSemanticsOverrides.get(key);
  if(override)return override;
  const declared=String(detail.rainfall_semantics||metadata.rainfall_semantics||'').toLowerCase();
  if(['intensity','incremental_depth'].includes(declared))return declared;
  const unit=normaliseDisplayUnit('rainfall',seriesDisplayUnit(item,col));
  if(String(unit||'').toLowerCase()==='mm/h')return 'intensity';
  if(String(unit||'').toLowerCase()==='mm')return 'incremental_depth';
  return 'unresolved';
}
diagnostic.rainfallSemanticsFor=rainfallSemanticsFor;
function canonicalToDisplayFactor(quantity,unit){
  const factor=unitToCanonicalFactor(quantity,unit);
  return factor==null||!Number.isFinite(Number(factor))||Number(factor)===0?1:1/Number(factor);
}
function seriesDisplayFactor(item,col){
  return canonicalToDisplayFactor(seriesQuantity(item,col),seriesDisplayUnit(item,col));
}
function seriesReference(item,col){
  const metadata=item?.parsed?.metadata||{}, detail=seriesMetadata(item,col);
  return detail.vertical_reference||detail.level_reference||detail.depth_reference||detail.reference||detail.datum||(seriesQuantity(item,col)==='level'?detail.vertical_datum:null)||
    metadata.vertical_reference||metadata.level_reference||metadata.depth_reference||metadata.reference||metadata.datum||
    (seriesQuantity(item,col)==='level'?metadata.vertical_datum:null)||null;
}
function isAuxiliarySeries(item,col){
  const token=String(col||'').toLowerCase().replace(/[^a-z0-9]+/g,'');
  return ['second','seconds','elapsedsecond','elapsedseconds','simulationsecond','simulationseconds','timeindex','timestep','timesteps','row','rowid','index'].includes(token);
}
function hydraulicSeriesForItem(item){
  if(!item||item.status!=='ready'||item.parsed?.metadata?.source_kind==='detriment_report')return[];
  const columns=(item.parsed?.columns||[]).filter(col=>!isAuxiliarySeries(item,col));
  const order=['depth','level','flow','velocity'];
  const byQuantity=new Map();
  for(const col of columns){
    const quantity=String(seriesQuantity(item,col)||'').toLowerCase();
    if(order.includes(quantity)&&!byQuantity.has(quantity))byQuantity.set(quantity,col);
  }
  return order.filter(q=>byQuantity.has(q)).map(q=>({item,col:byQuantity.get(q),quantity:q,key:sourceKey(item.id,byQuantity.get(q))}));
}
function observedGraphSeries(){
  const selected=mappingObject(state.mapping.observed);
  if(!selected)return[];
  if(String(selected.item?.parsed?.format||'')==='fdv_ascii'){
    const hydraulic=hydraulicSeriesForItem(selected.item);
    if(hydraulic.length>=2)return hydraulic;
  }
  return [{...selected,quantity:seriesQuantity(selected.item,selected.col),key:state.mapping.observed}];
}
function modelGraphSeries(){
  return (state.mapping.models||[]).flatMap((key,index)=>{
    const selected=mappingObject(key);if(!selected)return[];
    const sources=selected.item.parsed?.format==='fdv_ascii'?hydraulicSeriesForItem(selected.item):[{...selected,key,quantity:seriesQuantity(selected.item,selected.col)}];
    return sources.map(source=>({...source,mappingKey:key,index}));
  });
}
window.__ICM_WORKBENCH__.modelGraphSeries=modelGraphSeries;
function compactGraphRole(role,item,col){
  const quantity=String(seriesQuantity(item,col)||'').toLowerCase();
  const qLabel={depth:'Depth',flow:'Flow',velocity:'Velocity',level:'Level',rainfall:'Rainfall'}[quantity]||'';
  const fdv=String(item?.parsed?.format||'')==='fdv_ascii'&&hydraulicSeriesForItem(item).length>=2;
  return `${role}${fdv&&qLabel?' '+qLabel:''} (${baseFileName(item)})`;
}
const safeName=(name)=>String(name).replace(/[^a-zA-Z0-9._-]+/g,'_').slice(-120);
const modelClock=(v)=>String(v||'').trim().replace(' ','T').slice(0,19);
const toLocalInput=(v)=>modelClock(v);
const setEngineStatus=(text,kind='booting',detail=null)=>{
  const status=$('engineStatus');if(!status)return;
  status.innerHTML=`<span class="status-dot ${kind}"></span><span id="engineStatusHeadline">${esc(text)}</span>`+(kind==='error'?'<button type="button" id="engineRetryBtn" class="engine-retry" title="Reload Python and restore uploaded sources and interpretation settings">Retry Python</button>':'')+
    (detail?'<details class="engine-error-detail"><summary>Diagnostic detail</summary><span>'+esc(conciseErrorMessage(detail))+'</span></details>':'');
  const retry=$('engineRetryBtn');if(retry)retry.onclick=recoverAuthoritativeEngine;
};
let operationDepth=0;
// Progress is presented in a sticky, in-flow header. A background engine
// update (including an exclusion editor's blur-triggered graph refresh)
// must not move or replace a control between pointerdown and its click.
// Coalesce only presentation; the engine, queue state and cancellation
// semantics continue immediately. Keyboard activation is unaffected.
const operationActionPointers=new Map();
let operationPresentationFrame=null,operationTouchClickTimer=null;
let pendingOperationPresentation=null,pendingOperationQueuePresentation=null;
function operationPresentationHeld(){
  return operationActionPointers.size>0||operationTouchClickTimer!==null||operationPresentationFrame!==null;
}
function flushOperationPresentation(){
  operationPresentationFrame=null;
  if(operationActionPointers.size||operationTouchClickTimer!==null)return;
  const status=pendingOperationPresentation,queue=pendingOperationQueuePresentation;
  pendingOperationPresentation=null;pendingOperationQueuePresentation=null;
  status?.();queue?.();
}
function presentOperationStatus(render){
  if(operationPresentationHeld()){pendingOperationPresentation=render;return;}
  render();
}
function presentOperationQueue(render){
  if(operationPresentationHeld()){pendingOperationQueuePresentation=render;return;}
  render();
}
function wireOperationPresentation(){
  const schedule=()=>{
    if(!operationActionPointers.size&&operationTouchClickTimer===null&&operationPresentationFrame===null)
      operationPresentationFrame=requestAnimationFrame(flushOperationPresentation);
  };
  const clearTouchWait=()=>{
    if(operationTouchClickTimer!==null)clearTimeout(operationTouchClickTimer);
    operationTouchClickTimer=null;
  };
  window.addEventListener('pointerdown',event=>{
    const target=event.target?.closest?.('button,a[href],input,select,textarea,summary,[role="button"],[role="tab"]');
    if(event.button!==0||!target)return;
    if(operationPresentationFrame!==null){cancelAnimationFrame(operationPresentationFrame);operationPresentationFrame=null;}
    operationActionPointers.set(event.pointerId,target);
  },true);
  const release=event=>{
    const target=operationActionPointers.get(event.pointerId);
    if(!target)return;
    operationActionPointers.delete(event.pointerId);
    if(event.type==='pointerup'&&event.pointerType==='touch'&&target.isConnected){
      const rect=target.getBoundingClientRect();
      if(event.clientX>=rect.left&&event.clientX<=rect.right&&event.clientY>=rect.top&&event.clientY<=rect.bottom){
        // Touch compatibility click may be a separate event dispatched
        // after a rendered frame. Preserve the actual tap target until
        // its native click, not merely pointerup. A bounded escape is
        // solely for a suppressed click (e.g. a native context menu).
        clearTouchWait();
        operationTouchClickTimer=setTimeout(()=>{operationTouchClickTimer=null;schedule();},1000);
      }
    }
    schedule();
  };
  for(const type of ['pointerup','pointercancel','lostpointercapture'])window.addEventListener(type,release,true);
  window.addEventListener('click',()=>{
    if(operationTouchClickTimer!==null){clearTouchWait();schedule();}
  },true);
  const reset=()=>{
    operationActionPointers.clear();
    clearTouchWait();
    if(operationPresentationFrame!==null)cancelAnimationFrame(operationPresentationFrame);
    flushOperationPresentation();
  };
  window.addEventListener('blur',reset);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)reset();});
}
let operationStartedAt=null,operationClockTimer=null;
const operationCancellationTargets=new Set();
// Native promise rejection handlers can settle after the restart itself. Keep
// cancellation outcome separate from the in-flight restart flag.
let operationCancellationStage=null;
let operationCancellationFocus=null;
let operationCancellationMissingCount=0;
const recoveryControlByTarget={completeSurveyStatus:'runCompleteSurveyBtn',surveyBalanceSummary:'runSurveyBalanceBtn',
  professionalSurveyStatus:'runProfessionalSurveyBtn',mappingStatus:'applyMappingBtn',metricGrid:'runCompareBtn',
  obsSpillSummary:'runSpillsBtn',spillRunStatus:'runSpillsBtn',storageSummary:'runStorageBtn',healthBody:'runHealthBtn',
  dwfSummary:'runDwfBtn',workspaceStatus:'downloadReportBtn',dtStatus:'runDetrimentBtn'};
function recoveryRoute(){return JSON.stringify(window.__ICM_PRECISION_WORKBENCH__?.route?.()||null);}
function recoveryOwnsFocus(){
  const active=document.activeElement;
  return !active||active===document.body||active.id==='globalOperationCancel'||active.id==='engineRetryBtn'||
    active.id==='globalCancelAll'||active.id==='globalCancelKeep'||Boolean(active.closest?.('.operation-inline-retry'));
}
function focusLocalRecoveryAction(target,button){
  const context=operationCancellationFocus;
  if(!context||context.route!==recoveryRoute()||context.inlineFocused||!recoveryOwnsFocus()||!button?.getClientRects?.().length)return;
  context.target=target;context.runId=recoveryControlByTarget[target]||null;context.inlineFocused=true;
  button.focus();
}
function returnRecoveryFocus(context){
  if(!context?.runId||context.route!==recoveryRoute()||!recoveryOwnsFocus())return;
  const control=$(context.runId);if(control?.getClientRects?.().length&&!control.disabled)control.focus();
}

const operationRecoveryOwned=new Set(),operationRecoveryAria=new Map();
// Recovery timestamps measure local elapsed time, not an engineering result.
// No inferred percentage or target duration is exposed.
let operationRecoveryTrace=null;
function beginOperationRecovery(kind,total){
  operationRecoveryTrace={kind,total,startedAt:performance.now(),phase:null,phases:[],sources:[],processed:0,restored:0};
}
function recoveryPhase(phase){
  const trace=operationRecoveryTrace;if(!trace)return;
  const now=performance.now();
  if(trace.phase)trace.phases.push({phase:trace.phase,elapsed_ms:Math.max(0,now-trace.phaseStartedAt)});
  trace.phase=phase;trace.phaseStartedAt=now;
  presentRecoveryPhase();
}
function presentRecoveryPhase(){
  const trace=operationRecoveryTrace;if(!trace)return;
  const labels={terminate:'Stopping previous analysis',boot:'Restarting analysis worker',sources:'Restoring sources',interpretations:'Restoring interpretation settings'};
  const detail=trace.phase==='sources'?trace.processed+' of '+trace.total+' sources processed · '+trace.restored+' restored':
    trace.phase==='interpretations'?'Restoring engineer-assigned quantities and units.':'No partial calculation results are published.';
  operationUpdate(labels[trace.phase]||'Restoring analysis worker',null,detail);
}
function recoverySourceDone(started,ok){
  const trace=operationRecoveryTrace;if(!trace)return;
  trace.processed+=1;if(ok)trace.restored+=1;
  trace.sources.push({number:trace.processed,restored:ok,elapsed_ms:Math.max(0,performance.now()-started)});
  presentRecoveryPhase();
}
function finishOperationRecovery(outcome){
  const trace=operationRecoveryTrace;if(!trace)return;
  const now=performance.now();
  if(trace.phase)trace.phases.push({phase:trace.phase,elapsed_ms:Math.max(0,now-trace.phaseStartedAt)});
  diagnostic.lastOperationRecovery={kind:trace.kind,outcome,total_sources:trace.total,processed:trace.processed,restored:trace.restored,
    elapsed_ms:Math.max(0,now-trace.startedAt),phases:trace.phases,sources:trace.sources};
  operationRecoveryTrace=null;
}

let operationCancellationElapsed='00:00';
const operationJobNames={
  boot:'Start analysis worker',addFile:'Restore source file',removeFile:'Remove source file',clear:'Clear analysis cache',
  parse_source:'Read engineering source',parse_detriment_report:'Read detriment report',series_data:'Read time series',
  series_point:'Read recorded sample',set_series_quantity:'Apply series interpretation',compare_series:'Compare observed and modelled series',
  professional_survey_batch_result:'Assess complete survey',professional_flow_survey_result:'Assess selected monitor',
  survey_volume_balance_result:'Calculate survey volume balance',survey_association_result:'Read survey association',
  survey_verification_suitability:'Assess survey suitability',event_response_result:'Assess event response',
  spill_result:'Calculate spills',monthly_spill_volume_result:'Calculate spill volume',storage_result:'Calculate storage',
  network_spill_result:'Calculate network spills',network_common_spill_result:'Compare network spills',
  circular_pipe_capacity:'Calculate pipe capacity',verification_matrix_event:'Calculate verification event',
  verification_event_comparison:'Compare verification event',verification_revision_delta:'Compare verification revisions',
  verification_calibration_diagnostics:'Review calibration diagnostics',validate_verification_snapshot:'Validate verification snapshot',
  detriment_result:'Calculate detriment',detriment_scenario_batch:'Compare detriment scenarios',
  compare_spill_scenarios:'Compare spill scenarios',compare_local_rain_gauges:'Compare rainfall gauges',
  diagnostic_result:'Run engineering diagnostic',data_assessment:'Assess source data',dwf_scaled:'Calculate dry-weather baseline',
  rainfall_event_scaled:'Assess rainfall events',rating_sources_result:'Fit rating curve',inspect_local_series:'Inspect source data',
  review_monitor_channels:'Review monitor channels',review_spill_events:'Review spill events',read_derived_series_record:'Read derived series',
  clear_cache:'Clear analysis cache',drop_cache:'Clear source cache'
};
function operationJobLabel(name){return operationJobNames[String(name)]||'Engineering calculation';}
function operationQueueSummary(){const ready=[...state.files.values()].filter(item=>item.status==='ready').length;return ready+' ready '+(ready===1?'source':'sources')+' · '+engine.queue.length+' waiting';}
function operationElapsed(){
  const seconds=Math.max(0,Math.floor((performance.now()-(operationStartedAt??performance.now()))/1000));
  return String(Math.floor(seconds/60)).padStart(2,'0')+':'+String(seconds%60).padStart(2,'0');
}
function updateOperationClock(){
  const el=document.getElementById('globalOperationElapsed');
  if(el)el.textContent='Elapsed '+operationElapsed();
}
function operationRecoveryControls(){
  const ids=['applyMappingBtn','refreshGraphBtn','runCompareBtn','runSpillsBtn','runStorageBtn','runCompleteSurveyBtn','runProfessionalSurveyBtn','runSurveyBalanceBtn','surveyMonthlyPdfBtn','runDetrimentBtn','downloadReportBtn','downloadFourPeriodBtn'];
  return ids.map(id=>$(id)).filter(el=>el&&'disabled' in el);
}
function lockOperationRecoveryControls(){
  document.body?.classList?.add('operation-restoring');
  for(const el of operationRecoveryControls()){
    if(!operationRecoveryAria.has(el))operationRecoveryAria.set(el,el.getAttribute('aria-disabled'));
    el.setAttribute('aria-disabled','true');
    if(!el.disabled){el.disabled=true;operationRecoveryOwned.add(el);}
  }
}
// Route-specific finally blocks may otherwise re-enable their run control while
// the authoritative worker is still loading/replaying sources.
function finishNativeRunControl(el){
  if(!el)return;
  if(cancellingOperation||document.body?.classList?.contains('operation-restoring')){
    el.disabled=true;operationRecoveryOwned.add(el);
    if(!operationRecoveryAria.has(el))operationRecoveryAria.set(el,el.getAttribute('aria-disabled'));
    el.setAttribute('aria-disabled','true');
  }else el.disabled=false;
}
function releaseOperationRecoveryControls(){
  document.body?.classList?.remove('operation-restoring');
  for(const [el,prior] of operationRecoveryAria){
    if(prior===null)el.removeAttribute('aria-disabled');else el.setAttribute('aria-disabled',prior);
    if(el.isConnected&&operationRecoveryOwned.has(el))el.disabled=false;
  }
  operationRecoveryAria.clear();operationRecoveryOwned.clear();
  window.__ICM_WORKBENCH__?.workflow26?.render?.();
}
function cancellationScope(){
  const queue=engine.queueSnapshot();
  const imports=[...state.files.values()].filter(item=>TRANSIENT_SOURCE_STATUSES.has(item.status)).map(item=>item.id);
  return {running:queue.running?.id||null,waiting:queue.waiting.map(job=>job.id),imports};
}
function requestCancelOperation(){
  if(cancellingOperation)return;
  let dialog=$('globalCancelDialog');
  if(!dialog){
    dialog=document.createElement('dialog');dialog.id='globalCancelDialog';dialog.className='operation-cancel-sheet';
    dialog.setAttribute('aria-labelledby','globalCancelTitle');dialog.setAttribute('aria-describedby','globalCancelScope globalCancelConsequence');
    dialog.innerHTML='<h2 id="globalCancelTitle">Cancel running and queued analysis</h2><p id="globalCancelScope"></p><p id="globalCancelConsequence">All running and queued native analysis will stop. Pending source imports will be removed and can be re-added later. The worker restarts and restores ready sources; this may take a minute or longer. No partial results are kept. Previous results stay Current only if their inputs are unchanged; otherwise they are Stale.</p><p id="globalCancelChanged" role="status"></p><div class="actions"><button class="btn" type="button" id="globalCancelKeep" autofocus>Keep running</button><button class="btn" type="button" id="globalCancelAll">Cancel all</button></div>';
    document.body.appendChild(dialog);
    dialog.querySelector('#globalCancelKeep').onclick=()=>dialog.close();
    dialog.addEventListener('close',()=>{const button=$('globalOperationCancel');if(button&&button.getClientRects().length&&!button.disabled)button.focus({preventScroll:true});});
  }
  const refresh=()=>{
    const scope=cancellationScope();
    dialog.dataset.scope=JSON.stringify(scope);
    $('globalCancelScope').textContent=(scope.running?'1 running':'0 running')+' · '+scope.waiting.length+' waiting · '+scope.imports.length+' pending source import'+(scope.imports.length===1?'':'s');
  };
  refresh();$('globalCancelChanged').textContent='';
  dialog.querySelector('#globalCancelAll').onclick=()=>{
    if(dialog.dataset.scope!==JSON.stringify(cancellationScope())){
      refresh();$('globalCancelChanged').textContent='Work has changed. Review the revised scope before cancelling.';return;
    }
    dialog.close();void cancelCurrentOperation();
  };
  if(!dialog.open)dialog.showModal();
  $('globalCancelKeep').focus({preventScroll:true});
}
function hideOperationPresentation(){
  // Once all guarded work and the native queue have settled, do not let a
  // future background worker restart inherit this cancellation outcome.
  if(operationCancellationStage==='ready')operationCancellationStage=null;
  document.body?.classList?.remove('operation-busy');
  if(operationClockTimer!==null){window.clearInterval?.(operationClockTimer);operationClockTimer=null;}
  operationStartedAt=null;
  if($('globalCancelDialog')?.open)$('globalCancelDialog').close();
  presentOperationStatus(()=>{
    const root=document.getElementById('globalOperation');if(root)root.hidden=true;
  });
}

function operationLabel(target){
  const labels={
    poolSummary:'Loading and parsing source data',
    mappingStatus:'Updating mapped graph',
    metricGrid:'Running model verification',
    ratingSummary:'Fitting hydraulic diagnostic',
    dwfSummary:'Calculating dry-weather baseline',
    rainEventSummary:'Assessing rainfall events',
    healthBody:'Assessing survey data',
    obsSpillSummary:'Calculating spill assessment',
    storageSummary:'Calculating storage diagnostic',
    workspaceStatus:'Preparing workspace / report',
    surveyAssociationStatus:'Reading survey configuration',
    completeSurveyStatus:'Running complete survey assessment',
    surveyBalanceSummary:'Calculating flow continuity diagnostic',
    professionalSurveyStatus:'Running professional survey assessment',
  };
  return labels[target]||'Processing engineering workflow';
}
function ensureOperationOverlay(){
  let root=document.getElementById('globalOperation');
  if(root)return root;
  root=document.createElement('div');
  root.id='globalOperation';
  root.className='global-operation';
  root.hidden=true;
  root.innerHTML='<div class="global-operation-card"><span class="global-operation-spinner" aria-hidden="true"></span><div class="global-operation-copy"><div class="global-operation-heading"><strong id="globalOperationTitle" role="status">Processing…</strong><span id="globalOperationElapsed" aria-hidden="true">Elapsed 00:00</span></div><span id="globalOperationDetail">Please wait while the current operation completes.</span><div class="global-operation-track"><span id="globalOperationBar"></span></div><details class="operation-tasks"><summary>Process queue</summary><div id="operationQueue" role="list"></div></details></div><button type="button" class="btn quiet global-operation-cancel" id="globalOperationCancel">Cancel running</button></div>';
  // Keep progress in the existing sticky shell header, rather than
  // veiling the engineering canvas. The body fallback is only for the
  // startup shell if the header is not present.
  const header=document.querySelector('.topbar');
  if(header)root.classList.add('global-operation-inline');
  (header||document.body).appendChild(root);
  root.querySelector('#globalOperationCancel')?.addEventListener('click',requestCancelOperation);
  root.querySelector('#operationQueue')?.addEventListener('click',event=>{
    const button=event.target.closest('[data-prioritise-job]');
    if(button)engine.prioritise(button.dataset.prioritiseJob);
    const cancel=event.target.closest('[data-cancel-job]');
    if(cancel)engine.cancelQueued(cancel.dataset.cancelJob);
  });
  return root;
}
function operationUpdate(title,progress=null,detail='Please wait before starting another operation.',queueSummary=false){
  const root=ensureOperationOverlay();
  document.body.classList.add('operation-busy');
  if(operationStartedAt===null){operationStartedAt=performance.now();if(typeof window.setInterval==='function')operationClockTimer=window.setInterval(updateOperationClock,1000);}
  presentOperationStatus(()=>{
    updateOperationClock();
    root.hidden=false;
    const titleEl=document.getElementById('globalOperationTitle');
    const detailEl=document.getElementById('globalOperationDetail');
    const bar=document.getElementById('globalOperationBar');
    if(titleEl)titleEl.textContent=title||'Processing…';
    if(detailEl){
      detailEl.dataset.queueSummary=queueSummary?'1':'0';
      detailEl.textContent=queueSummary?operationQueueSummary():detail||'Please wait before starting another operation.';
    }
    if(bar){
      if(progress===null||progress===undefined||!Number.isFinite(Number(progress))){
        bar.classList.add('indeterminate');
        bar.style.width='38%';
      }else{
        bar.classList.remove('indeterminate');
        bar.style.width=`${Math.max(0,Math.min(100,Number(progress)))}%`;
      }
    }
  });
}
function operationBegin(target){
  operationDepth+=1;
  operationUpdate(operationLabel(target),null);
}
function operationEnd(){
  operationDepth=Math.max(0,operationDepth-1);
  if(operationDepth)return;
  if(engine?.active){operationUpdate(operationJobLabel(engine.active.label),null,'',true);return;}
  hideOperationPresentation();
}
async function operationPaint(){await new Promise(resolve=>requestAnimationFrame(()=>resolve()));}
function conciseErrorMessage(error){
  const raw=String(error?.message??error??'Operation failed.').trim();
  const lines=raw.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
  const tagged=[...lines].reverse().find(line=>/^(?:ValueError|TypeError|RuntimeError|KeyError|AssertionError|Error):\s*/.test(line));
  let message=tagged?tagged.replace(/^(?:ValueError|TypeError|RuntimeError|KeyError|AssertionError|Error):\s*/,''):'';
  if(!message){
    message=[...lines].reverse().find(line=>!/^Traceback\b/.test(line)&&!/^File\s+/.test(line)&&!/^at\s+/.test(line))||raw;
  }
  return message.length>900?message.slice(0,897)+'…':message;
}
function operationPriorResultState(target){
  const wb=window.__ICM_WORKBENCH__,survey=wb?.survey;
  if(target==='completeSurveyStatus'&&survey)return !survey.batch?'No previous assessment.':wb.surveyFresh('complete')?'Previous assessment remains Current.':'Previous assessment is Stale.';
  if(target==='surveyBalanceSummary'&&survey)return !survey.balance?'No previous balance.':wb.surveyFresh('balance')?'Previous balance remains Current.':'Previous balance is Stale.';
  return 'Check the existing result state before exporting.';
}
function operationCancelledStatus(target,stage){
  const el=$(target);if(!el)return;
  const text=stage==='restoring'?'Run cancelled. Restoring the analysis worker; no new results.':
    stage==='failed'?(operationCancellationMissingCount?'Run cancelled. Worker ready, but '+operationCancellationMissingCount+' source(s) not restored. No new results.':'Run cancelled. Worker recovery failed. No new results.'):
    'Run cancelled after '+operationCancellationElapsed+'. No new results. '+operationPriorResultState(target);
  if(stage==='failed'){
    el.innerHTML='<div class="operation-cancelled operation-failure"><span role="alert">'+esc(text)+'</span><button type="button" class="btn operation-inline-retry">Retry Python</button></div>';
    const retry=el.querySelector?.('.operation-inline-retry');
    if(retry){retry.onclick=recoverAuthoritativeEngine;focusLocalRecoveryAction(target,retry);}
  }else el.innerHTML='<div class="operation-cancelled" role="status">'+esc(text)+'</div>';
}
const showError=(target,message)=>{
  const raw=String(message?.message??message??'Operation failed.');
  if(operationCancellationStage&&raw.includes('Operation cancelled; analysis worker is restarting')){
    if(operationCancellationStage!=='ready')operationCancellationTargets.add(target);
    operationCancelledStatus(target,operationCancellationStage);return;
  }
  const display=conciseErrorMessage(message);
  const el=$(target);if(el)el.innerHTML=`<div class="operation-failure" role="alert"><strong>Operation failed:</strong> ${esc(display)}</div>`;
  diagnostic.errors.push({time:new Date().toISOString(),target,message:raw,display_message:display});
  console.error(raw);
};
async function guarded(target,fn){
  if(window.HBWorkspaceSession?.locked()||cancellingOperation||document.body?.classList?.contains('operation-restoring'))return null;
  const view=browserWorkspaceEpoch,worker=engine;
  operationBegin(target);
  try{
    await operationPaint();
    if(view!==browserWorkspaceEpoch||worker!==engine)return null;
    return await fn();
  }catch(err){
    if(view===browserWorkspaceEpoch&&worker===engine)showError(target,err?.message||err);
    return null;
  }finally{
    operationEnd();
  }
}

class BrowserFastPathEngine {
  constructor(requestTimeoutMs=60000){
    this.worker=null;this.sequence=0;this.pending=new Map();this.requestTimeoutMs=requestTimeoutMs;this.disabledError=null;
  }
  _disable(error){
    const failure=error instanceof Error?error:new Error(String(error||'FastPath preview worker failed.'));
    const worker=this.worker;this.worker=null;this.disabledError=failure;
    try{if(worker)worker.terminate();}catch{}
    const entries=[...this.pending.values()];this.pending.clear();
    for(const entry of entries)entry.reject(failure);
  }
  _spawn(){
    if(this.worker)return;
    if(this.disabledError)throw this.disabledError;
    if(typeof Worker!=='function')throw new Error('Web Workers are not available in this browser.');
    this.worker=new Worker('assets/fastpath-worker.js?v='+encodeURIComponent(buildToken));
    this.worker.addEventListener('message',event=>{
      const message=event.data||{},entry=this.pending.get(message.id);
      if(!entry)return;
      this.pending.delete(message.id);
      if(message.ok)entry.resolve(message.result);
      else entry.reject(new Error(message.error||'FastPath preview worker failed.'));
    });
    this.worker.addEventListener('error',event=>{
      this._disable(new Error(event&&event.message||'FastPath preview worker failed.'));
    });
  }
  _request(type,payload={},transfer=[]){
    this._spawn();
    const id='fastpath-'+(++this.sequence);
    return new Promise((resolve,reject)=>{
      let timer=null,settled=false;
      const finish=(fn,value)=>{
        if(settled)return;
        settled=true;if(timer!==null)clearTimeout(timer);fn(value);
      };
      this.pending.set(id,{resolve:value=>finish(resolve,value),reject:error=>finish(reject,error)});
      timer=setTimeout(()=>{
        if(!this.pending.has(id))return;
        this._disable(new Error('FastPath preview worker timed out; continuing without preview.'));
      },this.requestTimeoutMs);
      try{this.worker.postMessage({id:id,type:type,...payload},transfer);}
      catch(error){this.pending.delete(id);finish(reject,error);}
    });
  }
  async parse(item,buffer,maxPoints=15000){
    const copy=buffer.slice(0);
    return this._request('parse',{name:item.file.name,bytes:copy,maxPoints:maxPoints},[copy]);
  }
  terminate(){
    if(this.worker)this.worker.terminate();
    this.worker=null;this.disabledError=null;
    for(const [,entry] of this.pending)entry.reject(new Error('FastPath worker restarted.'));
    this.pending.clear();
  }
}
class BrowserPythonEngine {
  constructor({detached=false}={}){
    this.detached=detached;
    this.worker=null;
    this.ready=false;
    this.sequence=0;
    this.pending=new Map();
    this.booting=null;
    this.queue=[];
    this.active=null;
    this.sourceRevision=0;
  }
  queueSnapshot(){return {running:this.active?{id:this.active.id,label:this.active.label}:null,waiting:this.queue.map(job=>({id:job.id,label:job.label,priority:job.priority}))};}
  _independent(job){return job?.message?.type==='call'&&!['parse_source','set_series_quantity','clear_cache','drop_cache'].includes(job.message.name);}
  _renderQueue(){
    if(this.detached||this!==engine)return;
    diagnostic.processQueue=this.queueSnapshot();
    if(this.active&&operationDepth===0&&typeof document.createElement==='function')operationUpdate(operationJobLabel(this.active.label),null,'',true);
    if(!this.active&&!this.queue.length&&operationDepth===0){
      hideOperationPresentation();
    }
    presentOperationQueue(()=>{
      const detail=document.getElementById('globalOperationDetail');
      if(detail?.dataset.queueSummary==='1')detail.textContent=operationQueueSummary();
      const el=document.getElementById('operationQueue');
      if(el)el.innerHTML=(this.active?'<div role="listitem">Running: '+esc(operationJobLabel(this.active.label))+'</div>':'')+
        this.queue.map(job=>'<div role="listitem">Waiting: '+esc(operationJobLabel(job.label))+
          (this._independent(job)?' <button type="button" class="btn quiet" data-prioritise-job="'+esc(job.id)+'">Run next</button> <button type="button" class="btn quiet" data-cancel-job="'+esc(job.id)+'">Cancel</button>':' · required preparation')+'</div>').join('')||'<div>No pending calculations.</div>';
    });
  }
  prioritise(id){
    const job=this.queue.find(item=>item.id===id);
    if(!this._independent(job)||this.queue.some(item=>item!==job&&!this._independent(item)))return false;
    job.priority=100;
    this.queue.sort((a,b)=>b.priority-a.priority||a.order-b.order);
    this._renderQueue();return true;
  }
  cancelQueued(id){
    const index=this.queue.findIndex(job=>job.id===id);
    if(index<0||!this._independent(this.queue[index]))return false;
    const [job]=this.queue.splice(index,1);
    this.pending.delete(id);
    job.reject(new Error('Queued analysis cancelled.'));
    this._renderQueue();return true;
  }
  _dispatch(){
    if(this.active||!this.queue.length||!this.worker)return;
    const job=this.queue.shift();this.active=job;this._renderQueue();
    try{this.worker.postMessage(job.message,job.transfer);}
    catch(error){this.pending.delete(job.id);this.active=null;job.reject(error);this._renderQueue();this._dispatch();}
  }
  _spawn(){
    if(typeof Worker!=='function')throw new Error('Web Workers are not available in this browser.');
    this.worker=new Worker(`assets/analysis-worker.js?v=${encodeURIComponent(buildToken)}`);
    const spawnedWorker=this.worker;
    this.worker.addEventListener('message',event=>{if(this.worker===spawnedWorker)this._message(event.data||{});});
    this.worker.addEventListener('error',event=>{
      if(this.worker!==spawnedWorker)return;
      const message=event?.message||'Python analysis worker failed.';
      if(!this.detached)diagnostic.errors.push({time:new Date().toISOString(),target:'analysis-worker',message});
      for(const [,entry] of this.pending)entry.reject(new Error(message));
      this.pending.clear();
      this.queue=[];this.active=null;this._renderQueue();
      this.ready=false;
      if(!this.detached){
        diagnostic.status='failed';
        setEngineStatus('Advanced analysis unavailable: '+message,'error');
      }
    });
  }
  _message(message){
    if(message.type==='progress'){
      if(this.detached)return;
      diagnostic.worker={stage:message.stage,progress:message.percent,detail:message.detail,time:new Date().toISOString()};
      if(operationDepth>0&&message.stage!=='Analysis complete'){
        if(operationRecoveryTrace)presentRecoveryPhase();
        else if(message.stage==='Running analysis')operationUpdate(operationJobLabel(this.active?.label||message.detail),null,'',true);
        else operationUpdate(message.stage,message.percent,message.detail||'Engineering calculation is running off the UI thread.');
      }
      return;
    }
    if(message.type!=='result')return;
    const entry=this.pending.get(message.id);
    if(!entry)return;
    this.pending.delete(message.id);
    if(this.active?.id===message.id)this.active=null;
    if(message.ok)entry.resolve(message.result);
    else entry.reject(new Error(message.error||'Python analysis worker operation failed.'));
    this._renderQueue();this._dispatch();
  }
  _request(type,payload={},transfer=[],priority=20,label=type){
    if(!this.worker)throw new Error('Python analysis worker has not started.');
    if(['addFile','removeFile','clear'].includes(type)||
      ['parse_source','parse_detriment_report','set_series_quantity','clear_cache','drop_cache'].includes(payload.name))
      this.sourceRevision++;
    const id=`analysis-${++this.sequence}`;
    return new Promise((resolve,reject)=>{
      this.pending.set(id,{resolve,reject,type});
      this.queue.push({id,message:{id,type,...payload},transfer,priority,label,order:this.sequence,reject});
      this.queue.sort((a,b)=>b.priority-a.priority||a.order-b.order);
      this._renderQueue();this._dispatch();
    });
  }
  async boot(){
    if(this.ready)return {ready:true,manifestCount:diagnostic.manifestCount,execution:'web-worker'};
    if(this.booting)return this.booting;
    this._spawn();
    const booting=this._request('boot').then(info=>{
      if(!this.detached){
        diagnostic.execution='web-worker';
        diagnostic.manifestCount=Number(info?.manifestCount||0);
        diagnostic.workerBuildToken=info?.buildToken||null;
      }
      if(info?.buildToken&&info.buildToken!==buildToken){
        throw new Error(`Worker asset version mismatch: page ${buildToken}, worker ${info.buildToken}.`);
      }
      this.ready=true;
      if(!this.detached)diagnostic.status='ready';
      return info;
    }).finally(()=>{if(this.booting===booting)this.booting=null;});
    this.booting=booting;
    return this.booting;
  }
  async addFile(item,bytes=null){
    if(!this.ready)throw new Error('Reference Python worker is not ready.');
    const payload=bytes instanceof Uint8Array?bytes:new Uint8Array(await item.file.arrayBuffer());
    const buffer=payload.byteOffset===0&&payload.byteLength===payload.buffer.byteLength?payload.buffer:payload.slice().buffer;
    return this._request('addFile',{path:item.virtualPath,bytes:buffer},[buffer]);
  }
  async removeFile(path){
    if(!this.ready)return true;
    return this._request('removeFile',{path:String(path||'')});
  }
  async call(name,args={},module='python_bridge',priority='normal'){
    if(!this.ready)throw new Error('Reference Python worker is not ready.');
    if(!['python_bridge','advanced_bridge'].includes(module))throw new Error('Unsupported browser bridge.');
    const detached=this.detached,view=browserWorkspaceEpoch,worker=this.worker;
    if(!detached&&this!==engine)throw Error('Workspace changed before the analysis request started.');
    const value=await this._request('call',{name,args,module},[],priority==='background'?0:20,name);
    if(!detached&&(this!==engine||view!==browserWorkspaceEpoch||worker!==this.worker))
      throw Error('Workspace changed before the analysis result was applied.');
    return value;
  }
  async clear(){if(this.ready)return this._request('clear');return true;}
  async restart(items=[],progress=null){
    progress?.phase('terminate');
    this.terminate('Operation cancelled; analysis worker is restarting.');
    progress?.phase('boot');
    const info=await this.boot();
    if(items.length)progress?.phase('sources');
    for(const item of items){
      if(!item?.file||item.status!=='ready')continue;
      const started=performance.now();
      try{
        const bytes=new Uint8Array(await item.file.arrayBuffer());
        await this.addFile(item,bytes);
        progress?.sourceDone(started,true);
      }catch(error){progress?.sourceDone(started,false);throw error;}
    }
    return info;
  }
  terminate(reason='Analysis worker restarted.'){
    if(this.worker)this.worker.terminate();
    this.worker=null;
    this.ready=false;
    this.booting=null;
    for(const [,entry] of this.pending)entry.reject(new Error(reason));
    this.pending.clear();
    this.queue=[];this.active=null;this._renderQueue();
  }
}
let browserWorkspaceEpoch=0;
let engine=new BrowserPythonEngine();
function workspaceViewAuthority({transport=true}={}){
  const worker=engine, instance=worker.worker, epoch=browserWorkspaceEpoch;
  const session=window.HBWorkspaceSession, generation=session?.generation();
  return {worker,current:()=>worker===engine&&epoch===browserWorkspaceEpoch&&
    session?.generation()===generation&&session?.currentView?.()!==false&&(!transport||worker.worker===instance)};
}
function workspaceJobSlot(){
  let owner;
  return {
    start(view=workspaceViewAuthority()){
      const job={worker:view.worker,owns:()=>owner===job,current:()=>owner===job&&view.current(),
        finish(){if(owner===job){owner=null;return true;}return false;}};
      owner=job;
      return job;
    },
    clear(){owner=null;},
  };
}
const fastpathEngine=new BrowserFastPathEngine();
let engineBootPromise=null;
let sourceImportEpoch=0;
const TRANSIENT_SOURCE_STATUSES=new Set(['reading','preview-ready','waiting-engine','validating','restoring']);
function invalidatePendingSourceImports(){
  sourceImportEpoch+=1;
  fastpathEngine.terminate();
  diagnostic.fastpathActiveSourceId=null;
  window.ICMFastPath?.clear?.();
  let dropped=0;
  for(const [id,item] of state.files){
    if(TRANSIENT_SOURCE_STATUSES.has(item.status)){state.files.delete(id);dropped+=1;}
  }
  return dropped;
}
async function bootAuthoritativeEngine(){
  try{
    const info=await engine.boot();
    diagnostic.engineReadyAt=performance.now();
    setEngineStatus('Advanced analysis ready · authoritative Python engine','ready');
    if($('footerBuild'))$('footerBuild').textContent='Reference engine: Python via Pyodide 0.29.4 Web Worker · '+Number(info&&info.manifestCount||0)+' modules · FastPath preview worker';
    window.ICMProjectRegistry?.render();
    return info;
  }catch(err){
    diagnostic.status='failed';
    diagnostic.errors.push({time:new Date().toISOString(),target:'engine',message:String(err&&err.message||err)});
    console.error(err);
    setEngineStatus('Advanced analysis unavailable: '+String(err&&err.message||err),'error');
    throw err;
  }
}
function ensureEngineBoot(){
  if(!engineBootPromise){
    diagnostic.status='booting';
    setEngineStatus('Initialising advanced analysis…','booting');
    engineBootPromise=bootAuthoritativeEngine();
  }
  return engineBootPromise;
}
let engineRecoveryPromise=null;
async function restoreSeriesInterpretations(){
  for(const [key,quantity] of state.seriesQuantityOverrides.entries()){
    const mapped=mappingObject(key);
    if(mapped&&quantity)await applySeriesQuantityOverride(key,String(quantity).toLowerCase(),{refresh:false,unit:state.seriesUnitOverrides.get(key)||null});
  }
  for(const [key,unit] of state.seriesUnitOverrides.entries()){
    if(state.seriesQuantityOverrides.has(key))continue;
    const mapped=mappingObject(key);
    if(mapped)await applySeriesQuantityOverride(key,seriesQuantity(mapped.item,mapped.col),{refresh:false,unit});
  }
}
async function recoverAuthoritativeEngine(){
  if(engineRecoveryPromise)return engineRecoveryPromise;
  const recoveryFocus=operationCancellationStage==='failed'&&recoveryOwnsFocus()?operationCancellationFocus:null;
  if(recoveryFocus)recoveryFocus.inlineFocused=false;
  operationCancellationMissingCount=0;
  // Keep file objects, IDs, mappings and saved interpretations. A failed boot
  // can leave display-only or waiting sources as well as authoritative files.
  sourceImportEpoch+=1;
  if(operationCancellationStage==='failed'){
    operationCancellationStage='restoring';
    for(const target of operationCancellationTargets)operationCancelledStatus(target,'restoring');
  }
  const items=[...state.files.values()].filter(item=>item.file&&(item.status==='ready'||item.status==='preview-only'||TRANSIENT_SOURCE_STATUSES.has(item.status)||item.advancedUnavailable||item.recoveryFailed));
  for(const item of items)item.status='restoring';
  operationDepth+=1;setEngineStatus('Reloading Python…','booting');
  operationUpdate('Reloading Python',null,'Restoring uploaded sources and interpretation settings.');
  beginOperationRecovery('manual-retry',items.length);
  const work=(async()=>{
    const info=await engine.restart([],{phase:recoveryPhase,sourceDone:recoverySourceDone});
    recoveryPhase('sources');
    let failedSources=0;
    for(const item of items){
      if(state.files.get(item.id)!==item)continue;
      const started=performance.now();
      try{
        await engine.addFile(item);
        item.parsed=item.reportKind?await engine.call('parse_detriment_report',{path:item.virtualPath,report_kind:item.reportKind},'advanced_bridge'):await engine.call('parse_source',{path:item.virtualPath});
        item.status='ready';item.error=null;item.advancedUnavailable=false;item.recoveryFailed=false;item._buffer=null;
        recoverySourceDone(started,true);
      }catch(error){item.status='error';item.error=String(error?.message||error);item.advancedUnavailable=!engine.ready;item.recoveryFailed=true;failedSources+=1;recoverySourceDone(started,false);}
    }
    if(!engine.ready)throw new Error('Python worker failed while restoring sources. Retry again.');
    recoveryPhase('interpretations');
    await restoreSeriesInterpretations();
    finishOperationRecovery(failedSources?'partial':'ready');
    diagnostic.status='ready';diagnostic.engineReadyAt=performance.now();
    releaseOperationRecoveryControls();
    if(failedSources)setEngineStatus('Analysis worker ready — some sources not restored','error',failedSources+' source(s) could not be restored. Inspect the source errors; Retry Python will retry the same local sources.');
    else setEngineStatus('Advanced analysis ready · authoritative Python engine','ready');
    renderPool();renderSeriesOptions();notifySourcePoolChanged(failedSources?'engine-recovery-partial':'engine-recovered');
    if(operationCancellationStage==='restoring'){
      operationCancellationStage=failedSources?'failed':'ready';
      operationCancellationMissingCount=failedSources;
      for(const target of operationCancellationTargets)operationCancelledStatus(target,operationCancellationStage);
      if(!failedSources)operationCancellationTargets.clear();
    }
    if(failedSources)$('poolSummary').textContent+=` · ${failedSources} source(s) could not be restored; inspect source errors.`;
    if(!failedSources)returnRecoveryFocus(recoveryFocus);
    return info;
  })();
  engineBootPromise=work;
  engineRecoveryPromise=work.catch(error=>{
    engineBootPromise=null;diagnostic.status='failed';finishOperationRecovery('failed');
    if(operationCancellationStage==='restoring'){
      operationCancellationStage='failed';
      for(const target of operationCancellationTargets)operationCancelledStatus(target,'failed');
    }
    setEngineStatus('Engine restart failed — sources not yet restored','error',String(error?.message||error));
    diagnostic.errors.push({time:new Date().toISOString(),target:'engine-recovery',message:String(error?.message||error)});
    return null;
  }).finally(()=>{engineRecoveryPromise=null;operationEnd();});
  return engineRecoveryPromise;
}
let cancellingOperation=false;
async function cancelCurrentOperation(){
  if(cancellingOperation)return;
  operationCancellationElapsed=operationElapsed();
  operationCancellationTargets.clear();
  operationCancellationFocus={route:recoveryRoute(),target:null,runId:null,inlineFocused:false};
  operationCancellationMissingCount=0;
  operationCancellationStage='restoring';
  cancellingOperation=true;
  lockOperationRecoveryControls();
  operationDepth+=1;
  const button=document.getElementById('globalOperationCancel');
  if(button)button.disabled=true;
  operationUpdate('Cancelling operation…',null,'Restarting the isolated analysis worker and restoring authoritative-ready source files.');
  const droppedPending=invalidatePendingSourceImports();
  try{
    const readyItems=[...state.files.values()].filter(item=>item.status==='ready'&&item.file);
    beginOperationRecovery('cancel',readyItems.length);
    const restartPromise=engine.restart(readyItems,{phase:recoveryPhase,sourceDone:recoverySourceDone}).then(async info=>{
      recoveryPhase('interpretations');
      await restoreSeriesInterpretations();
      finishOperationRecovery('ready');
      return info;
    });
    engineBootPromise=restartPromise;
    const info=await restartPromise;
    diagnostic.status='ready';
    diagnostic.engineReadyAt=performance.now();
    releaseOperationRecoveryControls();
    operationCancellationStage='ready';
    for(const target of operationCancellationTargets)operationCancelledStatus(target,'ready');
    operationCancellationTargets.clear();
    setEngineStatus('Reference Python worker ready · files remain local','ready');
    if($('footerBuild'))$('footerBuild').textContent=`Reference engine: Python via Pyodide 0.29.4 Web Worker · ${Number(info?.manifestCount||0)} modules · FastPath preview worker`;
    if(droppedPending){
      renderPool();
      renderSeriesOptions();
      notifySourcePoolChanged('cancel-pending-import');
    }
  }catch(err){
    engineBootPromise=null;
    diagnostic.status='failed';finishOperationRecovery('failed');
    diagnostic.errors.push({time:new Date().toISOString(),target:'analysis-worker-restart',message:String(err?.message||err)});
    operationCancellationStage='failed';
    setEngineStatus('Engine restart failed — sources not yet restored','error',String(err?.message||err));
    for(const target of operationCancellationTargets)operationCancelledStatus(target,'failed');
  }finally{
    cancellingOperation=false;
    if(button)button.disabled=false;
    operationEnd();
  }
}

async function sha256Bytes(buffer){const digest=await crypto.subtle.digest('SHA-256',buffer);return[...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,'0')).join('');}
async function sha256(file){return sha256Bytes(await file.arrayBuffer());}
function mappingObject(v){const[id,col]=parseSourceKey(v);const item=state.files.get(id);return item?{id,col,item}:null;}
function currentModels(){return state.mapping.models.map(mappingObject).filter(Boolean);}
function allSeries(){
  const registry=window.ICMProjectRegistry;
  if(registry){
    const rows=registry.listSeries().map(series=>{
      const item=state.files.get(series.sourceId);
      return item?{item,col:series.column,key:series.key,label:item.nameCollision?seriesLabel(item,series.column):series.label,quantity:series.quantity,unit:series.unit,role:series.role,assetId:series.assetId}:null;
    }).filter(Boolean);
    if(rows.length)return rows;
  }
  const out=[];
  for(const item of state.files.values()){
    if(item.status!=='ready'||item.parsed?.metadata?.source_kind==='detriment_report')continue;
    for(const col of item.parsed.columns||[]){
      if(isAuxiliarySeries(item,col))continue;
      out.push({item,col,key:sourceKey(item.id,col),label:seriesLabel(item,col),quantity:seriesQuantity(item,col),unit:seriesUnit(item,col)});
    }
  }
  return out;
}
function setOptions(select,all,{none=false,preserve=true}={}){const prev=preserve?select.value:'';select.innerHTML=(none?'<option value="">None</option>':'<option value="">Select…</option>')+all.map(s=>`<option value='${esc(s.key)}'>${esc(s.label)}</option>`).join('');if([...select.options].some(o=>o.value===prev))select.value=prev;}

// The picker represents a native FDV source; its channels remain independently
// addressable by the calculation engine and the dedicated diagnostic selectors.
function sourcePickerSeries(all,preferredKeys=[]){
  const seen=new Set(),out=[];
  for(const series of all){
    if(series.item.parsed?.format!=='fdv_ascii'){out.push(series);continue;}
    if(seen.has(series.item.id))continue;
    seen.add(series.item.id);
    const channels=all.filter(s=>s.item.id===series.item.id);
    const selected=channels.find(s=>preferredKeys.includes(s.key))||channels.find(s=>s.quantity==='depth')||series;
    const names={flow:'Flow',depth:'Depth',level:'Level',velocity:'Velocity'};
    const quantities=[...new Set(channels.map(channel=>channel.quantity))];
    const caption=['flow','depth','level','velocity'].filter(quantity=>quantities.includes(quantity)).map(quantity=>names[quantity]).join(' / ');
    out.push({...selected,label:sourceDisplayLabel(series.item)+' · FDV ('+caption+')'});
  }
  return out;
}
function refreshDiagnosticSelectors(all=allSeries()){
  const quantity=s=>String(seriesQuantity(s.item,s.col)||s.quantity||'').toLowerCase();
  const modelKeys=new Set([...orderedSelectedModelKeys(),...(state.mapping.models||[])]);
  const modelIds=new Set([...modelKeys].map(mappingObject).filter(Boolean).map(s=>s.item.id));
  for(const s of all)if(s.role==='modelled'||s.role==='model')modelIds.add(s.item.id);
  const observedKey=$('observedSelect')?.value||state.mapping.observed;
  const observed=mappingObject(observedKey);
  const observedPool=all.filter(s=>s.key===observedKey||(!modelKeys.has(s.key)&&(s.item.id===observed?.item.id||(!modelIds.has(s.item.id)&&s.role==='observed'))));
  // Every loaded source remains available for explicit model selection, including
  // CSVs whose default registry role is observed. Do not infer a role from names.
  const modelPool=all.filter(s=>s.item.id!==observed?.item.id||modelKeys.has(s.key)||s.role==='modelled'||s.role==='model'||(s.item.parsed?.format==='fdv_ascii'&&modelIds.has(s.item.id)));
  for(const [id,pool,q] of [['ratingObsDepth',observedPool,'vertical'],['ratingObsFlow',observedPool,'flow'],['ratingModelDepth',modelPool,'vertical'],['ratingModelFlow',modelPool,'flow']]){
    const choices=pool.filter(s=>q==='vertical'?['depth','level'].includes(quantity(s)):quantity(s)==='flow');
    choices.sort((a,b)=>Number(modelIds.has(b.item.id))-Number(modelIds.has(a.item.id)));
    setOptions($(id),choices);
  }
}

const advancedSelectionTouched=new Set();
function preferAdvanced(id,all,predicate){
  const select=$(id);
  if(!select||advancedSelectionTouched.has(id)||select.value)return;
  const series=all.find(s=>predicate(s)&&[...select.options].some(option=>option.value===s.key));
  if(series)select.value=series.key;
}

function orderedSelectedModelKeys(){
  const selected=[...($('modelSelect')?.selectedOptions||[])].map(option=>option.value).filter(Boolean);
  const selectedSet=new Set(selected);
  state.seriesSemanticsModelOrder=(state.seriesSemanticsModelOrder||[]).filter(key=>selectedSet.has(key));
  for(const key of selected)if(!state.seriesSemanticsModelOrder.includes(key))state.seriesSemanticsModelOrder.push(key);
  return [...state.seriesSemanticsModelOrder];
}
function seriesSemanticsRowsFor(keys,roleFor){
  const rows=[],seen=new Set();
  for(const key of keys){
    if(!key||seen.has(key))continue;
    const mapped=mappingObject(key);
    if(!mapped)continue;
    const declared=declaredSeriesQuantity(mapped.item,mapped.col);
    const overridden=state.seriesQuantityOverrides.has(key);
    const details=seriesMetadata(mapped.item,mapped.col);
    const metadata=mapped.item?.parsed?.metadata||{};
    const locked=seriesQuantityIsAuthoritative(mapped.item,mapped.col)&&!overridden;
    const unitSourceType=String(details.unit_source||'').toLowerCase();
    const sourceUnit=details.detected_unit||
      (['column_header','declared'].includes(unitSourceType)?details.original_unit:null)||
      (locked?metadata.original_unit:null)||
      (locked?seriesUnit(mapped.item,mapped.col):null);
    const selectedUnit=state.seriesUnitOverrides.get(key)||details.display_unit||sourceUnit||'';
    const userAssignedUnit=Boolean(state.seriesUnitOverrides.has(key)||details.user_unit);
    seen.add(key);
    rows.push({
      role:roleFor(key),key,mapped,
      quantity:String(state.seriesQuantityOverrides.get(key)||declared||(roleFor(key)==='Rainfall'?'rainfall':'')).toLowerCase(),
      unit:selectedUnit,
      sourceUnit:sourceUnit||'',
      unitSource:sourceUnit
        ?(locked?'Source '+sourceUnit:(unitSourceType==='column_header'?'Detected '+sourceUnit:'Source '+sourceUnit))
        :(userAssignedUnit?'Assigned by user':''),
      locked
    });
  }
  return rows;
}
function genericSeriesSemanticsRows(){
  const observedKey=$('observedSelect')?.value||'',modelKeys=orderedSelectedModelKeys(),rainKey=$('rainSelect')?.value||'';
  const expanded=key=>{const mapped=mappingObject(key);return mapped?.item.parsed?.format==='fdv_ascii'?hydraulicSeriesForItem(mapped.item).map(series=>series.key):[key];};
  const observedKeys=observedKey?expanded(observedKey):[],models=modelKeys.map(expanded);
  const roleFor=key=>{
    const roles=[];
    if(observedKeys.includes(key))roles.push('Observed');
    models.forEach((keys,index)=>{if(keys.includes(key))roles.push('Model '+(index+1));});
    if(key===rainKey)roles.push('Rainfall');
    return roles.join(' + ');
  };
  return seriesSemanticsRowsFor([...observedKeys,...models.flat(),rainKey].filter(Boolean),roleFor);
}
function renderPendingAssignmentNotice(){
  // A native picker can truncate the column after a long source name.
  // Keep the original heading distinct from the unit used in calculations.
  for(const id of ['observedSelect','rainSelect']){
    const control=$(id);
    let hint=$(id+'Channel');
    if(!hint){
      hint=document.createElement('small');
      hint.className='assignment-channel';
      hint.id=id+'Channel';
      control.after(hint);
    }
    const source=mappingObject(control.value);
    const channels=id==='observedSelect'&&source?.item.parsed?.format==='fdv_ascii'
      ?hydraulicSeriesForItem(source.item):[];
    if(channels.length>1){
      hint.textContent='Calculation units: '+channels.map(({item,col})=>
        col+' ('+(seriesUnit(item,col)||'unresolved')+')').join(' · ');
    }else{
      hint.textContent=source?'Column: '+source.col+' · Calculation unit: '+
        (seriesUnit(source.item,source.col)||'unresolved'):'';
    }
  }
  const notice=$('pendingAssignmentNotice');
  if(!notice)return;
  const models=orderedSelectedModelKeys();
  notice.hidden=$('observedSelect').value===state.mapping.observed&&$('rainSelect').value===state.mapping.rain&&
    models.length===state.mapping.models.length&&models.every((model,index)=>model===state.mapping.models[index]);
}
function renderSeriesSemanticsOverrides(){
  const panel=$('seriesSemanticsPanel'),target=$('seriesSemanticsRows');
  if(!panel||!target)return;
  const rows=genericSeriesSemanticsRows();
  panel.hidden=!rows.length;target.innerHTML=seriesSemanticsMarkup(rows);
  bindSeriesSemanticsControls(target);
  renderSourceSeriesUnits(new Set(rows.map(row=>row.key)));
  renderPendingAssignmentNotice();
}
function seriesSemanticsMarkup(rows){
  const options=[
    ['','Unspecified / generic numeric'],
    ['level','Absolute level'],
    ['depth','Depth'],
    ['flow','Flow'],
    ['velocity','Velocity'],
    ['rainfall','Rainfall'],
  ];
  const units={level:['m','mm'],depth:['m','mm'],flow:['m³/s','L/s','Ml/d','m³/d'],velocity:['m/s'],rainfall:['mm/h','mm']};
  return rows.map(row=>{
    const source=seriesLabel(row.mapped.item,row.mapped.col);
    const declaredChoice=options.find(([value])=>value===row.quantity)||[row.quantity,row.quantity||'Declared quantity'];
    const choices=row.locked?[declaredChoice]:options;
    const available=units[row.quantity]||[];
    const unitKey=value=>String(value||'').toLowerCase().replace(/³/g,'3').replace(/\s/g,'');
    const sourceChoice=normaliseDisplayUnit(row.quantity,row.sourceUnit);
    const unitChoices=row.quantity==='rainfall'&&sourceChoice&&!available.includes(sourceChoice)
      ?[sourceChoice,...available]:available;
    const current=unitChoices.find(value=>unitKey(value)===unitKey(normaliseDisplayUnit(row.quantity,row.unit)))||'';
    const rainSemantics=row.quantity==='rainfall'?rainfallSemanticsFor(row.mapped.item,row.mapped.col):null;
    const semanticsControl=row.quantity==='rainfall'
      ?'<label><span class="series-semantics-unit-label">Rainfall values represent</span><select data-rainfall-semantics-key="'+esc(row.key)+'" aria-label="Rainfall values represent — '+esc(source)+'"><option value="unresolved" '+(rainSemantics==='unresolved'?'selected':'')+'>Unresolved — confirm</option><option value="intensity" '+(rainSemantics==='intensity'?'selected':'')+'>Intensity</option><option value="incremental_depth" '+(rainSemantics==='incremental_depth'?'selected':'')+'>Incremental depth per interval</option></select></label>'
      :'';
    return '<div class="series-semantics-row"'+(row.quantity==='rainfall'?' title="Rainfall unit assignment does not silently convert source values. Semantics controls how intervals are integrated."':'')+'><div class="series-semantics-source" title="'+esc(source)+'"><strong>'+esc(row.role)+'</strong> · '+esc(source)+(row.quantity==='rainfall'?' <small>No rainfall unit conversion is applied.</small>':'')+'</div><label><span class="series-semantics-quantity-label">'+(row.locked?'Source quantity':'Interpret Value as')+'</span><select '+(row.locked?'disabled ':'')+'data-series-quantity-key="'+esc(row.key)+'" aria-label="'+(row.locked?'Source quantity':'Interpret Value as')+' — '+esc(source)+'">'+choices.map(([value,label])=>'<option value="'+value+'"'+(row.quantity===value?' selected':'')+'>'+label+'</option>').join('')+'</select></label>'+semanticsControl+'<label><span class="series-semantics-unit-label">Unit'+(row.quantity==='rainfall'?' <small>(assignment only; no conversion)</small>':'')+(row.unitSource?' <small>('+esc(row.unitSource)+')</small>':'')+'</span><select data-series-unit-key="'+esc(row.key)+'" aria-label="Unit — '+esc(source)+'"'+(!available.length?' disabled':'')+'><option value="">'+(row.sourceUnit?'Use source unit':'Unspecified — confirm unit')+'</option>'+unitChoices.map(value=>'<option value="'+esc(value)+'"'+(value===current?' selected':'')+'>'+esc(value)+'</option>').join('')+'</select></label></div>';
  }).join('');
}
function bindSeriesSemanticsControls(target,prefix='series'){
  const quantityAttr='data-'+prefix+'-quantity-key',unitAttr='data-'+prefix+'-unit-key',rainAttr=prefix==='series'?'data-rainfall-semantics-key':'data-source-rainfall-semantics-key';
  target.querySelectorAll('['+quantityAttr+']').forEach(select=>select.addEventListener('change',()=>{
    void applySeriesSemanticsChange(select.getAttribute(quantityAttr),select.value||null);
  }));
  target.querySelectorAll('['+unitAttr+']').forEach(select=>select.addEventListener('change',()=>{
    const key=select.getAttribute(unitAttr);
    const mapped=mappingObject(key);
    const quantity=seriesQuantity(mapped.item,mapped.col)||(key===$('rainSelect')?.value?'rainfall':null);
    void applySeriesSemanticsChange(key,quantity,{unit:select.value});
  }));
  target.querySelectorAll('['+rainAttr+']').forEach(select=>select.addEventListener('change',()=>{
    const key=select.getAttribute(rainAttr),value=String(select.value||'unresolved');
    if(value==='unresolved')state.rainfallSemanticsOverrides.delete(key);else state.rainfallSemanticsOverrides.set(key,value);
    invalidateRainEvents('Rainfall semantics changed.');invalidateDwf('Rainfall semantics changed.');renderSeriesSemanticsOverrides();
    window.dispatchEvent(new CustomEvent('icm:rainfall-interpretation-changed'));
  }));
  target.querySelectorAll('['+quantityAttr+'],['+unitAttr+'],['+rainAttr+']').forEach(select=>{
    const key=select.getAttribute(quantityAttr)||select.getAttribute(unitAttr);
    if(state.seriesSemanticsPending.has(key))select.disabled=true;
  });
}
function renderSourceSeriesUnits(selectedKeys){
  const status=$('mappingStatus');if(!status)return;
  let panel=$('sourceSeriesUnits');
  if(!panel){
    panel=document.createElement('details');panel.id='sourceSeriesUnits';panel.className='subpanel source-series-units';
    panel.innerHTML='<summary>Interpret unassigned channels</summary><p>Review quantities and units for other imported channels, including unclassified rainfall and channels used in other workspaces. Each interpretation follows its source channel.</p><label>Source file<select id="sourceSeriesUnitFile"></select></label><div id="sourceSeriesUnitRows" class="series-semantics-rows"></div><div class="actions"><button type="button" id="sourceUnitsPrevious">Previous channels</button><span id="sourceUnitsPage" role="status"></span><button type="button" id="sourceUnitsNext">Next channels</button></div>';
    status.before(panel);
    $('sourceSeriesUnitFile').addEventListener('change',()=>{panel.dataset.page='0';renderSeriesSemanticsOverrides();});
    for(const [id,delta] of [['sourceUnitsPrevious',-1],['sourceUnitsNext',1]])$(id).addEventListener('click',()=>{panel.dataset.page=String(Number(panel.dataset.page||0)+delta);renderSeriesSemanticsOverrides();});
  }
  const all=allSeries().filter(series=>!selectedKeys.has(series.key)),files=[...new Map(all.map(series=>[series.item.id,series.item])).values()],select=$('sourceSeriesUnitFile'),previous=select.value;
  panel.hidden=!files.length;
  panel.querySelector('summary').textContent='Interpret unassigned channels ('+all.length+')';
  select.replaceChildren(...files.map(item=>new Option(item.displayName,item.id)));
  if(files.some(item=>item.id===previous))select.value=previous;
  const channels=all.filter(series=>series.item.id===select.value),page=Math.max(0,Math.min(Number(panel.dataset.page||0),Math.max(0,Math.ceil(channels.length/25)-1)));
  panel.dataset.page=String(page);
  const visible=channels.slice(page*25,page*25+25),rows=seriesSemanticsRowsFor(visible.map(series=>series.key),()=> 'Source channel');
  const target=$('sourceSeriesUnitRows');target.innerHTML=seriesSemanticsMarkup(rows).replaceAll('data-series-','data-source-').replaceAll('data-rainfall-semantics-key','data-source-rainfall-semantics-key').replaceAll('aria-label="Unit —','aria-label="Source channel unit —').replaceAll('aria-label="Interpret Value as —','aria-label="Source channel quantity —');
  bindSeriesSemanticsControls(target,'source');
  $('sourceUnitsPrevious').disabled=page===0;$('sourceUnitsNext').disabled=(page+1)*25>=channels.length;
  $('sourceUnitsPage').textContent=channels.length?'Channels '+(page*25+1)+'–'+Math.min(channels.length,(page+1)*25)+' of '+channels.length:'No numeric channels';
}

async function applySeriesSemanticsChange(key,quantity,options={}){
  if(state.seriesSemanticsPending.has(key))return;
  const focused=document.activeElement,focusAttr=['data-series-quantity-key','data-series-unit-key','data-source-quantity-key','data-source-unit-key'].find(attr=>focused?.getAttribute?.(attr)===key);
  state.seriesSemanticsPending.add(key);
  document.querySelectorAll('#seriesSemanticsRows [data-series-quantity-key],#seriesSemanticsRows [data-series-unit-key],#sourceSeriesUnitRows [data-source-quantity-key],#sourceSeriesUnitRows [data-source-unit-key]').forEach(select=>{
    if((select.dataset.seriesQuantityKey||select.dataset.seriesUnitKey||select.dataset.sourceQuantityKey||select.dataset.sourceUnitKey)===key)select.disabled=true;
  });
  try{return await guarded('mappingStatus',()=>applySeriesQuantityOverride(key,quantity,options));}
  finally{state.seriesSemanticsPending.delete(key);renderSeriesSemanticsOverrides();if(focusAttr&&document.activeElement===document.body){[...document.querySelectorAll('['+focusAttr+']')].find(select=>select.getAttribute(focusAttr)===key)?.focus({preventScroll:true});}}
}
async function setSeriesInterpretation(worker,overlays,key,mapped,quantity,unit){
  if(!mapped)throw new Error('The selected generic series is no longer available.');
  const declared=declaredSeriesQuantity(mapped.item,mapped.col);
  if(seriesQuantityIsAuthoritative(mapped.item,mapped.col)&&!overlays.seriesQuantityOverrides.has(key)&&String(declared||'').toLowerCase()!==String(quantity||'').toLowerCase()){
    throw new Error('Quantity overrides are not available for sources with authoritative native quantity metadata.');
  }
  const requested=quantity?String(quantity).toLowerCase():null;
  const quantityWasAuthoritative=seriesQuantityIsAuthoritative(mapped.item,mapped.col);
  const result=await worker.call('set_series_quantity',{path:mapped.item.virtualPath,column:mapped.col,quantity:requested,unit});
  const metadata=mapped.item.parsed.metadata||(mapped.item.parsed.metadata={});
  const seriesMetadata=metadata.series_metadata||(metadata.series_metadata={});
  const details=seriesMetadata[mapped.col]||(seriesMetadata[mapped.col]={});
  const quantityByColumn=metadata.quantity_by_column||(metadata.quantity_by_column={});
  if(requested&&!quantityWasAuthoritative)overlays.seriesQuantityOverrides.set(key,requested);
  else overlays.seriesQuantityOverrides.delete(key);
  if(result.user_unit)overlays.seriesUnitOverrides.set(key,result.user_unit);
  else overlays.seriesUnitOverrides.delete(key);
  details.quantity=result.quantity??null;
  details.quantity_source=result.quantity_source||'unresolved';
  if(result.inferred_quantity!==undefined)details.inferred_quantity=result.inferred_quantity;
  if(result.original_unit!==undefined)details.original_unit=result.original_unit;
  if(result.detected_unit!==undefined)details.detected_unit=result.detected_unit;
  details.user_unit=result.user_unit||null;
  details.display_unit=result.display_unit||result.user_unit||result.detected_unit||result.canonical_unit||null;
  const authoritativeUnit=seriesQuantityIsAuthoritative(mapped.item,mapped.col);
  details.unit_source=result.detected_unit?(authoritativeUnit?'declared':'column_header'):(result.user_unit?'user':'unresolved');
  details.canonical_unit=result.canonical_unit??null;
  details.conversion_factor=result.conversion_factor??null;
  details.unit_status=result.unit_status||'unresolved';
  quantityByColumn[mapped.col]=result.quantity??null;
  return { requested, result };
}

async function applySeriesQuantityOverride(key,quantity,{refresh=true,unit=null}={}){
  const mapped=mappingObject(key);
  const { requested, result }=await setSeriesInterpretation(engine,state,key,mapped,quantity,unit);
  window.ICMProjectRegistry?.registerSource(mapped.item);
  if(requested==='rainfall')window.dispatchEvent(new CustomEvent('icm:rainfall-interpretation-changed'));
  window.dispatchEvent(new CustomEvent('icm:comparison-interpretation-changed',{detail:{}}));
  if(refresh){
    renderSeriesSemanticsOverrides();
    autoSuggestAdvanced(allSeries());
    const effective=result.quantity||'generic numeric';
    const unit=result.unit_status==='unresolved'?'unit unresolved':(result.display_unit||result.user_unit||result.detected_unit||result.canonical_unit||result.original_unit||'unit unresolved');
    $('mappingStatus').textContent=requested
      ?'Series classified as '+effective+' · '+unit+'. Apply mapping to refresh graphs and threshold controls.'
      :(result.quantity
        ?'Series returned to inferred '+effective+' · '+unit+'. Apply mapping to refresh graphs and threshold controls.'
        :'Series returned to unresolved numeric data. Apply mapping to refresh graphs and threshold controls.');
  }
  return true;
}

function reconcileFastPath(item){
  const preview=item&&item.preview,parsed=item&&item.parsed;
  if(!preview||!preview.eligible||!parsed)return {status:'not-applicable',mismatches:[]};
  const mismatches=[];
  const same=(label,a,b)=>{if(String(a??'')!==String(b??''))mismatches.push({field:label,preview:a??null,authoritative:b??null});};
  same('format',preview.format,parsed.format);
  same('rows',Number(preview.rows),Number(parsed.rows));
  same('start',modelClock(preview.start),modelClock(parsed.start));
  same('end',modelClock(preview.end),modelClock(parsed.end));
  same('columns',JSON.stringify(preview.columns||[]),JSON.stringify(parsed.columns||[]));
  for(const s of preview.series||[]){
    if(!(parsed.columns||[]).includes(s.column)){mismatches.push({field:'series:'+s.column,preview:'present',authoritative:'missing'});continue;}
    same('quantity:'+s.column,s.quantity||null,seriesQuantity(item,s.column)||null);
    same('unit:'+s.column,s.canonical_unit||null,seriesUnit(item,s.column)||null);
  }
  return {status:mismatches.length?'mismatch':'matched',mismatches:mismatches};
}
function recordFastPath(item){
  diagnostic.fastpath=diagnostic.fastpath||{records:[]};
  const timing=item.fastpathTiming||{},record={
    id:item.id,name:item.displayName,size:item.file&&item.file.size||0,eligible:Boolean(item.preview&&item.preview.eligible),
    format:item.preview&&item.preview.format||null,status:item.status,reconciliation:item.fastpathReconciliation||null,
    t0:timing.t0??null,t1:timing.t1??null,t2:timing.t2??null,t3:timing.t3??null,t4:timing.t4??null,t5:timing.t5??null,t6:timing.t6??null,
    time_to_preview_graph_ms:timing.t4!=null&&timing.t0!=null?timing.t4-timing.t0:null,
    time_to_preview_statistics_ms:timing.t5!=null&&timing.t0!=null?timing.t5-timing.t0:null,
    time_to_authoritative_ready_ms:timing.t6!=null&&timing.t0!=null?timing.t6-timing.t0:null
  };
  const index=diagnostic.fastpath.records.findIndex(x=>x.id===item.id);
  if(index>=0)diagnostic.fastpath.records[index]=record;else diagnostic.fastpath.records.push(record);
  diagnostic.fastpath.last=record;
}
async function handoffFastPath(item){
  const active=window.ICMFastPath&&window.ICMFastPath.active?window.ICMFastPath.active():null;
  if(!active||active.sourceId!==item.id||item.status!=='ready')return;
  if(window.ICMFastPath&&window.ICMFastPath.markValidated)window.ICMFastPath.markValidated(item,item.fastpathReconciliation);

  // FastPath is a display accelerator. If an engineering mapping is already
  // applied, validating a newly imported preview must not replace that context.
  const appliedMapping={
    observed:state.mapping.observed||'',
    models:[...(state.mapping.models||[])],
    rain:state.mapping.rain||''
  };
  const pendingMapping={
    observed:$('observedSelect')?.value||'',
    models:[...($('modelSelect')?.selectedOptions||[])].map(option=>option.value),
    rain:$('rainSelect')?.value||''
  };
  const sameMappingSelection=(left,right)=>
    left.observed===right.observed&&
    left.rain===right.rain&&
    left.models.length===right.models.length&&
    left.models.every((value,index)=>value===right.models[index]);
  const preserveAppliedMapping=Boolean(appliedMapping.observed||appliedMapping.rain||appliedMapping.models.length);
  if(preserveAppliedMapping){
    // A late FastPath validation must never overwrite assignment controls that
    // the engineer has changed since the last Apply Mapping action. When the
    // controls differ from the applied state, retain those pending edits and
    // leave the current graph untouched until the user applies them.
    if(!sameMappingSelection(pendingMapping,appliedMapping)){
      diagnostic.fastpathHandoffSkipped={
        reason:'pending-mapping-edits',
        source:item.displayName,
        applied:JSON.parse(JSON.stringify(appliedMapping)),
        pending:JSON.parse(JSON.stringify(pendingMapping)),
        time:new Date().toISOString()
      };
      if(window.ICMFastPath&&window.ICMFastPath.clear)window.ICMFastPath.clear();
      return;
    }
    if(window.ICMGraph&&window.ICMGraph.applyMapping)await window.ICMGraph.applyMapping();
    if(window.ICMFastPath&&window.ICMFastPath.clear)window.ICMFastPath.clear();
    return;
  }

  const candidates=allSeries().filter(s=>s.item.id===item.id);
  const preferred=candidates.find(s=>String(s.quantity||'').toLowerCase()===active.mode)||
    candidates.find(s=>['depth','level','flow'].includes(String(s.quantity||'').toLowerCase()))||candidates[0];
  if(!preferred)return;
  if(String(preferred.quantity||'').toLowerCase()==='rainfall'){
    $('observedSelect').value='';
    $('rainSelect').value=preferred.key;
  }else{
    if(preferred.item.parsed?.format==='fdv_ascii')renderSeriesOptions({observed:preferred.key,models:[]});
    $('observedSelect').value=preferred.key;
  }
  [...$('modelSelect').options].forEach(o=>o.selected=false);
  // Programmatic selection does not fire the controls' change listeners.
  renderSeriesSemanticsOverrides();
  if(window.ICMGraph&&window.ICMGraph.setChannel)window.ICMGraph.setChannel(active.mode,false);
  if(window.ICMGraph&&window.ICMGraph.applyMapping)await window.ICMGraph.applyMapping();
  if(window.ICMFastPath&&window.ICMFastPath.clear)window.ICMFastPath.clear();
}
async function importGuard(fn){
  if(window.HBWorkspaceSession?.locked()){
    showError('poolSummary','Wait for the workspace operation to finish, then retry the import.');
    return null;
  }
  operationBegin('poolSummary');
  try{return await fn();}
  catch(err){showError('poolSummary',err&&err.message||err);return null;}
  finally{operationEnd();}
}

async function ingestFiles(files){
  const list=[...files].filter(f=>f&&(recognised(f.name)||window.ICMDetriment?.reportKind(f)));
  if(!list.length){$('poolSummary').textContent='No recognised CSV / FDV / R files found.';return;}
  const importEpoch=sourceImportEpoch;
  const importIsCurrent=()=>importEpoch===sourceImportEpoch;
  const itemIsCurrent=item=>importIsCurrent()&&state.files.get(item.id)===item;
  let sourcePoolChanged=false,batchPreviewShown=false;
  const pending=[];
  $('poolSummary').textContent='Reading '+list.length+' source file'+(list.length===1?'':'s')+'…';
  for(let index=0;index<list.length;index+=1){
    operationUpdate('Preparing sources',Math.round(index/list.length*45),`${index+1}/${list.length}: reading and previewing ${list[index].name}`);
    if(!importIsCurrent())return;
    const file=list[index],displayName=file.webkitRelativePath||file._relativePath||file.name;
    await operationPaint();
    if(!importIsCurrent())return;
    const id=crypto.randomUUID(),item={
      id:id,file:file,displayName:displayName,virtualPath:'/data/'+id+'_'+safeName(file.name),status:'reading',parsed:null,preview:null,
      hash:null,error:null,loadSeconds:null,fastpathTiming:{t0:performance.now()}
    };
    state.files.set(id,item);renderPool();
    try{
      const buffer=await file.arrayBuffer();
      if(!itemIsCurrent(item))return;
      item.fastpathTiming.t1=performance.now();item._buffer=buffer;
      item.hash=await sha256Bytes(buffer);
      if(!itemIsCurrent(item))return;
      const sameBytes=[...state.files.values()].filter(x=>x!==item&&x.hash===item.hash&&x.status!=='error'&&x.status!=='preview-only');
      const exactRepeat=sameBytes.find(x=>x.displayName===displayName);
      if(exactRepeat){
        exactRepeat.duplicateImportCount=(exactRepeat.duplicateImportCount||0)+1;
        state.files.delete(item.id);item._buffer=null;renderPool();
        continue;
      }
      item.reportKind=window.ICMDetriment?.reportKind(file,buffer)||null;
      const canonical=sameBytes.find(x=>x.status==='ready'||TRANSIENT_SOURCE_STATUSES.has(x.status));
      if(canonical){
        item.duplicateOf={display_name:canonical.displayName,sha256:canonical.hash};
        item.status='duplicate';item._buffer=null;recordFastPath(item);renderPool();
        continue;
      }
      for(const existing of state.files.values()){
        if(existing!==item&&existing.displayName===displayName&&existing.hash&&existing.hash!==item.hash){
          item.nameCollision=true;existing.nameCollision=true;
        }
      }
      sourcePoolChanged=true;
      const lower=file.name.toLowerCase(),previewEligible=!item.reportKind&&(lower.endsWith('.fdv')||lower.endsWith('.fdv.txt')||lower.endsWith('.csv')||lower.endsWith('.hyd'));
      if(previewEligible){
        try{
          const fastResult=await fastpathEngine.parse(item,buffer,15000);
          if(!itemIsCurrent(item))return;
          item.fastpathTiming.t2=performance.now();
          item.preview=fastResult&&fastResult.parsed||null;
          item.fastpathTiming.t3=performance.now();
        }catch(previewError){
          if(!itemIsCurrent(item))return;
          // FastPath is an optional display accelerator. A preview-worker failure
          // must never block the authoritative Python import of an otherwise
          // valid engineering source.
          item.fastpathTiming.t2=performance.now();
          item.fastpathTiming.t3=item.fastpathTiming.t2;
          item.preview=null;
          item.previewWarning='Fast preview unavailable; continuing with authoritative analysis.';
          diagnostic.fastpathWarnings=diagnostic.fastpathWarnings||[];
          diagnostic.fastpathWarnings.push({time:new Date().toISOString(),file:displayName,message:String(previewError&&previewError.message||previewError)});
        }
      }
      if(item.preview&&item.preview.eligible){
        item.status='preview-ready';
        if(!batchPreviewShown&&window.ICMFastPath&&window.ICMFastPath.renderPreview){
          batchPreviewShown=true;
          diagnostic.fastpathActiveSourceId=item.id;
          // Prepare the first useful graph immediately, but keep route selection under
          // user control. FastPath is a display accelerator, not a navigation action.
          try{
            const painted=await window.ICMFastPath.renderPreview(item,null,false);
            if(painted){
              item.fastpathTiming.t4=painted.graphPaintAt;
              item.fastpathTiming.t5=painted.statsPaintAt;
            }
          }catch(error){
            if(!itemIsCurrent(item))return;
            item.previewWarning='Fast preview unavailable; continuing with authoritative analysis.';
            diagnostic.fastpathWarnings??=[];
            diagnostic.fastpathWarnings.push({time:new Date().toISOString(),file:displayName,message:String(error?.message||error)});
          }
        }
      }else{
        item.status='waiting-engine';
        if(item.preview&&item.preview.error)item.previewWarning=item.preview.error;
      }
      // Exact byte identity has already been resolved before preview or
      // authoritative handoff. Duplicate aliases never enter the worker.
      pending.push(item);recordFastPath(item);renderPool();
    }catch(err){
      if(!itemIsCurrent(item))return;
      sourcePoolChanged=true;item.status='error';item.error=String(err&&err.message||err);
      diagnostic.errors.push({time:new Date().toISOString(),target:'source-fastpath',message:item.error,file:displayName});
      renderPool();
    }
  }

  if(!importIsCurrent())return;
  if(!pending.length){if(sourcePoolChanged)notifySourcePoolChanged('ingest');return;}
  $('poolSummary').textContent=pending.filter(x=>x.preview&&x.preview.eligible).length+' preview-ready · initialising advanced analysis…';
  let engineInfo=null;
  try{
    engineInfo=await ensureEngineBoot();
    if(!importIsCurrent())return;
  }
  catch(err){
    if(!importIsCurrent())return;
    for(const item of pending){
      if(item.status==='error')continue;
      item.advancedUnavailable=true;
      if(item.preview&&item.preview.eligible){item.status='preview-only';item.error='Advanced analysis unavailable; preview remains display-only.';}
      else{item.status='error';item.error='Advanced analysis unavailable and this format has no FastPath preview.';}
      recordFastPath(item);
    }
    renderPool();if(sourcePoolChanged)notifySourcePoolChanged('ingest');return;
  }

  for(let index=0;index<pending.length;index+=1){
    const item=pending[index];
    operationUpdate('Validating sources',45+Math.round(index/pending.length*55),`${index+1}/${pending.length}: ${item.displayName}`);
    if(!itemIsCurrent(item))continue;
    if(item.status==='error')continue;
    item.status='validating';renderPool();await operationPaint();
    if(!itemIsCurrent(item))continue;
    await validateImportedSource(item,itemIsCurrent);
  }
  if(!importIsCurrent())return;
  // Publish the completed source-pool transaction before any slower graph handoff.
  // This keeps the externally observable pool lifecycle atomic: once a source is
  // rendered as Ready, listeners have already received the matching ingest event.
  if(sourcePoolChanged)notifySourcePoolChanged('ingest');
  const active=state.files.get(diagnostic.fastpathActiveSourceId);
  if(active&&active.status==='ready')await handoffFastPath(active);
  if(engineInfo&&$('poolSummary'))renderPool();
}
async function validateImportedSource(item,itemIsCurrent){
  const started=performance.now();
  try{
    const bytes=new Uint8Array(item._buffer);
    await engine.addFile(item,bytes);
    if(!itemIsCurrent(item))return false;
    item._buffer=null;
    const parsed=item.reportKind?await engine.call('parse_detriment_report',{path:item.virtualPath,report_kind:item.reportKind},'advanced_bridge'):await engine.call('parse_source',{path:item.virtualPath});
    if(!itemIsCurrent(item))return false;
    item.parsed=parsed;
    item.fastpathTiming.t6=performance.now();
    item.status='ready';
    item.fastpathReconciliation=reconcileFastPath(item);
    if(item.fastpathReconciliation.status==='mismatch'){
      diagnostic.errors.push({time:new Date().toISOString(),target:'fastpath-reconciliation',message:'FastPath preview differed from authoritative parse.',file:item.displayName,detail:item.fastpathReconciliation});
    }
    if(item.parsed?.metadata?.source_kind!=='detriment_report')window.ICMProjectRegistry?.registerSource(item);
  }catch(err){
    if(itemIsCurrent(item)){
      item.status='error';item.error=String(err&&err.message||err);
      diagnostic.errors.push({time:new Date().toISOString(),target:'source-pool',message:item.error,file:item.displayName});
    }
  }finally{
    if(itemIsCurrent(item)){
      item.loadSeconds=(performance.now()-started)/1000;
      recordFastPath(item);renderPool();renderSeriesOptions();
    }
  }
}

async function declareDistinctSource(sourceId,reason){
  const item=state.files.get(sourceId),note=String(reason||'').trim();
  if(!item||item.status!=='duplicate')return false;
  if(!note||note.length>1000)throw new Error('Record the distinct engineering source context (1–1000 characters).');
  const epoch=sourceImportEpoch;
  const current=x=>epoch===sourceImportEpoch&&state.files.get(x.id)===x;
  item.status='reading';renderPool();
  try{
    const buffer=await item.file.arrayBuffer();
    if(!current(item))return false;
    const hash=await sha256Bytes(buffer);
    if(!current(item))return false;
    if(hash!==item.hash)throw new Error('The source bytes changed; remove and re-import before declaring a distinct source.');
    item._buffer=buffer;
    item.duplicateReview={kind:'distinct-source-declaration-v1',reviewed_at:new Date().toISOString(),sha256:hash,
      display_name:item.displayName,duplicate_of:{...item.duplicateOf},reason:note};
    item.status='waiting-engine';renderPool();
    await ensureEngineBoot();
    if(!current(item))return false;
    item.status='validating';renderPool();
    await validateImportedSource(item,current);
    if(current(item)&&item.status==='ready')notifySourcePoolChanged('duplicate-declared');
    return current(item)&&item.status==='ready';
  }catch(error){
    if(current(item)){
      item.status='duplicate';item._buffer=null;item.duplicateReview=null;
      item.error=String(error?.message||error);renderPool();
    }
    throw error;
  }
}

function sourceKeyBelongsTo(key,sourceId){
  if(!key||!sourceId)return false;
  const [id]=parseSourceKey(key);
  return id===sourceId;
}
function rebuildSpillModelSelect(){
  const select=$('spillModelSelect');
  if(!select)return;
  const previous=select.value;
  select.innerHTML='<option value="">No model selected</option>'+state.mapping.models.map(key=>{
    const mapped=mappingObject(key);
    return mapped?'<option value="'+esc(key)+'">'+esc(seriesLabel(mapped.item,mapped.col))+'</option>':'';
  }).join('');
  if(state.mapping.models.includes(previous))select.value=previous;
  else if(state.mapping.models.length)select.value=state.mapping.models[0];
}
async function removeSourceById(sourceId){
  const item=state.files.get(sourceId);
  if(!item)return false;
  if(TRANSIENT_SOURCE_STATUSES.has(item.status))throw new Error('Wait for '+item.displayName+' to finish importing before removing it.');
  if(item.status==='duplicate'){
    state.files.delete(sourceId);renderPool();
    if($('mappingStatus'))$('mappingStatus').textContent='Excluded duplicate removed. Existing calculations and source mappings are unchanged.';
    return true;
  }

  syncExclusionsFromEditor();
  const observedRemoved=sourceKeyBelongsTo(state.mapping.observed,sourceId);
  const removedModelKeys=(state.mapping.models||[]).filter(key=>sourceKeyBelongsTo(key,sourceId));
  const rainfallRemoved=sourceKeyBelongsTo(state.mapping.rain,sourceId);
  const mappedChanged=observedRemoved||removedModelKeys.length>0||rainfallRemoved;
  const spillObservedRemoved=sourceKeyBelongsTo(findSeriesFromWorkspace(thresholdWorkspaceSeries('observed')),sourceId);
  const spillModelRemoved=sourceKeyBelongsTo($('spillModelSelect')?.value,sourceId);
  const selectionRemoved=id=>sourceKeyBelongsTo($(id)?.value||'',sourceId);
  const ratingAffected=['ratingObsDepth','ratingObsFlow','ratingModelDepth','ratingModelFlow'].some(selectionRemoved);
  const storageAffected=['storageLevelSelect','storageFlowSelect'].some(selectionRemoved);
  const dwfAffected=selectionRemoved('dwfFlowSelect')||selectionRemoved('rainSelect')||rainfallRemoved;
  const rainfallAnalysisAffected=selectionRemoved('rainSelect')||rainfallRemoved;

  const orphanedExclusions=(state.exclusions||[]).filter(exclusion=>sourceKeyBelongsTo(exclusion.scope||'',sourceId));
  if(orphanedExclusions.length){
    state.deletedExclusions??=[];
    state.deletedExclusions.push(...orphanedExclusions.map(exclusion=>({...exclusion,removed_with_source:item.displayName,removed_at:new Date().toISOString()})));
    const orphanIds=new Set(orphanedExclusions.map(exclusion=>exclusion.id));
    state.exclusions=state.exclusions.filter(exclusion=>!orphanIds.has(exclusion.id));
  }

  state.files.delete(sourceId);
  window.ICMProjectRegistry?.removeSource(sourceId);
  for(const key of [...state.seriesQuantityOverrides.keys()])if(sourceKeyBelongsTo(key,sourceId))state.seriesQuantityOverrides.delete(key);
  for(const key of [...state.seriesUnitOverrides.keys()])if(sourceKeyBelongsTo(key,sourceId))state.seriesUnitOverrides.delete(key);
  for(const key of Object.keys(state.modelColours||{}))if(sourceKeyBelongsTo(key,sourceId))delete state.modelColours[key];
  if(observedRemoved)state.mapping.observed='';
  if(removedModelKeys.length)state.mapping.models=state.mapping.models.filter(key=>!sourceKeyBelongsTo(key,sourceId));
  state.seriesSemanticsModelOrder=(state.seriesSemanticsModelOrder||[]).filter(key=>!sourceKeyBelongsTo(key,sourceId));
  if(rainfallRemoved)state.mapping.rain='';

  if(diagnostic.fastpathActiveSourceId===sourceId){
    diagnostic.fastpathActiveSourceId=null;
    window.ICMFastPath?.clear?.();
  }
  try{
    if(item.status!=='duplicate')await engine.removeFile(item.virtualPath);
  }catch(error){
    diagnostic.errors.push({time:new Date().toISOString(),target:'source-remove-worker',message:String(error?.message||error),file:item.displayName});
  }

  if(spillObservedRemoved){
    for(const id of ['obsThreshold','graphObsThreshold'])if($(id))$(id).value='';
  }
  if(spillModelRemoved){
    for(const id of ['modelThreshold','graphModelThreshold'])if($(id))$(id).value='';
  }
  if(observedRemoved||removedModelKeys.length){
    state.comparisons=[];
    state.comparisonSnapshot=null;
    for(const id of ['scatterChart','residualChart','cumulativeChart','exceedanceChart'])globalThis.Plotly?.purge(id);
  }
  if(spillObservedRemoved||spillModelRemoved){
    state.spills={};
    state.spillSnapshot=null;
    renderSpills();
  }
  if(rainfallAnalysisAffected){
    state.rainEvents=[];
    state.rainEventResult=null;
    state.rainEventSignature=null;
    ++state.rainEventGeneration;
    if($('rainEventSummary'))$('rainEventSummary').innerHTML='<div class="pool-summary">Rainfall source removed. Re-run the Time Series rainfall-event assessment after selecting another source.</div>';
    if($('rainEventBody'))$('rainEventBody').innerHTML='';
    if($('eventResponseBody'))$('eventResponseBody').innerHTML='';
  }
  if(dwfAffected){
    state.dwfResult=null;
    state.dwfSignature=null;
    ++state.dwfGeneration;
    if($('dwfSummary'))$('dwfSummary').innerHTML='<div class="pool-summary">DWF input source removed. Select a valid flow/rainfall source and recalculate.</div>';
  }
  if(ratingAffected){
    state.rating=null;
    diagnostic.lastRating=null;
    globalThis.Plotly?.purge('ratingChart');
    if($('ratingSummary'))$('ratingSummary').innerHTML='<div class="pool-summary">Rating input source removed. Select valid replacement series and recalculate.</div>';
  }
  if(storageAffected){
    state.storage=null;
    state.storageSignature=null;
    if($('storageSummary'))$('storageSummary').innerHTML='<div class="pool-summary">Storage input source removed. Select valid replacement series and recalculate.</div>';
    if($('storageBody'))$('storageBody').innerHTML='';
    if($('monthlyVolume'))$('monthlyVolume').innerHTML='';
  }
  state.healthResult=null;
  state.healthSignature=null;
  ++state.healthGeneration;
  if($('healthBody'))$('healthBody').innerHTML='';

  renderPool();
  renderSeriesOptions();
  rebuildSpillModelSelect();
  renderExclusions();
  if(mappedChanged)await drawTimeChart();
  notifySourcePoolChanged('remove');
  if($('mappingStatus')){
    const cleared=[
      observedRemoved?'observed mapping':null,
      removedModelKeys.length?removedModelKeys.length+' model mapping'+(removedModelKeys.length===1?'':'s'):null,
      rainfallRemoved?'rainfall mapping':null,
      orphanedExclusions.length?orphanedExclusions.length+' source-specific exclusion'+(orphanedExclusions.length===1?'':'s'):null,
    ].filter(Boolean);
    $('mappingStatus').textContent='Removed '+item.displayName+'. '+(cleared.length?'Cleared '+cleared.join(', ')+'; unaffected sources and mappings were retained.':'Existing mappings were unaffected.');
  }
  return true;
}

function renderPool(){
  // Imports/engine callbacks can rebuild the pool while an engineer is
  // reviewing an unrelated duplicate. Preserve transient UI drafts by exact
  // source identity only; reopening or retaining a draft is not declaration.
  const poolBody=$('poolBody'),active=document.activeElement;
  const duplicateDrafts=new Map();
  for(const row of poolBody.querySelectorAll('[data-source-id]')){
    const field=row.querySelector('[data-duplicate-reason]');
    const review=row.querySelector('.source-duplicate-review');
    if(!field||!review)continue;
    const focus=active===field?'input':active===review.querySelector('summary')?'summary':active===review.querySelector('[data-source-declare]')?'declare':null;
    duplicateDrafts.set(row.dataset.sourceId,{open:review.open,value:field.value,focus,
      selectionStart:field.selectionStart,selectionEnd:field.selectionEnd,selectionDirection:field.selectionDirection,
      message:row.querySelector('[data-duplicate-message]')?.textContent||''});
  }
  const items=[...state.files.values()],ready=items.filter(x=>x.status==='ready').length,preview=items.filter(x=>['preview-ready','validating','preview-only'].includes(x.status)&&x.preview&&x.preview.eligible).length;
  const duplicates=items.filter(x=>x.status==='duplicate').length,repeats=items.reduce((n,x)=>n+(x.duplicateImportCount||0),0);
  $('poolSummary').textContent=items.length?items.length+' file(s) in the source pool · '+ready+' parsed successfully'+(preview?' · '+preview+' preview-ready/validating':'')+
    (duplicates?' · '+duplicates+' exact duplicate(s) excluded':'')+(repeats?' · '+repeats+' identical re-import(s) skipped':'')+'.':'No files loaded.';
  poolBody.innerHTML=items.map(item=>{
    const p=item.parsed||item.preview||{},audit=p.audit||{};
    const sent=Number(audit.sentinel_count||0)+(audit.column_audit?Object.values(audit.column_audit).reduce((a,x)=>a+Number(x.sentinel_count||0),0):0);
    const malformed=Number(audit.malformed_rows||0)+Number(audit.invalid_timestamps||0);
    const timestampDuplicates=Number(audit.duplicate_timestamps||0);
    const period=p.start?esc(modelClock(p.start))+' → '+esc(modelClock(p.end)):'—';
    const statusLabel={reading:'Reading…','waiting-engine':'Waiting for advanced engine…','preview-ready':'Preview ready · validating…',validating:'Preview ready · validating…',restoring:'Restoring Python source…',ready:'Ready',duplicate:'Exact duplicate · excluded',error:'Error','preview-only':'Preview only · advanced unavailable'}[item.status]||item.status;
    const reportWarning=p.metadata?.source_kind==='detriment_report'&&Boolean(audit.numeric_date_cells||audit.date_only_boundaries);
    const reportAudit=p.metadata?.source_kind==='detriment_report'?String(audit.report_rows||p.rows)+' report rows'+(audit.numeric_date_cells?' · '+audit.numeric_date_cells+' date-formatted numeric cells':'')+(audit.date_only_boundaries?' · '+audit.date_only_boundaries+' date-only boundary (00:00)':''):null;
    const auditText=item.status==='error'?conciseErrorMessage(item.error||'Import failed.'):(reportAudit||(item.preview&&item.preview.eligible&&item.status!=='ready'?'FastPath structural preview':sent+' sentinel; '+malformed+' malformed/invalid'));
    const auditClass=item.status==='error'?'audit-bad':(item.status==='duplicate'||item.nameCollision||sent||malformed||timestampDuplicates||reportWarning||item.fastpathReconciliation?.status==='mismatch')?'audit-warn':'audit-good';
    const reconcile=item.fastpathReconciliation&&item.fastpathReconciliation.status==='mismatch'?' · preview mismatch ⚠':item.fastpathReconciliation&&item.fastpathReconciliation.status==='matched'?' · preview validated':'';
    const status=item.status==='error'?'<span class="audit-bad">Error</span>':esc(statusLabel+reconcile)+(item.status==='ready'&&Number.isFinite(item.loadSeconds)?' · '+fmt(item.loadSeconds,1)+' s':'');
    const removeDisabled=TRANSIENT_SOURCE_STATUSES.has(item.status);
    const removeTitle=removeDisabled?'Finish importing before removing':'Remove '+item.displayName;
    const notices=[item.duplicateImportCount?item.duplicateImportCount+' identical re-import(s) skipped':null,
      item.nameCollision?'Same display name, different bytes; distinct source retained.':null,
      item.duplicateReview?'Engineer-declared distinct context · '+new Date(item.duplicateReview.reviewed_at).toLocaleDateString('en-GB'):null].filter(Boolean);
    const duplicateControl=item.status==='duplicate'?'<details class="source-duplicate-review"><summary>Review duplicate</summary>'+
      '<p>Byte-identical to '+esc(item.duplicateOf?.display_name||'another source')+'. Excluded from analysis until you declare a distinct engineering source context.</p>'+
      '<label>Distinct source context<input type="text" maxlength="1000" data-duplicate-reason placeholder="Reason this is a separate source"></label>'+
      '<button type="button" class="btn quiet" data-source-declare="'+esc(item.id)+'">Declare distinct source</button>'+
      '<small role="status" data-duplicate-message>'+esc(item.error||'')+'</small></details>':
      item.duplicateReview?'<details class="source-duplicate-review"><summary>Distinct source declaration</summary><p>'+esc(item.duplicateReview.reason)+'</p><small>Byte-identical to '+esc(item.duplicateOf?.display_name||'source')+' · '+esc(item.duplicateReview.reviewed_at||'')+'</small></details>':'';
    const timestampAudit=item.status==='ready'&&timestampDuplicates>0?'<div class="source-identity-note">'+timestampDuplicates.toLocaleString('en-GB')+' extra equal-time records · review required</div><button type="button" class="btn quiet" data-timestamp-audit="'+esc(item.id)+'">Inspect timestamp duplicates</button>':'';
    return '<tr data-source-id="'+esc(item.id)+'"><td><div class="file-name">'+esc(item.displayName)+'</div><small>'+mb(item.file.size)+' · SHA '+(item.hash?item.hash.slice(0,10):'…')+'</small>'+
      notices.map(notice=>'<small class="source-identity-note">'+esc(notice)+'</small>').join('')+'</td><td>'+esc(p.format||'—')+'</td><td>'+(p.rows??'—')+'</td><td>'+period+'</td><td class="'+auditClass+'">'+esc(item.status==='duplicate'?'Exact duplicate of '+(item.duplicateOf?.display_name||'source')+'; not analysed.':auditText)+timestampAudit+'</td><td>'+status+duplicateControl+'</td><td class="source-remove-cell"><button type="button" class="source-remove-btn" data-source-remove="'+esc(item.id)+'" aria-label="'+esc(removeTitle)+'" title="'+esc(removeTitle)+'" '+(removeDisabled?'disabled':'')+'>×</button></td></tr>';
  }).join('');
  for(const row of poolBody.querySelectorAll('[data-source-id]')){
    const draft=duplicateDrafts.get(row.dataset.sourceId),item=state.files.get(row.dataset.sourceId);
    const field=row.querySelector('[data-duplicate-reason]'),review=row.querySelector('.source-duplicate-review');
    if(!draft||item?.status!=='duplicate'||!field||!review)continue;
    review.open=draft.open;field.value=draft.value;
    const message=row.querySelector('[data-duplicate-message]');
    if(message&&!item.error)message.textContent=draft.message;
    if(draft.focus==='input'&&draft.open){
      field.focus({preventScroll:true});
      if(draft.selectionStart!==null&&draft.selectionEnd!==null)field.setSelectionRange(draft.selectionStart,draft.selectionEnd,draft.selectionDirection||'none');
    }else if(draft.focus==='summary')review.querySelector('summary')?.focus({preventScroll:true});
    else if(draft.focus==='declare'&&draft.open)review.querySelector('[data-source-declare]')?.focus({preventScroll:true});
  }
  document.querySelectorAll('[data-source-remove]').forEach(button=>button.addEventListener('click',()=>void guarded('poolSummary',()=>removeSourceById(button.dataset.sourceRemove))));
  document.querySelectorAll('[data-timestamp-audit]').forEach(button=>button.addEventListener('click',()=>void openTimestampDuplicateAudit(button.dataset.timestampAudit)));
  document.querySelectorAll('[data-source-declare]').forEach(button=>button.addEventListener('click',()=>{
    const row=button.closest('tr'),input=row?.querySelector('[data-duplicate-reason]'),message=row?.querySelector('[data-duplicate-message]');
    if(!input?.value.trim()){if(message)message.textContent='Record the distinct engineering source context before using identical bytes separately.';input?.focus();return;}
    void importGuard(()=>declareDistinctSource(button.dataset.sourceDeclare,input.value));
  }));
}
async function openTimestampDuplicateAudit(sourceId,preferredColumn=null){
  const item=state.files.get(sourceId);
  if(!item||item.status!=='ready'||!item.hash)return;
  const columns=(item.parsed?.columns||[]).filter(c=>c!=='timestamp');
  if(!columns.length)return;
  let dialog=$('hbDuplicateAuditDialog');if(dialog?.open)return;
  if(!dialog){
    dialog=document.createElement('dialog');dialog.id='hbDuplicateAuditDialog';dialog.className='hb-timestamp-audit-sheet';
    dialog.setAttribute('aria-labelledby','hbDuplicateAuditTitle');
    dialog.innerHTML='<h2 id="hbDuplicateAuditTitle">Timestamp duplicate evidence</h2><p id="hbDuplicateAuditSource"></p><label>Value column <select id="hbDuplicateAuditColumn"></select></label><p role="status" id="hbDuplicateAuditStatus"></p><p>Deterministic last retained record is not engineer attestation. Conflicting source evidence remains unqualified. Original bytes are unchanged.</p><div class="table-wrap" role="region" aria-label="Scrollable duplicate timestamp groups" tabindex="0"><table class="data-table"><thead><tr><th>Timestamp (model clock)</th><th>Records</th><th>Retained value</th><th>Conflict</th><th>Evidence</th></tr></thead><tbody id="hbDuplicateAuditGroups"></tbody></table></div><div class="actions"><button id="hbDuplicateAuditPrev" type="button" class="btn">Previous groups</button><button id="hbDuplicateAuditNext" type="button" class="btn">Next groups</button></div><section id="hbDuplicateAuditRecordSection" hidden><h3 id="hbDuplicateAuditRecordTitle">Equal-time records</h3><p>Ordinal in the equal-time group, not original file row number.</p><div class="table-wrap"><table class="data-table"><thead><tr><th>Ordinal</th><th>Parsed value</th><th>Policy</th></tr></thead><tbody id="hbDuplicateAuditRecords"></tbody></table></div><div class="actions"><button id="hbDuplicateAuditRecordPrev" type="button" class="btn">Previous records</button><button id="hbDuplicateAuditRecordNext" type="button" class="btn">Next records</button></div></section><div class="actions"><button type="button" class="btn" id="hbDuplicateAuditClose">Close</button></div>';
    document.body.append(dialog);
  }
  const returnFocus=document.activeElement,fingerprint=item.hash,source=$('hbDuplicateAuditSource'),selector=$('hbDuplicateAuditColumn'),status=$('hbDuplicateAuditStatus'),groups=$('hbDuplicateAuditGroups'),records=$('hbDuplicateAuditRecords'),section=$('hbDuplicateAuditRecordSection');
  source.textContent=item.displayName+' · SHA-256 '+fingerprint;
  selector.replaceChildren(...columns.map(column=>new Option(column,column)));
  if(columns.includes(preferredColumn))selector.value=preferredColumn;
  let generation=0,groupOffset=0,recordTimestamp=null,recordOffset=0;
  const current=()=>dialog.open&&state.files.get(sourceId)===item&&item.status==='ready'&&item.hash===fingerprint;
  const td=(row,value)=>row.insertCell().textContent=value==null?'Missing':String(value);
  const load=async()=>{
    const id=++generation,column=selector.value;
    status.textContent='Reading native timestamp evidence…';
    $('hbDuplicateAuditPrev').disabled=$('hbDuplicateAuditNext').disabled=$('hbDuplicateAuditRecordPrev').disabled=$('hbDuplicateAuditRecordNext').disabled=true;
    if(!current()){status.textContent='Source changed or no longer ready. Close and reopen the audit.';groups.replaceChildren();records.replaceChildren();return;}
    try{
      const x=await engine.call('duplicate_timestamp_audit',{path:item.virtualPath,column,group_offset:groupOffset,group_limit:25,record_timestamp:recordTimestamp,record_offset:recordOffset,record_limit:100});
      if(id!==generation||!current()||selector.value!==column)return;
      status.textContent=x.groups_total+' duplicate timestamp groups · '+x.extra_records+' extra records · '+x.conflict_groups+' conflicting timestamp groups · '+x.identical_groups+' identical · '+x.engineer_attested_groups+' engineer-attested. '+x.qualification+'. Values: '+(x.canonical_unit||x.original_unit||'unresolved unit')+'.';
      groups.replaceChildren();
      for(const row of x.groups){const tr=groups.insertRow();td(tr,row.timestamp);td(tr,row.record_count);td(tr,row.retained_value);td(tr,row.conflict?'Unresolved conflict':'Identical parsed values');const button=document.createElement('button');button.type='button';button.className='btn quiet';button.textContent='Inspect';button.setAttribute('aria-label','Inspect '+row.timestamp);button.onclick=()=>{recordTimestamp=row.timestamp;recordOffset=0;void load();};tr.insertCell().append(button);}
      $('hbDuplicateAuditPrev').disabled=groupOffset===0;$('hbDuplicateAuditPrev').onclick=()=>{groupOffset=Math.max(0,groupOffset-25);recordTimestamp=null;recordOffset=0;void load();};
      $('hbDuplicateAuditNext').disabled=x.next_group_offset===null;$('hbDuplicateAuditNext').onclick=()=>{groupOffset=x.next_group_offset;recordTimestamp=null;recordOffset=0;void load();};
      section.hidden=!recordTimestamp;records.replaceChildren();
      if(recordTimestamp){
        $('hbDuplicateAuditRecordTitle').textContent='Equal-time records · '+recordTimestamp;
        for(const row of x.records){const tr=records.insertRow();td(tr,row.ordinal);td(tr,row.value);td(tr,row.retained?'Retained by deterministic policy':'Discarded by deterministic policy');}
        $('hbDuplicateAuditRecordPrev').disabled=recordOffset===0;$('hbDuplicateAuditRecordPrev').onclick=()=>{recordOffset=Math.max(0,recordOffset-100);void load();};
        $('hbDuplicateAuditRecordNext').disabled=x.next_record_offset===null;$('hbDuplicateAuditRecordNext').onclick=()=>{recordOffset=x.next_record_offset;void load();};
      }
    }catch(error){if(id===generation){status.textContent=String(error?.message||error);groups.replaceChildren();records.replaceChildren();}}
  };
  selector.onchange=()=>{groupOffset=0;recordOffset=0;recordTimestamp=null;void load();};
  $('hbDuplicateAuditClose').onclick=()=>dialog.close();
  dialog.onclose=()=>{generation++;if(returnFocus?.isConnected&&returnFocus.getClientRects().length)returnFocus.focus();else Array.from(document.querySelectorAll('[data-timestamp-audit]')).find(button=>button.dataset.timestampAudit===sourceId)?.focus();};
  section.hidden=true;dialog.showModal();selector.focus();void load();
}
window.__ICM_WORKBENCH__.openTimestampDuplicateAudit=openTimestampDuplicateAudit;
function renderSeriesOptions(preferredMapping=null){
  const all=allSeries(),obs=$('observedSelect'),mod=$('modelSelect'),rain=$('rainSelect'),prevMods=orderedSelectedModelKeys();
  setOptions(obs,sourcePickerSeries(all,[preferredMapping?.observed||obs.value]));
  mod.innerHTML=sourcePickerSeries(all,preferredMapping?.models||prevMods).map(s=>`<option value='${esc(s.key)}'>${esc(s.label)}</option>`).join('');
  [...mod.options].forEach(o=>o.selected=prevMods.includes(o.value));
  orderedSelectedModelKeys();
  setOptions(rain,all,{none:true});
  const quantity=s=>String(s.quantity||seriesQuantity(s.item,s.col)||'').toLowerCase();
  const vertical=all.filter(s=>['depth','level'].includes(quantity(s)));
  const flow=all.filter(s=>quantity(s)==='flow');
  for(const id of ['storageLevelSelect','ratingObsDepth','ratingModelDepth'])setOptions($(id),vertical);
  for(const id of ['storageFlowSelect','ratingObsFlow','ratingModelFlow','dwfFlowSelect'])setOptions($(id),flow);
  autoSuggestMappings(all);autoSuggestAdvanced(all);renderModelColourControls();renderSeriesSemanticsOverrides();
}
function autoSuggestMappings(all){
  if(!$('observedSelect').value){
    const choices=all.filter(s=>[...$('observedSelect').options].some(option=>option.value===s.key));
    const s=choices.find(x=>x.role==='observed'&&['depth','level','flow'].includes(String(x.quantity||'').toLowerCase()))
      ||choices.find(x=>/observ|edm|monitor/i.test(x.item.displayName)&&/depth|level|flow/i.test(x.col))
      ||choices.find(x=>['depth','level'].includes(String(x.quantity||'').toLowerCase()));
    if(s)$('observedSelect').value=s.key;
  }
  if(!$('rainSelect').value){
    const s=all.find(x=>x.role==='rainfall'||String(x.quantity||'').toLowerCase()==='rainfall')
      ||all.find(x=>/rain/i.test(x.item.displayName)||/rain/i.test(x.col));
    if(s)$('rainSelect').value=s.key;
  }
}
function prefer(select,all,predicate){if(select.value)return;const keys=new Set([...select.options].map(o=>o.value));const s=all.find(s=>keys.has(s.key)&&predicate(s));if(s)select.value=s.key;}
function autoSuggestAdvanced(all){
  refreshDiagnosticSelectors(all);
  const obs=mappingObject($('observedSelect').value),model=mappingObject(orderedSelectedModelKeys()[0]||'');
  const q=(s,name)=>String(s.quantity||seriesQuantity(s.item,s.col)||'').toLowerCase()===name;
  const vertical=s=>q(s,'depth')||q(s,'level');
  const obsVertical=obs&&['depth','level'].includes(String(seriesQuantity(obs.item,obs.col)||'').toLowerCase())?String(seriesQuantity(obs.item,obs.col)).toLowerCase():null;
  if(!$('ratingObsDepth').value&&obs&&obsVertical)$('ratingObsDepth').value=sourceKey(obs.item.id,obs.col);
  prefer($('ratingObsDepth'),all,s=>(!obs||s.item.id===obs.item.id)&&vertical(s));
  preferAdvanced('ratingObsFlow',all,s=>(!obs||s.item.id===obs.item.id)&&q(s,'flow'));
  prefer($('ratingModelDepth'),all,s=>(!model||s.item.id===model.item.id)&&vertical(s)&&(!obsVertical||q(s,obsVertical)));
  preferAdvanced('ratingModelFlow',all,s=>(!model||s.item.id===model.item.id)&&q(s,'flow'));
  prefer($('dwfFlowSelect'),all,s=>(!obs||s.item.id===obs.item.id)&&q(s,'flow'));
  prefer($('storageFlowSelect'),all,s=>q(s,'flow'));
  prefer($('storageLevelSelect'),all,s=>(!model||s.item.id===model.item.id)&&vertical(s));
}
function renderModelColourControls(){
  const models=orderedSelectedModelKeys().map(mappingObject).filter(Boolean);
  const scenarioIndex=new Map();
  for(const model of models)if(!scenarioIndex.has(model.item.id))scenarioIndex.set(model.item.id,scenarioIndex.size);
  $('modelColourControls').innerHTML=models.map((m,i)=>{
    const key=sourceKey(m.item.id,m.col),scenario=scenarioIndex.get(m.item.id)||0;
    if(!state.modelColours[key])state.modelColours[key]=palette[scenario%palette.length];
    return `<label title="${esc(m.item.displayName)} · ${esc(m.col)}"><span class="colour-label-text">Model ${scenario+1} · ${esc(m.item.displayName)} · ${esc(m.col)}</span><input class="model-colour" aria-label="Model ${scenario+1} colour" data-key='${esc(key)}' type="color" value="${state.modelColours[key]}"></label>`;
  }).join('');
  document.querySelectorAll('.model-colour').forEach(x=>x.addEventListener('input',()=>{state.modelColours[x.dataset.key]=x.value;guarded('mappingStatus',drawTimeChart);}));
}

async function applyMapping(options){return window.ICMGraph?.applyMapping(options);}
async function seriesFor(key,maxPoints=25000){const x=mappingObject(key);if(!x)return null;return {...x,data:await engine.call('series_data',{path:x.item.virtualPath,column:x.col,max_points:maxPoints})};}
function inEvent(ts){const t=modelClock(ts);return state.rainEvents.some(e=>t>=modelClock(e.start)&&t<=modelClock(e.end));}
function graphShapes(){const shapes=[],a=nullableNumber($('obsThreshold').value),b=nullableNumber($('modelThreshold').value);if(a!==null)shapes.push({type:'line',xref:'paper',x0:0,x1:1,yref:'y',y0:a,y1:a,line:{color:$('threshold1Color').value,width:2,dash:'dash'}});if(b!==null)shapes.push({type:'line',xref:'paper',x0:0,x1:1,yref:'y',y0:b,y1:b,line:{color:$('threshold2Color').value,width:2,dash:'dash'}});if($('showEventOverlay').checked)for(const e of state.rainEvents)shapes.push({type:'rect',xref:'x',x0:e.start,x1:e.end,yref:'paper',y0:0,y1:1,fillcolor:$('rainEventColor').value,opacity:.1,line:{width:0},layer:'below'});return shapes;}
function graphAnnotations(){const out=[],a=nullableNumber($('obsThreshold').value),b=nullableNumber($('modelThreshold').value);if(a!==null)out.push({xref:'paper',x:1,yref:'y',y:a,text:$('threshold1Label').value,showarrow:false,xanchor:'right',yanchor:'bottom',font:{size:10,color:$('threshold1Color').value}});if(b!==null)out.push({xref:'paper',x:1,yref:'y',y:b,text:$('threshold2Label').value,showarrow:false,xanchor:'right',yanchor:'bottom',font:{size:10,color:$('threshold2Color').value}});if($('showEventOverlay').checked)for(const e of state.rainEvents)out.push({xref:'x',x:e.start,yref:'paper',y:1,text:`E${e.event}`,showarrow:false,yanchor:'bottom',font:{size:9,color:'#8a4b00'}});return out;}
async function drawTimeChart(){return window.ICMGraph?.draw();}

function analysisBounds(){return {start:modelClock($('analysisStart').value)||null,end:modelClock($('analysisEnd').value)||null};}

function appliedRainCriteria(){
  const mode=$('rainCriteriaMode')?.value||'manual';
  const over50=mode==='wapug',under50=mode==='wapug-under50',preset=over50||under50;
  return {
    mode,
    population_above_50k:over50?true:under50?false:null,
    minimum_intensity:preset?5:Number($('rainMinIntensity')?.value||5),
    minimum_intensity_duration_min:over50?6:under50?4:Number($('rainIntensityDuration')?.value||6),
    minimum_depth_mm:preset?5:Number($('rainTotalDepth')?.value||5),
    minimum_event_duration_min:over50?60:under50?30:Number($('rainEventDuration')?.value||60),
    dry_gap_min:preset?15:Number($('rainDryGap')?.value||15),
  };
}
function rainEventInputSignature(){
  return JSON.stringify({
    rain:workspaceSeries(state.mapping.rain),
    conversion_factor:Number($('rainFactor')?.value||1),
    criteria:appliedRainCriteria(),
    analysis:analysisBounds(),
    exclusions:exclusionPayload(false,'rainfall'),
    rainfall_semantics:(()=>{const x=mappingObject(state.mapping.rain);return x?rainfallSemanticsFor(x.item,x.col):'unresolved';})(),
    time_basis:'model clock/unspecified',
  });
}
function rainEventsFresh(){
  return Boolean(state.rainEventResult&&state.rainEventSignature&&state.rainEventSignature===rainEventInputSignature());
}
function invalidateRainEvents(reason='Rainfall-event inputs changed.'){
  ++state.rainEventGeneration;
  const had=Boolean(state.rainEventResult||state.rainEventSignature||state.rainEvents.length);
  state.rainEventResult=null;state.rainEventSignature=null;state.rainEvents=[];
  if(had){
    if($('rainEventSummary'))$('rainEventSummary').innerHTML='<div class="pool-summary audit-warn"><strong>Stale rainfall-event result cleared.</strong> '+esc(reason)+' Re-run the Time Series rainfall-event assessment before relying on event bands or response diagnostics.</div>';
    if($('rainEventBody'))$('rainEventBody').innerHTML='';
    if($('eventResponseBody'))$('eventResponseBody').innerHTML='';
    void drawTimeChart();
  }
}
function dwfInputSignature(){
  const flowKey=$('dwfFlowSelect')?.value||'';
  return JSON.stringify({
    flow:workspaceSeries(flowKey),
    interpreted_units:[...state.seriesUnitOverrides.entries()].sort(),
    flow_unit_override:$('dwfFlowUnit')?.value||null,
    rain:workspaceSeries(state.mapping.rain),
    rain_factor:Number($('rainFactor')?.value||1),
    dry_day_mm:Number($('dwfDryDay')?.value||1),
    baseline_days:Number($('dwfBaselineDays')?.value||28),
    min_dry_days:5,
    adp_hours:Number($('dwfAdpHours')?.value||6),
    analysis:analysisBounds(),
    flow_exclusions:exclusionPayload(false,'observed',flowKey),
    rainfall_exclusions:exclusionPayload(false,'rainfall',state.mapping.rain),
    rainfall_semantics:(()=>{const x=mappingObject(state.mapping.rain);return x?rainfallSemanticsFor(x.item,x.col):'unresolved';})(),
    time_basis:'model clock/unspecified',
  });
}
function dwfFresh(){return Boolean(state.dwfResult&&state.dwfSignature&&state.dwfSignature===dwfInputSignature());}
function invalidateDwf(reason='DWF inputs changed.'){
  ++state.dwfGeneration;
  const had=Boolean(state.dwfResult||state.dwfSignature);
  state.dwfResult=null;state.dwfSignature=null;
  if(had&&$('dwfSummary'))$('dwfSummary').innerHTML='<div class="pool-summary audit-warn"><strong>Stale DWF result cleared.</strong> '+esc(reason)+' Recalculate the dry-weather baseline before relying on it.</div>';
}
function healthInputSignature(){
  return JSON.stringify({
    sources:[...state.files.values()].filter(x=>x.status==='ready'&&x.parsed?.metadata?.source_kind!=='detriment_report').map(x=>({sha256:x.hash,format:x.parsed?.format,columns:x.parsed?.columns||[]})).sort((a,b)=>String(a.sha256).localeCompare(String(b.sha256))),
    max_gap_seconds:Number($('gapInput')?.value||900),
    time_basis:'model clock/unspecified',
  });
}
function healthFresh(){return Boolean(state.healthResult&&state.healthSignature&&state.healthSignature===healthInputSignature());}
function invalidateHealth(reason='Data Health inputs changed.'){
  ++state.healthGeneration;
  const had=Boolean(state.healthResult||state.healthSignature);
  state.healthResult=null;state.healthSignature=null;
  if(had&&$('healthBody'))$('healthBody').innerHTML='<tr><td colspan="13" class="audit-warn"><strong>Stale Data Health result cleared.</strong> '+esc(reason)+' Re-run FDV Check before relying on QA evidence.</td></tr>';
}
diagnostic.appliedRainCriteria=appliedRainCriteria;
diagnostic.rainEventsFresh=rainEventsFresh;
diagnostic.dwfFresh=dwfFresh;
Object.defineProperty(diagnostic,'dwfResult',{get:()=>state.dwfResult});
diagnostic.healthFresh=healthFresh;
let comparisonConfirmations=[];
let comparisonPhysicalReviews=[];
function comparisonSource(selection,unitOverride){
  if(!selection)return null;
  const {item,col}=selection,metadata=item.parsed?.metadata||{},detail=seriesMetadata(item,col);
  const quantity=seriesQuantity(item,col),sourceUnit=seriesUnit(item,col);
  const localUnit=!sourceUnit&&unitOverride&&['depth','level'].includes(quantity)&&unitToCanonicalFactor(quantity,unitOverride)!=null?unitOverride:null;
  const canonicalUnit=sourceUnit||(localUnit?'m':null);
  const key=sourceKey(item.id,col),assigned=state.seriesUnitOverrides.get(key),audit=item.parsed?.audit||{};
  return {
    fingerprint:item.hash,column:col,quantity,
    unit:normaliseDisplayUnit(quantity,localUnit||detail.original_unit||metadata.original_unit||assigned||canonicalUnit),
    canonicalUnit,datum:seriesReference(item,col),clock:detail.project_clock||metadata.project_clock,
    clockBasis:detail.time_basis||metadata.time_basis,
    timestampConvention:detail.timestamp_convention||metadata.timestamp_convention,
    timestampInvalid:Number(audit.invalid_timestamps||0),
    timestampConflict:Number(audit.duplicate_timestamps||0)>0,
    timestampAmbiguous:metadata.timestamp_ambiguous===true,
    datumConflict:quantity==='level'&&(metadata.vertical_datum_conflict===true||detail.vertical_datum_conflict===true),
    interpretation:{quantity:state.seriesQuantityOverrides.get(key)||null,unit:assigned||localUnit||null,
      asset:window.ICMProjectRegistry?.getSeries(key)?.assetId||null,...(item.duplicateReview?{distinct_source_declaration:item.duplicateReview}:{})},
    transform:metadata.transform_provenance||metadata.transformation||null,
    start:item.parsed?.start,end:item.parsed?.end,
  };
}
function comparisonReadinessInput(observed,model,options={}){
  return {observed:comparisonSource(observed,options.observedUnit),model:comparisonSource(model,options.modelUnit),
    offsetMinutes:Number($('offsetInput')?.value||0),maxGapSeconds:Number($('gapInput')?.value||900),
    ...analysisBounds(),...options};
}
function comparisonReadiness(observed,model,options={}){
  return ICMComparisonReadiness.evaluate(comparisonReadinessInput(observed,model,options),comparisonConfirmations);
}
function comparisonPhysicalBasis(observed,model,options={}){
  return ICMComparisonReadiness.physicalBasis(comparisonReadinessInput(observed,model,options),
    comparisonPhysicalReviews,options.purpose==='spill');
}
function confirmComparisonPhysicalBasis(observed,model,options={}){
  const basis=comparisonPhysicalBasis(observed,model,options);
  if(!basis.canConfirm)return;
  const records=ICMComparisonReadiness.recordPhysicalReview(comparisonReadinessInput(observed,model,options),options.purpose==='spill')
    .filter(record=>record.kind==='site'?basis.site.confirmable:basis.trigger.confirmable);
  if(!records.length)return;
  comparisonPhysicalReviews=ICMComparisonReadiness.restorePhysicalReviews([...comparisonPhysicalReviews,...records]);
  const update=snapshot=>({...snapshot,config:{...snapshot.config,
    comparison_physical_reviews:comparisonPhysicalReviews.slice(),comparison_readiness:comparisonAudit()}});
  if(state.comparisonSnapshot?.signature===comparisonInputSignature())state.comparisonSnapshot=update(state.comparisonSnapshot);
  if(state.spillSnapshot?.signature===spillInputSignature())state.spillSnapshot=update(state.spillSnapshot);
  window.dispatchEvent(new Event('icm:comparison-readiness-changed'));
}
function eventRainfallClockPairs(observed,scenario,rainfall,offsetMinutes=0){
  if(!observed||!scenario)return [];
  const source=comparisonSource(scenario);
  return rainfall.filter(Boolean).map(gauge=>({
    key:'rainfall:'+sourceKey(gauge.item.id,gauge.col),
    label:'Rainfall clock · '+seriesLabel(gauge.item,gauge.col),
    observed,model:gauge,options:{purpose:'event-clock',offsetMinutes:0,
      transform:{scenario:source,offsetMinutes}},
  }));
}
function spillReadinessThresholds(observed,model){
  return [['observed',observed,'obsThreshold'],['model',model,'modelThreshold']]
    .filter(([,selection,id])=>selection&&$(id)?.value!=='')
    .map(([source,selection,id])=>{
      const item=comparisonSource(selection);
      return {source,value:Number($(id).value),quantity:item.quantity,unit:item.canonicalUnit,
        datum:item.datum,fingerprint:item.fingerprint,column:item.column,sourceDatumConfirmed:true};
    });
}
function comparisonQuantityMismatch(observed,model,options={}){
  if(!observed||!model)return null;
  const readiness=comparisonReadiness(observed,model,options);
  return readiness.canCalculate?null:readiness.reason;
}
function comparisonAudit(){
  const observed=mappingObject(state.mapping.observed);
  const pairs=currentModels().map(model=>({kind:'Data / Verification',observed,model}));
  const spillObserved=mappingObject(findSeriesFromWorkspace(thresholdWorkspaceSeries('observed')));
  const spillModel=mappingObject($('spillModelSelect')?.value);
  if(spillObserved&&spillModel)pairs.push({kind:'Spills',observed:spillObserved,model:spillModel});
  return pairs.filter(pair=>pair.observed).map(pair=>{
    const options=pair.kind==='Spills'?{purpose:'spill',offsetMinutes:0,thresholds:spillReadinessThresholds(pair.observed,pair.model)}:{};
    const readiness=comparisonReadiness(pair.observed,pair.model,options);
    return {kind:pair.kind,model:workspaceSeries(sourceKey(pair.model.item.id,pair.model.col)),scope:readiness.scope,
      physical_basis:comparisonPhysicalBasis(pair.observed,pair.model,options),
      conditions:Object.fromEntries(Object.entries(readiness.checks).filter(([id])=>id!=='support').map(([id,check])=>[id,check.status]))};
  });
}
function confirmComparisonReadiness(observed,model,dimension,options={}){
  const input=comparisonReadinessInput(observed,model,options);
  const readiness=ICMComparisonReadiness.evaluate(input,comparisonConfirmations);
  if(!readiness.confirmable.includes(dimension))return;
  const previousSignature=comparisonInputSignature();
  comparisonConfirmations=ICMComparisonReadiness.restoreConfirmations([
    ...comparisonConfirmations,ICMComparisonReadiness.recordConfirmation(input,[dimension]),
  ]);
  const nextSignature=comparisonInputSignature();
  if(nextSignature!==previousSignature){
    state.comparisonSnapshot=null;
    state.comparisons=[];
  }
  if(state.spillSnapshot?.signature===spillInputSignature()){
    const applied=state.spillSnapshot.config;
    const config={...applied,comparison_readiness_confirmations:comparisonConfirmations.slice(),comparison_readiness:comparisonAudit()};
    state.spillSnapshot={...state.spillSnapshot,config};
  }
  window.dispatchEvent(new Event('icm:comparison-readiness-changed'));
}
const comparisonJobs=workspaceJobSlot();
let comparisonCalculation=null;
let comparisonCancellationGeneration=0;
let backgroundComparisonInterruptPromise=null;

async function restoreAnalysisWorkerAfterBackgroundInterrupt(reason='Interactive graph request'){
  if(backgroundComparisonInterruptPromise)return backgroundComparisonInterruptPromise;
  if(!comparisonCalculation?.background)return false;
  const interrupted=comparisonCalculation;
  interrupted.cancelled=true;
  comparisonCalculation=null;
  comparisonCancellationGeneration+=1;
  const readyItems=[...state.files.values()].filter(item=>item.status==='ready'&&item.file);
  diagnostic.backgroundComparisonInterrupts=Number(diagnostic.backgroundComparisonInterrupts||0)+1;
  diagnostic.lastBackgroundComparisonInterrupt={
    reason:String(reason||'Interactive graph request'),
    signature:interrupted.signature||null,
    ready_file_count:readyItems.length,
    time:new Date().toISOString()
  };
  const work=(async()=>{
    await engine.restart(readyItems);
    // Quantity reinterpretation is held in the authoritative Python cache as
    // well as JS metadata. A worker restart must faithfully restore those
    // engineer-assigned semantics before any graph/statistics request proceeds.
    await restoreSeriesInterpretations();
    return true;
  })();
  engineBootPromise=work;
  backgroundComparisonInterruptPromise=work.finally(()=>{
    if(backgroundComparisonInterruptPromise)backgroundComparisonInterruptPromise=null;
  });
  return backgroundComparisonInterruptPromise;
}
window.__ICM_WORKBENCH__.interruptBackgroundComparison=restoreAnalysisWorkerAfterBackgroundInterrupt;

async function ensureComparisonResults({background=false}={}){
  const obs=mappingObject(state.mapping.observed),models=currentModels();
  if(!obs||!models.length)throw new Error('Apply an observed and at least one modelled series first.');
  const signature=comparisonInputSignature();
  if(state.comparisonSnapshot?.signature===signature&&(state.comparisons||[]).length)return true;
  if(comparisonCalculation?.signature===signature&&comparisonCalculation.current())return comparisonCalculation.promise;
  const gap=Number($('gapInput').value||900),offset=Number($('offsetInput').value||0),bounds=analysisBounds(),config=workspaceObject();
  const cancellationGeneration=comparisonCancellationGeneration;
  const job=comparisonJobs.start();
  const current=()=>job.current()&&cancellationGeneration===comparisonCancellationGeneration&&signature===comparisonInputSignature();
  const requests=models.map(m=>{
    const mismatch=comparisonQuantityMismatch(obs,m);
    return {m,mismatch,args:mismatch?null:{
      obs_path:obs.item.virtualPath,obs_col:obs.col,model_path:m.item.virtualPath,model_col:m.col,
      max_gap_seconds:gap,offset_minutes:offset,...bounds,
      exclusions_json:JSON.stringify([...exclusionPayload(true,'observed',state.mapping.observed),...exclusionPayload(true,'model',sourceKey(m.id,m.col))])
    }};
  });
  const promise=Promise.resolve().then(async()=>{
    const results=[];
    for(const {m,mismatch,args} of requests){
      if(!current())return false;
      if(mismatch){results.push({model:m,error:mismatch});continue;}
      try{
        const result=await job.worker.call('compare_series',args,'python_bridge',background?'background':'normal');
        if(!current())return false;
        const readiness=comparisonReadiness(obs,m,{coverage:result.coverage});
        if(readiness.canUseMetrics)results.push({model:m,result});
        else if(result.coverage){
          results.push({model:m,result:{
            coverage:result.coverage,coverage_fraction:result.coverage_fraction,
            calculation_status:'insufficient',metrics:{pairs:result.metrics?.pairs??0},
            observed_quantity:result.observed_quantity,modelled_quantity:result.modelled_quantity,
            comparison_unit:result.comparison_unit,pairing_method:result.pairing_method,
            support_only:true,reason:readiness.checks.support.reason,
          }});
        }else results.push({model:m,error:readiness.checks.support.reason});
      }catch(err){
        if(!current())return false;
        results.push({model:m,error:conciseErrorMessage(err)});
      }
    }
    if(!current())return false;
    state.comparisons=results;
    state.comparisonSnapshot={signature,config:{...config,comparison_physical_reviews:comparisonPhysicalReviews.slice(),comparison_readiness:comparisonAudit()},results:JSON.parse(JSON.stringify(results.map(x=>({model:workspaceSeries(sourceKey(x.model.id,x.model.col)),result:x.result,error:x.error}))))};
    const registry=window.ICMProjectRegistry;
    const asset=registry?.source(obs.id);
    registry?.removeAssessment('verification:comparison');
    if(asset){
      registry.publishAssessment('verification:comparison',{
        asset:{id:asset.assetId,kind:asset.assetKind},
        signature:'verification-joint-v2:'+signature,
        period:bounds,
        seriesKeys:[sourceKey(obs.id,obs.col),...models.map(m=>sourceKey(m.id,m.col))],
        scenarios:results.map(({model,result,error})=>({
          seriesKey:sourceKey(model.id,model.col),
          source_reference:workspaceSeries(sourceKey(model.id,model.col)),
          metrics:result?.metrics??null,
          unit:result?.observed_unit??null,
          coverage:result?.coverage??null,
          error:error??null,
        })),
      });
    }
    window.dispatchEvent(new Event('icm:comparison-readiness-results'));
    return true;
  });
  comparisonCalculation={signature,promise,current,background:Boolean(background),cancellationGeneration};
  try{
    return await promise;
  }finally{
    job.finish();
    if(comparisonCalculation?.promise===promise)comparisonCalculation=null;
  }
}
async function runCompare(){
  if(await ensureComparisonResults({background:false}))await renderComparisons();
}
async function ensureTimeSeriesComparisonMetrics(){
  if(!state.mapping.observed||!currentModels().length){
    state.comparisons=[];
    state.comparisonSnapshot=null;
    window.__ICM_WORKBENCH__.renderTimeSeriesComparisonMetrics?.();
    return;
  }
  if(await ensureComparisonResults({background:true}))window.__ICM_WORKBENCH__.renderTimeSeriesComparisonMetrics?.();
}
window.__ICM_WORKBENCH__.ensureTimeSeriesComparisonMetrics=ensureTimeSeriesComparisonMetrics;
window.__ICM_WORKBENCH__.readVerificationEvidence=()=>{
  const record=window.ICMProjectRegistry?.readAssessment('verification:comparison','verification-joint-v2:'+comparisonInputSignature())??null;
  if(!record)return null;
  const observed=mappingObject(state.mapping.observed);
  return {...record,scenarios:record.scenarios.map(row=>({...row,physical_basis:comparisonPhysicalBasis(observed,mappingObject(row.seriesKey))}))};
};
function verificationSupportText(c){
  if(c?.comparison_method!=='joint-support-v2')return 'Joint support unavailable. Recalculate the comparison.';
  return c.common_support_seconds+' / '+c.requested_seconds+' s common / requested · '+
    c.excluded_seconds+' s excluded · '+c.eligible_seconds+' s eligible · '+c.supported_pairs+' supported pairs'+
    (c.requested_start?' · '+c.requested_start+' to '+c.requested_end:'');
}
window.__ICM_WORKBENCH__.verificationSupportText=verificationSupportText;
const metricCard=(k,v,reason='')=>`<div class="metric"><div class="k">${esc(k)}</div><div class="v">${esc(v)}</div>${reason?`<small>${esc(reason)}</small>`:''}</div>`;
function metricPresentation(metrics,key,unit=''){
  const value=metrics?.[key],reason=metrics?.unavailable_reasons?.[key]||'';
  if(value===null||value===undefined||!Number.isFinite(Number(value)))return {text:'Not available',reason};
  return {text:fmt(Number(value),4)+(unit?' '+unit:''),reason:''};
}
function scatterPopulation(result,log=false){
  const raw=(result?.paired||[]).filter(x=>Number.isFinite(Number(x.obs))&&Number.isFinite(Number(x.sim)));
  const pairs=log?raw.filter(x=>Number(x.obs)>0&&Number(x.sim)>0):raw;
  return {
    pairs,
    metrics:(log?result?.positive_metrics:result?.metrics)||{},
    removed_count:log?Number(result?.positive_removed_count||Math.max(0,raw.length-pairs.length)):0,
  };
}
function finiteBounds(values,{positive=false}={}){
  let lo=Infinity,hi=-Infinity;
  for(const value of values){const n=Number(value);if(!Number.isFinite(n)||(positive&&n<=0))continue;lo=Math.min(lo,n);hi=Math.max(hi,n);}
  return [lo,hi];
}
function regressionLinePoints(metrics,pairs,log=false){
  const slope=Number(metrics?.regression_slope),intercept=Number(metrics?.regression_intercept);
  if(!Number.isFinite(slope)||!Number.isFinite(intercept)||pairs.length<2)return null;
  const xs=pairs.map(x=>Number(x.obs)).filter(x=>Number.isFinite(x)&&(log?x>0:true));
  if(xs.length<2)return null;
  let [lo,hi]=finiteBounds(xs,{positive:log});
  if(!(hi>lo))return null;
  if(log){
    const yLo=intercept+slope*lo,yHi=intercept+slope*hi;
    if(yLo<=0&&yHi<=0)return null;
    const root=slope!==0?-intercept/slope:null;
    const eps=x=>Math.max(Math.abs(x||1)*1e-9,1e-12);
    if(yLo<=0&&yHi>0&&Number.isFinite(root))lo=Math.max(lo,root+eps(root));
    if(yHi<=0&&yLo>0&&Number.isFinite(root))hi=Math.min(hi,root-eps(root));
    if(!(lo>0&&hi>lo))return null;
  }
  const y0=intercept+slope*lo,y1=intercept+slope*hi;
  if(!Number.isFinite(y0)||!Number.isFinite(y1)||(log&&(y0<=0||y1<=0)))return null;
  return {x:[lo,hi],y:[y0,y1]};
}
function comparisonUnit(result){return result?.comparison_unit||'';}
function comparisonQuantity(result){return result?.generic_numeric_comparison?'value':(result?.observed_quantity||result?.modelled_quantity||'value');}
// Only a fully rendered diagnostic set for the same result object can
// accompany a report. Do not retain any old project data after replacement.
let comparisonChartOwners=new WeakSet();
function refreshPhysicalComparisonNotice(){
  const note=$('comparisonMethodNote');
  if(!note)return;
  note.querySelector('[data-physical-comparison-notice]')?.remove();
  if(state.comparisonSnapshot?.signature!==comparisonInputSignature())return;
  const observed=mappingObject(state.mapping.observed),rows=state.comparisons.filter(row=>row.result&&!row.result.support_only);
  const pending=rows.filter(row=>!comparisonPhysicalBasis(observed,row.model).qualified).length;
  if(!pending)return;
  const notice=document.createElement('span');notice.dataset.physicalComparisonNotice='true';
  notice.textContent=' · '+pending+' of '+rows.length+' scenario(s): diagnostic statistics only until physical measurement-site basis is engineer-declared.';
  const button=document.createElement('button');button.type='button';button.className='btn quiet';button.textContent='Review physical site';
  button.onclick=()=>{const row=rows.find(item=>!comparisonPhysicalBasis(observed,item.model).qualified);
    window.__ICM_PRECISION_WORKBENCH__?.navigate('data','time-series',true);diagnostic.dataComparisonReadiness?.open(sourceKey(row.model.id,row.model.col));};
  notice.append(' ',button);note.append(notice);
}
const comparisonRenderJobs=workspaceJobSlot(),ratingJobs=workspaceJobSlot();
async function renderOwnedPlot(current,id,data,layout,config){
  const previous=$(id);
  if(!current()||!previous)return false;
  const staged=document.createElement('div');
  staged.className=previous.className;
  const width=previous.getBoundingClientRect().width;
  staged.style.cssText='position:absolute;visibility:hidden;pointer-events:none;'+(width?'width:'+width+'px;':'width:100%;');
  staged.setAttribute('aria-hidden','true');
  previous.after(staged);
  try{
    await Plotly.react(staged,data,layout,config);
    if(!current()||$(id)!==previous)return false;
    staged.id=id;
    staged.style.cssText=previous.style.cssText;
    staged.removeAttribute('aria-hidden');
    Plotly.purge(previous);
    previous.replaceWith(staged);
    return true;
  }catch(error){
    if(current())throw error;
    return false;
  }finally{
    if(!staged.id){Plotly.purge(staged);staged.remove();}
  }
}

async function renderComparisons(){
  const job=comparisonRenderJobs.start(), signature=comparisonInputSignature(), results=state.comparisons;
  const stillCurrent=()=>job.current()&&results===state.comparisons&&signature===comparisonInputSignature();
  const owners=comparisonChartOwners=new WeakSet();
  const available=state.comparisons.filter(x=>x.result),ok=available.filter(x=>!x.result.support_only),first=ok[0]||available[0];
  if(!first){
    const issues=state.comparisons.map(x=>({name:`${x.model?.item?.displayName||'Model'} · ${x.model?.col||'series'}`,error:x.error||'Comparison returned no usable result.'}));
    $('metricGrid').innerHTML='<div class="pool-summary audit-bad"><strong>Comparison could not be calculated.</strong><br>'+issues.map(x=>esc(x.name)+': '+esc(x.error)).join('<br>')+'<br><small>Check quantity mapping, the shared analysis period, exclusions and the maximum interpolation gap. The error above is retained instead of hiding it behind a generic “no pairs” message.</small></div>';
    $('scenarioBody').innerHTML=issues.map(x=>'<tr><td>'+esc(x.name)+'</td><td colspan="15" class="audit-bad">'+esc(x.error)+'</td></tr>').join('');
    for(const id of ['scatterChart','residualChart','cumulativeChart','exceedanceChart'])globalThis.Plotly?.purge(id);
    window.__ICM_WORKBENCH__.renderTimeSeriesComparisonMetrics?.();
    return;
  }
  try{await loadVendorScript('Plotly');}catch(error){if(stillCurrent())throw error;return;}
  if(!stillCurrent())return;
  const log=$('scatterScale').value==='log',firstPopulation=scatterPopulation(first.result,log),m=firstPopulation.metrics||{};
  const status=first.result.calculation_status||'unavailable',coverage=first.result.coverage_fraction,unit=comparisonUnit(first.result);
  const metric=(label,key,withUnit=false)=>{const p=metricPresentation(m,key,withUnit?unit:'');return metricCard(label,p.text,p.reason);};
  $('metricGrid').innerHTML=[
    metricCard('Calculation status',status,first.result.reason||''),
    metricCard('Valid support',coverage===null||coverage===undefined?'Not available':fmt(Number(coverage)*100,2)+'%',coverage===null||coverage===undefined?'paired temporal support is unavailable':''),
    metricCard(log?'Positive pairs':'Pairs',m.pairs??firstPopulation.pairs.length),
    ...(log?[metricCard('Removed ≤0 pairs',firstPopulation.removed_count)]:[]),
    metric('Pearson r','correlation'),
    metric('Regression R²','regression_r2'),
    metric('Slope','regression_slope'),
    metric('Intercept','regression_intercept',true),
    metric('RMSE','rmse',true),
    metric('MAE','mae',true),
    metric('Mean bias (M − O)','mean_bias',true),
    metric('NSE','nse'),
    metric('KGE 2009','kge_2009'),
  ].join('');
  const methodNote=$('comparisonMethodNote');
  if(methodNote){
    const genericNote=first.result.generic_numeric_comparison?' One or both selected channels have an unresolved hydraulic quantity, so this is shown as a raw numeric comparison without asserting hydraulic quantity or units. Classify the unresolved series when dimensional interpretation is required.':'';
    methodNote.innerHTML='<strong>Pairing and statistics.</strong> '+esc(first.result.pairing_method||'Canonical paired support')+'. Each model scenario uses its own valid paired support unless a common-support option is explicitly selected. '+esc(first.result.metric_weighting||'Sample-weighted metrics')+'. Blank analysis start/end means the complete common observed/modelled support is used.'+esc(genericNote)+' Plot zoom is display-only and does not change the analysis period.';
  }
  refreshPhysicalComparisonNotice();
  diagnostic.lastComparisonValidity={status,coverage,population:log?'positive-only':'all valid pairs'};

  const scatter=[];let lo=Infinity,hi=-Infinity;
  ok.forEach((entry,i)=>{
    const population=scatterPopulation(entry.result,log),pairs=population.pairs,metrics=population.metrics||{};
    const key=sourceKey(entry.model.item.id,entry.model.col),colour=state.modelColours[key]||palette[i%palette.length];
    const scenario=`${entry.model.item.displayName} · ${entry.model.col}`;
    const label=scenario.length>24?'M'+(i+1)+' · '+scenario.slice(0,17)+'…':scenario;
    for(const pair of pairs){
      for(const value of [pair.obs,pair.sim]){const n=Number(value);if(Number.isFinite(n)&&(!log||n>0)){lo=Math.min(lo,n);hi=Math.max(hi,n);}}
    }
    scatter.push({
      x:pairs.map(x=>x.obs),y:pairs.map(x=>x.sim),mode:'markers',name:esc(label),
      marker:{size:6,opacity:.48,color:colour},
      customdata:pairs.map(x=>[x.timestamp,x.obs,x.sim]),
      hovertemplate:'<b>'+esc(scenario)+'</b><br>%{customdata[0]}<br>Observed: %{customdata[1]:.5g}<br>Modelled: %{customdata[2]:.5g}<extra></extra>'
    });
    const fit=regressionLinePoints(metrics,pairs,log);
    if(fit)scatter.push({x:fit.x,y:fit.y,mode:'lines',name:esc(label)+' fit',line:{color:colour,width:2},hoverinfo:'skip'});
  });
  if(Number.isFinite(lo)&&Number.isFinite(hi)&&hi>lo)scatter.push({x:[lo,hi],y:[lo,hi],mode:'lines',name:'1:1 agreement',line:{dash:'dash',color:'#667085',width:1.6},hoverinfo:'skip'});
  const quantity=comparisonQuantity(first.result),unitSuffix=unit?` (${unit})`:'',axisUnitSuffix=` (${unit||'unit unresolved'})`,bounds=analysisBounds();
  const period=bounds.start||bounds.end?` · ${bounds.start||'data start'} → ${bounds.end||'data end'}`:' · full common support';
  const axisRange=Number.isFinite(lo)&&Number.isFinite(hi)&&hi>lo?(log?[Math.log10(lo),Math.log10(hi)]:[lo,hi]):undefined;
  await renderOwnedPlot(stillCurrent,'scatterChart',scatter,{
    template:'plotly_white',...(window.HydraDesign?.chartLayout()||{}),
    title:`Observed vs modelled ${quantity}${log?' · log₁₀ positive pairs':' · linear'}${period}`,
    legend:{orientation:'h',y:1.04,yanchor:'bottom',x:0,xanchor:'left'},
    xaxis:{title:{text:`Observed ${quantity}${axisUnitSuffix}`},type:log?'log':'linear',range:axisRange},
    yaxis:{title:{text:`Modelled ${quantity}${axisUnitSuffix}`},type:log?'log':'linear',range:axisRange,scaleanchor:'x',scaleratio:1},
    margin:{l:68,r:28,t:84,b:64},
    annotations:log&&firstPopulation.removed_count?[{xref:'paper',yref:'paper',x:1,y:-.17,xanchor:'right',showarrow:false,text:`${firstPopulation.removed_count} nonpositive pair(s) removed from log view`,font:{size:11,color:'#667085'}}]:[]
  },plotConfig('engineering-graph'));

  if(!stillCurrent())return;
  const rawFirst=scatterPopulation(first.result,false).pairs;
  await renderOwnedPlot(stillCurrent,'residualChart',[{x:rawFirst.map(x=>x.timestamp),y:rawFirst.map(x=>x.residual),mode:'lines',name:'Model − observed',line:{color:'#a62929',width:1.4}}],{template:'plotly_white',...(window.HydraDesign?.chartLayout()||{}),title:'Residual through time · all valid pairs',xaxis:{title:'Time'},yaxis:{title:`Residual${unitSuffix}`},margin:{l:60,r:20,t:50,b:50}},plotConfig('engineering-graph'));
  if(!stillCurrent())return;
  const obs=mappingObject(state.mapping.observed);
  let d={};
  try{if(!first.result.support_only)d=await job.worker.call('diagnostic_result',{obs_path:obs.item.virtualPath,obs_col:obs.col,model_path:first.model.item.virtualPath,model_col:first.model.col,max_gap_seconds:Number($('gapInput').value||900),offset_minutes:Number($('offsetInput').value||0),...analysisBounds(),exclusions_json:JSON.stringify([...exclusionPayload(true,'observed',state.mapping.observed),...exclusionPayload(true,'model',sourceKey(first.model.id,first.model.col))])});}
  catch(error){if(stillCurrent())throw error;return;}
  const cum=d.cumulative||[];
  if(!stillCurrent())return;
  await renderOwnedPlot(stillCurrent,'cumulativeChart',[{x:cum.map(x=>x.timestamp),y:cum.map(x=>x.obs_cumulative_m3),name:'Observed cumulative',mode:'lines',line:{color:$('obsColor').value}},{x:cum.map(x=>x.timestamp),y:cum.map(x=>x.sim_cumulative_m3),name:'Model cumulative',mode:'lines',line:{color:state.modelColours[sourceKey(first.model.id,first.model.col)]||palette[0]}}],{template:'plotly_white',...(window.HydraDesign?.chartLayout()||{}),title:d.flow_diagnostics_available?'Cumulative volume':'Unavailable — flow inputs and unmasked support required',xaxis:{title:'Time'},yaxis:{title:/flow/i.test(obs.col)?'m³':'value × s'},margin:{l:55,r:20,t:45,b:50}},plotConfig('engineering-graph'));
  const oe=d.observed_exceedance||[],me=d.modelled_exceedance||[],okey=oe.length?Object.keys(oe[0]).find(k=>!['exceedance_fraction','weight'].includes(k)):null,mkey=me.length?Object.keys(me[0]).find(k=>!['exceedance_fraction','weight'].includes(k)):null;
  if(!stillCurrent())return;
  await renderOwnedPlot(stillCurrent,'exceedanceChart',[{x:oe.map(x=>100*x.exceedance_fraction),y:oe.map(x=>x[okey]),name:'Observed',mode:'lines',line:{color:$('obsColor').value}},{x:me.map(x=>100*x.exceedance_fraction),y:me.map(x=>x[mkey]),name:'Modelled',mode:'lines',line:{color:state.modelColours[sourceKey(first.model.id,first.model.col)]||palette[0]}}],{template:'plotly_white',...(window.HydraDesign?.chartLayout()||{}),title:d.flow_diagnostics_available?'Flow duration — left-support time weighting':'Unavailable — flow inputs and unmasked support required',xaxis:{title:'Exceedance %'},yaxis:{title:'Value'},margin:{l:55,r:20,t:45,b:50}},plotConfig('engineering-graph'));

  if(!stillCurrent())return;
  if(!first.result.support_only)owners.add(first);
  $('scenarioBody').innerHTML=state.comparisons.map(x=>{
    if(!x.result)return `<tr><td>${esc(x.model.item.displayName)} · ${esc(x.model.col)}</td><td colspan="15" class="audit-bad">${esc(x.error||'Unavailable')}</td></tr>`;
    const pop=scatterPopulation(x.result,false),q=x.result.metrics||pop.metrics||{},uq=comparisonUnit(x.result);
    const cell=(key,withUnit=false)=>{const p=metricPresentation(q,key,withUnit?uq:'');return `<span${p.reason?` title="${esc(p.reason)}"`:''}>${esc(p.text)}</span>`;};
    return `<tr><td>${esc(x.model.item.displayName)} · ${esc(x.model.col)}</td><td>${q.pairs??pop.pairs.length}</td><td>${cell('obs_mean',true)}</td><td>${cell('sim_mean',true)}</td><td>${cell('obs_peak',true)}</td><td>${cell('sim_peak',true)}</td><td>${cell('correlation')}</td><td>${cell('regression_r2')}</td><td>${cell('regression_slope')}</td><td>${cell('regression_intercept',true)}</td><td>${cell('rmse',true)}</td><td>${cell('mae',true)}</td><td>${cell('mean_bias',true)}</td><td>${cell('nse')}</td><td>${cell('kge_2009')}</td><td>${x.result.coverage_fraction==null?'Not available':fmt(Number(x.result.coverage_fraction)*100,1)+'%'}</td></tr>`;
  }).join('');
  window.__ICM_WORKBENCH__.renderTimeSeriesComparisonMetrics?.();
}

function useGraphZoom(){const r=$('timeChart')?.layout?.xaxis?.range;if(r?.length===2){$('analysisStart').value=toLocalInput(r[0]);$('analysisEnd').value=toLocalInput(r[1]);$('analysisStart').dispatchEvent(new Event('change',{bubbles:true}));$('analysisEnd').dispatchEvent(new Event('change',{bubbles:true}));}}

function storageInputSignature(){
  const levelKey=$('storageLevelSelect')?.value||'',flowKey=$('storageFlowSelect')?.value||'';
  return JSON.stringify({
    analysis:analysisSignature(),
    level:workspaceSeries(levelKey),
    flow:workspaceSeries(flowKey),
    level_unit_override:$('storageLevelUnit')?.value||null,
    flow_unit_override:$('storageFlowUnit')?.value||null,
    threshold:nullableNumber($('storageThreshold')?.value??''),
    threshold_unit:$('storageThresholdUnit')?.value||null,
    target_count:Number($('targetCount')?.value||10),
    exclusions:exclusionPayload(false,'model',levelKey),
  });
}
function ratingAgreementOptions(){
  return {offsetMinutes:0,observedUnit:$('ratingObsDepthUnit')?.value||null,
    modelUnit:$('ratingModelDepthUnit')?.value||null};
}
function ratingInputSignature(){
  const observed=mappingObject($('ratingObsDepth')?.value),model=mappingObject($('ratingModelDepth')?.value);
  const agreement=observed&&model&&(!$('ratingObsFlow')?.value||!$('ratingModelFlow')?.value)
    ?comparisonReadiness(observed,model,ratingAgreementOptions()):null;
  return JSON.stringify({
    analysis:analysisSignature(),agreement:agreement?{scope:agreement.scope,checks:agreement.checks}:null,
    observedDepth:$('ratingObsDepth')?.value||'',
    observedDepthUnit:$('ratingObsDepthUnit')?.value||'',
    observedFlow:$('ratingObsFlow')?.value||'',
    observedFlowUnit:$('ratingObsFlowUnit')?.value||'',
    modelDepth:$('ratingModelDepth')?.value||'',
    modelDepthUnit:$('ratingModelDepthUnit')?.value||'',
    modelFlow:$('ratingModelFlow')?.value||'',
    modelFlowUnit:$('ratingModelFlowUnit')?.value||'',
  });
}
function ratingAssetIdentity(selection){
  if(!selection)return null;
  const snapshot=window.ICMProjectRegistry?.snapshot?.();
  const source=(snapshot?.sources||[]).find(x=>x.id===selection.item.id);
  return source?.assetId||selection.item?.parsed?.metadata?.monitor||null;
}
function ratingDiameterContext(depthSelection,flowSelection){
  const normalise=value=>String(value||'').trim().toLowerCase().replace(/[^a-z0-9]+/g,'');
  const depthAsset=ratingAssetIdentity(depthSelection),flowAsset=ratingAssetIdentity(flowSelection);
  if(depthAsset&&flowAsset&&normalise(depthAsset)!==normalise(flowAsset)){
    return {status:'asset-mismatch',monitor:depthAsset,reason:'Selected observed depth/level and flow resolve to different monitored assets.'};
  }
  const monitor=depthAsset||flowAsset||null;
  if(String(seriesQuantity(depthSelection?.item,depthSelection?.col)||'').toLowerCase()!=='depth'){
    return {status:'generic',monitor,reason:'Absolute level/stage cannot be normalised by pipe diameter without a defensible invert/reference; using a generic data-fitted relationship.'};
  }
  const survey=window.__ICM_WORKBENCH__?.survey,association=survey?.association;
  if(!association||!monitor)return {status:'generic',monitor,reason:'No monitor-specific fm_rg_assoc diameter is available; using a generic data-fitted relationship.'};
  const matches=(association.records||[]).filter(x=>normalise(x.monitor)===normalise(monitor));
  const blocking=(association.issues||[]).filter(x=>String(x.severity).toLowerCase()==='error'&&normalise(x.monitor)===normalise(monitor));
  if(blocking.length||matches.length!==1){
    return {status:'ambiguous',monitor,reason:'The fm_rg_assoc association for this monitor is ambiguous; diameter is not applied.',issues:blocking};
  }
  const record=matches[0],diameter=Number(record.diameter_mm);
  if(!Number.isFinite(diameter)||diameter<=0){
    return {status:'generic',monitor,reason:'The matched fm_rg_assoc row has no valid positive diameter; using a generic data-fitted relationship.'};
  }
  return {
    status:'diameter-informed',monitor,diameter_mm:diameter,
    source:{
      file:survey.associationSource?.name||record.source||'fm_rg_assoc.xlsx',
      sheet:survey.associationSource?.sheet||association.sheet_name||null,
      sha256:survey.associationSource?.sha256||null,
      row:record.row||null,
      source_unit:record.diameter_source_unit||'mm',
    },
    reason:'Monitor-specific fm_rg_assoc diameter applied to H/D and crown-depth context.'
  };
}
function ratingExclusions(role,selections){
  const rows=[];
  for(const selection of selections.filter(Boolean)){
    rows.push(...exclusionPayload(true,role,sourceKey(selection.item.id,selection.col)));
  }
  return [...new Map(rows.map(x=>[JSON.stringify(x),x])).values()];
}
async function runRating(){
  const od=mappingObject($('ratingObsDepth').value),of=mappingObject($('ratingObsFlow').value),md=mappingObject($('ratingModelDepth').value),mf=mappingObject($('ratingModelFlow').value);
  if(!od)throw new Error('Select observed depth or level.');
  const gap=Number($('gapInput').value||900),requestSignature=ratingInputSignature();
  const job=ratingJobs.start(), current=()=>job.current()&&requestSignature===ratingInputSignature();
  try{
  await loadVendorScript('Plotly');
  if(!current())return;

  // Depth/level agreement uses the canonical Python comparison regression. Do
  // not create a second JavaScript regression implementation.
  if(md && (!of || !mf)){
    const options=ratingAgreementOptions();
    const readiness=comparisonReadiness(od,md,options);
    if(!readiness.canCalculate){
      diagnostic.ratingComparisonReadiness?.open();
      throw new Error('Depth / level agreement requires like-for-like vertical quantities and a reviewed basis. '+readiness.reason);
    }
    const depth=await job.worker.call('compare_series',{
      obs_path:od.item.virtualPath,obs_col:od.col,
      model_path:md.item.virtualPath,model_col:md.col,
      max_gap_seconds:gap,...analysisBounds(),
      obs_unit:$('ratingObsDepthUnit')?.value||null,
      model_unit:$('ratingModelDepthUnit')?.value||null,
      exclusions_json:JSON.stringify([
        ...ratingExclusions('observed',[od]),
        ...ratingExclusions('model',[md]),
      ]),
    });
    if(!current())return;
    const support=comparisonReadiness(od,md,{...options,coverage:depth.coverage});
    if(!support.canUseMetrics)throw new Error(support.checks.support.reason);
    const points=(depth.paired||[]).filter(row=>Number.isFinite(row.obs)&&Number.isFinite(row.sim));
    const metrics=depth.metrics||{};
    if(points.length<2)throw new Error('Depth/level comparison has fewer than 2 bounded valid pairs in the selected analysis period.');
    const slope=metrics.regression_slope,intercept=metrics.regression_intercept;
    const xs=points.map(p=>p.obs),ys=points.map(p=>p.sim);
    const [obsLo,obsHi]=finiteBounds(xs),[simLo,simHi]=finiteBounds(ys),lo=Math.min(obsLo,simLo),hi=Math.max(obsHi,simHi);
    const fitAvailable=Number.isFinite(slope)&&Number.isFinite(intercept);
    const unit=depth.observed_unit||seriesUnit(od.item,od.col)||'';
    const traces=[
      {x:xs,y:ys,mode:'markers',name:'Paired depth / level',marker:{size:5,opacity:.38,color:$('obsColor').value},
       customdata:points.map(x=>x.timestamp),hovertemplate:'Observed %{x:.4g}<br>Modelled %{y:.4g}<extra></extra>'},
      {x:[lo,hi],y:[lo,hi],mode:'lines',name:'1:1',line:{dash:'dash',color:'#667085'}},
    ];
    if(fitAvailable)traces.push({x:[lo,hi],y:[intercept+slope*lo,intercept+slope*hi],mode:'lines',name:'Python fitted relationship',line:{width:2,color:state.modelColours[state.mapping.models[0]]||palette[0]}});
    if(!await renderOwnedPlot(current,'ratingChart',traces,{template:'plotly_white',...(window.HydraDesign?.chartLayout()||{}),title:'Observed vs modelled depth / level agreement',xaxis:{title:'Observed'+(unit?' ('+unit+')':'')},yaxis:{title:'Modelled'+(unit?' ('+unit+')':'')},margin:{l:65,r:24,t:48,b:58},legend:{orientation:'h',y:1.13}},plotConfig('engineering-graph')))return;
    $('ratingSummary').innerHTML=`<div class="summary-box"><div><strong>${fmt(points.length,0)}</strong><span>Valid paired points</span></div><div><strong>${fmt(metrics.rmse,4)}${unit?' '+esc(unit):''}</strong><span>RMSE</span></div><div><strong>${fmt(metrics.mean_bias,4)}${unit?' '+esc(unit):''}</strong><span>Mean error (model − observed)</span></div><div><strong>${fmt(metrics.regression_r2,4)}</strong><span>Regression R²</span></div><div><strong>${fitAvailable?'Hmodel = '+fmt(intercept,4)+' + '+fmt(slope,4)+' Hobs':'Unavailable'}</strong><span>Authoritative Python least-squares fit</span></div></div><div class="pool-summary">Depth/level agreement fit from canonical bounded pairs. Add observed and model flow selections to switch to the empirical Q–H rating diagnostic.</div>`;
    state.rating={kind:'depth-agreement',result:depth,context:null,signature:requestSignature,
      config:{observedDepth:workspaceSeries($('ratingObsDepth').value),observedDepthUnit:options.observedUnit,
        modelDepth:workspaceSeries($('ratingModelDepth').value),modelDepthUnit:options.modelUnit}};
    diagnostic.ratingComparisonReadiness?.refresh();
    return;
  }

  if(!of)throw new Error('Select observed flow for a Q–H rating diagnostic.');
  const diameterContext=ratingDiameterContext(od,of);
  if(diameterContext.status==='asset-mismatch')throw new Error(diameterContext.reason);
  const bounds=analysisBounds();
  const args={
    obs_depth_path:od.item.virtualPath,obs_depth_col:od.col,
    obs_flow_path:of.item.virtualPath,obs_flow_col:of.col,
    max_gap_seconds:gap,start:bounds.start,end:bounds.end,
    obs_depth_unit:$('ratingObsDepthUnit')?.value||null,
    obs_flow_unit:$('ratingObsFlowUnit')?.value||null,
    model_depth_unit:$('ratingModelDepthUnit')?.value||null,
    model_flow_unit:$('ratingModelFlowUnit')?.value||null,
    obs_exclusions_json:JSON.stringify(ratingExclusions('observed',[od,of])),
    model_exclusions_json:JSON.stringify(ratingExclusions('model',[md,mf])),
    diameter_mm:diameterContext.status==='diameter-informed'?diameterContext.diameter_mm:null,
    diameter_source:diameterContext.source||null,
    monitor:diameterContext.monitor||null,
  };
  if(md&&mf)Object.assign(args,{model_depth_path:md.item.virtualPath,model_depth_col:md.col,model_flow_path:mf.item.virtualPath,model_flow_col:mf.col});
  const r=await job.worker.call('rating_sources_result',args,'advanced_bridge');
  if(!current())return;
  const o=r.observed||{},m=r.modelled||null;
  const mode=o.rating_mode==='diameter-informed-data-fit'?'Diameter-informed data fit':'Data-fitted / Generic Rating Curve';
  const provenance=diameterContext.status==='diameter-informed'
    ?`D = ${fmt(diameterContext.diameter_mm,1)} mm · ${esc(diameterContext.source?.file||'fm_rg_assoc.xlsx')}${diameterContext.source?.sheet?' · '+esc(diameterContext.source.sheet):''}`
    :esc(diameterContext.reason||'No reliable diameter association available.');
  const observedEquation=o.ok?`Q = ${fmt(o.a,5)} H^${fmt(o.b,4)}`:'Unavailable';
  const normalised=o.ok&&o.rating_mode==='diameter-informed-data-fit'?`Q = ${fmt(o.k_at_h_over_d_1,5)} (H/D)^${fmt(o.b,4)}`:'—';
  const traces=[],shapes=[],annotations=[];
  for(const [label,fit,color] of [['Observed',o,$('obsColor').value],['Modelled',m,state.modelColours[state.mapping.models[0]]||palette[0]]]){
    if(!fit?.ok)continue;
    const pts=fit.points||[];
    traces.push({x:pts.map(x=>x.depth),y:pts.map(x=>x.flow),mode:'markers',name:label+' valid pairs',marker:{size:5,opacity:.35,color},
      customdata:pts.map(x=>x.timestamp),hovertemplate:'Depth %{x:.4g} m<br>Flow %{y:.4g} m³/s<br>%{customdata}<extra>'+label+'</extra>'});
    const xmin=fit.depth_min,xmax=fit.depth_max,x=Array.from({length:80},(_,i)=>xmin+(xmax-xmin)*i/79);
    traces.push({x,y:x.map(h=>fit.a*h**fit.b),mode:'lines',name:label+' empirical fit',line:{color,width:2}});
  }
  if(o.rating_mode==='diameter-informed-data-fit'&&Number.isFinite(Number(o.diameter_m))){
    shapes.push({type:'line',xref:'x',yref:'paper',x0:o.diameter_m,x1:o.diameter_m,y0:0,y1:1,line:{dash:'dot',width:1.5,color:'#667085'}});
    annotations.push({xref:'x',yref:'paper',x:o.diameter_m,y:1,text:`Pipe crown D = ${fmt(o.diameter_mm,1)} mm`,showarrow:false,yanchor:'bottom',font:{size:10,color:'#475467'}});
  }
  if(!await renderOwnedPlot(current,'ratingChart',traces,{template:'plotly_white',...(window.HydraDesign?.chartLayout()||{}),title:'Flow–depth rating relationship',xaxis:{title:'Depth / hydraulic head (m)'},yaxis:{title:'Flow (m³/s)'},margin:{l:68,r:24,t:52,b:60},legend:{orientation:'h',y:1.15},shapes,annotations},plotConfig('engineering-graph')))return;
  $('ratingSummary').innerHTML=`<div class="summary-box"><div><strong>${esc(mode)}</strong><span>Rating method</span></div><div><strong>${observedEquation}</strong><span>Observed empirical fit · m³/s, m</span></div><div><strong>${fmt(o.r2,4)}</strong><span>Observed log-space R²</span></div><div><strong>${o.n??0}</strong><span>Positive valid fit pairs</span></div><div><strong>${normalised}</strong><span>${o.rating_mode==='diameter-informed-data-fit'?'Diameter-normalised form':'H/D not available'}</span></div><div><strong>${o.rating_mode==='diameter-informed-data-fit'?(o.free_surface_pairs+' / '+o.surcharged_pairs):'—'}</strong><span>Below crown / at-or-above crown pairs</span></div><div><strong>${m?.ok?`Q = ${fmt(m.a,5)} H^${fmt(m.b,4)}`:'Unavailable'}</strong><span>Model empirical fit</span></div><div><strong>${m?.ok?fmt(m.r2,4):'—'}</strong><span>Model log-space R²</span></div></div><div class="pool-summary"><strong>Association:</strong> ${provenance}<br><strong>Method:</strong> Positive finite canonical depth/flow pairs at source resolution; bounded interpolation; exclusions and selected analysis period applied before fitting. Diameter provides H/D/crown context only and does not imply a theoretical Manning capacity.</div>`;
  state.rating={kind:'flow-depth',result:r,context:diameterContext,signature:requestSignature,config:{observedDepth:workspaceSeries($('ratingObsDepth').value),observedDepthUnit:$('ratingObsDepthUnit')?.value||null,observedFlow:workspaceSeries($('ratingObsFlow').value),observedFlowUnit:$('ratingObsFlowUnit')?.value||null,modelDepth:workspaceSeries($('ratingModelDepth').value),modelDepthUnit:$('ratingModelDepthUnit')?.value||null,modelFlow:workspaceSeries($('ratingModelFlow').value),modelFlowUnit:$('ratingModelFlowUnit')?.value||null}};
  diagnostic.lastRating={mode:o.rating_mode||'data-fitted-generic',monitor:diameterContext.monitor||null,diameter_mm:diameterContext.diameter_mm||null,pairs:o.n||0};
  }catch(error){if(current())throw error;}
  finally{job.finish();}
}

async function runDwf(){
  const flowKey=$('dwfFlowSelect').value,flow=mappingObject(flowKey),rain=mappingObject(state.mapping.rain);
  if(!flow)throw new Error('Select observed flow.');
  const rainSemantics=rain?rainfallSemanticsFor(rain.item,rain.col):'unresolved';
  if(rain&&rainSemantics==='unresolved')throw new Error('Confirm whether the mapped rainfall values are intensity or incremental depth before calculating DWF.');
  const signature=dwfInputSignature(),generation=++state.dwfGeneration,bounds=analysisBounds();
  const r=await engine.call('dwf_scaled',{
    flow_path:flow.item.virtualPath,flow_col:flow.col,
    flow_unit_override:$('dwfFlowUnit')?.value||null,
    rain_path:rain?.item.virtualPath||null,rain_col:rain?.col||'rainfall',
    rain_factor:Number($('rainFactor').value||1),
    rainfall_semantics:rainSemantics,
    dry_day_mm:Number($('dwfDryDay').value||1),
    baseline_days:Number($('dwfBaselineDays').value||28),
    min_dry_days:5,adp_hours:Number($('dwfAdpHours').value||6),
    start:bounds.start,end:bounds.end,
    flow_exclusions_json:JSON.stringify(exclusionPayload(true,'observed',flowKey)),
    rainfall_exclusions_json:JSON.stringify(exclusionPayload(true,'rainfall',state.mapping.rain))
  },'advanced_bridge');
  if(generation!==state.dwfGeneration||signature!==dwfInputSignature())throw new Error('DWF inputs changed while calculation was running. The late result was discarded.');
  state.dwfResult=r;state.dwfSignature=signature;
  const dwfValue=r.average_dwf==null?'—':fmt(r.average_dwf,5)+' '+esc(r.flow_unit||'');
  const period=(r.analysis_start||r.analysis_end)?esc((r.analysis_start||'source start')+' → '+(r.analysis_end||'source end')):'Full mapped source support';
  $('dwfSummary').innerHTML=`<div class="summary-box"><div><strong>${esc(r.available)}</strong><span>availability/confidence</span></div><div><strong>${dwfValue}</strong><span>average DWF</span></div><div><strong>${r.dry_days_used??'—'}</strong><span>dry days used</span></div><div><strong>${fmt(r.dry_day_threshold_mm,2)} mm</strong><span>dry-day threshold</span></div><div><strong>${r.baseline_days??'—'}</strong><span>baseline days</span></div><div><strong>${fmt(r.adp_hours,1)} hr</strong><span>ADP window</span></div></div><div class="pool-summary">Analysis support: ${period} · ${r.excluded_flow_rows||0} excluded flow row(s) · ${r.excluded_rainfall_rows||0} excluded rainfall row(s) · ${esc(r.context_method||'canonical DWF method')}.</div>${r.reason?`<div class="pool-summary">${esc(r.reason)}</div>`:''}`;
}

function syncExclusionsFromEditor(){
  const root=$('exclusionRows');
  if(!root||typeof root.querySelectorAll!=='function')return;
  root.querySelectorAll('.ex-row').forEach(row=>{
    const entry=state.exclusions.find(x=>x.id===row.dataset.id);
    if(!entry)return;
    row.querySelectorAll('[data-field]').forEach(input=>{
      entry[input.dataset.field]=input.type==='checkbox'?input.checked:input.value;
    });
  });
}
function exclusionPayload(strict=true,role=null,key=null){
  syncExclusionsFromEditor();
  const rows=[];
  for(const x of state.exclusions){
    const scope=x.scope||'both';
    if(role && (x.enabled===false || !(scope===role || (scope==='both'&&['observed','model'].includes(role)) || scope===key || (x.target && key && JSON.stringify(x.target)===JSON.stringify(workspaceSeries(key))))))continue;
    if(!x.start&&!x.end&&!String(x.reason||'').trim())continue;
    if(!x.start||!x.end||!String(x.reason||'').trim()){if(strict)throw new Error('Every exclusion requires start, end and a reason.');continue;}
    const start=modelClock(x.start),end=modelClock(x.end);
    if(end<=start)throw new Error('Exclusion end must be after start.');
    rows.push({...x,id:x.id,start,end,reason:x.reason.trim(),source:'user',scope,enabled:x.enabled!==false,time_basis:'model clock/unspecified',target:scope.startsWith('[')?workspaceSeries(scope):null});
  }
  return rows;
}
function addExclusionRow(value={}){state.exclusions.push({id:crypto.randomUUID(),start:value.start||'',end:value.end||'',reason:'',enabled:true,scope:'both',...value});renderExclusions();}
function renderExclusions(){
  const surveyRecords=window.__ICM_WORKBENCH__?.survey?.association?.records||[];
  const surveyScopes=[];
  const monitorNames=[...new Set(surveyRecords.map(row=>String(row.monitor||'').trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));
  for(const monitor of monitorNames){
    surveyScopes.push(['survey:monitor:'+monitor+':all','Survey · '+monitor+' · all hydraulic']);
    surveyScopes.push(['survey:monitor:'+monitor+':flow','Survey · '+monitor+' · flow']);
    surveyScopes.push(['survey:monitor:'+monitor+':depth','Survey · '+monitor+' · depth']);
    surveyScopes.push(['survey:monitor:'+monitor+':velocity','Survey · '+monitor+' · velocity']);
  }
  const gaugeNames=[...new Set(surveyRecords.map(row=>String(row.rain_gauge||'').trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));
  for(const gauge of gaugeNames)surveyScopes.push(['survey:gauge:'+gauge+':rainfall','Survey · '+gauge+' · rainfall']);
  const scopes=[['both','Observed + models'],['observed','Observed / EDM'],['model','All mapped models'],['rainfall','Rainfall'],...surveyScopes,...state.mapping.models.map(key=>{const m=mappingObject(key);return [key,seriesLabel(m.item,m.col)];})];
  $('exclusionRows').innerHTML=state.exclusions.length?state.exclusions.map(e=>`<div class="ex-row" data-id="${esc(e.id)}"><label>Enabled<input type="checkbox" data-field="enabled" ${e.enabled!==false?'checked':''}></label><label>Start<input type="datetime-local" step="1" data-field="start" value="${esc(modelClock(e.start))}"></label><label>End<input type="datetime-local" step="1" data-field="end" value="${esc(modelClock(e.end))}"></label><label>Scope<select data-field="scope">${([...(scopes),...(!scopes.some(([v])=>v===(e.scope||'both'))?[[(e.scope||'both'),'Saved survey scope']]:[])]).map(([v,n])=>`<option value="${esc(v)}" ${(e.scope||'both')===v?'selected':''}>${esc(n)}</option>`).join('')}</select></label><label>Reason<input type="text" data-field="reason" value="${esc(e.reason)}"></label><button class="btn quiet remove-ex" data-id="${esc(e.id)}">Remove</button></div>`).join(''):'<div class="pool-summary">No exclusion periods.</div>';
  document.querySelectorAll('.ex-row input,.ex-row select').forEach(inp=>inp.addEventListener('change',()=>{const e=state.exclusions.find(x=>x.id===inp.closest('.ex-row').dataset.id);if(e){state.exclusionHistory??=[];state.exclusionHistory.push({...e,changed_at:new Date().toISOString()});e[inp.dataset.field]=inp.type==='checkbox'?inp.checked:inp.value;}try{exclusionPayload(true);}catch{return;}void drawTimeChart().catch(err=>showError('mappingStatus',err?.message||err));}));
  document.querySelectorAll('.remove-ex').forEach(b=>b.addEventListener('click',()=>{state.deletedExclusions??=[];state.deletedExclusions.push(state.exclusions.find(x=>x.id===b.dataset.id));state.exclusions=state.exclusions.filter(x=>x.id!==b.dataset.id);renderExclusions();void guarded('spillRunStatus',()=>drawTimeChart());}));
  window.dispatchEvent(new CustomEvent('icm:exclusions-changed',{detail:{}}));
}

async function runRainEvents(){
  const rain=mappingObject(state.mapping.rain);if(!rain)throw new Error('Map a rainfall series first.');
  const semantics=rainfallSemanticsFor(rain.item,rain.col);
  if(semantics==='unresolved')throw new Error('Confirm whether the mapped rainfall values are intensity or incremental depth before calculating rainfall events.');
  const criteria=appliedRainCriteria(),bounds=analysisBounds(),signature=rainEventInputSignature(),generation=++state.rainEventGeneration;
  const r=await engine.call('rainfall_event_scaled',{
    path:rain.item.virtualPath,column:rain.col,
    conversion_factor:Number($('rainFactor').value||1),
    minimum_intensity:criteria.minimum_intensity,
    minimum_intensity_duration_min:criteria.minimum_intensity_duration_min,
    minimum_depth_mm:criteria.minimum_depth_mm,
    minimum_event_duration_min:criteria.minimum_event_duration_min,
    dry_gap_min:criteria.dry_gap_min,
    rainfall_semantics:semantics,
    exclusions_json:JSON.stringify(exclusionPayload(true,'rainfall')),
    start:bounds.start,
    end:bounds.end
  },'advanced_bridge');
  if(generation!==state.rainEventGeneration||signature!==rainEventInputSignature())throw new Error('Rainfall-event inputs changed while calculation was running. The late result was discarded.');
  state.rainEventResult=r;state.rainEventSignature=signature;state.rainEvents=r.events||[];
  const periodText=(r.criteria.analysis_start||r.criteria.analysis_end_exclusive)
    ? '<div class="pool-summary"><strong>Assessment period:</strong> '+esc(r.criteria.analysis_start||'source start')+' to '+esc(r.criteria.analysis_end_exclusive||'source end')+' (end exclusive).</div>'
    : '';
  $('rainEventSummary').innerHTML=`<div class="summary-box"><div><strong>${r.count}</strong><span>qualifying events</span></div><div><strong>${fmt(r.criteria.minimum_intensity,2)}</strong><span>minimum intensity</span></div><div><strong>${fmt(r.criteria.minimum_depth_mm,2)} mm</strong><span>minimum depth</span></div><div><strong>${fmt(r.criteria.dry_gap_min,1)} min</strong><span>dry gap</span></div></div>`+periodText;
  $('rainEventBody').innerHTML=state.rainEvents.map(e=>`<tr><td>${e.event}</td><td>${esc(e.start)}</td><td>${esc(e.end)}</td><td>${fmt(e.duration_min,1)}</td><td>${fmt(e.total_depth_mm,3)}</td><td>${fmt(e.peak_intensity,3)}</td><td>${fmt(e.intensity_streak_min,1)}</td></tr>`).join('');
  await drawTimeChart();
  await renderEventResponses(generation,signature);
}
async function renderEventResponses(expectedGeneration=state.rainEventGeneration,expectedSignature=state.rainEventSignature){
  const obs=mappingObject(state.mapping.observed),model=currentModels()[0];
  if(!obs||!model||!state.rainEvents.length){$('eventResponseBody').innerHTML='';return;}
  const modelKey=sourceKey(model.item.id,model.col);
  const responseSignature=JSON.stringify({event_signature:expectedSignature,observed:workspaceSeries(state.mapping.observed),model:workspaceSeries(modelKey),observed_exclusions:exclusionPayload(false,'observed',state.mapping.observed),model_exclusions:exclusionPayload(false,'model',modelKey),max_gap_seconds:Number($('gapInput')?.value||900)});
  const r=await engine.call('event_response_result',{obs_path:obs.item.virtualPath,obs_col:obs.col,model_path:model.item.virtualPath,model_col:model.col,events_json:JSON.stringify(state.rainEvents),baseline_hours:3,post_hours:6,observed_exclusions_json:JSON.stringify(exclusionPayload(true,'observed',state.mapping.observed)),model_exclusions_json:JSON.stringify(exclusionPayload(true,'model',modelKey)),max_gap_seconds:Number($('gapInput')?.value||900)});
  const currentModel=currentModels()[0],currentModelKey=currentModel?sourceKey(currentModel.item.id,currentModel.col):'';
  const currentSignature=JSON.stringify({event_signature:state.rainEventSignature,observed:workspaceSeries(state.mapping.observed),model:currentModel?workspaceSeries(currentModelKey):null,observed_exclusions:exclusionPayload(false,'observed',state.mapping.observed),model_exclusions:currentModel?exclusionPayload(false,'model',currentModelKey):[],max_gap_seconds:Number($('gapInput')?.value||900)});
  if(expectedGeneration!==state.rainEventGeneration||!rainEventsFresh()||responseSignature!==currentSignature)throw new Error('Event-response inputs changed while calculation was running. The late result was discarded.');
  $('eventResponseBody').innerHTML=(r.rows||[]).map(x=>`<tr><td>${x.event}</td><td>${esc(x.rain_start)}</td><td>${fmt(x.rain_depth_mm,2)}</td><td>${fmt(x.observed_baseline,4)}</td><td>${fmt(x.observed_uplift,4)}</td><td>${fmt(x.modelled_uplift,4)}</td><td>${fmt(x.uplift_error_percent,1)}</td><td>${fmt(x.peak_lag_minutes,1)}</td></tr>`).join('');
}
function criteriaModeChanged(){
  const mode=$('rainCriteriaMode').value||'manual';
  const fields={
    rainMinIntensity:5,
    rainIntensityDuration:mode==='wapug-under50'?4:6,
    rainEventDuration:mode==='wapug-under50'?30:60,
    rainTotalDepth:5,
    rainDryGap:15,
  };
  const manual=mode==='manual';
  for(const [id,presetValue] of Object.entries(fields)){
    const el=$(id);if(!el)continue;
    if(manual){
      if(el.dataset.presetActive==='true'&&el.dataset.manualValue!=null)el.value=el.dataset.manualValue;
      el.disabled=false;
      delete el.dataset.presetActive;
      continue;
    }
    if(el.dataset.presetActive!=='true')el.dataset.manualValue=el.value;
    el.value=String(presetValue);
    el.disabled=true;
    el.dataset.presetActive='true';
  }
}
async function runHealth(){
  const signature=healthInputSignature(),generation=++state.healthGeneration,rows=[];
  for(const item of state.files.values()){
    if(item.status!=='ready'||item.parsed?.metadata?.source_kind==='detriment_report')continue;
    try{
      const r=await engine.call('data_assessment',{path:item.virtualPath,max_gap_seconds:Number($('gapInput').value||900)});
      if(generation!==state.healthGeneration||signature!==healthInputSignature())throw new Error('Data Health inputs changed while calculation was running. The late result was discarded.');
      for(const x of r.weekly||[])rows.push({...x,file:item.displayName});
    }catch(err){
      if(generation!==state.healthGeneration||signature!==healthInputSignature())throw err;
      rows.push({file:item.displayName,comment:String(err?.message||err),rag:'Red'});
    }
  }
  if(generation!==state.healthGeneration||signature!==healthInputSignature())throw new Error('Data Health inputs changed while calculation was running. The late result was discarded.');
  state.healthResult={rows:JSON.parse(JSON.stringify(rows))};state.healthSignature=signature;
  $('healthBody').innerHTML=rows.map(x=>`<tr><td>${esc(x.file)}</td><td>${x.week_ending?esc(modelClock(x.week_ending).slice(0,10)):'—'}</td><td>${esc(x.channel||'—')}</td><td>${fmt(x.coverage_percent,1)}</td><td>${fmt(x.minimum)}</td><td>${fmt(x.mean)}</td><td>${fmt(x.maximum)}</td><td>${fmt(x.zero_percent,1)}</td><td>${fmt(Number(x.flatline_minutes)/60,1)}</td><td>${x.out_of_range_count??'—'}</td><td>${x.large_gap_count??'—'}</td><td class="${x.rag==='Green'?'audit-good':x.rag==='Red'?'audit-bad':'audit-warn'}">${esc(x.rag||'—')}</td><td>${esc(x.comment||'')}</td></tr>`).join('');
}

async function runSpills(){const obs=mappingObject(state.mapping.observed),model=currentModels()[0],exc=JSON.stringify(exclusionPayload()),gap=Number($('gapInput').value||900);if(!obs&&!model)throw new Error('Apply observed/model mappings first.');state.spills={};if(obs&&$('obsThreshold').value!=='')state.spills.observed=await engine.call('spill_result',{path:obs.item.virtualPath,column:obs.col,threshold:Number($('obsThreshold').value),exclusions_json:exc,max_gap_seconds:gap});if(model&&$('modelThreshold').value!=='')state.spills.model=await engine.call('spill_result',{path:model.item.virtualPath,column:model.col,threshold:Number($('modelThreshold').value),exclusions_json:exc,max_gap_seconds:gap});renderSpills();await drawTimeChart();}
function spillSummaryHtml(r){if(!r)return'<div class="pool-summary">Not calculated.</div>';return `<div class="summary-box"><div><strong>${fmt(r.total_spill_count,0)}</strong><span>12/24 spill count</span></div><div><strong>${fmt(r.total_spill_duration_hours,3)} h</strong><span>physical duration</span></div><div><strong>${r.coverage_fraction==null?'—':fmt(r.coverage_fraction*100,1)+'%'}</strong><span>assessable coverage</span></div><div><strong>${fmt((r.excluded_seconds||0)/3600,2)} h</strong><span>excluded</span></div><div><strong>${fmt((r.unknown_seconds||0)/3600,2)} h</strong><span>unknown gap</span></div><div><strong>${esc(r.count_status||r.status)}</strong><span>count status</span></div></div>`;}
function monthlyTable(r){if(!r)return'';const c=new Map((r.monthly_counts||[]).map(x=>[`${x.year}-${String(x.month).padStart(2,'0')}`,x.spill_count])),d=new Map((r.monthly_durations||[]).map(x=>[`${x.year}-${String(x.month).padStart(2,'0')}`,x.duration_hours])),keys=[...new Set([...c.keys(),...d.keys()])].sort();if(!keys.length)return'<div class="pool-summary">No spill months.</div>';return `<div class="table-wrap"><table class="data-table"><thead><tr><th>Month</th><th>12/24 count</th><th>Duration hr</th></tr></thead><tbody>${keys.map(k=>`<tr><td>${esc(k)}</td><td>${c.get(k)??0}</td><td>${fmt(d.get(k)||0,2)}</td></tr>`).join('')}</tbody></table></div>`;}
function spillComparisonHtml(){const o=state.spills.observed,m=state.spills.model;if(!o||!m)return'<div class="pool-summary">Calculate both observed and modelled spills to compare.</div>';if(o.count_status!=='definitive'||m.count_status!=='definitive')return'<div class="privacy-note"><strong>Comparison withheld:</strong> one or both series contain unexcluded unknown coverage. Resolve the data gap or explicitly exclude the unusable period before interpreting count differences.</div>';const om=new Map((o.monthly_counts||[]).map(x=>[`${x.year}-${x.month}`,x.spill_count])),mm=new Map((m.monthly_counts||[]).map(x=>[`${x.year}-${x.month}`,x.spill_count])),keys=[...new Set([...om.keys(),...mm.keys()])].sort();return `<div class="table-wrap"><table class="data-table"><thead><tr><th>Year-month</th><th>Observed</th><th>Modelled</th><th>Difference (model−obs)</th></tr></thead><tbody>${keys.map(k=>`<tr><td>${k}</td><td>${om.get(k)||0}</td><td>${mm.get(k)||0}</td><td>${(mm.get(k)||0)-(om.get(k)||0)}</td></tr>`).join('')}</tbody></table></div>`;}
function renderSpills(){$('obsSpillSummary').innerHTML=spillSummaryHtml(state.spills.observed);$('modelSpillSummary').innerHTML=spillSummaryHtml(state.spills.model);$('obsMonthly').innerHTML=monthlyTable(state.spills.observed);$('modelMonthly').innerHTML=monthlyTable(state.spills.model);$('spillComparison').innerHTML=spillComparisonHtml();const rows=[];for(const[name,r]of[['Observed',state.spills.observed],['Modelled',state.spills.model]])for(const e of r?.events||[])rows.push(`<tr><td>${name}</td><td>${esc(e.start)}</td><td>${esc(e.end)}</td><td>${fmt(Number(e.duration_seconds)/3600,3)}</td></tr>`);$('eventBody').innerHTML=rows.join('');diagnostic.lastSpills={observed:state.spills.observed?{excluded_seconds:state.spills.observed.excluded_seconds,count:state.spills.observed.total_spill_count}:null,modelled:state.spills.model?{excluded_seconds:state.spills.model.excluded_seconds,count:state.spills.model.total_spill_count}:null};}

let storageRun=0;
async function runStorage(){
  const job=++storageRun, view=browserWorkspaceEpoch, worker=engine, transport=engine.worker;
  const level=mappingObject($('storageLevelSelect').value),flow=mappingObject($('storageFlowSelect').value);
  if(!level||!flow)throw new Error('Select modelled level and overflow flow series.');
  if($('storageThreshold').value==='')throw new Error('Set the modelled level threshold.');
  const threshold=Number($('storageThreshold').value);
  if(!Number.isFinite(threshold))throw new Error('Storage level threshold must be a finite numeric value.');
  const signature=storageInputSignature();
  const isCurrent=()=>job===storageRun&&view===browserWorkspaceEpoch&&worker===engine&&worker.worker===transport&&signature===storageInputSignature();
  const args={
    level_path:level.item.virtualPath,level_col:level.col,flow_path:flow.item.virtualPath,flow_col:flow.col,threshold,
    level_unit_override:$('storageLevelUnit')?.value||null,flow_unit_override:$('storageFlowUnit')?.value||null,
    threshold_unit:$('storageThresholdUnit')?.value||null,
    exclusions_json:JSON.stringify(exclusionPayload(true,'model',$('storageLevelSelect').value)),
    ...analysisBounds(),target_count:Number($('targetCount').value||10),max_gap_seconds:Number($('gapInput').value||900)
  };
  let r,mv;
  try{
    if(!isCurrent())return;
    r=await worker.call('storage_result',args);
    if(!isCurrent())return;
    mv=await worker.call('monthly_spill_volume_result',{...args,target_count:undefined},'advanced_bridge');
  }catch(error){
    if(isCurrent())throw error;
    return;
  }
  if(!isCurrent())return;
  state.storage={...r,monthly_volumes:mv.rows||[]};state.storageSignature=signature;
  $('storageSummary').innerHTML=storageSummaryHtml(r);
  $('storageBody').innerHTML=(r.blocks||[]).map(x=>`<tr><td>${x.year}</td><td>${x.counting_block}</td><td>${esc(x.start)}</td><td>${esc(x.end)}</td><td>${x.volume_m3==null?'Withheld':fmt(x.volume_m3,3)}</td><td>${x.requested_seconds?fmt(100*Number(x.valid_seconds||0)/Number(x.requested_seconds),1)+'%':'—'}</td><td>${esc(x.status||'unknown')}</td><td>${x.physical_discharges}</td><td>${x.compatibility_spill_count??'—'}</td></tr>`).join('');
  if($('storageCalendarVolume'))$('storageCalendarVolume').innerHTML=storageCalendarHtml(r.calendar_volumes||[]);
  $('monthlyVolume').innerHTML=monthlyVolumeHtml(mv.rows||[]);
  diagnostic.lastStorage={screeningRows:(r.screening||[]).length,blocks:(r.blocks||[]).length};
}

function storageSummaryHtml(r){return `<div class="pool-summary">Assessment: ${esc(r.calculation_status||'unknown')} · Threshold ${fmt(r.threshold_canonical_m,3)} m · ${esc(r.method||'')}</div>`+(r.screening||[]).map(x=>`<div class="summary-box"><div><strong>${x.year}</strong><span>episode year</span></div><div><strong>${x.required_storage_m3==null?'Withheld':fmt(x.required_storage_m3,2)+' m³'}</strong><span>whole-episode capture storage</span></div><div><strong>${x.physical_blocks}</strong><span>episodes</span></div><div><strong>${x.compatibility_spill_count??'—'}</strong><span>original 12/24 count</span></div><div><strong>${x.remaining_spill_count??'Withheld'}</strong><span>screened remaining count</span></div><div><strong>${x.annual_block_volume_m3==null?'Withheld':fmt(x.annual_block_volume_m3,2)+' m³'}</strong><span>episode-attributed volume</span></div><div><strong>${x.target_count}</strong><span>target count</span></div><div><strong>${esc(x.status||'unknown')}</strong><span>${esc(x.reason||'')}</span></div></div>`).join('')+(!(r.screening||[]).length?'<div class="pool-summary">No retained counted episodes. Check assessment status before interpreting this as zero spills.</div>':'');}
function supportedVolumeHtml(x){return x.volume_m3==null?(x.volume_m3_partial==null?'Withheld':`${fmt(x.volume_m3_partial,3)} retained · total withheld`):fmt(x.volume_m3,3);}
function storageCalendarHtml(rows){return rows.length?`<div class="table-wrap"><table class="data-table"><thead><tr><th>Calendar year</th><th>Discharge m³</th><th>Status</th></tr></thead><tbody>${rows.map(x=>`<tr><td>${x.year}</td><td>${supportedVolumeHtml(x)}</td><td>${esc(x.status)}</td></tr>`).join('')}</tbody></table></div>`:'<div class="pool-summary">No retained discharge volume.</div>';}
function monthlyVolumeHtml(rows){if(!rows.length)return'<div class="pool-summary">No physical spill volume in the assessed period.</div>';return `<div class="table-wrap"><table class="data-table"><thead><tr><th>Month</th><th>Volume m³</th><th>Supported discharge hr</th><th>Flow unknown/uncovered hr</th><th>Level unknown hr</th><th>Period excluded hr</th><th>Period/discharge coverage</th><th>Status</th></tr></thead><tbody>${rows.map(x=>`<tr><td>${x.year}-${String(x.month).padStart(2,'0')}</td><td>${supportedVolumeHtml(x)}</td><td>${fmt(x.valid_seconds/3600,2)}</td><td>${fmt((Number(x.gap_seconds||0)+Number(x.uncovered_seconds||0))/3600,2)}</td><td>${fmt(Number(x.assessment_unknown_seconds||0)/3600,2)}</td><td>${fmt(Number(x.assessment_excluded_seconds??x.excluded_seconds??0)/3600,2)}</td><td>${x.coverage_fraction==null?'—':fmt(100*x.coverage_fraction,1)+'%'}</td><td>${esc(x.status||'unknown')}</td></tr>`).join('')}</tbody></table></div>`;}

function migrateBrowserWorkspace(input){
  if(!input||typeof input!=='object'||Array.isArray(input))throw new Error('Workspace must be a JSON object.');
  const w=JSON.parse(JSON.stringify(input));
  const version=Number(w.schema_version??1);
  if(![1,2,3].includes(version))throw new Error('Unsupported workspace schema version '+String(w.schema_version)+'. Supported versions are 1, 2 and 3.');
  if(!w.mapping&&w.mappings)w.mapping=w.mappings;
  if(!w.mapping)w.mapping={observed:null,models:[],rain:null};
  if(!Array.isArray(w.source_references)){
    const refs=w.source_references&&typeof w.source_references==='object'?Object.values(w.source_references):[];
    w.source_references=refs;
  }
  if(!Array.isArray(w.exclusions))w.exclusions=[];
  if(!w.analysis||typeof w.analysis!=='object')w.analysis={};
  if(!w.appearance||typeof w.appearance!=='object')w.appearance={};
  if(!w.rain_events||typeof w.rain_events!=='object')w.rain_events={criteria_mode:'manual',events:[],manual:{}};
  const routeAliases={
    'verification/comparison':['graphs','comparison'],'verification/rating':['graphs','rating'],'verification/dwf':['graphs','dwf'],'verification/storage':['spills','storage'],
    'spills/thresholds':['spills','assessment'],'spills/results':['spills','assessment'],
    'survey/configuration':['survey','fdv-check'],'survey/data-health':['survey','fdv-check'],'survey/rainfall-response':['survey','rainfall-check'],'survey/flow-continuity':['survey','volume-balance'],
    'rainfall/gauges':['survey','rainfall-check'],'rainfall/events':['survey','rainfall-check'],
    'report/builder':['reports','report-generation'],'report/workspace':['reports','workspace']
  };
  const nav=w.navigation&&typeof w.navigation==='object'?w.navigation:null;
  if(nav?.workspace&&nav?.page){
    const migrated=routeAliases[nav.workspace+'/'+nav.page]||[nav.workspace,nav.page];
    w.navigation={workspace:migrated[0],page:migrated[1]};
  }
  delete w.time_basis_confirmed;
  delete w.level_datum_confirmed;
  w.schema_version=3;
  return w;
}
function workspaceSeries(key){
  const x=mappingObject(key);
  if(!x)return null;
  const domain=window.ICMProjectRegistry?.getSeries(key);
  return {sha256:x.item.hash,display_name:x.item.displayName,file_name:x.item.file.name,column:x.col,asset_id:domain?.assetId||null,role:domain?.role||null,quantity:domain?.quantity||seriesQuantity(x.item,x.col)||null,unit:domain?.unit||seriesUnit(x.item,x.col)||null,reference:seriesReference(x.item,x.col)||null,...(x.item.duplicateReview?{duplicate_review:x.item.duplicateReview}:{})};
}
// A user-selected solver frame belongs only to the current browser session.
let profileSnapshot=null;
diagnostic.setProfileSnapshot=profile=>{
  if(profileSnapshot===profile)return;
  if(profileSnapshot?.mapped&&$('nsProfileReceipt')){
    delete $('nsProfileReceipt').dataset.attached;
    $('nsProfileReceipt').textContent='';
  }
  profileSnapshot=profile;
  diagnostic.showReportProfile?.(profile);
};
diagnostic.clearMappedProfile=()=>{
  if(profileSnapshot?.mapped)diagnostic.setProfileSnapshot(null);
};
diagnostic.clearProfileSnapshot=profile=>{
  if(profileSnapshot===profile)diagnostic.setProfileSnapshot(null);
};
diagnostic.clearStaleDiagnosticProfile=()=>{
  if(profileSnapshot?.standaloneDiagnostic&&!profileSnapshot.current())diagnostic.setProfileSnapshot(null);
};
const reportSectionKeys=['time-series','spill-storage','comparison','survey','network','calculations','simulation'];
function reportSectionOrder(order){
  const known=Array.isArray(order)?order.filter(key=>reportSectionKeys.includes(key)):[];
  return [...new Set([...known,...reportSectionKeys])];
}
function arrangeReportSections(sections,order){
  return reportSectionOrder(order).map(key=>sections[key]||'').join('');
}
function reportOptions(){
  const checked=id=>$(id)?Boolean($(id).checked):true;
  const selectedScenarioKeys=$('reportScenarioSelect')?[...$('reportScenarioSelect').selectedOptions].map(o=>o.value):[];
  const selectedScenarios=selectedScenarioKeys.map(workspaceSeries).filter(Boolean);
  return {
    include_time_series:checked('reportIncludeTimeSeries'),
    include_spills_storage:checked('reportIncludeSpillsStorage'),
    include_comparison:checked('reportIncludeComparison'),
    include_survey:checked('reportIncludeSurvey'),
    survey_scope:$('reportSurveyScope')?.value==='balance'?'balance':'full',
    include_network:Boolean($('reportIncludeNetwork')?.checked),
    include_simulation:Boolean($('reportIncludeSimulation')?.checked),
    include_calculations:Boolean($('reportIncludeCalculations')?.checked),
    calculation_sheets:diagnostic.reportSheetChoices?.()||[],
    section_order:reportSectionOrder($('reportSectionList')?[...$('reportSectionList').children].map(row=>row.dataset.reportSection):null),
    scatter_scale:$('reportScatterScale')?.value||'current',
    scenarios:selectedScenarios,
  };
}
function thresholdWorkspaceSeries(role){
  if(role==='observed'){
    const observedKey=state.spillObservedKey??state.mapping.observed;
    const direct=mappingObject(observedKey);
    if(direct&&['depth','level'].includes(String(seriesQuantity(direct.item,direct.col)||'').toLowerCase()))return workspaceSeries(observedKey);
    if(direct&&String(direct.item?.parsed?.format||'')==='fdv_ascii'){
      const hydraulic=hydraulicSeriesForItem(direct.item).find(x=>['depth','level'].includes(String(x.quantity||'').toLowerCase()));
      if(hydraulic)return workspaceSeries(hydraulic.key);
    }
    return null;
  }
  const key=$('spillModelSelect')?.value??state.mapping.models.find(k=>{
    const m=mappingObject(k);return m&&['depth','level'].includes(String(seriesQuantity(m.item,m.col)||'').toLowerCase());
  });
  const model=mappingObject(key);
  return model&&['depth','level'].includes(String(seriesQuantity(model.item,model.col)||'').toLowerCase())?workspaceSeries(key):null;
}
function workspaceObject(strictExclusions=true){return {schema_version:3,application:'Hydra Bench GitHub Pages',time_basis:'model clock/source-specific readiness',comparison_readiness_confirmations:comparisonConfirmations.map(record=>({...record})),comparison_physical_reviews:comparisonPhysicalReviews.map(record=>({...record})),comparison_readiness:comparisonAudit(),spill_matrix:diagnostic.spillMatrixPreferences?.()||null,saved_at:new Date().toISOString(),network_schematic:window.ICMNetworkSchematic?.snapshot?.()||state.networkSchematicWorkspace||null,navigation:window.__ICM_PRECISION_WORKBENCH__?.route?.()||null,verification_reviews:diagnostic.verificationReviews?.snapshot()||[],source_references:[...state.files.values()].filter(x=>x.status==='ready').map(x=>({name:x.file.name,display_name:x.displayName,size:x.file.size,last_modified:x.file.lastModified,sha256:x.hash,format:x.parsed.format,columns:x.parsed.columns,...(x.duplicateReview?{duplicate_review:x.duplicateReview}:{})})),source_identity_notices:[...state.files.values()].filter(x=>x.status==='duplicate'||x.nameCollision||x.duplicateImportCount||x.duplicateReview).map(x=>({name:x.displayName,sha256:x.hash,status:x.status,duplicate_of:x.duplicateOf||null,repeat_count:x.duplicateImportCount||0,name_collision:Boolean(x.nameCollision),duplicate_review:x.duplicateReview||null})),series_quantity_overrides:[...state.seriesQuantityOverrides.entries()].map(([key,quantity])=>({series:workspaceSeries(key),quantity,unit:state.seriesUnitOverrides.get(key)||null})).filter(x=>x.series&&x.quantity),series_unit_overrides:[...state.seriesUnitOverrides.entries()].map(([key,unit])=>({series:workspaceSeries(key),unit})).filter(x=>x.series&&x.unit),rainfall_semantics_overrides:[...state.rainfallSemanticsOverrides.entries()].map(([key,semantics])=>({series:workspaceSeries(key),semantics})).filter(x=>x.series&&x.semantics),mapping:{observed:workspaceSeries(state.mapping.observed),models:state.mapping.models.map(workspaceSeries).filter(Boolean),rain:workspaceSeries(state.mapping.rain)},analysis:{max_gap_seconds:Number($('gapInput').value||900),observed_threshold:nullableNumber($('obsThreshold').value),model_threshold:nullableNumber($('modelThreshold').value),observed_threshold_series:thresholdWorkspaceSeries('observed'),model_threshold_series:thresholdWorkspaceSeries('model'),time_offset_minutes:Number($('offsetInput').value||0),analysis_start:modelClock($('analysisStart').value)||null,analysis_end:modelClock($('analysisEnd').value)||null,storage_threshold:nullableNumber($('storageThreshold').value),storage_threshold_unit:$('storageThresholdUnit')?.value||null,target_count:Number($('targetCount').value||10),storage_level:workspaceSeries($('storageLevelSelect').value),storage_flow:workspaceSeries($('storageFlowSelect').value),storage_level_unit:$('storageLevelUnit')?.value||null,storage_flow_unit:$('storageFlowUnit')?.value||null,dwf_flow:workspaceSeries($('dwfFlowSelect')?.value),dwf_flow_unit:$('dwfFlowUnit')?.value||null,dwf_dry_day_mm:Number($('dwfDryDay')?.value||1),dwf_baseline_days:Number($('dwfBaselineDays')?.value||28),dwf_adp_hours:Number($('dwfAdpHours')?.value||6),rating_obs_depth_unit:$('ratingObsDepthUnit')?.value||null,rating_obs_flow_unit:$('ratingObsFlowUnit')?.value||null,rating_model_depth_unit:$('ratingModelDepthUnit')?.value||null,rating_model_flow_unit:$('ratingModelFlowUnit')?.value||null,rain_factor:Number($('rainFactor').value||1)},appearance:{observed_color:$('obsColor').value,observed_quantity_colours:{flow:$('observedFlowColour')?.value||'#ff0000',depth:$('observedDepthColour')?.value||$('obsColor').value,velocity:$('observedVelocityColour')?.value||'#ff0000'},rain_color:$('rainColor').value,model_colours:state.modelColours,threshold1_label:$('threshold1Label').value,threshold1_color:$('threshold1Color').value,threshold2_label:$('threshold2Label').value,threshold2_color:$('threshold2Color').value},rain_events:{criteria_mode:$('rainCriteriaMode').value,events:rainEventsFresh()?state.rainEvents:[],manual:Object.fromEntries(['rainMinIntensity','rainIntensityDuration','rainEventDuration','rainTotalDepth','rainDryGap'].map(id=>[id,$(id).value]))},exclusions:exclusionPayload(strictExclusions),exclusion_history:state.exclusionHistory||[],review_notes:$('reviewNotes')?.value||'',project_registry:window.ICMProjectRegistry?.snapshot()||null,report_options:{...reportOptions(),include_simulation:false},active_spill_observed:state.spillObservedKey===undefined?undefined:workspaceSeries(state.spillObservedKey),active_spill_model:workspaceSeries($('spillModelSelect')?.value),model_styles:state.mapping.models.map(key=>({series:workspaceSeries(key),color:state.modelColours[key]}))};}
function issueLocalDownload(name,content,type='application/octet-stream'){
  if(window.HBWorkspaceSession?.inspectionAllowed?.()===false)throw Error('Export withheld. Reload the current workspace generation.');
  const blob=new Blob([content],{type}),a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove();},1000);
}
async function beginWorkspacePublication(){
  return (await loadWorkspaceSession()).beginPublication();
}
function workspacePrintReceipt(generation,scope){
  const utc=new Date().toISOString();
  return Object.freeze({generation,scope,utc,
    text:'Issued '+utc+' · Workspace generation '+generation+' · '+scope+' · Basis frozen at issue'});
}
const workspacePrintWindows=new Set();
function guardWorkspacePrintPreview(printWindow,assertCurrent){
  const doc=printWindow.document,body=doc.body;
  workspacePrintWindows.add(printWindow);
  printWindow.addEventListener('pagehide',()=>workspacePrintWindows.delete(printWindow),{once:true});
  const receipt=doc.createElement('p'),notice=doc.createElement('p'),style=doc.querySelector('style')||doc.createElement('style');
  receipt.id='hbPrintReceipt';receipt.hidden=true;
  notice.id='hbPrintWithheld';
  notice.textContent='Print withheld. Use the current workbench print action to issue a fresh copy.';
  style.append('#hbPrintWithheld{display:none}@media print{body:not([data-hb-print-issued])>*{display:none!important}body:not([data-hb-print-issued])>#hbPrintWithheld{display:block!important}}');
  if(!style.isConnected)doc.head.append(style);
  body.prepend(receipt,notice);
  let issue=null;
  const disarm=()=>{issue=null;body.removeAttribute('data-hb-print-issued');receipt.hidden=true;};
  printWindow.addEventListener('beforeprint',()=>{
    try{if(issue)assertCurrent();else disarm();}
    catch{disarm();}
  });
  printWindow.addEventListener('afterprint',disarm);
  return {
    print(generation,scope){
      if(printWindow.closed||issue)throw Error('Print preview is unavailable. Open a fresh preview.');
      assertCurrent();
      issue=workspacePrintReceipt(generation,scope);
      receipt.textContent=issue.text;
      receipt.hidden=false;
      body.setAttribute('data-hb-print-issued','');
      try{printWindow.print();}
      finally{disarm();}
    },
    withheld(reason){disarm();notice.textContent=reason;notice.style.display='block';},
  };
}
async function publishWorkspaceBlob(generation,name,content,type,assertCurrent=()=>{}){
  const session=await loadWorkspaceSession();
  await session.publish(generation,()=>{assertCurrent();issueLocalDownload(name,content,type);});
}
function downloadBlob(name,content,type){
  const admitted=window.HBWorkspaceSession?.generation()??0;
  return publishWorkspaceBlob(admitted,name,content,type).then(()=>true,error=>{
    window.HBWorkspaceSession?.publicationError(error);
    return false;
  });
}
async function downloadWorkspace(){
  const session=await loadWorkspaceSession();
  const generation=await session.beginPublication();
  await session.publish(generation,()=>{
    issueLocalDownload(`icm-workbench-${new Date().toISOString().slice(0,10)}.json`,JSON.stringify(workspaceObject(),null,2),'application/json');
    $('workspaceStatus').textContent='Workspace downloaded. Raw files were not embedded.';
  });
}
function retireWithheldWorkspace(){
  browserWorkspaceEpoch++;
  comparisonCancellationGeneration++;
  diagnostic.invalidateWorkspaceGraph?.();
  invalidatePendingSourceImports();
  engine.terminate('Source access changed. Reload the current workspace generation.');
  state.files.clear();
  state.mapping={observed:'',models:[],rain:''};
  state.comparisons=[];state.comparisonSnapshot=null;state.spills={};state.spillSnapshot=null;
  state.rating=null;state.storage=null;state.dwfResult=null;state.healthResult=null;state.rainEventResult=null;
  diagnostic.setProfileSnapshot(null);
  for(const preview of workspacePrintWindows)preview.close();
  workspacePrintWindows.clear();
}
function resolveWorkspaceSeries(ref,pool){
  if(!ref)return'';
  const files=[...pool.values()];
  const sameHash=ref.sha256?files.filter(x=>x.hash===ref.sha256):[];
  const exactName=x=>ref.display_name?x.displayName===ref.display_name:ref.file_name&&x.file?.name===ref.file_name;
  const named=sameHash.filter(exactName);
  const ready=x=>x.status==='ready'&&x.parsed?.columns.includes(ref.column);
  // A named but excluded alias may never be silently replaced with its
  // canonical source. A declared alias also needs an exact current name and
  // explicit local declaration on reattachment, not a same-hash substitute.
  let item=named.length===1&&ready(named[0])?named[0]:null;
  if(named.length&&!item)return '';
  if(ref.duplicate_review){
    const review=item?.duplicateReview,prior=ref.duplicate_review;
    if(!review||review.sha256!==ref.sha256||review.display_name!==prior.display_name||review.reason!==prior.reason||
      review.duplicate_of?.sha256!==prior.duplicate_of?.sha256||review.duplicate_of?.display_name!==prior.duplicate_of?.display_name)return '';
  }else {
    if(item?.duplicateReview)return '';
    if(!item&&sameHash.length===1&&ready(sameHash[0])&&!sameHash[0].duplicateReview)item=sameHash[0];
  }
  if(!item&&!ref.sha256){
    const byName=files.filter(exactName);
    if(byName.length===1&&ready(byName[0]))item=byName[0];
  }
  return item?sourceKey(item.id,ref.column):'';
}
function findSeriesFromWorkspace(ref){return resolveWorkspaceSeries(ref,state.files);}

// Internal R1 stage. This function does not install the candidate, change
// persistence, redraw, dispatch events, or treat staged results as qualified.
function stageBrowserWorkspaceSources(workspace,{signal,pool=state.files}={}){
  const stageError=(code,cause)=>new window.HBWorkspaceRestore.WorkspaceRestoreError(code,null,'Candidate preparation failed.',cause);
  const originals=[...pool.values()].map(item=>({...item,
    duplicateReview:item.duplicateReview?structuredClone(item.duplicateReview):null}));
  return window.HBWorkspaceRestore.stageSources({
    sources:originals.filter(item=>item.status==='ready'),
    createEngine:()=>new BrowserPythonEngine({detached:true}),
    signal,requiresWorker:Boolean(workspace.survey?.association?.records?.length),
    prepare:async({engine:worker,parsedSources,checkCancellation})=>{
      const stagedFiles=new Map(originals.map(item=>{
        const parsed=parsedSources.get(item.id)?.parsed;
        return [item.id,{...item,parsed:parsed||null,_buffer:null,preview:null,fastpathReconciliation:null}];
      }));
      const overlays={seriesQuantityOverrides:new Map(),seriesUnitOverrides:new Map(),rainfallSemanticsOverrides:new Map()};
      const resolve=reference=>resolveWorkspaceSeries(reference,stagedFiles);
      const interpret=async(key,mapped,quantity,unit)=>{
        try{await setSeriesInterpretation(worker,overlays,key,mapped,quantity,unit);}
        catch(error){throw stageError('source-interpretation',error);}
      };
      for(const entry of workspace.series_quantity_overrides||[]){
        checkCancellation();
        const key=resolve(entry.series);
        if(!key)continue;
        const [id,col]=parseSourceKey(key);
        await interpret(key,{item:stagedFiles.get(id),col},entry.quantity,entry.unit||null);
      }
      for(const entry of workspace.series_unit_overrides||[]){
        checkCancellation();
        const key=resolve(entry.series);
        if(!key||overlays.seriesQuantityOverrides.has(key))continue;
        const [id,col]=parseSourceKey(key),item=stagedFiles.get(id);
        await interpret(key,{item,col},declaredSeriesQuantity(item,col),entry.unit);
      }
      for(const entry of workspace.rainfall_semantics_overrides||[]){
        const key=resolve(entry.series);
        if(key)overlays.rainfallSemanticsOverrides.set(key,entry.semantics);
      }
      const mapping={
        observed:resolve(workspace.mapping?.observed),
        models:(workspace.mapping?.models||[]).map(resolve).filter(Boolean),
        rain:resolve(workspace.mapping?.rain),
      };
      let registry,survey,weekly,detriment;
      try{registry=window.ICMProjectRegistry.stageWorkspace(stagedFiles,workspace.project_registry);}
      catch(error){throw stageError('registry-stage',error);}
      try{survey=await diagnostic.stageSurveyWorkspace(workspace.survey,worker,stagedFiles,registry);}
      catch(error){throw stageError('survey-stage',error);}
      checkCancellation();
      try{weekly=diagnostic.stageWeeklyWorkspace(workspace.survey);}
      catch(error){throw stageError('weekly-stage',error);}
      try{detriment=window.ICMDetriment.stageWorkspace(workspace.detriment,stagedFiles);}
      catch(error){throw stageError('detriment-stage',error);}
      return {files:stagedFiles,overlays,mapping,registry,survey,weekly,detriment};
    },
  });
}
async function projectBrowserWorkspace(w,candidate){
  if(window.HBWorkspaceSession?.inspectionAllowed?.()===false){
    candidate.engine.terminate('Source access changed. Reload the current workspace generation.');
    throw Error('Workspace display withheld. Reload the current workspace generation.');
  }
  const prior=engine,staged=candidate.staged;
  browserWorkspaceEpoch++;
  comparisonCancellationGeneration++;
  diagnostic.invalidateWorkspaceGraph?.();
  engine=candidate.engine;
  engine.detached=false;
  engineBootPromise=null;
  prior.terminate('Workspace generation changed.');
  state.files=staged.files;
  Object.assign(state,staged.overlays);
  state.mapping=staged.mapping;
  state.seriesSemanticsModelOrder=[...state.mapping.models];
  diagnostic.fastpathActiveSourceId=null;
  window.ICMFastPath?.clear?.();
  staged.registry.detached=false;
  window.ICMProjectRegistry=staged.registry;
  staged.registry.render();
  renderPool();
  diagnostic.setProfileSnapshot(null);
  if($('reportIncludeSimulation'))$('reportIncludeSimulation').checked=false;
  state.networkSchematicWorkspace=w.network_schematic||null;
  window.ICMNetworkSchematic?.restore?.(state.networkSchematicWorkspace,{save:false});
  ++state.rainEventGeneration;state.rainEvents=[];state.rainEventResult=null;state.rainEventSignature=null;
  ++state.dwfGeneration;state.dwfResult=null;state.dwfSignature=null;
  ++state.healthGeneration;state.healthResult=null;state.healthSignature=null;
  state.comparisons=[];state.comparisonSnapshot=null;state.spills={};state.spillSnapshot=null;
  state.storage=null;state.storageSignature=null;state.rating=null;
  diagnostic.lastRating=null;
  globalThis.Plotly?.purge('ratingChart');
  if($('ratingSummary'))$('ratingSummary').textContent='Workspace restored. Recalculate the fitted relationship for the restored inputs.';
  renderSeriesOptions(state.mapping);
  $('observedSelect').value=state.mapping.observed;
  [...$('modelSelect').options].forEach(o=>o.selected=state.mapping.models.includes(o.value));
  $('rainSelect').value=state.mapping.rain;
  renderSeriesSemanticsOverrides();
  const a=w.analysis||{};
  comparisonConfirmations=ICMComparisonReadiness.restoreConfirmations(w.comparison_readiness_confirmations);
  comparisonPhysicalReviews=ICMComparisonReadiness.restorePhysicalReviews(w.comparison_physical_reviews);
  diagnostic.restoreSpillMatrixPreferences?.(w.spill_matrix||{});
  $('gapInput').value=a.max_gap_seconds??900;
  $('obsThreshold').value=a.observed_threshold??'';
  $('modelThreshold').value=a.model_threshold??'';
  $('offsetInput').value=a.time_offset_minutes??0;
  $('analysisStart').value=toLocalInput(a.analysis_start);
  $('analysisEnd').value=toLocalInput(a.analysis_end);
  $('storageThreshold').value=a.storage_threshold??'';
  if($('storageThresholdUnit'))$('storageThresholdUnit').value=a.storage_threshold_unit||'';
  $('targetCount').value=a.target_count??10;
  $('rainFactor').value=a.rain_factor??1;
  state.exclusions=(w.exclusions||[]).map(x=>({...x,scope:x.target?(findSeriesFromWorkspace(x.target)||'unresolved-target'):x.scope,id:x.id||crypto.randomUUID(),start:modelClock(x.start),end:modelClock(x.end),reason:x.reason||''}));
  state.exclusionHistory=w.exclusion_history||[];
  if($('reviewNotes'))$('reviewNotes').value=w.review_notes||'';
  renderExclusions();
  $('storageLevelSelect').value=findSeriesFromWorkspace(a.storage_level);
  $('storageFlowSelect').value=findSeriesFromWorkspace(a.storage_flow);
  if($('storageLevelUnit'))$('storageLevelUnit').value=a.storage_level_unit||'';
  if($('storageFlowUnit'))$('storageFlowUnit').value=a.storage_flow_unit||'';
  if($('dwfFlowSelect'))$('dwfFlowSelect').value=findSeriesFromWorkspace(a.dwf_flow);
  if($('dwfFlowUnit'))$('dwfFlowUnit').value=a.dwf_flow_unit||'';
  if($('dwfDryDay'))$('dwfDryDay').value=a.dwf_dry_day_mm??1;
  if($('dwfBaselineDays'))$('dwfBaselineDays').value=a.dwf_baseline_days??28;
  if($('dwfAdpHours'))$('dwfAdpHours').value=a.dwf_adp_hours??6;
  if($('ratingObsDepthUnit'))$('ratingObsDepthUnit').value=a.rating_obs_depth_unit||'';
  if($('ratingObsFlowUnit'))$('ratingObsFlowUnit').value=a.rating_obs_flow_unit||'';
  if($('ratingModelDepthUnit'))$('ratingModelDepthUnit').value=a.rating_model_depth_unit||'';
  if($('ratingModelFlowUnit'))$('ratingModelFlowUnit').value=a.rating_model_flow_unit||'';
  const ap=w.appearance||{};
  if(ap.observed_color)$('obsColor').value=ap.observed_color;
  if(ap.observed_quantity_colours?.flow&&$('observedFlowColour'))$('observedFlowColour').value=ap.observed_quantity_colours.flow;
  if(ap.observed_quantity_colours?.depth&&$('observedDepthColour'))$('observedDepthColour').value=ap.observed_quantity_colours.depth;
  if(ap.observed_quantity_colours?.velocity&&$('observedVelocityColour'))$('observedVelocityColour').value=ap.observed_quantity_colours.velocity;
  if(ap.rain_color)$('rainColor').value=ap.rain_color;
  state.modelColours=ap.model_colours||{};
  if(ap.threshold1_label)$('threshold1Label').value=ap.threshold1_label;
  if(ap.threshold1_color)$('threshold1Color').value=ap.threshold1_color;
  if(ap.threshold2_label)$('threshold2Label').value=ap.threshold2_label;
  if(ap.threshold2_color)$('threshold2Color').value=ap.threshold2_color;
  const ro=w.report_options||{};
  if($('reportIncludeTimeSeries')&&ro.include_time_series!==undefined)$('reportIncludeTimeSeries').checked=Boolean(ro.include_time_series);
  if($('reportIncludeSpillsStorage')&&ro.include_spills_storage!==undefined)$('reportIncludeSpillsStorage').checked=Boolean(ro.include_spills_storage);
  if($('reportIncludeComparison')&&ro.include_comparison!==undefined)$('reportIncludeComparison').checked=Boolean(ro.include_comparison);
  if($('reportIncludeSurvey')&&ro.include_survey!==undefined)$('reportIncludeSurvey').checked=Boolean(ro.include_survey);
  if($('reportSurveyScope'))$('reportSurveyScope').value=ro.survey_scope==='balance'?'balance':'full';
  if($('reportIncludeNetwork'))$('reportIncludeNetwork').checked=ro.include_network===true;
  if($('reportIncludeCalculations'))$('reportIncludeCalculations').checked=ro.include_calculations===true;
  diagnostic.restoreReportSheetChoices?.(ro.calculation_sheets);
  diagnostic.restoreReportSectionOrder?.(ro.section_order);
  if($('reportScatterScale')&&ro.scatter_scale)$('reportScatterScale').value=ro.scatter_scale;
  if($('reportScenarioSelect')&&Array.isArray(ro.scenarios)){
    const restoredScenarioKeys=ro.scenarios.map(findSeriesFromWorkspace).filter(Boolean);
    [...$('reportScenarioSelect').options].forEach(o=>o.selected=restoredScenarioKeys.includes(o.value));
  }
  state.rainEvents=[];
  state.rainEventResult=null;state.rainEventSignature=null;
  if(w.rain_events?.events?.length&&$('rainEventSummary'))$('rainEventSummary').innerHTML='<div class="pool-summary">Workspace contained derived rainfall events. They were not reactivated automatically; re-run the Time Series rainfall-event assessment against the reattached authoritative sources.</div>';
  const manual=w.rain_events?.manual||{};
  for(const id of ['rainMinIntensity','rainIntensityDuration','rainEventDuration','rainTotalDepth','rainDryGap']){
    if(!$(id))continue;
    $(id).value=manual[id]??$(id).defaultValue;
    $(id).dataset.manualValue=$(id).value;
  }
  $('rainCriteriaMode').value=w.rain_events?.criteria_mode||'manual';
  criteriaModeChanged();
  diagnostic.installSurveyWorkspace(staged.survey);
  diagnostic.installWeeklyWorkspace(staged.weekly);
  window.ICMDetriment.installWorkspace(staged.detriment);
  diagnostic.verificationReviews?.restore(w.verification_reviews);
  window.dispatchEvent(new Event('icm:assessment-context-restored'));
  if(!window.ICMDetriment.reportOnlyWorkspace(w))await applyMapping({allowEmpty:true});
  $('modelSelect')?.dispatchEvent(new Event('change',{bubbles:true}));
  if($('reportScenarioSelect')&&Array.isArray(ro.scenarios)){
    const restoredScenarioKeys=ro.scenarios.map(findSeriesFromWorkspace).filter(Boolean);
    [...$('reportScenarioSelect').options].forEach(o=>o.selected=restoredScenarioKeys.includes(o.value));
  }
  for(const style of w.model_styles||[]){
    const key=findSeriesFromWorkspace(style.series);
    if(key)state.modelColours[key]=style.color;
  }
  renderModelColourControls();
  state.spillObservedKey=Object.hasOwn(w,'active_spill_observed')?findSeriesFromWorkspace(w.active_spill_observed):undefined;
  state.spillModelKey=Object.hasOwn(w,'active_spill_model')?findSeriesFromWorkspace(w.active_spill_model):undefined;
  if($('spillModelSelect')&&state.spillModelKey!==undefined)$('spillModelSelect').value=state.spillModelKey;
  window.dispatchEvent(new Event('icm:comparison-mapping-changed'));
  $('graphObsThreshold').value=$('obsThreshold').value;
  $('graphModelThreshold').value=$('modelThreshold').value;
  await drawTimeChart();
  if(w.navigation?.workspace&&w.navigation?.page&&window.__ICM_PRECISION_WORKBENCH__?.navigate){
    window.__ICM_PRECISION_WORKBENCH__.navigate(w.navigation.workspace,w.navigation.page,false);
  }
}

function renderNamedWorkspaces(){
  const all=window.HBWorkspaceSession?.named()||{},select=$('namedWorkspaceSelect'),previous=select.value;
  select.replaceChildren(new Option('Select saved workspace…',''),...Object.keys(all).sort().map(name=>new Option(name,name)));
  if(Object.hasOwn(all,previous))select.value=previous;
}

function analysisSignature(){
  // Signatures must tolerate a partially edited exclusion row so existing
  // results can become stale immediately without throwing during normal form editing.
  // Calculation/save/export paths continue to call workspaceObject() strictly.
  const w=workspaceObject(false),registry=w.project_registry||{};
  const projectContext={
    relationships:registry.relationships||[],
    issues:registry.issues||[],
    associationSource:registry.associationSource||null,
  };
  return JSON.stringify({mapping:w.mapping,series_quantity_overrides:w.series_quantity_overrides,rainfall_semantics_overrides:w.rainfall_semantics_overrides,analysis:w.analysis,exclusions:w.exclusions,active_spill_observed:w.active_spill_observed,active_spill_model:w.active_spill_model,rain_events:w.rain_events.manual,comparison_readiness:w.comparison_readiness,project_context:projectContext});
}
function comparisonInputSignature(observed=mappingObject(state.mapping.observed),models=currentModels()){
  const read=(series,role)=>{
    if(!series)return null;
    const key=sourceKey(series.item.id,series.col);
    return {key,source:comparisonSource(series),exclusions:exclusionPayload(false,role,key)};
  };
  return JSON.stringify({
    observed:read(observed,'observed'),
    models:models.map(model=>({
      ...read(model,'model'),
      basis:observed?Object.fromEntries(Object.entries(comparisonReadiness(observed,model).checks)
        .filter(([name])=>name!=='support'&&name!=='thresholds').map(([name,check])=>[name,check.status])):null,
    })),
    bounds:analysisBounds(),maxGapSeconds:Number($('gapInput')?.value||900),
    offsetMinutes:Number($('offsetInput')?.value||0),
  });
}
function spillInputSignature(){
  const channels=['observed','model'].map(role=>{
    const key=findSeriesFromWorkspace(thresholdWorkspaceSeries(role));
    const source=mappingObject(key);
    const threshold=nullableNumber($(role==='observed'?'obsThreshold':'modelThreshold')?.value??'');
    return {role,source:comparisonSource(source),threshold,
      exclusions:source&&threshold!==null?exclusionPayload(false,role,key):[]};
  });
  return JSON.stringify({channels,bounds:analysisBounds(),maxGapSeconds:Number($('gapInput')?.value||900)});
}
function assertFreshResults(options=null){
  const includeSpills=options?options.include_spills_storage!==false:true;
  const includeComparison=options?options.include_comparison!==false:true;
  const includeSurvey=options?options.include_survey!==false:true;
  const balanceOnly=includeSurvey&&options?.survey_scope==='balance';
  if(includeSpills&&state.spillSnapshot&&state.spillSnapshot.signature!==spillInputSignature())throw new Error('Spill results are stale. Recalculate after changing analytical inputs before exporting.');
  if(includeComparison&&state.comparisonSnapshot&&state.comparisonSnapshot.signature!==comparisonInputSignature())throw new Error('Comparison results are stale. Recalculate after changing analytical inputs before exporting.');
  if(includeSpills&&state.storage&&state.storageSignature&&state.storageSignature!==storageInputSignature())throw new Error('Storage results are stale. Recalculate after changing storage mappings, units, threshold, target, exclusions or analysis inputs before exporting.');
  if(includeComparison&&state.rating?.signature&&state.rating.signature!==ratingInputSignature())throw new Error('Rating results are stale. Recalculate the fitted relationship after changing mappings, exclusions or analysis inputs before exporting.');
  if(includeSurvey&&!balanceOnly&&diagnostic.lastProfessionalSurvey&&diagnostic.professionalSurveyFresh&&!diagnostic.professionalSurveyFresh())throw new Error('Professional flow-survey results are stale. Re-run before exporting.');
  if(includeSurvey&&!balanceOnly&&diagnostic.survey?.batch&&diagnostic.surveyFresh&&!diagnostic.surveyFresh('complete'))throw new Error('Complete flow-survey results are stale. Re-run before exporting.');
  if(balanceOnly&&!diagnostic.survey?.balance)throw new Error('Calculate independent volume balance before exporting the selected scope.');
  if(includeSurvey&&diagnostic.survey?.balance&&diagnostic.surveyFresh&&!diagnostic.surveyFresh('balance'))throw new Error('Volume-balance results are stale. Recalculate before exporting.');
}

function reportCss(landscape=false){
  return (window.HydraDesign?.reportFontCss()||'')+'h1,h2,h3,h4,strong,b,button{font-weight:600}th{font-weight:500}body{font-weight:400;font-variant-numeric:tabular-nums}:root{--ink:#202221;--muted:#626660;--line:#e4e5e3;--soft:#f5f5f3;--accent:#202221}*{box-sizing:border-box}html{background:#f0f0ee}body{margin:0;color:var(--ink);font-family:Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;font-size:13px;line-height:1.45;background:#fff}.report{max-width:1180px;margin:0 auto;padding:30px 34px 42px}.report-header{border-bottom:1px solid var(--line);padding-bottom:16px;margin-bottom:22px;display:flex;justify-content:space-between;gap:24px;align-items:flex-end}.report-header h1{font-size:24px;line-height:1.15;margin:0 0 6px;letter-spacing:-.02em}.report-header p{margin:0;color:var(--muted)}.report-meta{text-align:right;color:var(--muted);font-size:12px;white-space:nowrap}h2{font-size:18px;margin:26px 0 10px;border-bottom:1px solid var(--line);padding-bottom:6px}h3{font-size:14px;margin:18px 0 8px}.note{background:var(--soft);border-left:4px solid var(--accent);padding:10px 12px;margin:12px 0 18px}.report-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:16px}.card{min-width:0;border:1px solid var(--line);border-radius:14px;padding:12px 14px;background:#fff;break-inside:avoid}.card h3{margin:0 0 8px}.table-wrap{width:100%;max-width:100%;overflow-x:auto;border:1px solid var(--line);border-radius:10px;margin:8px 0 14px}table{border-collapse:collapse;width:100%;min-width:620px}th,td{padding:7px 9px;border-bottom:1px solid #e8edf1;text-align:left;vertical-align:top;font-size:11.5px}th{background:var(--soft);color:#626660;text-transform:none;letter-spacing:0;font-size:10.5px}tr:last-child td{border-bottom:0}.figure{margin:12px 0 20px;break-inside:avoid}.report-plot{width:100%;min-width:0}.report-figure-metrics{margin-top:10px;padding-top:8px;border-top:1px solid var(--line)}.report-figure-metrics-title{font-size:11px;font-weight:600;letter-spacing:.04em;text-transform:none;color:var(--muted);margin:0 0 6px}.report-figure-metrics .graph-statistics-note{margin:0 0 7px}.report-figure-metrics .table-wrap{margin:0}.report-figure-metrics .graph-stats-compact{font-size:10.5px}.graph-stats-compact small{display:block;max-width:240px;overflow-wrap:anywhere}.graph-statistics-note{font-size:12px}.figure img{display:block;width:100%;height:auto;border:1px solid var(--line);border-radius:6px;background:#fff}.figure figcaption{font-size:11.5px;color:var(--muted);margin-top:6px}.summary-box{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin:8px 0}.summary-box>div{border:1px solid var(--line);border-radius:10px;padding:9px;background:var(--soft)}.summary-box strong{display:block;font-size:16px}.summary-box span{font-size:10.5px;color:var(--muted)}.swatch{display:inline-block;width:11px;height:11px;border-radius:2px;margin-right:6px;vertical-align:-1px;border:1px solid rgba(0,0,0,.14)}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#f7f9fb;border:1px solid var(--line);border-radius:6px;padding:10px;font:11px/1.45 Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}.hash{font-family:Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;font-size:10.5px;overflow-wrap:anywhere}.muted{color:var(--muted)}.report-page{break-after:page;page-break-after:always}.report-page:last-child{break-after:auto;page-break-after:auto}.report-footer{border-top:1px solid var(--line);margin-top:30px;padding-top:10px;color:var(--muted);font-size:11px;display:flex;justify-content:space-between;gap:12px}@media(max-width:760px){.report{padding:20px 16px}.report-header{display:block}.report-meta{text-align:left;margin-top:10px}.report-grid,.summary-box{grid-template-columns:1fr}table{min-width:560px}}'+`
.report-config table,.spill-annual{min-width:0}
.report-config :is(th,td),.spill-source{overflow-wrap:anywhere;white-space:normal}
.report-config th[scope=row]{width:35%}
.report-config .card:first-child :is(th,td):first-child{white-space:nowrap}
.audit-snapshot summary{cursor:pointer;padding:10px 0;font-weight:600}
.audit-snapshot summary:focus-visible{outline:2px solid currentColor}
.spill-qualified{display:block;font-size:inherit;font-weight:400}
.spill-summary:has(>.card:only-child){grid-template-columns:minmax(0,1fr)}
.spill-annual :is(th,td),.spill-matrix :is(th,td){padding:5px;text-align:right}
.spill-matrix :is(th,td):last-child{background:var(--soft);font-weight:600}
@media screen and (max-width:1100px){.report-grid:has(.spill-annual),.report-config{grid-template-columns:minmax(0,1fr)}}
@media print{
  html{background:#fff}
  .hb-clock-readout,.hb-clock-rule{display:none!important}
  body{-webkit-print-color-adjust:exact;print-color-adjust:exact}
  .report{max-width:none;padding:0}
  .report-header{padding-bottom:6px;margin-bottom:8px}
  .report-header h1{font-size:19px;margin:0}
  .report-footer{margin-top:8px;padding-top:5px;font-size:10px}
  h2,h3,h4{break-after:avoid}
  .report-grid{display:block}
  .report-readiness{break-inside:avoid}
  .audit-snapshot:not([open]){display:none}
  .report-register th{overflow-wrap:normal}
  .report-register :is(td,th):nth-child(2){min-width:65px}
  .report-register td{overflow-wrap:break-word;word-break:normal}
  .report-register table{table-layout:fixed}
  .report-register .report-sources th:last-child{width:42%}
  .report-register .report-sources th:first-child{width:34%}
  .card+.card{margin-top:8px}
  .table-wrap{overflow:visible;border-radius:0}
  table{min-width:0}
  th,td{padding:4px 5px;overflow-wrap:anywhere}
  tr,.card,.figure,.report-page{break-inside:avoid}
  .report-page:last-of-type{break-after:auto;page-break-after:auto}
  .report-page h2{margin:0 0 6px;font-size:15px;padding-bottom:3px}
  .period-figure{margin:0}
  .report-plot,.figure .report-static-plot{max-height:${landscape?'155mm':'205mm'};object-fit:contain}
  .period-figure .report-plot,.period-figure .report-static-plot{max-height:137mm}
  .report-plot .svg-container,.report-plot .main-svg{width:100%!important;height:100%!important}
  .report-plot .modebar-container{display:none}
}
@page{size:A4 ${landscape?'landscape':'portrait'};margin:12mm}`;
}
function reportShell(title,subtitle,body,landscape=false){
  const policy=`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: blob:; font-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">`;
  return '<!doctype html><html lang="en"><head><meta charset="utf-8">'+policy+'<meta name="viewport" content="width=device-width,initial-scale=1"><title>'+esc(title)+'</title><style>'+reportCss(landscape)+'</style></head><body><main class="report"><header class="report-header"><div><h1>'+esc(title)+'</h1><p>'+esc(subtitle)+'</p></div><div class="report-meta">Generated '+esc(new Date().toISOString())+' (UTC)<br>Hydra Bench</div></header>'+body+'<footer class="report-footer"><span>Engineering review output · source data processed locally in the browser</span><span>HydraBench · Originally created by Anzar Sajid · © 2026 Anzar Sajid and other applicable rights holders</span></footer></main></body></html>';
}
function reportMappingTable(w){
  const rows=[];
  for(const source of observedGraphSeries()){const ref=workspaceSeries(source.key);if(ref)rows.push(['Observed',ref,reportObservedColour(source.quantity||seriesQuantity(source.item,source.col))]);}
  ((w.mapping&&w.mapping.models)||[]).forEach((x,i)=>rows.push(['Model '+(i+1),x,state.modelColours[state.mapping.models[i]]||palette[i%palette.length]]));
  if(w.mapping&&w.mapping.rain)rows.push(['Rainfall',w.mapping.rain,$('rainColor').value]);
  if(!rows.length)return '<p class="muted">No mapped series.</p>';
  return '<div class="table-wrap"><table><thead><tr><th>Role</th><th>Source</th><th>Column</th><th>Trace</th></tr></thead><tbody>'+rows.map(x=>'<tr><td>'+esc(x[0])+'</td><td>'+esc(x[1].display_name||x[1].file_name||'—')+'</td><td>'+esc(x[1].column||'—')+'</td><td><span class="swatch" style="background:'+esc(x[2])+'"></span>'+esc(x[2])+'</td></tr>').join('')+'</tbody></table></div>';
}
function reportObservedColour(quantity){
  const q=String(quantity||'').toLowerCase();
  if(q==='flow')return $('observedFlowColour')?.value||$('obsColor').value;
  if(q==='depth')return $('observedDepthColour')?.value||$('obsColor').value;
  if(q==='velocity')return $('observedVelocityColour')?.value||$('obsColor').value;
  return $('obsColor').value;
}
// Also embedded verbatim in standalone reports. Use only local Plotly data and DOM text.
// Independent clocks cannot share an array index or a nearest-value tooltip.
function linkHydraulicClock(chart,units){
  chart.__clearHydraulicClock?.();
  if(!units)return;
  const data=chart.data;
  const traces=data.map((trace,index)=>({trace,unit:units[index]||''}))
    .filter(({trace})=>trace.x?.length&&trace.y?.length&&trace.x[0]!=null);
  if(!traces.length)return;
  const tip=document.createElement('div'),rule=document.createElement('div');
  tip.className='hb-clock-readout';rule.className='hb-clock-rule';
  tip.style.cssText='position:absolute;pointer-events:none;z-index:3;white-space:pre-line;overflow-wrap:anywhere;max-width:65%;background:#fff;color:#202221;border:1px solid #929997;padding:6px 9px;font:12px/1.5 system-ui;font-variant-numeric:tabular-nums';
  rule.style.cssText='position:absolute;pointer-events:none;border-left:1px dashed #526570;z-index:2';
  tip.hidden=rule.hidden=true;
  const host=chart.querySelector('.plot-container')||chart;
  if(getComputedStyle(host).position==='static')host.style.position='relative';
  host.append(rule,tip);
  const hide=()=>{tip.hidden=rule.hidden=true;};
  function move(event,inspect=false){
    if(chart.data!==data)return cleanup();
    if((event.buttons&&!inspect)||!chart._fullLayout)return hide();
    const layout=chart._fullLayout,axis=layout.xaxis,rect=chart.getBoundingClientRect();
    const x=event.clientX-rect.left-axis._offset,y=event.clientY-rect.top;
    if(x<0||x>axis._length)return hide();
    let distance=Infinity,clock,pixel,top=Infinity,bottom=0;
    let selected,verticalDistance=Infinity;
    const visible=[];
    for(const item of traces){
      const {trace}=item;
      if(trace.visible===false||trace.visible==='legendonly')continue;
      const panel=layout['yaxis'+(trace.yaxis||'y').slice(1)];
      if(!panel)continue;
      visible.push(item);
      top=Math.min(top,panel._offset);bottom=Math.max(bottom,panel._offset+panel._length);
      if(y<panel._offset||y>panel._offset+panel._length)continue;
      // Sorted source clocks with isolated null rendering separators.
      let lo=0,hi=trace.x.length;
      while(lo<hi){
        const mid=(lo+hi)>>1;
        const stamp=trace.x[mid]??trace.x[mid+1];
        if(axis.d2p(stamp)<x)lo=mid+1;else hi=mid;
      }
      for(let i=Math.max(0,lo-2);i<Math.min(trace.x.length,lo+2);i++){
        const stamp=trace.x[i];
        if(stamp==null)continue;
        const p=axis.d2p(stamp),d=Math.abs(p-x);
        if(p<0||p>axis._length||!Number.isFinite(d)||d>distance)continue;
        const v=trace.y[i],dy=Number.isFinite(v)?Math.abs(panel._offset+panel.d2p(v)-y):Infinity;
        if(d<distance||dy<verticalDistance){
          distance=d;verticalDistance=dy;clock=stamp;pixel=p;
          selected={x:stamp,y:v,fullData:trace};
        }
      }
    }
    if(!clock||distance>18)return hide();
    if(inspect)return selected;
    const lines=[clock.replace('T',' ')+' · project clock'];
    for(const {trace,unit} of visible){
      let lo=0,hi=trace.x.length;
      while(lo<hi){
        const mid=(lo+hi)>>1;
        if((trace.x[mid]??trace.x[mid+1])<clock)lo=mid+1;else hi=mid;
      }
      if(trace.x[lo]===null)lo++;
      const value=trace.y[lo];
      const text=trace.x[lo]!==clock?'No plotted sample':!Number.isFinite(value)?'Missing':
        String(Number(value.toPrecision(6)))+(unit?' '+unit:'');
      lines.push(trace.name+' · '+text);
    }
    const label=lines.join('\n');
    if(tip.textContent!==label)tip.textContent=label;
    tip.hidden=rule.hidden=false;
    const left=axis._offset+pixel;
    rule.style.left=left+'px';rule.style.top=top+'px';rule.style.height=(bottom-top)+'px';
    tip.style.left=Math.max(0,left+tip.offsetWidth+12>rect.width?left-tip.offsetWidth-10:left+10)+'px';
    tip.style.top=Math.max(0,Math.min(y,rect.height-tip.offsetHeight))+'px';
  }
  function cleanup(){
    chart.removeEventListener('pointermove',move);
    chart.removeEventListener('pointerleave',hide);
    chart.removeEventListener('pointerdown',hide);
    chart.removeListener?.('plotly_afterplot',hide);
    rule.remove();tip.remove();delete chart.__clearHydraulicClock;delete chart.__hydraulicClockPoint;
  }
  chart.__clearHydraulicClock=cleanup;
  chart.__hydraulicClockPoint=event=>move(event,true);
  chart.addEventListener('pointermove',move);
  chart.addEventListener('pointerleave',hide);
  chart.addEventListener('pointerdown',hide);
  chart.on('plotly_afterplot',hide);
}

function hydraulicGraphLayout({fdvMode=false,clockUnits=null,quantities=[],statistics=[],hasRain=false,rainMax=1,range=null,title='',shapes=[],annotations=[]}={}){
  const statisticFor=q=>statistics.find(r=>r.statistics?.quantity===q);
  const unitFor=q=>statisticFor(q)?.statistics?.unit;
  const referenceFor=q=>statisticFor(q)?.reference||statisticFor(q)?.statistics?.vertical_reference||null;
  const axisTitle=q=>{
    const label=q.charAt(0).toUpperCase()+q.slice(1),unit=unitFor(q)||'unit unresolved',reference=q==='level'?referenceFor(q):null;
    return `${label} (${unit})${reference?' · '+reference:''}`;
  };
  const panels=[];
  if(hasRain)panels.push({axis:'yaxis2',title:axisTitle('rainfall'),rain:true});
  if(fdvMode){
    if(quantities.includes('flow'))panels.push({axis:'yaxis3',title:axisTitle('flow')});
    if(quantities.includes('depth')||quantities.includes('level'))panels.push({axis:'yaxis',title:axisTitle(quantities.includes('depth')?'depth':'level')});
    if(quantities.includes('depth')&&quantities.includes('level'))panels.push({axis:'yaxis5',title:axisTitle('level')});
    if(quantities.includes('velocity'))panels.push({axis:'yaxis4',title:axisTitle('velocity')});
  }else if(statistics.some(r=>r.role!=='Rainfall')){
    const row=statistics.find(r=>r.role!=='Rainfall'),s=row?.statistics||{},quantity=String(s.quantity||'').toLowerCase();
    panels.push({axis:'yaxis',title:quantity?axisTitle(quantity):`Hydraulic value (${s.unit||'unit unresolved'})`});
  }
  if(!panels.length)panels.push({axis:'yaxis',title:'Value'});
  const gap=panels.length>2?.055:.09;
  const weight=panels.reduce((sum,p)=>sum+(p.rain&&panels.length>1?(panels.length===2?.30:.65):1),0);
  const available=1-gap*(panels.length-1);
  const legendRows=Math.max(1,Math.ceil((statistics.length+2)/4));
  const layout={template:'plotly_white',...(window.HydraDesign?.chartLayout()||{}),height:Math.max(610,panels.length*185+130),
    margin:{l:fdvMode?112:86,r:34,t:(title?80:44)+legendRows*24,b:62},hovermode:'x unified',
    font:{family:window.HydraDesign?.family||'"Inter", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',size:12,color:'#334155'},
    legend:{orientation:'h',x:0,y:1.04,xanchor:'left',yanchor:'bottom',font:{size:12},traceorder:'normal'},
    xaxis:{title:{text:'Time'},domain:[0,1],showgrid:false,automargin:true,rangeslider:{visible:false},autorange:!range},
    shapes,annotations:[...annotations],bargap:0,uirevision:'icm-stacked-graph'};
  layout.xaxis.anchor=panels.at(-1).axis.replace('yaxis','y');
  if(fdvMode&&clockUnits){
    layout.meta={clockUnits};
    layout.xaxis.showspikes=false;
  }
  if(title)layout.title={text:title,x:.01,xanchor:'left',y:.99,yanchor:'top',font:{size:19}};
  if(range)layout.xaxis.range=range;
  let top=1;
  for(const panel of panels){
    const height=available*(panel.rain&&panels.length>1?(panels.length===2?.30:.65):1)/weight;
    layout[panel.axis]={title:{text:panel.title,standoff:12},domain:[Math.max(0,top-height),top],anchor:'x',
      showgrid:true,gridcolor:'#e8eef3',zerolinecolor:'#d9e2ea',automargin:true};
    if(panel.rain)Object.assign(layout[panel.axis],{range:[rainMax>0?rainMax:1,0],autorange:false});
    top-=height+gap;
  }
  // Preserve a primary axis for Plotly when the only selected series is rainfall.
  if(!layout.yaxis)layout.yaxis={visible:false,domain:[0,1]};
  return layout;
}
function reportSampleCount(stats){
  return Number.isSafeInteger(stats?.valid_count)&&stats.valid_count>=0?String(stats.valid_count):'—';
}
function reportValidSupport(stats){
  const seconds=stats?.valid_support_seconds;
  if(seconds==null||!Number.isFinite(Number(seconds))||Number(seconds)<0)return 'Unavailable';
  if(Number(seconds)===0)return 'No valid intervals';
  const duration=seconds>0&&seconds<3.6?fmt(seconds,2)+' s':fmt(Number(seconds)/3600,3)+' h';
  const coverage=stats.coverage_fraction;
  const percent=coverage==null||!Number.isFinite(Number(coverage))?'':coverage>0&&coverage<.0001?' · <0.01%':' · '+fmt(coverage*100,2)+'%';
  // Presentation of the native support status, not an engineering pass threshold.
  const status=stats.status==='partial'?'Partial':stats.status==='complete'?'Complete':'Coverage unavailable';
  return duration+percent+' · '+status;
}
function reportTotalText(stats,factor=1,compact=false,precision=3){
  if(stats?.total!=null&&Number.isFinite(Number(stats.total)))return fmt(Number(stats.total)*factor,precision)+(stats.total_unit?' '+stats.total_unit:'');
  const quantity=String(stats?.quantity||'').toLowerCase();
  return ['depth','level','velocity'].includes(quantity)?(compact?'N/A':'Not applicable'):'Unavailable';
}
function graphStatisticsHtml(rows){
  if(!rows?.length)return '<p class="muted">No graph statistics available.</p>';
  const value=v=>v==null||!Number.isFinite(Number(v))?'—':fmt(Number(v),4);
  const hasAssessed=rows.some(row=>String(row.statistics?.basis||'').startsWith('assessment;'));
  return '<p class="muted graph-statistics-note">Native source statistics for the displayed period. Samples counts finite recorded values. Arithmetic sample mean uses finite samples and is not time-weighted. Time-weighted mean and totals use valid interval support. Totals are partial where coverage is incomplete. '+(hasAssessed?'Assessment rows clip applicable exclusions at their exact interval boundaries; raw rows retain the original source.':'These raw statistics do not apply graph exclusions.')+'</p><div class="table-wrap"><table class="graph-stats-compact data-table"><thead><tr><th>Series</th><th>Unit</th><th>Minimum</th><th>Maximum</th><th>Arithmetic sample mean</th><th>Time-weighted mean</th><th>Total (valid support)</th><th>Valid support</th><th>Status</th><th>Samples</th></tr></thead><tbody>'+rows.map(row=>{
    const s=row.statistics||{},factor=row.factor??1,scale=v=>v==null?v:Number(v)*factor;
    const label=row.compact_label||row.role||'Series';
    return '<tr><td><strong>'+esc(label)+'</strong><br><small>'+esc(row.label||'')+'</small></td><td>'+esc(s.unit||'Unresolved')+'</td><td>'+value(scale(s.minimum))+'</td><td>'+value(scale(s.maximum))+'</td><td>'+value(scale(s.mean))+'</td><td>'+value(scale(s.time_weighted_mean))+'</td><td>'+esc(reportTotalText(s,factor,false,4))+'</td><td>'+esc(reportValidSupport(s))+'</td><td>'+esc(s.status||'unavailable')+(s.unit?'':' · units unresolved')+'</td><td>'+esc(reportSampleCount(s))+'</td></tr>';
  }).join('')+'</tbody></table></div>';
}
function reportEngineeringStatisticsTrace(rows,domain=[0,.18]){
  const value=v=>v==null||!Number.isFinite(Number(v))?'—':fmt(Number(v),3);
  const data=(rows||[]).map(row=>{
    const s=row.statistics||{},factor=row.factor??1,scale=v=>v==null?v:Number(v)*factor;
    return {
      series:row.compact_label||row.role||'Series',
      unit:s.unit||'—',
      minimum:value(scale(s.minimum)),
      maximum:value(scale(s.maximum)),
      average:value(scale(s.mean)),
      total:reportTotalText(s,factor,true),
      samples:reportSampleCount(s),
      support:reportValidSupport(s),
    };
  });
  return {
    type:'table',name:'Statistics',domain:{x:[0,1],y:domain},columnwidth:[1.85,.65,.65,.65,1.0,1.05,.65,2.25],
    header:{values:['Series','Unit','Min','Max','Sample avg.','Total','Samples','Valid support'],align:['left','center','right','right','right','right','right','right'],fill:{color:'#f2f4f7'},line:{color:'#d9e1e8',width:1},font:{family:'Arial, sans-serif',size:11,color:'#263746'},height:27},
    cells:{values:[data.map(x=>x.series),data.map(x=>x.unit),data.map(x=>x.minimum),data.map(x=>x.maximum),data.map(x=>x.average),data.map(x=>x.total),data.map(x=>x.samples),data.map(x=>x.support)],align:['left','center','right','right','right','right','right','right'],fill:{color:'#ffffff'},line:{color:'#e4e9ed',width:1},font:{family:'Arial, sans-serif',size:10.5,color:'#253746'},height:25},
    hoverinfo:'skip'
  };
}
function periodReportFigure(traces,layout,statistics){
  const graphBottom=.24,scaleY=value=>graphBottom+Number(value)*(1-graphBottom);
  const nextLayout=JSON.parse(JSON.stringify(layout||{}));
  for(const [key,axis] of Object.entries(nextLayout)){
    // Model-clock period is labelled in the figure caption. A second x-axis
    // title in this compact graph/table layout can overprint the table header.
    if(/^xaxis\d*$/.test(key)&&axis&&typeof axis==='object')axis.title={text:''};
    if(!/^yaxis\d*$/.test(key)||!axis||typeof axis!=='object')continue;
    const domain=Array.isArray(axis.domain)&&axis.domain.length===2?axis.domain:[0,1];
    axis.domain=[scaleY(domain[0]),scaleY(domain[1])];
  }
  nextLayout.annotations=(nextLayout.annotations||[]).map(annotation=>{
    if(annotation?.yref!=='paper'||!Number.isFinite(Number(annotation.y)))return annotation;
    return {...annotation,y:scaleY(annotation.y)};
  });
  nextLayout.shapes=(nextLayout.shapes||[]).map(shape=>{
    if(shape?.yref!=='paper')return shape;
    const out={...shape};
    if(Number.isFinite(Number(out.y0)))out.y0=scaleY(out.y0);
    if(Number.isFinite(Number(out.y1)))out.y1=scaleY(out.y1);
    return out;
  });
  nextLayout.height=Math.max(700,Number(nextLayout.height||580)+120);
  nextLayout.margin={...(nextLayout.margin||{}),b:34};
  return {traces:[...(traces||[]),reportEngineeringStatisticsTrace(statistics,[0,.18])],layout:nextLayout};
}
let reportPlotlyBundle=null;
function reportPlotFigure(id,traces,layout,statistics,caption='',options={}){
  const period=options.period===true;
  const prepared=period&&statistics?.length?periodReportFigure(traces,layout,statistics):{traces,layout};
  const payload=JSON.stringify({data:prepared.traces,layout:{...prepared.layout,autosize:true,width:undefined}}).replace(/</g,'\\u003c');
  const stats=!period&&statistics?.length
    ?'<div class="report-figure-metrics"><div class="report-figure-metrics-title">Graph metrics</div>'+graphStatisticsHtml(statistics)+'</div>'
    :'';
  const captionHtml=caption?'<figcaption>'+esc(caption)+'</figcaption>':'';
  return '<figure class="figure'+(period?' period-figure':'')+'"><div class="report-plot" id="'+id+'" style="height:'+prepared.layout.height+'px"></div><script type="application/json" id="'+id+'-data">'+payload+'</script>'+stats+captionHtml+'</figure>';
}
function reportCalculationSnapshot(snapshot){
  // Workspace saves include every review and the then-current report controls.
  // Neither belongs to a calculation's input basis. Publish the current report's
  // options and scoped reviews once, without rewriting the saved workspace.
  if(!snapshot?.config)return snapshot;
  const {verification_reviews,report_options,...config}=snapshot.config;
  return {...snapshot,config};
}
function reportComparisonScope(){
  // Capture the table, audit and reviews together. Plot exports yield to the
  // event loop and a background calibration can complete during that time.
  const control=$('reportScenarioSelect');
  const selected=control?new Set([...control.selectedOptions].map(o=>o.value)):null;
  const snapshot=state.comparisonSnapshot,rows=state.comparisons;
  const included=rows.map(({model})=>!selected||selected.has(sourceKey(model.id,model.col)));
  // ensureComparisonResults publishes the two arrays in the same order.
  // Keep unsuccessful selected rows in the audit without plotting them.
  if(snapshot&&snapshot.results.length!==rows.length)throw Error('Recalculate comparison diagnostics before reporting.');
  const results=rows.filter((entry,i)=>included[i]&&entry.result);
  const unavailable=rows.filter((entry,i)=>included[i]&&!entry.result);
  const audit=snapshot?{...reportCalculationSnapshot(snapshot),results:snapshot.results.filter((_,i)=>included[i])}:null;
  return {results,unavailable,audit,selected,allSelected:!rows.some((entry,i)=>entry.result&&!included[i])};
}
function reportComparisonScatterFigure(entries,log=false){
  if(!entries?.length)return '<p class="muted">No selected comparison scenario has a current authoritative result.</p>';
  const traces=[];let lo=Infinity,hi=-Infinity;
  entries.forEach((entry,i)=>{
    const population=scatterPopulation(entry.result,log),pairs=population.pairs,metrics=population.metrics||{};
    const key=sourceKey(entry.model.item.id,entry.model.col),colour=state.modelColours[key]||palette[i%palette.length];
    const scenario=entry.model.item.displayName+' · '+entry.model.col;
    for(const pair of pairs){
      for(const value of [pair.obs,pair.sim]){const n=Number(value);if(Number.isFinite(n)&&(!log||n>0)){lo=Math.min(lo,n);hi=Math.max(hi,n);}}
    }
    traces.push({x:pairs.map(x=>x.obs),y:pairs.map(x=>x.sim),mode:'markers',name:scenario,marker:{size:6,opacity:.5,color:colour},
      customdata:pairs.map(x=>[x.timestamp,x.obs,x.sim]),
      hovertemplate:'<b>'+esc(scenario)+'</b><br>%{customdata[0]}<br>Observed: %{customdata[1]:.5g}<br>Modelled: %{customdata[2]:.5g}<extra></extra>'});
    const fit=regressionLinePoints(metrics,pairs,log);
    if(fit)traces.push({x:fit.x,y:fit.y,mode:'lines',name:scenario+' fit',line:{color:colour,width:2,dash:'dash'},hoverinfo:'skip'});
  });
  if(Number.isFinite(lo)&&Number.isFinite(hi)){
    if(hi>lo)traces.push({x:[lo,hi],y:[lo,hi],mode:'lines',name:'1:1 agreement',line:{color:'#64748b',width:1.5,dash:'dot'},hoverinfo:'skip'});
  }
  const first=entries[0].result,quantity=comparisonQuantity(first),unit=comparisonUnit(first);
  const axisLabel=(role)=>role+' '+quantity+(unit?' ('+unit+')':'');
  const layout={template:'plotly_white',...(window.HydraDesign?.chartLayout()||{}),height:520,margin:{l:78,r:28,t:72,b:68},
    title:{text:'Observed vs modelled '+(log?'log₁₀':'linear')+' scatter',x:.01,xanchor:'left'},
    legend:{orientation:'h',x:0,y:1.04,xanchor:'left',yanchor:'bottom'},showlegend:true,
    xaxis:{title:{text:axisLabel('Observed')},type:log?'log':'linear',automargin:true},
    yaxis:{title:{text:axisLabel('Modelled')},type:log?'log':'linear',automargin:true,scaleanchor:'x',scaleratio:1},
  };
  const caption=log?'Observed versus modelled log₁₀ scatter; only strictly positive authoritative pairs are shown.':'Observed versus modelled linear scatter using authoritative paired values.';
  return reportPlotFigure('assessment-scatter-report',traces,layout,[],caption);
}
function reportStorageHtml(){
  const r=state.storage;
  if(!r)return '<p class="muted">Storage Assessment not calculated.</p>';
  const settings=state.storageSignature?JSON.parse(state.storageSignature):{},physical=r.physical||{};
  const units=(source,contract)=>[source?.original_unit||source?.unit||contract?.original_unit,contract?.canonical_unit].filter(Boolean).join(' → ');
  const sources=[['Modelled level',settings.level,r.level_contract],['Overflow flow',settings.flow,r.flow_contract]];
  const sourceRows=sources.map(([role,source,contract])=>'<tr>'+[role,source?.display_name||source?.name,source?.column,
    units(source,contract)].map(value=>'<td>'+esc(value||'Unavailable')+'</td>').join('')+
    '<td class="hash">'+esc(source?.sha256||'Unavailable')+'</td></tr>').join('');
  const assumptions=[['Assessment clock',settings.analysis?JSON.parse(settings.analysis).time_basis:null],
    ['Supported assessment window',[physical.analysis_start,physical.analysis_end].filter(Boolean).join(' to ')],
    ['Threshold',fmt(r.threshold_canonical_m,6)+' m'],['Target compatibility count',settings.target_count],
    ['Valid level support',fmt(physical.valid_seconds,3)+' s'],['Unknown level support',fmt(physical.unknown_seconds,3)+' s'],
    ['Excluded level time',fmt(physical.excluded_seconds,3)+' s'],['Method',r.method],['Build revision',buildToken]];
  const assumptionRows=assumptions.map(([name,value])=>'<tr><th scope="row">'+esc(name)+'</th><td>'+esc(value===''?'Unavailable':value??'Unavailable')+'</td></tr>').join('');
  const blocks=r.screening||[];
  const quantities=blocks.map(row=>'<tr>'+[row.year,fmt(row.max_block_volume_m3,3),fmt(row.annual_block_volume_m3,3),
    fmt(row.coverage_fraction==null?null:100*row.coverage_fraction,3)].map(value=>'<td>'+esc(value)+'</td>').join('')+'</tr>').join('');
  return '<div class="note">Whole-episode capture assumes storage reset between episodes. Partial capture, drawdown and tank routing are outside this screening. Episode totals follow counting-year attribution. Calendar totals split discharge at 1 January.</div>'+
    '<h3>Storage calculation sheet</h3><p>Integrate positive overflow on its supported discharge intervals to obtain each episode volume V<sub>i</sub> in m³. '+
    'Choose the smallest capacity C for which the sum of retained 12/24 counts from episodes with V<sub>i</sub> &gt; C meets the target. '+
    'This screening uses the Hydra Bench Storage screening and 12/24 methods.</p>'+
    '<div class="table-wrap"><table><caption>Storage calculation inputs</caption><tbody>'+assumptionRows+'</tbody></table></div>'+
    '<div class="table-wrap"><table><caption>Mapped storage sources</caption><thead><tr><th scope="col">Input</th><th scope="col">Source</th><th scope="col">Channel</th><th scope="col">Recorded → working unit</th><th scope="col">SHA-256</th></tr></thead><tbody>'+sourceRows+'</tbody></table></div>'+
    (quantities?'<div class="table-wrap"><table><caption>Storage intermediate volumes</caption><thead><tr><th scope="col">Episode year</th><th scope="col">Largest episode (m³)</th><th scope="col">Total episode volume (m³)</th><th scope="col">Discharge coverage (%)</th></tr></thead><tbody>'+quantities+'</tbody></table></div>':'')+
    storageSummaryHtml(r)+'<h3>Calendar-year discharge volume</h3>'+storageCalendarHtml(r.calendar_volumes||[])+
    '<h3>Monthly discharge volume and support</h3>'+monthlyVolumeHtml(r.monthly_volumes||[]);
}
async function staticReportFallbackHtml(html,reason='Interactive Plotly runtime could not be embedded.'){
  const doc=new DOMParser().parseFromString(html,'text/html');
  const plots=[...doc.querySelectorAll('.report-plot')];
  if(plots.length)await loadVendorScript('Plotly');
  for(const placeholder of plots){
    const payloadNode=doc.getElementById(placeholder.id+'-data');
    if(!payloadNode)continue;
    const payload=JSON.parse(payloadNode.textContent||'{}');
    const height=Math.max(320,Number(payload.layout?.height||520));
    const width=980;
    const host=document.createElement('div');
    Object.assign(host.style,{position:'fixed',left:'-12000px',top:'0',width:width+'px',height:height+'px',background:'#fff'});
    document.body.appendChild(host);
    try{
      await Plotly.newPlot(host,payload.data||[],{...(payload.layout||{}),width,height,autosize:false},{staticPlot:true,displaylogo:false,responsive:false});
      const uri=await Plotly.toImage(host,{format:'svg',width,height});
      const img=doc.createElement('img');
      img.setAttribute('src',uri);
      img.setAttribute('alt',String(payload.layout?.title?.text||placeholder.id||'Engineering graph'));
      img.setAttribute('class','report-static-plot');
      placeholder.replaceWith(img);
      payloadNode.remove();
    }finally{
      try{globalThis.Plotly?.purge(host);}catch{}
      host.remove();
    }
  }
  const note=doc.createElement('div');
  note.className='note';
  note.innerHTML='<strong>Static graph export.</strong> '+esc(reason)+' Graphs are embedded as self-contained SVG snapshots; calculations and report values are unchanged.';
  const report=doc.querySelector('.report');
  if(report)report.insertBefore(note,report.children[1]||null);
  diagnostic.reportRuntimeFallback={used:true,reason:String(reason),plot_count:plots.length,time:new Date().toISOString()};
  return '<!doctype html>'+doc.documentElement.outerHTML;
}
async function interactiveReportHtml(html){
  const boot=`${linkHydraulicClock.toString()}
document.querySelectorAll('.report-plot').forEach(el=>{const p=JSON.parse(document.getElementById(el.id+'-data').textContent);Plotly.newPlot(el,p.data,p.layout,{responsive:true,displaylogo:false,displayModeBar:true,scrollZoom:false,toImageButtonOptions:{format:'png',filename:el.id,width:1600,height:Number(p.layout.height)||850,scale:2}}).then(()=>{
    // Keep the Plotly layers aligned when print CSS fits them to the page.
    function setViewBoxes(){
      el.querySelectorAll('.svg-container > .main-svg').forEach(svg=>{
        svg.setAttribute('viewBox','0 0 '+svg.getAttribute('width')+' '+svg.getAttribute('height'));
      });
    }
    if(p.layout.meta?.clockUnits)linkHydraulicClock(el,p.layout.meta.clockUnits);
    setViewBoxes();
    el.on('plotly_afterplot',setViewBoxes);
  }).catch(e=>{el.textContent='Graph could not be rendered: '+e.message;});});`;
  if(!reportPlotlyBundle){
    try{
      const source=new URL(vendorScriptSource('Plotly'),document.baseURI);
      const response=await fetch(source.href);
      if(!response.ok)throw new Error('Plotly bundle request returned HTTP '+response.status+'.');
      const bundle=await response.text();
      if(bundle.length<10000||!bundle.includes('Plotly'))throw new Error('The retrieved Plotly runtime was invalid.');
      reportPlotlyBundle=bundle;
    }catch(err){
      return staticReportFallbackHtml(html,conciseErrorMessage(err));
    }
  }
  const embedded='<script>'+reportPlotlyBundle.replace(/<\/script/gi,'<\\/script')+'</script><script>'+boot+'</script></body>';
  return html.replace('</body>',()=>embedded);
}


function reportSettingsTable(w){
  const a=w.analysis||{};
  const thresholdValue=(value,ref)=>{
    if(value==null)return '—';
    const unit=ref?.unit?String(ref.unit):'';
    const quantity=ref?.quantity?String(ref.quantity):'';
    const reference=ref?.reference?String(ref.reference):'reference / datum not supplied';
    return String(value)+(unit?' '+unit:'')+(quantity?' · '+quantity:'')+' · '+reference;
  };
  const observedRef=a.observed_threshold_series||w.mapping?.observed||null;
  const modelRef=a.model_threshold_series||w.active_spill_model||w.mapping?.models?.[0]||null;
  const readiness=(w.comparison_readiness||[]).map(({kind,model,conditions})=>[
    (kind||'Comparison')+' basis · '+(model?.display_name||model?.file_name||'model'),
    Object.entries(conditions).map(([key,value])=>key+' '+value).join(' · '),
  ]);
  const rag=w.spill_matrix;
  if(rag)readiness.push(['Spill comparison criteria','Green ≤'+rag.green+'%, amber ≤'+rag.amber+
    '%, red above amber. Percentages are undefined for zero observed values. Criteria apply to matched assessable support.']);
  const rows=[['Time basis',w.time_basis||'model clock/unspecified'],...readiness,['Analysis start',a.analysis_start||'Full available period'],['Analysis end',a.analysis_end||'Full available period'],['Maximum interpolation gap',(a.max_gap_seconds==null?'—':fmt(a.max_gap_seconds,0)+' s')],['Observed / EDM hydraulic threshold',thresholdValue(a.observed_threshold,observedRef)],['Model hydraulic threshold',thresholdValue(a.model_threshold,modelRef)],['Model time offset',fmt(a.time_offset_minutes||0,1)+' min'],['Rainfall conversion factor',fmt(a.rain_factor==null?1:a.rain_factor,4)]];
  return '<div class="table-wrap"><table><tbody>'+rows.map(x=>'<tr><th scope="row">'+esc(x[0])+'</th><td>'+esc(x[1])+'</td></tr>').join('')+'</tbody></table></div>';
}
function reportExclusions(w){
  const rows=w.exclusions||[];
  if(!rows.length)return '<p class="muted">No exclusion periods applied.</p>';
  return '<div class="table-wrap"><table><thead><tr><th>Start</th><th>End</th><th>Scope</th><th>Reason</th></tr></thead><tbody>'+rows.map(x=>'<tr><td>'+esc(x.start||'—')+'</td><td>'+esc(x.end||'—')+'</td><td>'+esc(x.scope||'—')+'</td><td>'+esc(x.reason||'—')+'</td></tr>').join('')+'</tbody></table></div>';
}
function reportSources(w){
  const rows=w.source_references||[];
  if(!rows.length)return '<p class="muted">No source fingerprints recorded.</p>';
  const notices=w.source_identity_notices||[];
  const excluded=notices.filter(row=>row.status==='duplicate').length,repeats=notices.reduce((sum,row)=>sum+(Number(row.repeat_count)||0),0);
  return '<div class="table-wrap"><table class="report-sources"><thead><tr><th>File</th><th>Format</th><th>Size</th><th>SHA-256</th></tr></thead><tbody>'+rows.map(x=>'<tr><td>'+esc(x.display_name||x.name||'—')+(x.duplicate_review?'<small>Engineer-declared distinct source context · '+esc(x.duplicate_review.reason)+' · '+esc(x.duplicate_review.reviewed_at||'')+'</small>':'')+'</td><td>'+esc(x.format||'—')+'</td><td>'+esc(mb(x.size||0))+'</td><td class="hash">'+esc(x.sha256||'—')+'</td></tr>').join('')+'</tbody></table></div>'+
    (excluded||repeats?'<p class="muted">'+excluded+' exact duplicate source(s) excluded and '+repeats+' identical re-import(s) skipped. Excluded aliases are not part of the calculation.</p>':'');
}
function reportYearlySpills(r){
  const rows=(r&&r.yearly_summary)||[];
  if(!rows.length)return '<p class="muted">No yearly spill rows.</p>';
  return '<div class="table-wrap"><table class="spill-annual"><thead><tr><th>Year</th><th>12/24 count</th><th>Duration h</th><th>Valid h</th><th>Unknown h</th><th>Excluded h</th><th>Status</th></tr></thead><tbody>'+rows.map(x=>'<tr><td>'+esc(x.year)+'</td><td>'+reportSpillValue(x,'spill_count')+'</td><td>'+reportSpillValue(x,'duration_hours')+'</td><td>'+fmt(x.valid_hours,2)+'</td><td>'+fmt(x.unknown_hours,2)+'</td><td>'+fmt(x.excluded_hours,2)+'</td><td>'+esc(x.count_status||'—')+'</td></tr>').join('')+'</tbody></table></div>';
}
const REPORT_MONTHS=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
function reportSpillValue(row,field){
  const value=row?.[field];
  if(row?.count_status==='unavailable'||!Number.isFinite(value)||value<0)return '—';
  if(field==='duration_hours'&&value>0&&value<0.0001)return '&lt;0.0001';
  return fmt(value,field==='duration_hours'?4:0);
}
function reportSpillMatrix(result,field='spill_count'){
  if(!result)return '<p class="muted">Not calculated.</p>';
  const monthly=new Map((result.monthly_summary||[]).map(row=>[row.year+':'+row.month,row]));
  const cell=row=>reportSpillValue(row,field);
  const yearly=result.yearly_summary||[];
  if(!yearly.length)return '<p class="muted">No assessed calendar years.</p>';
  const rows=yearly.map(row=>'<tr><th>'+esc(row.year)+'</th>'+
    REPORT_MONTHS.map((_,index)=>'<td>'+cell(monthly.get(row.year+':'+(index+1)))+'</td>').join('')+
    '<td><strong>'+cell(row)+'</strong></td></tr>').join('');
  return '<div class="table-wrap"><table class="spill-matrix" data-metric="'+field+'"><thead><tr><th>Year</th>'+
    REPORT_MONTHS.map(month=>'<th>'+month+'</th>').join('')+
    '<th>Annual</th></tr></thead><tbody>'+rows+'</tbody></table></div>'+
    '<p class="muted">'+
    (field==='duration_hours'?'Physical discharge hours within each period. Annual durations come from the annual assessment.':
      '12/24 counts follow counting-window attribution.')+' A dash indicates unavailable or out-of-period evidence.</p>';
}
function reportMonthlySpillComparison(observed,modelled,field='spill_count'){
  const hours=field==='duration_hours';
  const label=hours?'duration (h)':'spills';
  const withheld=reason=>'<div class="note"><strong>Monthly comparison withheld.</strong> '+esc(reason)+'</div>';
  if(!observed||!modelled)return withheld('Calculate both observed and modelled spills to compare monthly results.');
  const snapshot=state.spillSnapshot;
  if(!snapshot||snapshot.signature!==spillInputSignature())return withheld('Recalculate spills for the current assessment basis.');
  if(!diagnostic.spillSourceBasis||!diagnostic.spillPeriodSupport||!diagnostic.spillMetric)return withheld('Pair readiness and matched support are unavailable.');
  const basis=diagnostic.spillSourceBasis();
  const modelPeriods=new Map((modelled.monthly_summary||[]).map(row=>[row.year+':'+row.month,row]));
  const rows=[];
  for(const left of observed.monthly_summary||[]){
    const right=modelPeriods.get(left.year+':'+left.month);
    const support=diagnostic.spillPeriodSupport(left,right,observed,modelled,basis);
    const metric=diagnostic.spillMetric(left,right,field,support);
    const result=!metric?'Withheld · '+(support.comparable?'Result unavailable.':support.reason):
      metric.difference===0?'Matching':metric.difference<0?'Under-predicting':'Over-predicting';
    const signed=(value,precision)=>{
      if(value===0)return '0';
      const magnitude=Math.abs(value);
      return (value>0?'+':'−')+(magnitude<10**(-precision)?magnitude.toExponential(2):fmt(magnitude,precision));
    };
    const qualification=metric&&left.excluded_hours>0?
      '<small class="spill-qualified">Matched exclusion: '+reportSpillValue(left,'excluded_hours')+
      ' h · '+reportSpillValue(left,'valid_hours')+' h assessed'+(hours?'':' · Provisional count')+'</small>':'';
    const delta=metric?signed(metric.difference,hours?4:0):'—';
    const percent=metric?(metric.percent===null?'Undefined':signed(metric.percent,2)+'%'):'—';
    rows.push('<tr><td>'+esc(left.year)+'</td><td>'+esc(REPORT_MONTHS[left.month-1]||'—')+
      '</td><td>'+reportSpillValue(left,field)+'</td><td>'+reportSpillValue(right,field)+
      '</td><td>'+delta+'</td><td>'+esc(result)+qualification+'</td><td>'+percent+'</td><td>'+esc(metric?.rag??'—')+'</td></tr>');
  }
  if(!rows.length)return withheld('No assessed monthly periods are available.');
  return '<div class="table-wrap"><table><thead><tr><th>Year</th><th>Month</th><th>Observed '+label+'</th><th>Modelled '+label+'</th>'+
    '<th>Difference</th><th>Assessment</th><th>Deviation</th><th>RAG</th></tr></thead><tbody>'+rows.join('')+'</tbody></table></div>';
}
function reportSpillAssessment(){
  const {observed,model}=state.spills;
  const roles=['observed','model'].filter(role=>state.spills[role]);
  if(!roles.length)return '<p class="muted">No spill assessment calculated.</p>';
  const title=role=>role==='observed'?'Observed':'Model';
  const summaries=roles.map(role=>{
    const result=state.spills[role];
    const ref=workspaceSeries(state.spillSnapshot?.evidenceSources?.[role]);
    const values=[ref?.display_name||ref?.file_name||'Source unavailable',ref?.column,ref?.quantity,
      ref?.asset_id?'Asset '+ref.asset_id:null,Number.isFinite(result.threshold)?
        'Threshold '+result.threshold+' '+(ref?.unit||'unit unresolved'):null,ref?.reference,
      result.analysis_start&&result.analysis_end?result.analysis_start+' to '+result.analysis_end+' model clock':null];
    return '<div class="card"><h3>'+(role==='observed'?'Observed / EDM':'Modelled')+'</h3>'+
      '<p class="spill-source">'+esc(values.filter(Boolean).join(' · '))+'</p>'+
      spillSummaryHtml(result)+reportYearlySpills(result)+'</div>';
  });
  const counts=roles.map(role=>'<h3>'+title(role)+' spills by month</h3>'+reportSpillMatrix(state.spills[role]));
  const durations=roles.map(role=>'<h3>'+title(role)+' spill duration by month (h)</h3>'+
    reportSpillMatrix(state.spills[role],'duration_hours'));
  const paired=observed&&model?
    '<h3>Observed vs modelled monthly spill comparison</h3>'+reportMonthlySpillComparison(observed,model)+
    '<h3>Monthly spill duration comparison</h3>'+reportMonthlySpillComparison(observed,model,'duration_hours')+
    '<p class="muted">Differences are modelled minus observed. Count and duration use separate unrounded values and the configured criteria. With zero observed, percentage is undefined. Two zeros are Green and positive modelled values are Red. See the matrix audit export for support and coverage.</p>':
    '<p class="muted">Single-source assessment. No paired comparison.</p>';
  return '<div class="report-grid spill-summary">'+summaries.join('')+'</div>'+counts.join('')+durations.join('')+paired;
}
function chartHasReportData(id){
  const chart=$(id);
  return (chart?.data||[]).some(trace=>{
    if(trace?.type==='table')return false;
    const x=Array.isArray(trace?.x)?trace.x:[],y=Array.isArray(trace?.y)?trace.y:[];
    const count=Math.min(x.length,y.length);
    for(let i=0;i<count;i++){
      if(x[i]!=null&&y[i]!=null&&Number.isFinite(Number(y[i])))return true;
    }
    return false;
  });
}
async function reportChart(id,width,height){
  if(!chartHasReportData(id))return'';
  try{return await Plotly.toImage($(id),{format:'svg',width:width,height:height});}catch{return'';}
}
function reportProjectRegistry(){
  const registry=window.ICMProjectRegistry?.snapshot();
  if(!registry||!registry.assets?.length)return '<p class="muted">No classified project assets available.</p>';
  const sourceMap=new Map((registry.sources||[]).map(x=>[x.id,x]));
  const seriesMap=new Map((registry.series||[]).map(x=>[x.key,x]));
  const rows=registry.assets.map(asset=>{
    const sources=(asset.sourceIds||[]).map(id=>sourceMap.get(id)).filter(Boolean);
    const quantities=[...new Set((asset.seriesKeys||[]).map(key=>seriesMap.get(key)?.quantity).filter(Boolean))];
    const relationships=(registry.relationships||[]).filter(x=>x.from===asset.id||x.to===asset.id).map(x=>x.type==='upstream-flow'?x.from+' → '+x.to:x.from+' ↔ '+x.to);
    const roles=[...new Set(sources.map(x=>x.role).filter(Boolean))];
    const associationContext=[
      asset.metadata?.diameterMm!=null?'D = '+fmt(asset.metadata.diameterMm,1)+' mm':null,
      asset.metadata?.rainGauge?'RG '+asset.metadata.rainGauge:null,
    ].filter(Boolean).join(' · ');
    return '<tr><td><strong>'+esc(asset.id)+'</strong><br><span class="muted">'+esc(asset.kind||'asset')+'</span></td><td>'+esc(roles.join(', ')||'—')+'</td><td>'+esc(sources.map(x=>x.name).join(', ')||'association only')+'</td><td>'+esc(quantities.join(', ')||'—')+'</td><td>'+esc(associationContext||'—')+'</td><td>'+esc(relationships.join(', ')||'—')+'</td></tr>';
  }).join('');
  const associationSource=registry.associationSource?' Association metadata source: '+esc(registry.associationSource)+'.':'';
  return '<div class="note"><strong>Canonical project context.</strong> Files are classified once into assets, engineering series and workbook relationships; the same registry is reused across workflows.'+associationSource+'</div><div class="table-wrap"><table><thead><tr><th>Asset</th><th>Role</th><th>Source</th><th>Quantities</th><th>Association context</th><th>Relationships</th></tr></thead><tbody>'+rows+'</tbody></table></div>';
}
function reportAnalysisPeriod(){
  const explicit=analysisBounds(),refs=[
    ...observedGraphSeries().map(x=>mappingObject(x.key)),
    ...state.mapping.models.map(mappingObject),
    mappingObject(state.mapping.rain),
  ].filter(Boolean);
  // Source timestamps use the workbench model-clock/unspecified contract. Keep
  // them timezone-neutral: routing them through Date/toISOString shifts the
  // analytical window by the browser timezone and can produce an empty report.
  const starts=refs.map(x=>modelClock(x.item?.parsed?.start)).filter(Boolean).sort();
  const ends=refs.map(x=>modelClock(x.item?.parsed?.end)).filter(Boolean).sort();
  const start=explicit.start||(starts.length?starts[0]:null);
  const end=explicit.end||(ends.length?ends[ends.length-1]:null);
  return [start,end];
}
function reportEventSelection(includeComparison){
  if(!includeComparison)return {status:'comparison-disabled',review:null};
  let review;
  try{
    review=diagnostic.currentEventReview?.();
  }catch{
    // The builder can inspect an edited or restored exclusion before strict export validation.
    return {status:'inputs-invalid',review:null};
  }
  if(!review)return {status:'review-required',review:null};
  const scenarioControl=$('reportScenarioSelect');
  if(scenarioControl&&![...scenarioControl.selectedOptions].some(option=>option.value===review.scenario))
    return {status:'scenario-excluded',review:null,modelled:review.basis.modelled};
  return {status:'included',review};
}
function reportEventReview({basis,rows}){
  const label=source=>source.display_name+' · '+source.column;
  const details=[
    ['Event window (model clock)',basis.start+' to '+basis.end],
    ['Rainfall depth',basis.rainfall_depth_mm+' mm'],
    ['Rainfall source',label(basis.rainfall)],
    ['Observed series',label(basis.observed)],
    ['Modelled scenario',label(basis.modelled)],
    ...rows
  ];
  return '<section id="verification-event-review"><h2>Verification event review</h2>'+
    '<p>Event metrics use common valid hydraulic support within the selected rainfall event.</p>'+
    '<div class="table-wrap"><table><tbody>'+details.map(([name,value])=>
      '<tr><th scope="row">'+esc(name)+'</th><td>'+esc(value)+'</td></tr>').join('')+
    '</tbody></table></div></section>';
}
function mappedProfileSources(profile){
  const columns=['Scenario and location','Simulation, revision and event','Source fingerprint'];
  const headers=columns.map(label=>'<th scope="col">'+label+'</th>').join('');
  const rows=profile.records.map(([role,simulation,revision,scenario,event,location,hash])=>
    '<tr><td><strong>'+esc(scenario)+'</strong><br>'+esc(role)+' · '+esc(location)+'</td>'+
    '<td>'+esc(simulation)+'<br>'+esc(revision)+'<br>'+esc(event)+'</td><td>'+esc(hash)+'</td></tr>').join('');
  return '<section style="break-inside:avoid"><h3>Profile sources</h3><p>'+esc(profile.description)+'</p>'+
    '<div class="table-wrap"><table style="table-layout:fixed;overflow-wrap:anywhere;white-space:normal">'+
    '<colgroup><col style="width:24%"><col style="width:34%"><col style="width:42%"></colgroup>'+
    '<thead><tr>'+headers+'</tr></thead><tbody>'+rows+'</tbody></table></div></section>';
}
function canonicalReportManifest(value){
  return JSON.stringify(value,(_key,item)=>item&&typeof item==='object'&&!Array.isArray(item)?
    Object.fromEntries(Object.keys(item).sort().map(key=>[key,item[key]])):item);
}
function reportContentHash(text){
  return sha256Bytes(new TextEncoder().encode(text));
}
async function compileAssessmentReport(){
  const requested=reportOptions(),options={...requested};
  const definitions=[
    ['time-series','include_time_series','Full-period time series','reportIncludeTimeSeries'],
    ['spill-storage','include_spills_storage','Spills and storage','reportIncludeSpillsStorage'],
    ['comparison','include_comparison','Comparison diagnostics','reportIncludeComparison'],
    ['survey','include_survey','Flow-survey evidence','reportIncludeSurvey'],
    ['network','include_network','Network schematic','reportIncludeNetwork'],
    ['calculations','include_calculations','Engineering calculation sheets','reportIncludeCalculations'],
    ['simulation','include_simulation','Simulation profile','reportIncludeSimulation'],
  ];
  const selection=()=>JSON.stringify([reportOptions(),definitions.map(([, , ,id])=>$(id)?.dataset.reportOmitted==='true')]);
  const selectedAtCapture=selection();
  const workspaceGeneration=await beginWorkspacePublication();
  if(selectedAtCapture!==selection())throw Error('Report selection changed. Generate it again.');
  const receipt=definitions.map(([key,option,label,id])=>({key,option,label,id,state:requested[option]?'included':
    $(id)?.dataset.reportOmitted==='true'?'intentionally omitted':'never selected'}));
  if(!receipt.some(item=>item.state==='included'))throw Error('Select at least one report section before exporting.');
  const withhold=(option,reason)=>{
    const item=receipt.find(item=>item.option===option);
    if(!options[option])return;
    options[option]=false;
    Object.assign(item,{state:'withheld',reason});
  };
  const mapped=Boolean(state.mapping.observed||state.mapping.models?.length||state.mapping.rain);
  if(!mapped)withhold('include_time_series','Apply a series mapping with valid samples.');
  const spillAtCapture=state.spillSnapshot,storageAtCapture=state.storage,comparisonAtCapture=state.comparisonSnapshot;
  const spillEvidence=Boolean(spillAtCapture&&['observed','model'].some(role=>state.spills[role]&&workspaceSeries(spillAtCapture.evidenceSources?.[role])));
  const storageEvidence=Boolean(storageAtCapture&&state.storageSignature===storageInputSignature());
  if(!spillEvidence&&!storageEvidence)withhold('include_spills_storage','Calculate spills or storage on the current inputs.');
  let initialScope=null;
  if(options.include_comparison){
    try{initialScope=reportComparisonScope();}
    catch{withhold('include_comparison','Recalculate comparison diagnostics before including this section.');}
  }
  const rating=options.include_comparison?state.rating:null;
  const ratingChart=rating?$('ratingChart'):null;
  if(initialScope&&!initialScope.results.some(row=>(row.result.paired||[]).some(point=>Number.isFinite(point.obs)&&Number.isFinite(point.sim)))&&
      !(rating&&chartHasReportData('ratingChart')))withhold('include_comparison','Choose a scenario with valid comparison pairs, or calculate a Rating diagnostic.');
  if(!(requested.survey_scope==='balance'?diagnostic.survey?.balance:
    diagnostic.survey?.batch||diagnostic.lastProfessionalSurvey))
    withhold('include_survey','Calculate the selected survey or balance scope.');
  for(const option of ['include_comparison','include_spills_storage','include_survey']){
    if(!options[option])continue;
    try{assertFreshResults({include_comparison:false,include_spills_storage:false,include_survey:false,
      [option]:true,survey_scope:options.survey_scope});}
    catch(error){withhold(option,error.message);}
  }
  const selectedSheets=()=>window.HydraDesignCalculations;
  let sheets=null;
  if(options.include_calculations){
    try{sheets=selectedSheets()?.reportSheets(options.calculation_sheets,true)||null;}catch{}
    if(!sheets?.html)withhold('include_calculations','Calculate and select a current calculation sheet.');
  }
  const profile=options.include_simulation&&(!profileSnapshot?.current||profileSnapshot.current())?profileSnapshot:null;
  if(!profile?.svg)withhold('include_simulation','Open the current long section and attach a valid profile.');
  let network=null;
  if(options.include_network){
    await window.ICMNetworkSchematic?.open();
    network=window.ICMNetworkSchematic?.reportGeometry?.();
    if(!network?.nodes||!network.figure){
      network=null;
      withhold('include_network','Import or create a network diagram.');
    }
  }
  // An explicitly independent balance-only report captures only the selected
  // flow calculation, not stale rain/monitor assessments or unrelated settings.
  const balanceOnly=options.include_survey&&options.survey_scope==='balance';
  const balanceOnlyReport=balanceOnly&&![options.include_time_series,options.include_spills_storage,options.include_comparison,
    options.include_network,options.include_calculations,options.include_simulation].some(Boolean);
  const selectedSurvey=()=>options.include_survey?diagnostic.reportSurveyContents?.(options.survey_scope):null;
  const selectedProfessional=()=>options.include_survey&&!balanceOnly?diagnostic.professionalSurveyReportHtml||'':'';
  const surveyState=()=>options.include_survey?JSON.stringify({
    complete:balanceOnly?null:diagnostic.survey?.batchSignature,
    balance:diagnostic.survey?.balanceSignature,
    reviews:diagnostic.surveyReportQualification?.(options.survey_scope),
    html:selectedSurvey(),professional:selectedProfessional()
  }):null;
  // Bind the request before opening the network or awaiting any chart work.
  const currentSignature=()=>balanceOnlyReport?diagnostic.surveyDependencySignature?.('balance'):analysisSignature();
  const reportSignature=currentSignature(),capturedSurveyState=surveyState();
  const capturedNotes=$('reviewNotes')?.value||'';
  const spillBasis=()=>{
    if(!options.include_spills_storage)return null;
    const criteria=diagnostic.spillMatrixPreferences?.();
    return JSON.stringify([spillInputSignature(),criteria?.green,criteria?.amber]);
  };
  const reportSpillSignature=spillBasis();
  function verifyReportInputs(){
    assertFreshResults(options);
    if(options.include_comparison&&(rating!==state.rating||(rating&&ratingChart!==$('ratingChart'))))
      throw Error('Rating results changed after report capture. Generate the report again.');
    if(reportSpillSignature!==spillBasis())throw new Error('Spill inputs or criteria changed. Check the assessment and generate the report again.');
    if(options.include_comparison&&comparisonAtCapture!==state.comparisonSnapshot||
       options.include_spills_storage&&(spillAtCapture!==state.spillSnapshot||storageAtCapture!==state.storage))
      throw Error('Calculated evidence changed after report capture. Generate the report again.');
    if(reportSignature!==currentSignature()||selectedAtCapture!==selection()||capturedNotes!==($('reviewNotes')?.value||''))
      throw new Error('Inputs or sections changed after report capture. Generate it again.');
    if(capturedSurveyState!==surveyState())throw new Error('Survey evidence or review changed after report capture. Generate it again.');
  }
  let ratingImg='',ratingFailure=null,ratingBasis=null,ratingBasisHash=null;
  if(options.include_comparison&&rating){
    verifyReportInputs();
    ratingImg=await reportChart('ratingChart',760,500);
    verifyReportInputs();
    if(!ratingImg){
      ratingFailure='Rating plot capture failed. Recalculate Rating and generate the report again.';
      if(!initialScope?.results.some(row=>(row.result.paired||[]).some(point=>
        Number.isFinite(point.obs)&&Number.isFinite(point.sim))))
        withhold('include_comparison',ratingFailure);
    }else{
      const fit=rating.result?.observed||rating.result?.metrics||{};
      const sources=['observedDepth','observedFlow','modelDepth','modelFlow'].flatMap(role=>{
        const source=rating.config?.[role];
        return source?[{role,sha256:source.sha256,name:source.display_name,column:source.column,
          unit:rating.config[role+'Unit']||source.unit||null}]:[];
      });
      ratingBasis={workspace_generation:workspaceGeneration,kind:rating.kind,
        mode:fit.rating_mode||(rating.kind==='depth-agreement'?'depth-agreement':'data-fitted-generic'),
        diameter_mm:rating.context?.diameter_mm||null,sources,
        diameter_source:rating.context?.source||null,
        input_sha256:await reportContentHash(rating.signature)};
      ratingBasisHash=await reportContentHash(canonicalReportManifest(ratingBasis));
    }
  }
  const survey=selectedSurvey(),professional=selectedProfessional();
  const standalone=Boolean(sheets||profile)&&![options.include_time_series,options.include_spills_storage,options.include_comparison,
    options.include_survey,options.include_network].some(Boolean);
  const surveyOnly=!mapped&&!network&&!sheets&&!profile&&survey;
  const surveyFocused=Boolean(options.include_survey&&!options.include_spills_storage&&!options.include_comparison&&!options.include_network&&!options.include_calculations&&!options.include_simulation);
  if(options.include_time_series&&mapped&&!$('timeChart')?.data?.length)await drawTimeChart();
  const period=!mapped&&storageEvidence?
    [state.storage.physical?.analysis_start,state.storage.physical?.analysis_end]:reportAnalysisPeriod();
  const eventReview=reportEventSelection(options.include_comparison).review;
  const sections={},sectionImages={};
  let timeFigure='';
  if(options.include_time_series&&mapped){
    const reportSeries=await reportTraces(period);
    if(!reportSeries.traces.some(trace=>trace.y?.some(value=>Number.isFinite(value))))
      withhold('include_time_series','Choose a mapped source and a period with valid samples.');
    const {shapes,annotations,legends:thresholdLegendTraces}=window.ICMGraph.reportOverlays(reportSeries.axes);
    const fullLayout=hydraulicGraphLayout({...reportSeries,range:period[0]&&period[1]?period:null,title:'Full analysis period',shapes,annotations});
    if(options.include_time_series)timeFigure=reportPlotFigure('assessment-time-graph',[...reportSeries.traces,...thresholdLegendTraces],fullLayout,reportSeries.statistics,'Declared report analysis period includes recorded samples at both bounds; valid-interval totals are limited to actual support. Zoom state is not used as an analytical input.');
  }

  const w=standalone||balanceOnlyReport?null:workspaceObject();
  const scope=options.include_comparison?reportComparisonScope():null;
  const engineerReviews=scope?diagnostic.verificationReviews?.report(undefined,scope.selected)||[]:[];
  const readiness=standalone?'':diagnostic.reportReadinessSummary?.(options,scope)||'';
  const currentReportEvidence=()=>{
    if(standalone&&profile?.standaloneDiagnostic&&!sheets)
      return {status:'INDEPENDENT DIAGNOSTIC',reasons:[],readiness:[]};
    const evidence=diagnostic.reportEvidenceQualification?.(options,options.include_comparison?reportComparisonScope():null)||
      {status:'DRAFT / UNREVIEWED',reasons:['Assessment qualification unavailable.'],readiness:[]};
    if(options.include_comparison&&ratingFailure)evidence.reasons.push(ratingFailure);
    if(profile?.standaloneDiagnostic){
      evidence.status='DRAFT / UNREVIEWED';
      evidence.reasons.push('The independent solver profile is supporting material outside the workspace assessment.');
    }
    if(network?.overlayQualification==='DRAFT / UNREVIEWED'){
      evidence.status='DRAFT / UNREVIEWED';
      evidence.reasons.push('Network schematic contains a draft Detriment overlay; valid independently scoped evidence remains visible.');
    }
    return evidence;
  };
  const qualification=currentReportEvidence();
  const withheld=receipt.filter(item=>item.state==='withheld');
  qualification.reasons.push(...withheld.map(item=>item.label+' withheld. '+item.reason));
  const independent=qualification.status==='INDEPENDENT DIAGNOSTIC';
  const draft=independent||qualification.status==='DRAFT / UNREVIEWED'||qualification.reasons.length>0;
  if(draft&&!independent)qualification.status='DRAFT / UNREVIEWED';
  const capturedQualification=JSON.stringify(currentReportEvidence()),capturedEngineerReviews=JSON.stringify(engineerReviews);
  const log=options.scatter_scale==='current'?$('scatterScale').value==='log':options.scatter_scale==='log';
  const comparisonPopulationNote=log
    ?'Positive observed/modelled pairs only (log₁₀ view; nonpositive values are filtered from this view, not altered).'
    :'All finite authoritative paired values (linear view).';

  let body=balanceOnlyReport?'<div class="note">Independent volume balance only. The report preserves the selected common-period flow evidence and exact applied source basis.</div>':standalone&&!sheets?'':standalone?'<div class="note">Each selected sheet records its reviewed inputs, calculation method, source evidence and build identity.</div>':
    '<div class="note"><strong>Method note.</strong> Source files were processed locally in the browser. Results retain the current workspace time basis, exclusions, support/coverage status and source fingerprints. Mapped series document all applied sources. Comparison results and engineer reviews follow the report scenario selection. Open the audit appendix in the HTML report before printing to include the calculation snapshot.</div>'+
    '<h2>Assessment configuration</h2><div class="report-grid report-config"><div class="card"><h3>Mapped series</h3>'+reportMappingTable(w)+'</div><div class="card"><h3>Analysis settings</h3>'+reportSettingsTable(w)+'</div></div>';

  if(timeFigure)sections['time-series']='<h2>Full time-period graph</h2>'+timeFigure;

  if(options.include_spills_storage){
    verifyReportInputs();
    sections['spill-storage']='<h2>Spill / EDM assessment</h2>'+reportSpillAssessment()+
      '<h2>Storage assessment</h2>'+reportStorageHtml();
  }

  if(options.include_comparison){
    verifyReportInputs();
    const {results:selectedComparisons,allSelected}=scope;
    let comparison='<h2>Observed vs modelled comparison</h2><p class="muted">'+esc(comparisonPopulationNote)+'</p>';
    for(const {model,result} of selectedComparisons){
      comparison+='<p><strong>'+esc(model.item.displayName+' · '+model.col)+'</strong> · '+
        esc(verificationSupportText(result.coverage))+'</p>';
    }
    for(const {model,error} of scope.unavailable){
      comparison+='<p><strong>'+esc(model.item.displayName+' · '+model.col)+'</strong> · Unavailable · '+
        esc(error||'No supported comparison')+'</p>';
    }
    comparison+=reportComparisonScatterFigure(selectedComparisons,log);
    const owner=allSelected&&selectedComparisons.find(row=>comparisonChartOwners.has(row));
    const chartCaption=owner?esc(owner.model.item.displayName+' · '+owner.model.col)+' — ':'';
    const images=owner?await Promise.all([reportChart('residualChart',680,440),reportChart('cumulativeChart',680,440),reportChart('exceedanceChart',680,440)]):[];
    verifyReportInputs();
    if(owner&&(!comparisonChartOwners.has(owner)||!state.comparisons.includes(owner)))
      throw Error('Comparison charts changed during export. Generate the report again.');
    const [residImg,cumulativeImg,exceedanceImg]=images,diag=[];
    sectionImages.comparison={residual:residImg,cumulative:cumulativeImg,exceedance:exceedanceImg,rating:ratingImg};
    if(residImg)diag.push('<figure class="figure"><img src="'+residImg+'" alt="Residual plot"><figcaption>'+chartCaption+'Model minus observed residual through time using all valid pairs.</figcaption></figure>');
    if(cumulativeImg)diag.push('<figure class="figure"><img src="'+cumulativeImg+'" alt="Cumulative flow volume plot"><figcaption>'+chartCaption+'Cumulative-volume diagnostic where dimensional flow support is available.</figcaption></figure>');
    if(exceedanceImg)diag.push('<figure class="figure"><img src="'+exceedanceImg+'" alt="Flow duration plot"><figcaption>'+chartCaption+'Time-weighted exceedance diagnostic where available.</figcaption></figure>');
    if(ratingBasis){
      const ratingCaption=ratingBasis.kind==='flow-depth'
        ?((ratingBasis.mode==='diameter-informed-data-fit'?'Diameter-informed empirical Q–H rating curve':'Generic data-fitted Q–H rating curve')+
          (ratingBasis.diameter_mm?' · D = '+fmt(ratingBasis.diameter_mm,1)+' mm':'')+
          (ratingBasis.diameter_source?.file?' · '+ratingBasis.diameter_source.file:''))
        :'Observed versus modelled depth / level fitted relationship using authoritative Python regression coefficients.';
      const sourceBasis=ratingBasis.sources.map(source=>source.name+' · '+source.column+(source.unit?' ('+source.unit+')':''));
      const ratingAlt=ratingBasis.kind==='flow-depth'?'Flow–depth rating plot':'Observed versus modelled depth or level plot';
      diag.push('<figure class="figure"><img src="'+ratingImg+'" alt="'+ratingAlt+'"><figcaption>'+esc(ratingCaption)+
        '</figcaption><p class="rating-issue-basis">'+esc(['Workspace generation '+ratingBasis.workspace_generation,...sourceBasis].join(' · '))+
        ' · Rating basis SHA-256 <span class="hash">'+ratingBasisHash+'</span></p></figure>');
    }
    if(ratingFailure)comparison+='<p><strong>Rating plot withheld.</strong> '+esc(ratingFailure)+'</p>';
    if(!allSelected)comparison+='<p class="muted">Select all calculated scenarios to include the diagnostic plots for the first eligible scenario.</p>';
    if(diag.length)comparison+='<div class="report-grid">'+diag.join('')+'</div>';
    sections.comparison=(eventReview?reportEventReview(eventReview):'')+comparison;
  }

  if(professional||survey)sections.survey=professional+(survey||'');
  if(network)sections.network='<h2>Network schematic</h2><figure class="figure">'+network.figure+'<figcaption>'+
    esc(network.modeLabel)+' · '+network.nodes+(network.overview?' points · ':' nodes · ')+
    network.links+(network.overview?' reaches and links':' links')+' · Nominal connectivity</figcaption></figure>';
  if(profile)sectionImages.simulation={profile:'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(profile.svg)};
  if(profile)sections.simulation='<h2>Simulation profile</h2><figure class="figure">'+
    '<img alt="'+esc(profile.description)+'" style="width:100%;height:auto" src="'+sectionImages.simulation.profile+'">'+
    '<figcaption style="overflow-wrap:anywhere">'+esc(profile.title)+
    (profile.mapped?' · Imported level samples on the selected network route. Missing samples remain gaps. ':
      ' · Standalone INP run, independent of schematic and mapped scenarios. ')+
    esc(profile.provenance)+(profile.standaloneDiagnostic?
      ' · Independent diagnostic attached at '+esc(profile.attachedAt)+' for workspace generation '+esc(profile.attachmentGeneration)+'. Source basis frozen in this issued copy.':'')+
    '</figcaption></figure>'+(profile.mapped?mappedProfileSources(profile):'');
  if(sheets)sections.calculations='<h2>Engineering calculation sheets</h2>'+sheets.html;
  if(readiness)body+='<section class="report-readiness">'+readiness+'</section>';
  const readinessKeys={comparison:['comparison','rating'],'spill-storage':['spill','storage'],survey:['complete-survey','volume-balance','professional-survey']};
  for(const item of receipt){
    if(item.state==='withheld'){
      item.qualification='DRAFT';
      sections[item.key]='<section><h2>'+esc(item.label)+' · Withheld</h2><p><strong>DRAFT</strong> · '+esc(item.reason)+'</p></section>';
    }else if(item.state==='included'){
      const problem=qualification.readiness?.find(row=>readinessKeys[item.key]?.includes(row.key)&&['partial','blocked','stale','error'].includes(row.state));
      const reason=(item.key==='comparison'&&ratingFailure)||problem?.reason||(item.key==='survey'&&qualification.survey&&qualification.survey.status!=='qualified'?
        qualification.survey.reasons?.[0]:item.key==='network'&&network?.overlayQualification==='DRAFT / UNREVIEWED'?
          'The diagram contains a draft detriment overlay.':item.key==='simulation'&&profile?.standaloneDiagnostic?
            'Independent solver diagnostic on its original run, source, clock and datum.':'');
      item.qualification=reason?'DRAFT':'CURRENT';
      item.reason=reason||'Evidence captured in the selected scope.';
      sections[item.key]='<section aria-label="'+esc(item.label)+'"><p><strong>'+item.qualification+'</strong> · '+esc(item.reason)+'</p>'+
        (sections[item.key]||'')+'</section>';
    }
  }
  body+=arrangeReportSections(sections,options.section_order);
  if(!standalone&&!balanceOnlyReport)body+='<h2>Exclusions</h2>'+reportExclusions(w);
  const notes=capturedNotes;
  body+='<h2>Reviewer notes</h2><div class="card">'+(notes?'<p>'+esc(notes).replaceAll('\n','<br>')+'</p>':'<p class="muted">No reviewer notes recorded.</p>')+'</div>';
  if(!standalone&&!balanceOnlyReport)body+='<section class="report-register"><h2>Project data context</h2>'+reportProjectRegistry()+'<h2>Source provenance</h2>'+reportSources(w)+'</section>';
  if(engineerReviews.length){
    body+='<h2>Verification engineer review</h2>'+engineerReviews.map(review=>
      '<section><h3>'+esc(review.asset+' · '+review.scenario)+'</h3><p>'+esc(review.decision)+'</p>'+
      '<p>'+esc((review.period.start||'Start of common data')+' to '+(review.period.end||'end of common data'))+'</p>'+
      '<p>'+esc(review.support)+'</p><p>'+esc(review.comments)+'</p><p>'+esc(review.references)+'</p></section>').join('');
  }
  if(!standalone)body+='<details class="audit-snapshot"><summary>Audit appendix · Calculation snapshot and workspace state</summary><pre>'+esc(JSON.stringify({
    report_options:options,report_qualification:qualification,
    ...(network?{detriment_overlay:network.overlayEvidence||[]}:{}),
    ...(options.include_survey?{survey_basis:{scope:options.survey_scope,complete_signature:balanceOnly?undefined:diagnostic.survey?.batchSignature,balance_signature:diagnostic.survey?.balanceSignature,independent_balance:balanceOnly?diagnostic.reportBalanceAudit?.():diagnostic.survey?.balance}}:{}),
    ...(options.include_spills_storage?{spills:reportCalculationSnapshot(state.spillSnapshot),storage:state.storage}:{}),
    ...(options.include_comparison?{comparison:scope.audit,verification_reviews:engineerReviews,rating_diagnostic:ratingBasis?rating:null}:{}),
    ...(eventReview?{verification_event_review:{basis:eventReview.basis,metrics:eventReview.values}}:{}),
    ...(options.include_survey&&!balanceOnly?{professional_flow_survey:diagnostic.lastProfessionalSurvey||null}:{}),
    project_registry:balanceOnlyReport?undefined:window.ICMProjectRegistry?.snapshot()||null,execution:diagnostic.execution||'unknown'
  },null,2))+'</pre></details>';
  await window.HydraDesign.prepareReportFont();
  const title=balanceOnlyReport?'Hydra Bench — Independent volume-balance assessment':
    standalone&&profile?(sheets?'Hydra Bench — Simulation and calculations':'Hydra Bench — Simulation profile'):
    standalone?'Hydra Bench — Engineering Calculations':
    surveyOnly||surveyFocused?'Hydra Bench — Flow Survey Assessment':'Hydra Bench — Engineering Assessment';
  const subtitle=balanceOnlyReport?'Explicitly selected flow-continuity scope':
    standalone&&profile?'Saved hydraulic evidence':standalone?'Reviewed calculation sheets':
    surveyOnly||surveyFocused?'Association-driven survey QA and flow-continuity review':'Professional hydraulic data review and model-verification output';
  const stateLabel=draft?'DRAFT':'CURRENT';
  const issuedAt=new Date().toISOString();
  const manifestSections=await Promise.all(receipt.map(async({key,state,qualification,reason})=>({
    key,state,qualification:qualification||null,reason:reason||null,
    ...(key==='comparison'&&ratingBasis?{rating_basis:ratingBasis,rating_basis_sha256:ratingBasisHash}:{}),
    payload_sha256:sections[key]?await reportContentHash(sections[key]):null,
    image_uri_sha256:Object.fromEntries(await Promise.all(Object.entries(sectionImages[key]||{})
      .filter(([,uri])=>uri).map(async([name,uri])=>[name,await reportContentHash(uri)])))
  })));
  const sourceFingerprints=[...new Set([
    ...(w?.source_references||[]).map(source=>source.sha256),
    ...(ratingBasis?.sources||[]).map(source=>source.sha256),
    ratingBasis?.diameter_source?.sha256,
  ].filter(Boolean))].sort();
  const capturedManifest=canonicalReportManifest({
    schema_version:1,workspace_generation:workspaceGeneration,captured_at_utc:issuedAt,
    state:stateLabel,qualification:qualification.status,reasons:qualification.reasons,
    source_sha256:sourceFingerprints,
    scope_sha256:await reportContentHash(canonicalReportManifest({
      options,signature:reportSignature,survey:capturedSurveyState,spill:reportSpillSignature,
      comparison:scope?.audit,rating:ratingBasisHash,network:network?.signature,
      profile:profile?.provenance,sheets:sheets?.revisions
    })),
    body_sha256:await reportContentHash(body),sections:manifestSections
  });
  const digest=await reportContentHash(capturedManifest);
  const issue='g'+workspaceGeneration+'-'+digest.slice(0,12);
  const filename=(balanceOnlyReport?'icm-workbench-volume-balance-':surveyOnly?'icm-workbench-survey-report-':'icm-workbench-report-')+
    issuedAt.slice(0,10)+'-'+issue+'-'+stateLabel+'.html';
  const qualificationHtml='<div class="note"><strong>'+esc(qualification.status)+'</strong>'+
    (qualification.reasons.length?'<ul>'+qualification.reasons.map(reason=>'<li>'+esc(reason)+'</li>').join('')+'</ul>':'')+'</div>';
  const receiptHtml='<section><h2>Issue receipt</h2><p>'+esc(stateLabel+' · '+issue+' · '+issuedAt+' · '+filename)+
    '</p><p>Issue manifest SHA-256 <span class="hash">'+digest+'</span></p><ul>'+
    receipt.map(item=>'<li>'+esc(item.label+' · '+item.state+(item.reason?' · '+item.reason:''))+'</li>').join('')+'</ul></section>';
  const sectionMetadata=JSON.stringify(receipt.map(({key,state,qualification,reason})=>({key,state,qualification,reason})));
  let shell=reportShell(stateLabel+' · '+issue+' · '+title,subtitle,qualificationHtml+receiptHtml+body,Boolean(balanceOnlyReport||standalone&&!profile||surveyOnly||surveyFocused))
    .replace('</head>','<meta name="hb-report-issue" content="'+esc(issue)+'"><meta name="hb-report-state" content="'+stateLabel+
      '"><meta name="hb-report-filename" content="'+esc(filename)+'"><meta name="hb-report-sections" content="'+
      esc(sectionMetadata)+'"><meta name="hb-report-manifest-sha256" content="'+digest+
      '"><meta name="hb-report-manifest" content="'+esc(capturedManifest)+'"></head>');
  // Chromium-tested pattern; no new network capability.
  if(draft)shell=shell.replace('</head>','<style>@page{@top-right{content:"DRAFT / UNREVIEWED";font:700 11pt system-ui;color:#873b24;vertical-align:middle}}.hb-draft-repeat{display:none}@media print{.hb-draft-repeat{display:block;position:fixed;z-index:10000;top:50%;left:50%;transform:translate(-50%,-50%) rotate(-25deg);color:#873b24;opacity:.26;font:800 27pt system-ui;white-space:nowrap;pointer-events:none}}</style></head>')
    .replace('</body>','<div class="hb-draft-repeat" aria-hidden="true">DRAFT / UNREVIEWED</div></body>');
  const html=body.includes('class="report-plot"')?await interactiveReportHtml(shell):shell;
  function assertCurrent(){
    if(profile&&(profile!==profileSnapshot||profile.current&&!profile.current()))throw new Error('Simulation profile changed. Generate the report again.');
    verifyReportInputs();
    if(network&&network.signature!==window.ICMNetworkSchematic?.reportEvidenceSignature?.())throw new Error('Network evidence changed after report capture. Generate the report again.');
    if(eventReview!==reportEventSelection(options.include_comparison).review)
      throw new Error('Event Review changed after report capture. Generate it again.');
    if(sheets&&JSON.stringify(sheets.revisions)!==JSON.stringify(selectedSheets().reportSheets(options.calculation_sheets,false).revisions))
      throw new Error('Calculation sheets changed after report capture. Generate it again.');
    if(capturedQualification!==JSON.stringify(currentReportEvidence())||
      capturedEngineerReviews!==JSON.stringify(scope?diagnostic.verificationReviews?.report(undefined,reportComparisonScope().selected)||[]:[]))
      throw new Error('Assessment qualification or reviews changed after report capture. Generate it again.');
  }
  assertCurrent();
  return {html,assertCurrent,workspaceGeneration,filename,withheld,
    status:independent?'Independent diagnostic HTML downloaded.':
      draft?'Draft assessment HTML downloaded; not a qualified engineering deliverable.':
      surveyOnly||balanceOnlyReport?'Survey assessment HTML downloaded.':'Professional HTML engineering report downloaded.'};
}
async function downloadAssessmentReport(packet,isActive=()=>true){
  await window.HBWorkspaceSession.publish(packet.workspaceGeneration,()=>{
    if(!isActive())return;
    packet.assertCurrent();
    issueLocalDownload(packet.filename,packet.html,'text/html');
    $('workspaceStatus').textContent=packet.status;
  });
}
async function downloadReport(){
  await downloadAssessmentReport(await compileAssessmentReport());
}

// Assessment windows include their recorded end sample, like the graph and
// verification. Disjoint calendar partitions opt into a half-open window.
async function reportTraces(period,{endExclusive=false}={}){
  const sources=observedGraphSeries(),models=modelGraphSeries(),fdvMode=sources.length>=2||models.some(s=>s.item.parsed?.format==='fdv_ascii'),traces=[],statistics=[],quantities=[],clockUnits=[];
  const axes=new Map(),traceQuantities=[];
  const entries=[...sources.map(s=>({key:s.key,role:'Observed',observed:true})),
    ...models.map(s=>({key:s.key,role:'Model '+(s.index+1),colour:state.modelColours[s.mappingKey]||palette[s.index%palette.length]}))];
  if(state.mapping.rain)entries.push({key:state.mapping.rain,role:'Rainfall',colour:$('rainColor').value});
  let rainMax=1,hasRain=false;
  for(const entry of entries){
    const source=mappingObject(entry.key);if(!source)continue;
    const d=await engine.call('series_data',{path:source.item.virtualPath,column:source.col,max_points:30000,
      start:period[0],end:period[1],end_exclusive:endExclusive,max_gap_seconds:Number($('gapInput').value||900),
      exclusions_json:JSON.stringify(exclusionPayload(true,entry.observed?'observed':entry.role==='Rainfall'?'rain':'model',entry.key))});
    const quantity=String(seriesQuantity(source.item,source.col)||'').toLowerCase();
    if(quantity&&!quantities.includes(quantity))quantities.push(quantity);
    const rain=entry.role==='Rainfall',factor=rain?Number($('rainFactor').value||1):1;
    clockUnits.push(d.statistics?.unit||'unit unresolved');
    traceQuantities.push(rain?'rainfall':quantity);
    const traceColour=entry.observed?reportObservedColour(quantity):entry.colour;
    const values=d.value.map(v=>v==null?null:Number(v)*factor);
    traces.push({x:d.timestamp,y:values,name:entry.role+' · '+source.col,meta:source.item.displayName,
      type:rain?'bar':'scatter',mode:rain?undefined:'lines',connectgaps:false,
      line:rain?undefined:{color:traceColour,width:1.5},
      marker:rain?{color:traceColour,line:{color:traceColour,width:.4}}:undefined,opacity:rain?.85:1,
      ...(rain&&Number(source.item.parsed?.metadata?.interval_min)>0?{width:Number(source.item.parsed.metadata.interval_min)*60000,base:0}:{})});
    const label=compactGraphRole(entry.role,source.item,source.col),reference=seriesReference(source.item,source.col)||null;
    if(d.assessment_statistics)statistics.push({role:entry.role,compact_label:label+' · raw',label:seriesLabel(source.item,source.col),statistics:d.statistics,factor,reference});
    statistics.push({role:entry.role,compact_label:label+(d.assessment_statistics?' · assessed':''),
      label:seriesLabel(source.item,source.col),statistics:d.assessment_statistics||d.statistics,factor,reference});
    if(rain){hasRain=true;rainMax=values.reduce((m,v)=>v==null?m:Math.max(m,v*1.12),1);}
  }
  const stacked=fdvMode||quantities.filter(q=>['depth','level','velocity','flow'].includes(q)).length>1;
  for(const [index,q] of traceQuantities.entries()){
    let axis='y';
    if(q==='rainfall')axis='y2';
    else if(stacked&&q==='flow')axis='y3';
    else if(stacked&&q==='velocity')axis='y4';
    else if(stacked&&q==='level'&&quantities.includes('depth'))axis='y5';
    axes.set(q,axis);
    traces[index].yaxis=axis;
    if(stacked)traces[index].hoverinfo='none';
  }
  return {traces,statistics,quantities,fdvMode:stacked,hasRain,rainMax,clockUnits,axes};
}
async function downloadFourPeriod(){
  const workspaceGeneration=await beginWorkspacePublication();
  assertFreshResults({include_spills_storage:false,include_comparison:false,include_survey:false});
  if(!state.mapping.observed&&!(state.mapping.models||[]).length&&!state.mapping.rain)throw new Error('Apply at least one observed, modelled or rainfall mapping before exporting.');
  const year=Number($('reportYear').value);
  if(!Number.isInteger(year)||year<1900||year>9998)throw new Error('Enter a valid report year.');
  $('workspaceStatus').textContent='Preparing four-period export…';
  await window.__ICM_WORKBENCH__.interruptBackgroundComparison?.('Four-period report export');
  const periods=[['Complete year',year+'-01-01T00:00:00',(year+1)+'-01-01T00:00:00'],['January – April',year+'-01-01T00:00:00',year+'-05-01T00:00:00'],['May – August',year+'-05-01T00:00:00',year+'-09-01T00:00:00'],['September – December',year+'-09-01T00:00:00',(year+1)+'-01-01T00:00:00']];
  // The export reads canonical series directly for each period. Repainting the
  // interactive graph first competes for the same analysis worker and can
  // restart a pending comparison without changing the exported data.
  if(!$('timeChart')?.data?.length)await drawTimeChart();
  const signature=analysisSignature();
  let body='';
  for(let i=0;i<periods.length;i++){
    $('workspaceStatus').textContent='Preparing '+periods[i][0]+' ('+(i+1)+'/4)…';
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    const [title,a,b]=periods[i],result=await reportTraces([a,b],{endExclusive:true});
    const {shapes,legends}=window.ICMGraph.reportOverlays(result.axes);
    result.traces.push(...legends);
    const layout=hydraulicGraphLayout({...result,range:[a,b],title:year+' — '+title,shapes});
    body+='<section class="report-page"><h2>'+esc(title)+'</h2>'+reportPlotFigure('period-graph-'+i,result.traces,layout,result.statistics,'Model-clock period: '+a+' (start inclusive) to '+b+' (end exclusive). Samples = finite recorded values; support = valid intervals clipped to these bounds. Sample avg. = arithmetic sample mean, not time-weighted. Partial = incomplete interval support; N/A = quantity total not applicable; Unavailable = total not computed.',{period:true})+'</section>';
  }
  await window.HydraDesign.prepareReportFont();
  const html=await interactiveReportHtml(reportShell('Hydra Bench — '+year+' Four-Period Report','Annual hydraulic time-series review',body,true));
  await window.HBWorkspaceSession.publish(workspaceGeneration,()=>{
    if(signature!==analysisSignature())throw new Error('Inputs changed during report generation. Retry export.');
    issueLocalDownload('icm-'+year+'-four-period-report.html',html,'text/html');
  });
  $('workspaceStatus').textContent='Interactive four-period HTML report downloaded.';
}
function downloadManifest(){const w=workspaceObject(),rows=['workflow_role,asset_id,domain_role,file,column,quantity,unit,sha256,size,format,distinct_source_declaration'],roles=[];if(w.mapping.observed)roles.push(['Observed',w.mapping.observed]);for(const x of w.mapping.models||[])roles.push(['Modelled/comparison',x]);if(w.mapping.rain)roles.push(['Rainfall',w.mapping.rain]);if(w.analysis.storage_level)roles.push(['Storage level',w.analysis.storage_level]);if(w.analysis.storage_flow)roles.push(['Overflow flow',w.analysis.storage_flow]);for(const[role,ref]of roles){const src=w.source_references.find(x=>x.sha256===ref.sha256)||{};rows.push([role,ref.asset_id||'',ref.role||'',ref.display_name,ref.column,ref.quantity||'',ref.unit||'',ref.sha256,src.size||'',src.format||'',JSON.stringify(ref.duplicate_review||null)].map(ICMSafeCSV.cell).join(','));}downloadBlob('icm-workbench-provenance.csv',rows.join('\n'),'text/csv');}

async function fileFromEntry(entry,path=''){if(entry.isFile)return new Promise((resolve,reject)=>entry.file(f=>{f._relativePath=path+f.name;resolve([f]);},reject));if(entry.isDirectory){const reader=entry.createReader(),all=[];while(true){const batch=await new Promise((resolve,reject)=>reader.readEntries(resolve,reject));if(!batch.length)break;for(const child of batch)all.push(...await fileFromEntry(child,`${path}${entry.name}/`));}return all;}return[];}
function snapshotDrop(dataTransfer){
  const files=Array.from(dataTransfer?.files||[]);
  const items=Array.from(dataTransfer?.items||[]).map(item=>({
    entry:typeof item.webkitGetAsEntry==='function'?item.webkitGetAsEntry():null,
    file:typeof item.getAsFile==='function'?item.getAsFile():null,
  }));
  return {files,items};
}
async function droppedFiles(snapshot){
  const files=[...(snapshot?.files||[])];
  for(const item of snapshot?.items||[]){
    if(item.entry){
      try{files.push(...await fileFromEntry(item.entry));}
      catch(err){console.warn('Could not traverse dropped entry',err);}
    }else if(item.file)files.push(item.file);
  }
  return [...new Map(files.filter(Boolean).map(f=>[`${f.webkitRelativePath||f._relativePath||f.name}|${f.size}|${f.lastModified}`,f])).values()];
}
async function chooseFolder(){if('showDirectoryPicker'in window){try{const handle=await window.showDirectoryPicker({mode:'read'}),files=[];async function walk(dir,prefix=''){for await(const[name,h]of dir.entries()){if(name.startsWith('.'))continue;if(h.kind==='file'){const f=await h.getFile();f._relativePath=prefix+name;files.push(f);}else await walk(h,`${prefix}${name}/`);}}await walk(handle);await ingestFiles(files);return;}catch(err){if(err.name==='AbortError')return;throw err;}}$('folderInput').click();}
function switchTab(btn){document.querySelectorAll('.tab').forEach(x=>x.classList.toggle('active',x===btn));document.querySelectorAll('.tab-panel').forEach(x=>x.classList.remove('active'));$(`tab-${btn.dataset.tab}`).classList.add('active');setTimeout(()=>window.dispatchEvent(new Event('resize')),0);}
function eventGuard(buttonId,target,fn){$(buttonId).addEventListener('click',()=>guarded(target,fn));}
function wireEvents(){
  window.addEventListener('icm:comparison-readiness-changed',refreshPhysicalComparisonNotice);
  $('chooseFolderBtn').addEventListener('click',()=>void importGuard(chooseFolder));$('addFilesBtn').addEventListener('click',()=>$('fileInput').click());$('fileInput').addEventListener('change',e=>void importGuard(()=>ingestFiles(e.target.files)));$('folderInput').addEventListener('change',e=>void importGuard(()=>ingestFiles(e.target.files)));eventGuard('clearPoolBtn','poolSummary',async()=>{const hadSources=state.files.size>0;invalidatePendingSourceImports();state.files.clear();window.ICMProjectRegistry?.clearSources();state.mapping={observed:'',models:[],rain:''};state.comparisons=[];state.spills={};state.spillSnapshot=null;state.comparisonSnapshot=null;state.rainEvents=[];state.rainEventResult=null;state.rainEventSignature=null;++state.rainEventGeneration;state.dwfResult=null;state.dwfSignature=null;++state.dwfGeneration;state.healthResult=null;state.healthSignature=null;++state.healthGeneration;state.storage=null;state.storageSignature=null;state.rating=null;advancedSelectionTouched.clear();state.exclusions=[];state.exclusionHistory=[];state.modelColours={};state.seriesQuantityOverrides.clear();state.seriesUnitOverrides.clear();state.seriesSemanticsModelOrder=[];for(const id of ['obsThreshold','modelThreshold','graphObsThreshold','graphModelThreshold'])if($(id))$(id).value='';diagnostic.fastpathActiveSourceId=null;window.ICMFastPath?.clear?.();await engine.clear();renderPool();renderSeriesOptions();renderExclusions();for(const id of ['timeChart','scatterChart','residualChart','cumulativeChart','exceedanceChart','ratingChart'])globalThis.Plotly?.purge(id);$('mappingStatus').textContent='Source pool cleared. Mappings, exclusions and derived analytical state were invalidated.';if(hadSources)notifySourcePoolChanged('clear');});
  const dz=$('dropzone');for(const ev of ['dragenter','dragover'])dz.addEventListener(ev,e=>{e.preventDefault();dz.classList.add('drag');});for(const ev of ['dragleave','drop'])dz.addEventListener(ev,e=>{e.preventDefault();dz.classList.remove('drag');});dz.addEventListener('drop',e=>{const snapshot=snapshotDrop(e.dataTransfer);void importGuard(async()=>{const files=await droppedFiles(snapshot);$('poolSummary').textContent=files.length+' dropped file'+(files.length===1?'':'s')+' detected · preparing import…';await ingestFiles(files);});});
  eventGuard('applyMappingBtn','mappingStatus',applyMapping);$('applyMappingBtn').addEventListener('click',()=>{state.rating=null;});$('observedSelect').addEventListener('change',()=>{renderSeriesSemanticsOverrides();autoSuggestAdvanced(allSeries());});$('modelSelect').addEventListener('change',()=>{orderedSelectedModelKeys();renderModelColourControls();renderSeriesSemanticsOverrides();autoSuggestAdvanced(allSeries());});$('rainSelect').addEventListener('change',renderSeriesSemanticsOverrides);eventGuard('refreshGraphBtn','mappingStatus',drawTimeChart);for(const id of ['obsColor','rainColor','rainFactor','rainAxisMax','threshold1Label','threshold1Color','threshold2Label','threshold2Color','showEventOverlay','rainEventColor'])$(id).addEventListener('change',()=>guarded('mappingStatus',drawTimeChart));
  eventGuard('runCompareBtn','metricGrid',runCompare);$('scatterScale').addEventListener('change',()=>{if(state.comparisons.length)void guarded('metricGrid',renderComparisons);});$('useZoomPeriodBtn').addEventListener('click',useGraphZoom);$('clearPeriodBtn').addEventListener('click',()=>{$('analysisStart').value='';$('analysisEnd').value='';$('analysisStart').dispatchEvent(new Event('change',{bubbles:true}));$('analysisEnd').dispatchEvent(new Event('change',{bubbles:true}));});eventGuard('runRatingBtn','ratingSummary',runRating);for(const id of ['ratingObsDepth','ratingObsDepthUnit','ratingObsFlow','ratingObsFlowUnit','ratingModelDepth','ratingModelDepthUnit','ratingModelFlow','ratingModelFlowUnit'])$(id)?.addEventListener('change',()=>{if(id==='ratingObsFlow'||id==='ratingModelFlow')advancedSelectionTouched.add(id);state.rating=null;});eventGuard('runDwfBtn','dwfSummary',runDwf);
  $('rainCriteriaMode').addEventListener('change',criteriaModeChanged);eventGuard('runRainEventsBtn','rainEventSummary',runRainEvents);eventGuard('runHealthBtn','healthBody',runHealth);
  document.addEventListener('change',event=>{
    const id=event.target?.id||'';
    if(['rainCriteriaMode','rainMinIntensity','rainIntensityDuration','rainEventDuration','rainTotalDepth','rainDryGap','rainFactor','rainSelect','analysisStart','analysisEnd'].includes(id)||event.target?.closest?.('#exclusionRows'))invalidateRainEvents('Rainfall source, conversion, criteria, analysis period or exclusion context changed.');
    if(['dwfFlowSelect','dwfFlowUnit','rainSelect','rainFactor','dwfDryDay','dwfBaselineDays','dwfAdpHours','analysisStart','analysisEnd'].includes(id)||event.target?.closest?.('#exclusionRows'))invalidateDwf('DWF source, unit, analysis period, exclusion or qualification criteria changed.');
    if(id==='gapInput')invalidateHealth('Maximum gap criterion changed.');
  },true);
  window.addEventListener('icm:source-pool-changed',()=>{invalidateRainEvents('Source pool changed.');invalidateDwf('Source pool changed.');invalidateHealth('Source pool changed.');});
  $('addExclusionBtn').addEventListener('click',()=>addExclusionRow());eventGuard('runSpillsBtn','obsSpillSummary',runSpills);eventGuard('runStorageBtn','storageSummary',runStorage);
  const storageFieldIds=new Set(['storageLevelSelect','storageFlowSelect','storageLevelUnit','storageFlowUnit','storageThreshold','storageThresholdUnit','targetCount','analysisStart','analysisEnd','gapInput','offsetInput']);
  const storageInputEdited=event=>{
    if(!storageFieldIds.has(event.target?.id)&&!event.target?.closest?.('#exclusionRows'))return;
    storageRun++;
    if(state.storage&&state.storageSignature!==storageInputSignature()){
      $('storageSummary').innerHTML='<div class="pool-summary">Storage inputs changed. Recalculate to refresh the assessment.</div>';
      $('storageBody').innerHTML='';$('monthlyVolume').innerHTML='';
      if($('storageCalendarVolume'))$('storageCalendarVolume').innerHTML='';
    }
  };
  document.addEventListener('input',storageInputEdited);
  document.addEventListener('change',storageInputEdited);
  window.addEventListener('icm:source-pool-changed',()=>{storageRun++;});
  $('downloadWorkspaceBtn').addEventListener('click',()=>guarded('workspaceStatus',downloadWorkspace));
  $('loadWorkspaceBtn').addEventListener('click',()=>$('workspaceInput').click());
  $('workspaceInput').addEventListener('change',event=>{
    const file=event.target.files[0];event.target.value='';
    if(file)void loadWorkspaceSession().then(session=>session.loadFile(file)).catch(error=>showError('workspaceStatus',error.message));
  });
  eventGuard('saveNamedWorkspaceBtn','workspaceStatus',async()=>{
    const session=await loadWorkspaceSession();
    await session.saveNamed($('workspaceName').value.trim());
  });
  $('loadNamedWorkspaceBtn').addEventListener('click',()=>void loadWorkspaceSession()
    .then(session=>session.loadNamed($('namedWorkspaceSelect').value)).catch(error=>showError('workspaceStatus',error.message)));
  eventGuard('downloadReportBtn','workspaceStatus',downloadReport);eventGuard('downloadFourPeriodBtn','workspaceStatus',downloadFourPeriod);$('downloadManifestBtn')?.addEventListener('click',()=>guarded('workspaceStatus',downloadManifest));document.querySelectorAll('.tab').forEach(btn=>btn.addEventListener('click',()=>switchTab(btn)));
}
function isIOSWebKitRuntime(){
  const ua=String(navigator.userAgent||'');
  return /iPad|iPhone|iPod/.test(ua)||(navigator.platform==='MacIntel'&&Number(navigator.maxTouchPoints||0)>1);
}
let workspaceSessionReady;
function loadWorkspaceSession(){
  if(!workspaceSessionReady){
    workspaceSessionReady=(async()=>{
      const load=source=>new Promise((resolve,reject)=>{
        const script=document.createElement('script');
        script.src=source+'?v='+encodeURIComponent(buildToken);
        script.onload=resolve;
        script.onerror=()=>{script.remove();reject(Error('Could not open browser workspace storage. Reload to retry.'));};
        document.head.append(script);
      });
      if(!window.ICMNetworkCore)await load('assets/network-schematic-core.js');
      await load('assets/workspace-restore-core.js');
      await load('assets/workspace-restore.js');
      return window.HBWorkspaceSession;
    })().catch(error=>{workspaceSessionReady=null;throw error;});
  }
  return workspaceSessionReady;
}
async function start(){
  wireOperationPresentation();
  window.ICMProjectRegistry?.mount();
  wireEvents();
  renderPool();
  renderSeriesOptions();
  renderExclusions();
  renderNamedWorkspaces();
  void loadWorkspaceSession().catch(error=>showError('workspaceStatus',error.message));
  criteriaModeChanged();
  // Cold start must stay lightweight on every browser. FastPath can render
  // useful previews immediately after source selection while the authoritative
  // Python worker starts on demand through ensureEngineBoot().
  diagnostic.status='idle';
  diagnostic.deferredEngine=true;
  diagnostic.mobileDeferredEngine=isIOSWebKitRuntime();
  diagnostic.engineDeferredAt=performance.now();
  setEngineStatus('Hydra Bench ready · advanced analysis starts when data is loaded','ready');
}
start();
