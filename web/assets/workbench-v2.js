(() => {
  'use strict';

  const FULL_DISPLAY_POINTS = 15000;
  const ZOOM_DISPLAY_POINTS = 120000;
  let webGLAvailable;
  function timeGraphTraceType(data){
    if(Number(data?.display_count||0)<=8000)return 'scatter';
    if(webGLAvailable===undefined){
      try{
        const canvas=document.createElement('canvas');
        const context=canvas.getContext('webgl2')||canvas.getContext('webgl');
        webGLAvailable=Boolean(context);
        context?.getExtension('WEBGL_lose_context')?.loseContext();
      }catch{webGLAvailable=false;}
    }
    return webGLAvailable?'scattergl':'scatter';
  }
  function displayPointBudget(range){
    if(!range||range.length!==2)return FULL_DISPLAY_POINTS;
    const start=new Date(range[0]).getTime(),end=new Date(range[1]).getTime();
    if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start)return 60000;
    const days=(end-start)/86400000;
    if(days<=14)return ZOOM_DISPLAY_POINTS;
    if(days<=45)return 100000;
    if(days<=120)return 80000;
    return 60000;
  }
  const ui = {
    poolExpanded: false,
    graphRange: null,
    graphRefreshing: false,
    graphActionBusy: 0,
    graphTimer: null,
    graphGeneration: 0,
    suppressRelayout: false,
    channelMode: 'combined',
    thresholdContexts: {observed:null, model:null},
    exclusionCapture: false,
    lastInspectedPoint: null,
    timeSeriesComparisonSignature: null,
    timeSeriesComparisonPending: null,
    timeSeriesComparisonTimer: null,
    timeSeriesComparisonGeneration: 0,
  };
  window.__ICM_WORKBENCH__.uiV2 = ui;

  const nextPaint = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const traceUid=(...parts)=>parts.map(part=>String(part??'').replace(/[^a-zA-Z0-9_-]+/g,'_')).join('__');

  const modebarIcons={
    period:{width:512,height:512,path:'M64 96h384v320H64zM128 64v96M384 64v96M128 256h256'},
    fitY:{width:512,height:512,path:'M256 48l-72 72h48v272h-48l72 72 72-72h-48V120h48z'},
    exclusion:{width:512,height:512,path:'M72 96h368v320H72zM112 136l288 240M400 136L112 376'},
  };
  function setGraphInteractionStatus(text,kind=''){
    const el=$('v2GraphInteractionStatus');
    if(!el)return;
    el.className=('v2-graph-interaction-status '+kind).trim();
    el.textContent=text;
  }
  function visibleGraphRange(){
    const range=$('timeChart')?.layout?.xaxis?.range;
    return Array.isArray(range)&&range.length===2?range:null;
  }
  function useVisiblePeriodFromGraph(){
    const range=visibleGraphRange();
    if(!range){setGraphInteractionStatus('No bounded visible period is available yet.','warn');return false;}
    useGraphZoom();
    setGraphInteractionStatus('Visible graph period copied to the analysis start/end controls.','done');
    return true;
  }
  function fitVisibleY(){
    const chart=$('timeChart'),range=visibleGraphRange();
    if(!chart?.data?.length){setGraphInteractionStatus('Load a graph before fitting the Y axes.','warn');return false;}
    const start=range?new Date(range[0]).getTime():-Infinity,end=range?new Date(range[1]).getTime():Infinity;
    const bounds=new Map();
    for(const trace of chart.data){
      if(!trace||trace.type==='table'||trace.visible==='legendonly'||!Array.isArray(trace.x)||!Array.isArray(trace.y))continue;
      const axisRef=trace.yaxis||'y',axisKey=axisRef==='y'?'yaxis':'yaxis'+axisRef.slice(1);
      const axisTitle=String(chart.layout?.[axisKey]?.title?.text||'');
      if(/rainfall/i.test(axisTitle))continue;
      for(let i=0;i<trace.x.length;i+=1){
        const time=new Date(trace.x[i]).getTime(),value=Number(trace.y[i]);
        if(!Number.isFinite(time)||!Number.isFinite(value)||time<start||time>end)continue;
        const current=bounds.get(axisKey)||{min:Infinity,max:-Infinity};
        current.min=Math.min(current.min,value);current.max=Math.max(current.max,value);bounds.set(axisKey,current);
      }
    }
    const update={};
    for(const [axisKey,b] of bounds.entries()){
      if(!Number.isFinite(b.min)||!Number.isFinite(b.max))continue;
      const span=Math.max(Math.abs(b.max-b.min),Math.abs(b.max||b.min||1)*0.02,1e-9),pad=span*0.06;
      update[axisKey+'.range']=[b.min-pad,b.max+pad];
      update[axisKey+'.autorange']=false;
    }
    if(!Object.keys(update).length){setGraphInteractionStatus('No visible hydraulic values were available to fit.','warn');return false;}
    void Plotly.relayout(chart,update);
    setGraphInteractionStatus('Hydraulic Y axes fitted to the currently visible time window.','done');
    return true;
  }
  function setExclusionCapture(enabled){
    ui.exclusionCapture=Boolean(enabled);
    const chart=$('timeChart');
    if(chart?.data?.length)void Plotly.relayout(chart,{dragmode:ui.exclusionCapture?'select':'zoom'});
    setGraphInteractionStatus(
      ui.exclusionCapture
        ?'Exclusion capture active — drag horizontally across the graph. Each selection adds a separate exclusion; repeat as needed, then edit reason/scope under Spills.'
        :'Exclusion capture off — standard zoom/pan behaviour restored.',
      ui.exclusionCapture?'active':''
    );
    return ui.exclusionCapture;
  }
  function captureGraphExclusion(event){
    if(!ui.exclusionCapture)return false;
    const range=event?.range?.x;
    if(!Array.isArray(range)||range.length!==2)return false;
    const a=modelClock(range[0]),b=modelClock(range[1]),start=a<=b?a:b,end=a<=b?b:a;
    if(!start||!end||end<=start)return false;
    addExclusionRow({start,end,reason:'Graph-selected exclusion',scope:'both',enabled:true});
    diagnostic.lastGraphExclusion={start,end,count:state.exclusions.length};
    setGraphInteractionStatus('Added exclusion '+start+' → '+end+'. Capture remains active for additional periods.','done');
    scheduleGraphRedraw(40);
    return true;
  }
  // Preserve fractional source timestamps on the naive model clock.
  function sampleClock(value){
    const text=String(value??'').trim().replace(' ','T');
    return /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?$/.test(text)?text:modelClock(value);
  }
  function inspectGraphPoint(event){
    const point=(event?.points||[]).find(p=>p&&p.x!==undefined&&p.x!==null&&p.y!==undefined&&(p.y===null||Number.isFinite(Number(p.y))));
    if(!point)return false;
    const trace=point.fullData||point.data||{},entry=(ui.pointSources||[]).find(source=>source.uid===trace.uid);
    const series=entry?.label||String(trace.name||'Series'),timestamp=sampleClock(point.x)||String(point.x);
    const value=point.y===null?'Missing':String(point.y),unit=point.unit??entry?.unit??'';
    const text=timestamp+' (project clock) | '+series+' | '+value+(unit?' '+unit:'');
    ui.lastInspectedPoint={timestamp,series,value,unit,text};
    const target=$('v2PointInspectorValue'),copy=$('v2PointInspectorCopy');
    if(target)target.textContent=text;
    if(copy)copy.disabled=false;
    if(entry&&!point.nativeSample)void loadPointSample({uid:entry.uid,timestamp});
    return true;
  }
  async function loadPointSample({uid,index,timestamp}={}){
    const select=$('v2PointTrace'),position=$('v2PointPosition'),note=$('v2PointCohort');
    if(!select||!position||!note)return;
    if(uid)select.value=uid;
    const entry=(ui.pointSources||[]).find(source=>source.uid===select.value);
    const generation=ui.pointGeneration=(ui.pointGeneration||0)+1;
    ui.lastInspectedPoint=null;diagnostic.lastExactPoint=null;
    for(const id of ['v2PointPosition','v2PointInspectorCopy'])$(id).disabled=true;
    const mapped=entry?mappingObject(entry.key):null,readout=$('v2PointInspectorValue');
    if(!mapped){
      for(const id of ['v2PointPrevious','v2PointNext','v2PointClock'])$(id).disabled=true;
      note.textContent='Map a source trace to inspect recorded samples.';
      readout.textContent='No recorded sample selected.';
      return;
    }
    const range=visibleGraphRange();
    readout.textContent='Loading exact recorded sample…';note.textContent='Waiting for the selected source sample.';
    try{
      const point=await engine.call('series_point',{path:mapped.item.virtualPath,column:mapped.col,start:range?.[0]?sampleClock(range[0]):null,end:range?.[1]?sampleClock(range[1]):null,index:index??Math.max(0,Number(position.value||1)-1),timestamp:timestamp||null,max_gap_seconds:Number($('gapInput').value||900),exclusions_json:JSON.stringify(exclusionPayload(true,entry.role,entry.key))});
      if(generation!==ui.pointGeneration)return;
      position.max=String(Math.max(1,point.count));position.value=String((point.index??0)+1);position.disabled=!point.count;
      $('v2PointPrevious').disabled=!point.count||point.index===0;$('v2PointNext').disabled=!point.count||point.index>=point.count-1;
      $('v2PointClock').disabled=!point.count;
      if(!point.count){readout.textContent='No recorded sample selected.';note.textContent='No recorded samples lie within the visible graph window.';return;}
      if(point.index===null){
        position.value='';
        $('v2PointNext').disabled=true;
        $('v2PointPrevious').disabled=false;
        readout.textContent='No recorded sample at or after this time in the visible window.';
        note.textContent='Choose Previous point to inspect the last recorded sample, or enter an earlier time.';
        return;
      }
      const trace=($('timeChart')?.data||[]).find(trace=>trace.uid===entry.uid);
      const shown=(trace?.x||[]).some(clock=>clock&&sampleClock(clock)===point.timestamp);
      const y=point.value===null?null:Number(point.value)*entry.factor;
      inspectGraphPoint({points:[{x:point.timestamp,y,unit:entry.unit,fullData:trace||{name:entry.label,uid:entry.uid},nativeSample:true}]});
      $('v2PointClock').value=point.timestamp;
      note.textContent='Recorded sample '+(point.index+1)+' of '+point.count+' in the visible window. '+(shown?'Timestamp is included in the plotted resolution. ':'Native sample omitted by plotted resolution. ')+(point.excluded?'Excluded from assessment; raw recorded value retained. ':'')+(entry.factor!==1?'Display conversion/scaling ×'+entry.factor+'. ':'')+(point.next_sample_seconds===null?'Last recorded sample; no following interval support. ':'Next recorded sample in '+point.next_sample_seconds+' s; '+(point.interval_supported?'valid source interval before exclusions.':'gap or Missing breaks interval support.'));
      diagnostic.lastExactPoint={...point,key:entry.key,display_value:y,display_unit:entry.unit,plotted:shown};
    }catch(error){if(generation===ui.pointGeneration){readout.textContent='No recorded sample selected.';note.textContent='Exact sample unavailable: '+String(error?.message||error);}}
  }
  function updatePointNavigator(traces,sources){
    const select=$('v2PointTrace');if(!select)return;
    const previous=select.value;
    ui.pointCatalog=sources;
    ui.pointSources=sources.filter(source=>traces.some(trace=>trace.uid===source.uid&&trace.visible!=='legendonly'&&trace.visible!==false)).map(source=>({...source,label:(traces.find(trace=>trace.uid===source.uid)?.name||'Series')+' · '+mappingObject(source.key)?.item.displayName}));
    select.replaceChildren(...ui.pointSources.map(source=>new Option(source.label,source.uid)));
    if(ui.pointSources.some(source=>source.uid===previous))select.value=previous;
    select.disabled=!ui.pointSources.length;
    void loadPointSample();
  }
  const chartExportHeaders=['source_sha256','local_source','role','channel','quantity','canonical_unit','source_unit','value_basis',
    'canonical_or_source_value','display_unit','display_factor','display_value','model_clock_timestamp','source_index','missing',
    'excluded','sample_valid','exclusion_reasons','sample_validity_basis','scope','requested_start','requested_end','bounds','scope_sha256',
    'vertical_reference','distinct_source_declaration','method','build','build_basis','candidate_preview_sha256','qualification',
    'cohort_basis','parsed_source_rows','retained_source_timestamps','duplicate_timestamps_reported','source_index_basis'];
  const chartExportState={generation:0,busy:false,plan:null,cancelled:false,retry:null,diagnostics:null};
  function chartDraftMatches(){
    const selected=[...($('modelSelect')?.selectedOptions||[])].map(x=>x.value).filter(Boolean).sort();
    return $('observedSelect')?.value===state.mapping.observed&&$('rainSelect')?.value===state.mapping.rain&&
      JSON.stringify(selected)===JSON.stringify([...(state.mapping.models||[])].sort());
  }
  function chartExportBasis(){
    return JSON.stringify({mapping:state.mapping,channel:ui.channelMode,generation:ui.graphGeneration,range:visibleGraphRange(),
      applied:analysisBounds(),gap:$('gapInput')?.value,rainFactor:$('rainFactor')?.value,
      sources:(ui.pointCatalog||[]).map(s=>{const m=mappingObject(s.key);return {key:s.key,role:s.role,factor:s.factor,unit:s.unit,
        status:m?.item?.status,sha256:m?.item?.hash,label:m?.item?.displayName,column:m?.col,quantity:m?seriesQuantity(m.item,m.col):null,
        canonical:m?seriesUnit(m.item,m.col):null,datum:m?seriesReference(m.item,m.col):null,review:m?.item?.duplicateReview||null,
        exclusions:exclusionPayload(true,s.role,s.key)};})});
  }
  function chartExportReason(){
    if(document.body.classList.contains('operation-restoring')||!engine.ready)return 'Wait for the authoritative source worker to finish restoring.';
    if(!chartDraftMatches())return 'Apply the changed source assignments before exporting.';
    if(ui.graphActionBusy||ui.graphRefreshing||ui.graphTimer||ui.graphExportGeneration!==ui.graphGeneration)return 'Wait for the current mapped graph to finish refreshing before exporting.';
    if(ui.graphExportAppliedBounds!==JSON.stringify(analysisBounds()))return 'Refresh the graph after changing the applied period before exporting.';
    if(!ui.pointCatalog?.length||ui.pointCatalog.some(s=>{const m=mappingObject(s.key);return !m||m.item.status!=='ready'||!m.item.hash;}))return 'Map ready source series before exporting.';
    return '';
  }
  function syncChartExport(){
    const button=$('v2ExportNativeData'),reason=$('v2ExportNativeReason');if(!button||!reason)return;
    const blocked=chartExportReason();button.disabled=Boolean(blocked);reason.textContent=blocked;
  }
  const exportRow=cells=>cells.map(v=>ICMSafeCSV.cell(v??'')).join(',')+'\r\n';
  function chartExportRow(row,part,scope,hash){
    const p=part.profile,m=part.mapped;
    const display=row.value==null?null:Number(row.value)*part.source.factor;
    return [m.item.hash,m.item.displayName,part.source.role,m.col,p.quantity,p.canonical_unit,p.original_unit,p.value_basis,
      row.value,part.source.unit,part.source.factor,display,row.timestamp,row.source_index,row.missing,row.excluded,row.sample_valid,
      JSON.stringify(row.exclusion_reasons),p.sample_validity_basis,scope,p.requested_start,p.requested_end,'inclusive recorded bounds',hash,
      seriesReference(m.item,m.col),JSON.stringify(m.item.duplicateReview||null),p.method,buildToken,part.buildBasis,part.previewHash,
      'Native retained recorded evidence; not an engineering approval',p.cohort,p.parsed_source_rows,p.retained_source_timestamps,p.duplicate_timestamps_reported,p.source_index_basis];
  }
  class NativeExportReceiptError extends Error{
    constructor(kind,detail,receipt=null){
      super(detail);
      this.kind=kind;
      this.scopeReceipt=receipt;
    }
  }
  function receiptClock(value){
    if(value==null||value==='')return null;
    let text=String(value).trim().replace(' ','T');
    if(/^\d{4}-\d\d-\d\d$/.test(text))text+='T00:00:00';
    else if(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(text))text+=':00';
    const match=text.match(/^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d{1,9}))?$/);
    const second=match?.[1];
    const date=second?new Date(second+'Z'):null;
    if(typeof value!=='string'||!date||!Number.isFinite(date.getTime())||date.toISOString().slice(0,19)!==second)
      throw new NativeExportReceiptError('invalid-clock','Invalid native model-clock timestamp in export receipt.');
    return match[1]+'.'+(match[2]||'').padEnd(9,'0');
  }
  function receiptCount(count){
    return Number.isSafeInteger(count)&&count>=0?String(count):'Unavailable';
  }
  function receiptBound(value){
    try{return receiptClock(value)?String(value).trim():'Unavailable';}
    catch(error){if(error instanceof NativeExportReceiptError)return 'Unavailable';throw error;}
  }
  function chartScopeMismatch(plan,part,detail,packet=null,kind='scope-mismatch'){
    const p=part.profile,rows=Array.isArray(packet?.rows)?packet.rows:[];
    const initial=kind==='invalid-profile';
    return new NativeExportReceiptError(kind,detail,{
      scope:plan.scope,hash:plan.hash.slice(0,12),fullHash:plan.hash,signature:plan.signature,role:part.source.role,
      source:part.mapped.item.displayName,sourceFingerprint:part.mapped.item.hash.slice(0,12),
      promised:initial?['Unavailable',receiptBound(plan.start),receiptBound(plan.end)]:
        [receiptCount(p.count),receiptBound(p.recorded_start),receiptBound(p.recorded_end)],
      generated:[receiptCount(packet?.count),receiptBound(rows[0]?.timestamp),receiptBound(rows.at(-1)?.timestamp)],
      generatedBasis:packet?'Reported cohort count and returned page endpoints. The complete export was not confirmed.':
        'No returned cohort was confirmed.'
    });
  }
  function generatedClock(value,plan,part,packet,kind){
    try{return receiptClock(value);}
    catch(error){
      if(!(error instanceof NativeExportReceiptError))throw error;
      const detail=kind==='invalid-row-time'?'A generated record has an invalid timestamp.':'Generated page metadata has an invalid timestamp.';
      throw chartScopeMismatch(plan,part,detail,packet,kind);
    }
  }
  function clearChartMismatch(){
    const region=$('v2NativeMismatch');region.hidden=true;region.replaceChildren();chartExportState.diagnostics=null;$('v2NativeExportDialog').classList.remove('has-mismatch-receipt');
    $('v2NativeCopyReceipt').hidden=true;$('v2NativeExportStatus').hidden=false;$('v2NativeExportSources').hidden=false;$('v2NativeExportStatus').setAttribute('role','status');
  }
  function renderChartMismatch(error){
    const region=$('v2NativeMismatch'),status=$('v2NativeExportStatus'),r=error.scopeReceipt,initial=error.kind==='invalid-profile';
    region.replaceChildren();status.removeAttribute('role');status.textContent=(initial?'Count or basis unavailable: ':'Export scope mismatch: ')+error.message+' No file created.';status.hidden=true;$('v2NativeExportSources').hidden=true;
    const el=(tag,text,parent)=>{const node=document.createElement(tag);node.textContent=text;parent.append(node);return node;};
    const title=el('h3',(initial?'Export unavailable — count or basis unconfirmed':'Export withheld — scope mismatch'),region);title.id='v2NativeMismatchTitle';title.tabIndex=-1;
    el('p','No partial file was created. Recount the current scope before downloading again.',region);
    if(r){
      el('p',r.role+' · '+r.source+' · Source fingerprint '+r.sourceFingerprint+' · Scope SHA-256 '+r.hash,region);
      const table=document.createElement('table');table.className='native-mismatch-receipt';
      const thead=document.createElement('thead'),head=document.createElement('tr');thead.append(head);table.append(thead);
      ['Scope receipt',initial?'Requested':'Promised','Generated'].forEach(t=>{const h=el('th',t,head);h.scope='col';});
      const body=document.createElement('tbody');table.append(body);
      ['Records',initial?'Start bound':'First recorded timestamp',initial?'End bound':'Last recorded timestamp'].forEach((label,i)=>{const row=document.createElement('tr');body.append(row);el('th',label,row).scope='row';el('td',r.promised[i],row);const generated=el('td',r.generated[i],row);if(r.promised[i]!==r.generated[i]){generated.classList.add('scope-receipt-difference');generated.setAttribute('aria-label',r.generated[i]+' differs from '+(initial?'requested ':'promised ')+r.promised[i]);}});
      region.append(table);el('p',r.generatedBasis,region);el('p',error.message,region);
      // Explicit local clipboard only. No filenames, raw values, paths or
      // full hashes. Timestamps/fingerprints remain protected local metadata.
      chartExportState.diagnostics=JSON.stringify({fault:error.kind,scope:r.scope,scopeFingerprint:r.hash,sourceRole:r.role,sourceFingerprint:r.sourceFingerprint,promised:{records:r.promised[0],first:r.promised[1],last:r.promised[2]},generated:{reportedRecords:r.generated[0],firstReturned:r.generated[1],lastReturned:r.generated[2]},generatedBasis:r.generatedBasis,status:'withheld; no file created'},null,2);
      $('v2NativeCopyReceipt').hidden=false;
    }
    region.hidden=false;$('v2NativeExportDialog').classList.add('has-mismatch-receipt');title.focus();
  }
  function chartValidateProfile(profile,requestedStart,requestedEnd){
    const first=receiptClock(profile.recorded_start),last=receiptClock(profile.recorded_end);
    const lower=receiptClock(requestedStart),upper=receiptClock(requestedEnd);
    if(!Number.isSafeInteger(profile.count)||profile.count<0||
       receiptClock(profile.requested_start)!==lower||receiptClock(profile.requested_end)!==upper||
       (profile.count>0&&(!first||!last||first>last||(lower&&first<lower)||(upper&&last>upper)))||
       (profile.count===0&&(first||last)))throw new NativeExportReceiptError('invalid-profile','The initial count or model-clock bounds could not be confirmed.');
  }
  async function prepareNativeExport(dialog,retry=null){
    const generation=++chartExportState.generation;chartExportState.plan=null;chartExportState.retry=null;clearChartMismatch();
    const startButton=$('v2NativeDownload'),status=$('v2NativeExportStatus');startButton.disabled=true;startButton.textContent='Download CSV';$('v2NativeExportSources').textContent='';
    status.textContent='Counting native records in the selected scope…';
    try{
      const blocked=chartExportReason();if(blocked)throw Error(blocked);
      const scope=$('v2NativeExportScope').value;
      const range=scope==='visible'?visibleGraphRange():null;
      if(scope==='visible'&&!range)throw Error('Zoom or refresh the graph to establish a visible period.');
      const applied=analysisBounds(),start=range?sampleClock(range[0]):applied.start,end=range?sampleClock(range[1]):applied.end;
      const signature=chartExportBasis();
      if(retry&&(scope!==retry.scope||signature!==retry.signature))throw Error('Source, mapping or chart scope changed. Close and reopen to choose a new scope. No file created.');
      const semantic=JSON.stringify({scope,start,end,channel:ui.channelMode,gap:$('gapInput')?.value,
        sources:ui.pointCatalog.map(source=>{const m=mappingObject(source.key);return {sha256:m.item.hash,role:source.role,column:m.col,
          quantity:seriesQuantity(m.item,m.col),unit:seriesUnit(m.item,m.col),datum:seriesReference(m.item,m.col),display_unit:source.unit,
          factor:source.factor,distinct_context:m.item.duplicateReview||null,exclusions:exclusionPayload(true,source.role,source.key)};})});
      // Volatile graph generation is a stale guard, never the canonical
      // exported scope fingerprint (which survives a harmless redraw).
      const hash=await sha256Bytes(new TextEncoder().encode(semantic));
      if(retry&&hash!==retry.hash)throw Error('Scope fingerprint changed. Close and reopen to choose a new scope. No file created.');
      const development=document.querySelector('meta[name=hb-development-preview]')?.content||null;
      const buildBasis=development?'Pinned baseline, local candidate development preview (not release-approved)':'Application build revision';
      const previewHash=development?await sha256Bytes(new TextEncoder().encode(development)):null;
      const parts=[];let rows=0,estimated=exportRow(chartExportHeaders).length;
      for(const source of ui.pointCatalog){
        const mapped=mappingObject(source.key);
        const args={path:mapped.item.virtualPath,column:mapped.col,start,end,exclusions_json:JSON.stringify(exclusionPayload(true,source.role,source.key))};
        const profile=await engine.call('series_export_page',{...args,limit:16});
        if(generation!==chartExportState.generation||!dialog.open)return;
        if(signature!==chartExportBasis())throw Error('Graph inputs or scope changed. Close and reopen the export.');
        const part={source:{...source},mapped,args,profile,buildBasis,previewHash};
        try{chartValidateProfile(profile,start,end);}
        catch(error){
          if(!(error instanceof NativeExportReceiptError))throw error;
          throw chartScopeMismatch({scope,hash,signature,start,end},part,'The initial count or model-clock bounds could not be confirmed.',null,'invalid-profile');
        }
        const bytes=profile.rows.reduce((sum,r)=>sum+new TextEncoder().encode(exportRow(chartExportRow(r,part,scope,hash))).length,0);
        rows+=profile.count;estimated+=profile.rows.length?Math.ceil(bytes/profile.rows.length*profile.count):0;
        parts.push(part);
      }
      if(generation!==chartExportState.generation||!dialog.open)return;
      if(!rows)throw Error('No recorded samples in this scope. Choose another period.');
      chartExportState.plan={scope,start,end,signature,hash,parts,rows,estimated};
      $('v2NativeExportSources').textContent=(scope==='visible'?'Visible chart range':'Applied native period')+' · Requested model-clock bounds: '+(start||'source start')+' → '+(end||'source end')+' (inclusive). '+parts.map(p=>p.source.role+' · '+p.mapped.item.displayName+' · '+p.mapped.col+' ('+p.profile.count.toLocaleString('en-GB')+' records'+(p.profile.parsed_source_rows!==p.profile.retained_source_timestamps?' · source parsed '+p.profile.parsed_source_rows.toLocaleString('en-GB')+', retained '+p.profile.retained_source_timestamps.toLocaleString('en-GB')+' distinct timestamps (last original equal-time record)':'')+(p.profile.count?' · '+p.profile.recorded_start+' → '+p.profile.recorded_end:'')+')').join(' | ');
      status.textContent=rows.toLocaleString('en-GB')+' native records · estimated '+Math.max(.01,estimated/1048576).toFixed(2)+' MiB · estimate only · Scope SHA-256 '+hash.slice(0,12)+'. Includes missing/excluded records, not display gap separators.';
      startButton.disabled=false;
      if(retry)startButton.focus();
    }catch(error){
      if(generation!==chartExportState.generation||!dialog.open)return;
      if(error instanceof NativeExportReceiptError&&error.scopeReceipt){
        renderChartMismatch(error);
        chartExportState.retry={scope:error.scopeReceipt.scope,signature:error.scopeReceipt.signature,hash:error.scopeReceipt.fullHash};
        startButton.textContent='Retry current scope';
        startButton.disabled=false;
      }else{
        status.textContent=String(error?.message||error);
        if(retry)status.focus();
      }
    }
  }
  async function performNativeExport(dialog){
    const plan=chartExportState.plan;if(!plan||chartExportState.busy)return;
    const startButton=$('v2NativeDownload'),status=$('v2NativeExportStatus'),cancel=$('v2NativeExportCancel'),scope=$('v2NativeExportScope');
    chartExportState.busy=true;chartExportState.cancelled=false;startButton.disabled=true;scope.disabled=true;cancel.textContent='Cancel export';
    const chunks=[exportRow(chartExportHeaders)];let completed=0,bytes=new TextEncoder().encode(chunks[0]).length,scopeMismatch=false;
    try{
      const workspaceGeneration=await beginWorkspacePublication();
      const stillCurrent=()=>{if(chartExportState.cancelled)throw Error('Export cancelled. No file created.');if(chartExportReason()||plan.signature!==chartExportBasis())throw Error('Source, mapping or graph scope changed. No file created.');};
      for(const part of plan.parts){
        let offset=0,previousClock=null,previousIndex=null,actualCount=0;while(offset!==null){
          stillCurrent();
          const packet=await engine.call('series_export_page',{...part.args,offset,limit:4096});
          stillCurrent();
          const p=part.profile,expectedRows=Math.min(4096,p.count-offset),expectedNext=offset+expectedRows<p.count?offset+expectedRows:null;
          const metadataChanged=['requested_start','requested_end','recorded_start','recorded_end']
            .map(key=>generatedClock(packet[key],plan,part,packet,'invalid-metadata-time')!==receiptClock(p[key])).some(Boolean);
          if(metadataChanged||packet.count!==p.count||packet.offset!==offset||packet.column!==p.column||packet.canonical_unit!==p.canonical_unit||packet.unit_status!==p.unit_status||packet.quantity!==p.quantity||packet.retained_source_timestamps!==p.retained_source_timestamps||packet.parsed_source_rows!==p.parsed_source_rows||
            !Array.isArray(packet.rows)||packet.rows.length!==expectedRows||packet.next_offset!==expectedNext)
            throw chartScopeMismatch(plan,part,'generated cohort changed (reported '+packet.count+' rows; page returned '+(packet.rows?.length??'unknown')+')',packet);
          const first=receiptClock(p.recorded_start),last=receiptClock(p.recorded_end);
          for(const row of packet.rows){
            const clock=generatedClock(row.timestamp,plan,part,packet,'invalid-row-time'),index=row.source_index;
            if(!clock)throw chartScopeMismatch(plan,part,'A generated record has no timestamp.',packet,'invalid-row-time');
            if(!clock||clock<first||clock>last||(previousClock&&clock<=previousClock)||
               !Number.isSafeInteger(index)||index<0||(previousIndex!=null&&index!==previousIndex+1)||
               (actualCount===0&&clock!==first)||(actualCount===p.count-1&&clock!==last))
              throw chartScopeMismatch(plan,part,'A generated record has an unexpected timestamp or source index.',packet);
            previousClock=clock;previousIndex=index;actualCount++;
          }
          const chunk=packet.rows.map(r=>exportRow(chartExportRow(r,part,plan.scope,plan.hash))).join('');
          bytes+=new TextEncoder().encode(chunk).length;
          if(bytes>64*1024*1024)throw Error('This export exceeds the 64 MiB in-memory safety bound. Choose a smaller visible range. No file created.');
          chunks.push(chunk);completed+=packet.rows.length;offset=packet.next_offset;
          status.textContent='Preparing native records: '+completed.toLocaleString('en-GB')+' of '+plan.rows.toLocaleString('en-GB')+'.';
          await nextPaint();
        }
        if(actualCount!==part.profile.count)throw chartScopeMismatch(plan,part,'generated '+actualCount+' rows');
      }
      stillCurrent();if(completed!==plan.rows)throw new NativeExportReceiptError('scope-mismatch','The total generated count does not match the promised count.');
      const filename='hydra-chart-native-records-'+plan.scope+'-'+completed+'rows.csv';
      await publishWorkspaceBlob(workspaceGeneration,filename,new Blob(chunks,{type:'text/csv;charset=utf-8'}),'text/csv;charset=utf-8',stillCurrent);
      status.textContent='Download requested: '+filename+' · '+completed.toLocaleString('en-GB')+' records · '+plan.scope+' scope.';
    }catch(error){status.textContent=String(error?.message||error);scopeMismatch=error instanceof NativeExportReceiptError;if(scopeMismatch)renderChartMismatch(error);}
    finally{
      chartExportState.busy=false;scope.disabled=false;cancel.textContent='Close';chunks.length=0;
      const retryable=(chartExportState.cancelled||scopeMismatch)&&!chartExportReason()&&plan.signature===chartExportBasis();
      chartExportState.plan=retryable&&!scopeMismatch?plan:null;
      chartExportState.retry=retryable&&scopeMismatch?{scope:plan.scope,signature:plan.signature,hash:plan.hash}:null;
      startButton.disabled=!retryable;startButton.textContent=scopeMismatch?'Retry current scope':'Download CSV';
      if(retryable&&chartExportState.cancelled)status.textContent='Export cancelled. No file created. Select Download again to retry this scope.';
    }
  }
  function openNativeChartExport(){
    if(chartExportReason()){syncChartExport();return;}
    let dialog=$('v2NativeExportDialog');if(!dialog){
      dialog=document.createElement('dialog');dialog.id='v2NativeExportDialog';dialog.className='operation-cancel-sheet';
      dialog.setAttribute('aria-labelledby','v2NativeExportTitle');
      dialog.innerHTML='<h2 id="v2NativeExportTitle">Export native chart data</h2><p>Recorded values from mapped series in the selected hydraulic view, including legend-hidden series. This is source evidence, not a qualified assessment.</p><label>Export scope <select id="v2NativeExportScope"><option value="applied">Applied period (full native records)</option><option value="visible">Visible chart range (native records)</option></select></label><p id="v2NativeExportSources"></p><p role="status" tabindex="-1" id="v2NativeExportStatus"></p><section id="v2NativeMismatch" role="alert" hidden></section><div class="actions"><button type="button" class="btn" id="v2NativeCopyReceipt" hidden>Copy diagnostics</button><button type="button" class="btn" id="v2NativeExportCancel">Close</button><button type="button" class="btn primary" id="v2NativeDownload" disabled>Download CSV</button></div>';
      document.body.append(dialog);
      $('v2NativeExportScope').onchange=()=>void prepareNativeExport(dialog);
      $('v2NativeDownload').onclick=()=>{const retry=chartExportState.retry;if(retry)return void prepareNativeExport(dialog,retry);return void performNativeExport(dialog);};
      $('v2NativeCopyReceipt').onclick=async()=>{const diagnostic=chartExportState.diagnostics;if(!diagnostic)return;$('v2NativeExportStatus').hidden=false;$('v2NativeExportStatus').setAttribute('role','status');try{await navigator.clipboard.writeText(diagnostic);$('v2NativeExportStatus').textContent='Diagnostics copied to local clipboard. No file created.';}catch{$('v2NativeExportStatus').textContent='Clipboard unavailable. No information was copied.';}};
      $('v2NativeExportCancel').onclick=()=>{if(chartExportState.busy){chartExportState.cancelled=true;$('v2NativeExportStatus').textContent='Cancelling after the current native page. No partial file will be created.';}else dialog.close();};
      dialog.addEventListener('cancel',event=>{if(chartExportState.busy){event.preventDefault();chartExportState.cancelled=true;$('v2NativeExportStatus').textContent='Cancelling after the current native page.';}});
      dialog.addEventListener('close',()=>{chartExportState.generation++;chartExportState.plan=null;chartExportState.retry=null;clearChartMismatch();$('v2ExportNativeData')?.focus();});
    }
    $('v2NativeExportScope').value='applied';dialog.showModal();$('v2NativeExportScope').focus();void prepareNativeExport(dialog);
  }
  async function copyInspectedPoint(){
    const text=ui.lastInspectedPoint?.text;
    if(!text)return false;
    try{
      await navigator.clipboard.writeText(text);
    }catch{
      const input=document.createElement('textarea');input.value=text;input.style.position='fixed';input.style.left='-10000px';document.body.appendChild(input);input.select();
      try{
        if(!document.execCommand('copy')){setGraphInteractionStatus('Clipboard unavailable. Select and copy the point readout.','');return false;}
      }finally{input.remove();$('v2PointInspectorCopy')?.focus({preventScroll:true});}
    }
    setGraphInteractionStatus('Selected graph point copied to the clipboard.','done');
    return true;
  }
  function timeGraphModebarButtons(){
    return [
      {name:'Use visible period for analysis',icon:modebarIcons.period,click:()=>useVisiblePeriodFromGraph()},
      {name:'Fit Y axes to visible period',icon:modebarIcons.fitY,click:()=>fitVisibleY()},
      {name:'Add multiple exclusion periods',icon:modebarIcons.exclusion,click:()=>setExclusionCapture(!ui.exclusionCapture)},
    ];
  }
  function wireGraphInteractions(){
    const chart=$('timeChart');
    if(!chart||typeof chart.on!=='function')return;
    for(const [property,eventName] of [['__v2SelectedHandler','plotly_selected'],['__v2ClickHandler','plotly_click']]){
      const previous=chart[property];
      if(previous&&typeof chart.removeListener==='function'){try{chart.removeListener(eventName,previous);}catch{}}
    }
    chart.__v2SelectedHandler=captureGraphExclusion;
    // Null samples may not emit plotly_click. Resolve a short primary press
    // on the plot independently of Plotly's nearest finite hit.
    chart.__v2RemovePointPress?.();
    let press=null;
    function start(event){
      press=null;
      if(!chart.__hydraulicClockPoint||ui.exclusionCapture||event.button!==0||!event.isPrimary||
         !event.target.closest('.draglayer'))return;
      press={id:event.pointerId,x:event.clientX,y:event.clientY,resolve:chart.__hydraulicClockPoint};
    }
    function track(event){
      if(press&&press.id===event.pointerId&&Math.hypot(event.clientX-press.x,event.clientY-press.y)>3)press=null;
    }
    function finish(event){
      track(event);
      const pending=press;press=null;
      if(!pending||pending.id!==event.pointerId||pending.resolve!==chart.__hydraulicClockPoint||ui.exclusionCapture)return;
      const point=pending.resolve(event);
      if(point)inspectGraphPoint({points:[point]});
    }
    function cancel(){press=null;}
    chart.addEventListener('pointercancel',cancel,true);
    chart.addEventListener('pointerdown',start,true);
    document.addEventListener('pointermove',track,true);
    document.addEventListener('pointerup',finish,true);
    chart.__v2RemovePointPress=()=>{
      chart.removeEventListener('pointercancel',cancel,true);
      chart.removeEventListener('pointerdown',start,true);
      document.removeEventListener('pointermove',track,true);
      document.removeEventListener('pointerup',finish,true);
    };
    chart.__v2ClickHandler=event=>{
      if(!chart.__hydraulicClockPoint||!Number.isFinite(event.event?.clientX))return inspectGraphPoint(event);
    };
    chart.on('plotly_selected',captureGraphExclusion);
    chart.on('plotly_click',chart.__v2ClickHandler);
    if(chart.__v2PointRestyleHandler)chart.removeListener('plotly_restyle',chart.__v2PointRestyleHandler);
    chart.__v2PointRestyleHandler=()=>updatePointNavigator(chart.data||[],ui.pointCatalog||[]);
    chart.on('plotly_restyle',chart.__v2PointRestyleHandler);
  }

  function setOperationStatus(text, kind='') {
    const el = document.getElementById('spillRunStatus');
    if (!el) return;
    el.className = `v2-operation-status ${kind}`.trim();
    el.textContent = text;
  }

  async function withBusy(button, target, runningText, fn) {
    if(button.disabled||window.HBWorkspaceSession?.locked()||cancellingOperation||document.body.classList.contains('operation-restoring'))return;
    const view=workspaceViewAuthority({transport:false});
    const old = button.textContent;
    button.disabled = true;
    button.classList.add('is-busy');
    button.textContent = runningText;
    const graphAction=target==='mappingStatus';
    if(graphAction){
      ui.graphActionBusy++;
      if($('mappingStatus'))$('mappingStatus').textContent=runningText+' Graph and export are temporarily locked.';
      const chart=$('timeChart');if(chart){chart.setAttribute('aria-busy','true');chart.inert=true;}
      syncChartExport();
    }
    // Clear any stale completed spill status before yielding a paint. This makes
    // the visible state truthful during the async hand-off and prevents a user
    // (or acceptance runner) from mistaking the previous result for completion
    // of the newly requested calculation.
    if (target === 'spillRunStatus') setOperationStatus(runningText, 'running');
    operationBegin(target);
    operationUpdate(operationLabel(target), null, runningText);
    await nextPaint();
    try {
      if(!view.current())return;
      return await fn();
    } catch (err) {
      if(!view.current())return;
      const message = String(err?.message || err);
      if (target === 'spillRunStatus') setOperationStatus(`Calculation failed: ${message}`, 'error');
      else showError(target, message);
      return null;
    } finally {
      operationEnd();
      finishNativeRunControl(button);
      button.classList.remove('is-busy');
      button.textContent = old;
      if(graphAction){
        ui.graphActionBusy=Math.max(0,ui.graphActionBusy-1);
        if(!ui.graphActionBusy){const chart=$('timeChart');if(chart){chart.removeAttribute('aria-busy');chart.inert=false;}}
        syncChartExport();
      }
    }
  }

  function hijackButton(id, target, runningText, fn) {
    const button = $(id);
    if (!button) return;
    button.addEventListener('click', event => {
      event.preventDefault();
      event.stopImmediatePropagation();
      void withBusy(button, target, runningText, fn);
    }, {capture: true});
  }

  function installSourcePoolControl() {
    const panel = document.querySelector('.source-panel');
    const actions = panel?.querySelector('.panel-head .actions');
    if (!panel || !actions || document.getElementById('sourcePoolToggle')) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.id = 'sourcePoolToggle';
    button.className = 'btn quiet pool-toggle';
    actions.appendChild(button);
    button.addEventListener('click', () => {
      ui.poolExpanded = !ui.poolExpanded;
      updateSourcePoolControl();
    });
    const body = $('poolBody');
    new MutationObserver(updateSourcePoolControl).observe(body, {childList:true});
    updateSourcePoolControl();
  }

  function updateSourcePoolControl() {
    const panel = document.querySelector('.source-panel');
    const button = document.getElementById('sourcePoolToggle');
    if (!panel || !button) return;
    const count = $('poolBody')?.children.length || 0;
    if (count <= 3) {
      panel.classList.remove('pool-collapsed');
      button.hidden = true;
      return;
    }
    button.hidden = false;
    panel.classList.toggle('pool-collapsed', !ui.poolExpanded);
    button.textContent = ui.poolExpanded ? 'Show first 3' : `Show all ${count}`;
  }

  function installGraphControls() {
    const panel = document.querySelector('#tab-graph .panel');
    const details = panel?.querySelector('details.subpanel');
    if (!panel || !details || document.getElementById('v2GraphToolbar')) return;
    const toolbar = document.createElement('div');
    toolbar.id = 'v2GraphToolbar';
    toolbar.className = 'v2-graph-toolbar';
    toolbar.innerHTML = `
      <div class="v2-threshold-control" data-threshold-role="observed">
        <label>Observed / EDM depth / level threshold
          <input id="graphObsThreshold" type="number" step="any" placeholder="Not shown" />
        </label>
        <small id="graphObsThresholdContext" class="v2-threshold-context"></small>
        <label class="v2-show-toggle"><input id="showGraphObsThreshold" type="checkbox" checked /> Show line</label>
      </div>
      <div class="v2-threshold-control" data-threshold-role="model">
        <label>Model depth / level threshold
          <input id="graphModelThreshold" type="number" step="any" placeholder="Not shown" />
        </label>
        <small id="graphModelThresholdContext" class="v2-threshold-context"></small>
        <label class="v2-show-toggle"><input id="showGraphModelThreshold" type="checkbox" checked /> Show line</label>
      </div>
      <div class="v2-density" id="graphDensity"><strong>Adaptive display</strong>Full view is reduced for speed; zoom progressively refines toward every source timestep. Thresholds are drawn on the Depth / Level panel only.</div>`;
    panel.insertBefore(toolbar, details);
    const exportControl=document.createElement('div');exportControl.className='v2-native-export-control';exportControl.innerHTML='<button type="button" class="btn" id="v2ExportNativeData" aria-describedby="v2ExportNativeReason" disabled>Export data</button><small id="v2ExportNativeReason">Map and apply source series first.</small>';toolbar.insertAdjacentElement('afterend',exportControl);
    $('v2ExportNativeData').onclick=openNativeChartExport;
    for(const id of ['observedSelect','modelSelect','rainSelect','analysisStart','analysisEnd','gapInput','rainFactor'])$(id)?.addEventListener('change',syncChartExport);
    const chart = document.getElementById('timeChart');
    if (chart && !document.getElementById('v2ChannelStrip')) {
      const strip=document.createElement('div');
      strip.id='v2ChannelStrip';
      strip.className='v2-channel-strip';
      strip.hidden=true;
      strip.innerHTML='<span class="v2-channel-label">Hydraulic view</span><div class="v2-channel-nav fastpath-channel-nav" id="v2ChannelNav" hidden><button type="button" data-channel="flow">Flow</button><button type="button" data-channel="depth">Depth</button><button type="button" data-channel="level">Level</button><button type="button" data-channel="velocity">Velocity</button><button type="button" data-channel="combined" class="active">Combined</button></div>';
      chart.insertAdjacentElement('beforebegin',strip);
    }
    if (chart && !document.getElementById('graphStatistics')) {
      const stats = document.createElement('section');
      stats.id = 'graphStatistics';
      stats.className = 'v2-graph-statistics';
      stats.setAttribute('aria-live','polite');
      stats.innerHTML = '<div class="v2-empty">Map a series to calculate native-resolution graph statistics.</div>';
      chart.insertAdjacentElement('afterend', stats);
    }
    if(chart&&!document.getElementById('v2GraphInteractionStatus')){
      const status=document.createElement('div');
      status.id='v2GraphInteractionStatus';
      status.className='v2-graph-interaction-status';
      status.textContent='Mouse wheel scrolls the page. Use Plotly zoom/pan deliberately; graph actions are available from the modebar.';
      chart.insertAdjacentElement('beforebegin',status);
    }
    if(chart&&!document.getElementById('v2PointInspector')){
      const inspector=document.createElement('div');
      inspector.id='v2PointInspector';
      inspector.className='v2-point-inspector';
      inspector.innerHTML='<span><strong>Point inspector</strong><span id="v2PointInspectorValue" role="status" aria-live="polite">Choose a trace and recorded sample, or click a plotted trace.</span></span><div class="v2-point-navigator"><label>Source trace<select id="v2PointTrace" disabled></select></label><label>Recorded sample<input id="v2PointPosition" type="number" min="1" max="1" step="1" value="1" disabled></label><button type="button" class="btn quiet" id="v2PointPrevious" disabled>Previous point</button><button type="button" class="btn quiet" id="v2PointNext" disabled>Next point</button><label>At or after (project clock)<input id="v2PointClock" type="datetime-local" step="0.001" disabled></label></div><p id="v2PointCohort">Map a source trace to inspect recorded samples. Includes Missing values and native samples omitted by the plotted resolution; gap separators are not recorded samples.</p><button type="button" class="btn quiet" id="v2PointInspectorCopy" disabled>Copy point</button>';
      const stats=document.getElementById('graphStatistics');
      (stats||chart).insertAdjacentElement('afterend',inspector);
      $('v2PointInspectorCopy')?.addEventListener('click',()=>void copyInspectedPoint());
      $('v2PointTrace').addEventListener('change',()=>void loadPointSample({index:0}));
      $('v2PointPosition').addEventListener('change',()=>void loadPointSample());
      $('v2PointPrevious').addEventListener('click',()=>void loadPointSample({index:$('v2PointPosition').value===''?Number($('v2PointPosition').max)-1:Number($('v2PointPosition').value)-2}));
      $('v2PointNext').addEventListener('click',()=>void loadPointSample({index:Number($('v2PointPosition').value)}));
      $('v2PointClock').addEventListener('change',()=>void loadPointSample({timestamp:$('v2PointClock').value}));
    }

    if(chart&&!document.getElementById('v2CalibrationMetrics')){
      const metrics=document.createElement('section');
      metrics.id='v2CalibrationMetrics';
      metrics.className='subpanel v2-calibration-metrics';
      metrics.hidden=true;
      metrics.innerHTML='<div class="subhead"><div><h3>Observed vs modelled calibration statistics</h3></div></div><div id="v2CalibrationMetricsBody"></div>';
      ($('v2PointInspector')||chart).insertAdjacentElement('afterend',metrics);
    }

    const syncFromSpill = () => {
      $('graphObsThreshold').value = $('obsThreshold').value;
      $('graphModelThreshold').value = $('modelThreshold').value;
    };
    syncFromSpill();
    document.addEventListener('change',event=>{
      if(!['spillObservedSelect','spillModelSelect'].includes(event.target.id))return;
      syncFromSpill();
      updateGraphThresholdControls();
      if($('timeChart')?.data?.length)scheduleGraphRedraw(80);
    });
    updateGraphThresholdControls();
    updateChannelControls();
    document.querySelectorAll('#v2ChannelNav [data-channel]').forEach(button=>button.addEventListener('click',()=>{
      setChannelMode(button.dataset.channel,true);
    }));

    for (const [graphId, spillId] of [['graphObsThreshold','obsThreshold'],['graphModelThreshold','modelThreshold']]) {
      $(graphId).addEventListener('input', () => {
        $(spillId).value = $(graphId).value;
        scheduleGraphRedraw(80);
      });
      $(spillId).addEventListener('input', () => {
        $(graphId).value = $(spillId).value;
        scheduleGraphRedraw(80);
      });
    }
    for (const id of ['showGraphObsThreshold','showGraphModelThreshold']) {
      $(id).addEventListener('change', () => scheduleGraphRedraw(50));
    }
  }

  function installSpillStatus() {
    const thresholdGrid = document.querySelector('#tab-spills .mapping-grid.compact');
    if (!thresholdGrid || document.getElementById('spillRunStatus')) return;
    const status = document.createElement('div');
    status.id = 'spillRunStatus';
    status.className = 'v2-operation-status';
    status.textContent = 'Set one or both thresholds, then calculate. A comparison model is optional.';
    thresholdGrid.insertAdjacentElement('afterend', status);
    const label=document.createElement('label');label.textContent='Active model for spill assessment';const select=document.createElement('select');select.id='spillModelSelect';label.appendChild(select);thresholdGrid.appendChild(label);
    const comparisonHeading = $('spillComparison')?.previousElementSibling;
    if (comparisonHeading) comparisonHeading.textContent = 'Observed vs modelled yearly comparison';
  }

  function configureExistingCopy() {
    const modelLabel = $('modelSelect')?.closest('label');
    const hint = modelLabel?.querySelector('small');
    if (hint) hint.textContent = 'Optional — select one or more scenarios only when comparison is required.';
    if ($('mappingStatus')) $('mappingStatus').textContent = 'Select an observed series. Model comparison and rainfall are optional.';
  }

  function mappedQuantity(key){
    const source=mappingObject(key);
    return source?String(seriesQuantity(source.item,source.col)||'').toLowerCase():'';
  }
  function isThresholdQuantity(value){
    return ['depth','level'].includes(String(value||'').toLowerCase());
  }
  function thresholdSelectionForKey(key,{fdvFallback=false}={}){
    const selected=mappingObject(key);
    if(!selected)return null;
    if(isThresholdQuantity(seriesQuantity(selected.item,selected.col)))return selected;
    if(fdvFallback&&String(selected.item?.parsed?.format||'')==='fdv_ascii'){
      const hydraulic=hydraulicSeriesForItem(selected.item).find(x=>isThresholdQuantity(x.quantity));
      return hydraulic?mappingObject(hydraulic.key):null;
    }
    return null;
  }
  function observedThresholdSelection(key=state.mapping.observed){
    return thresholdSelectionForKey(key,{fdvFallback:true});
  }
  function modelThresholdSelection(keys=state.mapping.models){
    for(const key of keys||[]){
      const selected=thresholdSelectionForKey(key);
      if(selected)return selected;
    }
    return null;
  }
  function unresolvedSelectionForKey(key){
    const selected=mappingObject(key);
    return selected&&!String(seriesQuantity(selected.item,selected.col)||'').trim()?selected:null;
  }
  function observedUnresolvedSelection(key=state.mapping.observed){
    return unresolvedSelectionForKey(key);
  }
  function modelUnresolvedSelection(keys=state.mapping.models){
    for(const key of keys||[]){
      const selected=unresolvedSelectionForKey(key);
      if(selected)return selected;
    }
    return null;
  }
  function thresholdContext(selection){
    if(!selection)return null;
    const quantity=String(seriesQuantity(selection.item,selection.col)||'').toLowerCase();
    if(!isThresholdQuantity(quantity))return null;
    return {
      quantity,
      unit:seriesUnit(selection.item,selection.col)||null,
      reference:seriesReference(selection.item,selection.col)||null,
      label:seriesLabel(selection.item,selection.col),
    };
  }
  function thresholdContextsCompatible(previous,next){
    if(!previous||!next)return false;
    return previous.quantity===next.quantity&&String(previous.unit||'')===String(next.unit||'')&&String(previous.reference||'')===String(next.reference||'');
  }
  function thresholdContextText(context){
    if(!context)return 'No eligible Depth / Level series is mapped.';
    const quantity=context.quantity==='level'?'Absolute level':'Depth';
    const unit=context.unit||'unit unresolved';
    const reference=context.reference||'reference / datum not supplied';
    return quantity+' · '+unit+' · '+reference;
  }
  function numericThreshold(id,label){
    const raw=$(id)?.value??'';
    if(raw==='')return null;
    const value=Number(raw);
    if(!Number.isFinite(value))throw new Error(label+' must be a finite numeric value.');
    return value;
  }
  function reconcileThresholdContext(role,previous,next){
    const spillId=role==='observed'?'obsThreshold':'modelThreshold';
    const graphId=role==='observed'?'graphObsThreshold':'graphModelThreshold';
    const configured=$(spillId)?.value!=='';
    if(configured&&previous&&!thresholdContextsCompatible(previous,next)){
      $(spillId).value='';
      if($(graphId))$(graphId).value='';
      return role+' threshold cleared because the mapped hydraulic quantity, unit or reference changed; reassign or explicitly convert it.';
    }
    return '';
  }

  function updateChannelControls(){
    const nav=document.getElementById('v2ChannelNav'),strip=document.getElementById('v2ChannelStrip'),selected=mappingObject(state.mapping.observed);
    if(!nav)return;
    const quantities=selected?hydraulicSeriesForItem(selected.item).map(x=>String(x.quantity||'').toLowerCase()):[];
    const available=quantities.length>=2;
    nav.hidden=!available;
    if(strip)strip.hidden=!available;
    if(!available){ui.channelMode='combined';return;}
    if(ui.channelMode!=='combined'&&!quantities.includes(ui.channelMode))ui.channelMode='combined';
    nav.querySelectorAll('[data-channel]').forEach(button=>{
      const mode=button.dataset.channel;
      button.hidden=mode!=='combined'&&!quantities.includes(mode);
      button.classList.toggle('active',mode===ui.channelMode);
      button.setAttribute('aria-pressed',String(mode===ui.channelMode));
    });
  }

  function setChannelMode(mode,redraw=true){
    const next=['flow','depth','level','velocity','combined'].includes(String(mode))?String(mode):'combined';
    ui.channelMode=next;
    updateChannelControls();
    updateGraphThresholdControls();
    ui.graphRange=null;
    if(redraw&&state.mapping.observed)void v2DrawGraph(null);
  }

  function updateGraphThresholdControls(){
    const channelAllowsHydraulicThreshold=!['flow','velocity'].includes(ui.channelMode);
    const selected=plottedThresholds(observedGraphSeries(),modelGraphSeries());
    const observedContext=channelAllowsHydraulicThreshold?thresholdContext(selected.observed):null;
    const modelContext=channelAllowsHydraulicThreshold?thresholdContext(selected.model):null;
    const observedUnresolved=channelAllowsHydraulicThreshold?observedUnresolvedSelection():null;
    const modelUnresolved=channelAllowsHydraulicThreshold?modelUnresolvedSelection():null;
    const observedControl=document.querySelector('#v2GraphToolbar [data-threshold-role="observed"]');
    const modelControl=document.querySelector('#v2GraphToolbar [data-threshold-role="model"]');
    if(observedControl)observedControl.hidden=!(observedContext||observedUnresolved);
    if(modelControl)modelControl.hidden=!(modelContext||modelUnresolved);
    const setEnabled=(role,enabled)=>{
      const input=$(role==='observed'?'graphObsThreshold':'graphModelThreshold');
      const toggle=$(role==='observed'?'showGraphObsThreshold':'showGraphModelThreshold');
      if(input)input.disabled=!enabled;
      if(toggle)toggle.disabled=!enabled;
    };
    setEnabled('observed',Boolean(observedContext));
    setEnabled('model',Boolean(modelContext));
    if($('graphObsThresholdContext'))$('graphObsThresholdContext').textContent=observedContext
      ?thresholdContextText(observedContext)
      :(observedUnresolved?'Generic numeric observed series · assign Depth or Level in Data Setup to enable a hydraulic threshold.':thresholdContextText(null));
    if($('graphModelThresholdContext'))$('graphModelThresholdContext').textContent=modelContext
      ?thresholdContextText(modelContext)
      :(modelUnresolved?'Generic numeric model series · assign Depth or Level in Data Setup to enable a hydraulic threshold.':thresholdContextText(null));
    ui.thresholdContexts={observed:observedContext,model:modelContext};
  }
  function updateThresholdRangeStatus(observedEntries,modelEntries){
    updateGraphThresholdControls();
    const selected=plottedThresholds(observedGraphSeries(),modelGraphSeries());
    const apply=(role,context,value,entries)=>{
      const target=$(role==='observed'?'graphObsThresholdContext':'graphModelThresholdContext');
      if(!target||!context)return;
      let text=thresholdContextText(context);
      if(value!==null){
        let min=Infinity,max=-Infinity;
        for(const entry of entries){
          if(entry.source.item.id!==selected[role].item.id||entry.source.col!==selected[role].col)continue;
          for(const raw of entry.source?.data?.value||[]){
            if(raw==null||!Number.isFinite(Number(raw)))continue;
            min=Math.min(min,Number(raw));max=Math.max(max,Number(raw));
          }
        }
        const unit=context.unit?' '+context.unit:'';
        if(Number.isFinite(min)&&(value<min||value>max))text+=' · configured '+fmt(value,4)+unit+' is outside plotted support '+fmt(min,4)+'–'+fmt(max,4)+unit+'; threshold remains configured.';
      }
      target.textContent=text;
    };
    apply('observed',thresholdContext(selected.observed),numericThreshold('obsThreshold','Observed threshold'),observedEntries);
    apply('model',thresholdContext(selected.model),numericThreshold('modelThreshold','Model threshold'),modelEntries);
  }

  async function v2ApplyMapping({allowEmpty=false}={}) {
    const previousMapping=JSON.stringify(state.mapping);
    const previousComparisonKeys=JSON.stringify([state.mapping.observed,state.mapping.models]);
    const previousObservedContext=thresholdContext(observedThresholdSelection(state.mapping.observed));
    const previousModelContext=thresholdContext(modelThresholdSelection(state.mapping.models));
    const nextObserved=$('observedSelect').value,nextRain=$('rainSelect').value;
    const nextModels=orderedSelectedModelKeys();
    if(!allowEmpty&&!mappingObject(nextObserved)&&!nextModels.some(key=>mappingObject(key))&&!nextRain)
      throw new Error('Select at least one observed, modelled or rainfall series.');
    state.mapping.observed=nextObserved;
    state.mapping.models=nextModels;
    state.mapping.rain=nextRain;
    renderPendingAssignmentNotice();
    const thresholdMessages=[
      reconcileThresholdContext('observed',previousObservedContext,thresholdContext(observedThresholdSelection())),
      reconcileThresholdContext('model',previousModelContext,thresholdContext(modelThresholdSelection())),
    ].filter(Boolean);
    const mappingChanged=previousMapping!==JSON.stringify(state.mapping);
    if(previousComparisonKeys!==JSON.stringify([state.mapping.observed,state.mapping.models])){
      state.comparisons=[];
      state.comparisonSnapshot=null;
      diagnostic.lastComparisonValidity=null;
      if($('metricGrid'))$('metricGrid').innerHTML='';
      if($('comparisonMethodNote'))$('comparisonMethodNote').innerHTML='';
      if($('scenarioBody'))$('scenarioBody').innerHTML='';
      for(const id of ['scatterChart','residualChart','cumulativeChart','exceedanceChart'])globalThis.Plotly?.purge(id);
    }
    if(mappingChanged&&state.rating){
      state.rating=null;
      diagnostic.lastRating=null;
      globalThis.Plotly?.purge('ratingChart');
      const summary=$('ratingSummary');
      if(summary)summary.innerHTML='<div class="pool-summary">Rating inputs changed. Recalculate the fitted relationship before interpreting or exporting it.</div>';
    }
    const obs = mappingObject(state.mapping.observed);
    const models = currentModels();
    const mappingSummary = `Observed: ${obs?seriesLabel(obs.item, obs.col):'not mapped'} · ${models.length} comparison scenario(s) · rainfall ${state.mapping.rain ? 'mapped' : 'not mapped'}.`+(thresholdMessages.length?' '+thresholdMessages.join(' '):'');
    $('mappingStatus').textContent = 'Applying mapping and refreshing graph…';
    renderModelColourControls();
    renderExclusions();
    if($('graphObsThreshold'))$('graphObsThreshold').value=$('obsThreshold').value;
    if($('graphModelThreshold'))$('graphModelThreshold').value=$('modelThreshold').value;
    updateGraphThresholdControls();
    updateChannelControls();
    const select=$('spillModelSelect');
    const previous=select.value;
    select.innerHTML='<option value="">No model selected</option>'+state.mapping.models.map(key=>{const m=mappingObject(key);return `<option value="${esc(key)}">${esc(seriesLabel(m.item,m.col))}</option>`;}).join('');
    if(state.mapping.models.includes(previous))select.value=previous;
    else if(state.mapping.models.length)select.value=state.mapping.models[0];
    window.dispatchEvent(new Event('icm:comparison-mapping-changed'));
    autoSuggestAdvanced(allSeries());
    ui.graphRange = null;
    await v2DrawGraph(null);
    const status=$('mappingStatus');
    if(!$('appliedMappingHeading')){
      const heading=document.createElement('h3');
      heading.id='appliedMappingHeading';
      heading.textContent='Currently applied';
      status.before(heading);
    }
    // Other status writers replace this span with progress, errors or guidance.
    const summary=document.createElement('span');
    summary.className='applied-mapping-summary';
    summary.textContent=mappingSummary;
    status.replaceChildren(summary);
  }

  async function v2SeriesFor(key, range=null, role='observed') {
    const source = mappingObject(key);
    if (!source) return null;
    const args = {
      path: source.item.virtualPath,
      column: source.col,
      max_points: displayPointBudget(range),
      max_gap_seconds:Number($('gapInput').value||900),
      // Plotly formats the model-clock axis as ISO UTC strings during zoom.
      // The source series use naive model-clock timestamps; preserve the axis
      // wall clock when requesting a display slice from the strict worker API.
      start: range?.[0] ? modelClock(range[0]) : null,
      end: range?.[1] ? modelClock(range[1]) : null,
      exclusions_json:JSON.stringify(exclusionPayload(true,role,key)),
    };
    // Always ask the authoritative worker for the requested visible window.
    // Caching full display slices here can silently defeat native-resolution
    // refinement after Plotly zoom/purge cycles. Engineering calculations were
    // never cached by this layer and remain unchanged.
    const data = await engine.call('series_data', args);
    return {...source, data};
  }

  function v2GraphShapes(targetAxis=null, options={}) {
    const shapes = [];
    const overlayBottom=Number.isFinite(Number(options.plotBottom))?Number(options.plotBottom):0;
    for(const e of exclusionPayload(false)){
      if(e.enabled)shapes.push({type:'rect',xref:'x',x0:e.start,x1:e.end,yref:'paper',y0:overlayBottom,y1:1,fillcolor:'#b45309',opacity:.12,line:{width:0},layer:'below',label:{text:e.reason}});
    }
    // Spill thresholds are the canonical analytical values. Keep the observed
    // and model axes distinct when one is Depth and the other is absolute Level.
    const obs = nullableNumber($('obsThreshold').value);
    const model = nullableNumber($('modelThreshold').value);
    const observedAxis=options.observedAxis||targetAxis||null;
    const modelAxis=options.modelAxis||targetAxis||null;
    const observedFactor=Number(options.observedFactor||1);
    const modelFactor=Number(options.modelFactor||1);
    const displayObs=obs===null?null:Number(obs)*observedFactor;
    const displayModel=model===null?null:Number(model)*modelFactor;
    const showObserved=Boolean(observedAxis)&&options.showObserved===true&&$('showGraphObsThreshold')?.checked!==false&&displayObs!==null;
    const showModel=Boolean(modelAxis)&&options.showModel===true&&$('showGraphModelThreshold')?.checked!==false&&displayModel!==null;
    const coincident=showObserved&&showModel&&observedAxis===modelAxis&&Math.abs(Number(displayObs)-Number(displayModel))<=1e-12;
    if(coincident){
      shapes.push({type:'line',xref:'paper',x0:0,x1:1,yref:observedAxis,y0:displayObs,y1:displayObs,line:{color:$('threshold1Color').value,width:2,dash:'dash'},layer:'above'});
    }else{
      if(showObserved)shapes.push({type:'line',xref:'paper',x0:0,x1:1,yref:observedAxis,y0:displayObs,y1:displayObs,line:{color:$('threshold1Color').value,width:2,dash:'dash'},layer:'above'});
      if(showModel)shapes.push({type:'line',xref:'paper',x0:0,x1:1,yref:modelAxis,y0:displayModel,y1:displayModel,line:{color:$('threshold2Color').value,width:2,dash:'dash'},layer:'above'});
    }
    if($('showEventOverlay').checked){
      // WAPUG event bands bridge the inverted rainfall and hydraulic plotting
      // panels, but deliberately stop above the statistics table. plotBottom is
      // the lower edge of the hydraulic data domain for both FDV and non-FDV
      // layouts; y1=1 reaches the top of the rainfall panel.
      for(const e of state.rainEvents)shapes.push({type:'rect',xref:'x',x0:e.start,x1:e.end,yref:'paper',y0:overlayBottom,y1:1,fillcolor:$('rainEventColor').value,opacity:.08,line:{width:0},layer:'below'});
    }
    return shapes;
  }

  function v2GraphAnnotations() {
    const out = [];
    // Threshold labels are represented in the top legend, not stamped onto the
    // hydraulic trace itself. Event identifiers remain lightweight annotations.
    if ($('showEventOverlay').checked) for (const e of state.rainEvents) out.push({xref:'x',x:e.start,yref:'paper',y:1,text:`E${e.event}`,showarrow:false,yanchor:'bottom',font:{size:9,color:'#8a4b00'}});
    return out;
  }

  function plottedThresholds(observed,models){
    const match=(source,entries)=>source&&entries.some(entry=>entry.key===sourceKey(source.item.id,source.col))?source:null;
    return {
      observed:match(observedThresholdSelection(state.spillObservedKey??state.mapping.observed),observed),
      model:match(thresholdSelectionForKey($('spillModelSelect')?.value||''),models)
    };
  }
  // Reports plot source quantities, without the editor's display scaling.
  // Their panel order also differs from the screen when a gauge is present.
  function reportOverlays(axes){
    const axisFor=source=>source?axes.get(String(seriesQuantity(source.item,source.col)).toLowerCase()):null;
    const selected=plottedThresholds(observedGraphSeries(),modelGraphSeries());
    const observedAxis=axisFor(selected.observed);
    const modelAxis=axisFor(selected.model);
    const shapes=v2GraphShapes(null,{observedAxis,modelAxis,showObserved:true,showModel:true});
    const lines=shapes.filter(shape=>shape.type==='line');
    const observed=observedAxis&&$('showGraphObsThreshold')?.checked!==false&&nullableNumber($('obsThreshold').value)!==null;
    const model=modelAxis&&$('showGraphModelThreshold')?.checked!==false&&nullableNumber($('modelThreshold').value)!==null;
    const labels=[];
    if(observed&&model&&lines.length===1)labels.push('Observed + model threshold');
    else{
      if(observed)labels.push($('threshold1Label').value||'Observed / EDM depth / level threshold');
      if(model)labels.push($('threshold2Label').value||'Model depth / level threshold');
    }
    const legends=lines.map((shape,i)=>({x:[null],y:[null],mode:'lines',name:labels[i],
      hoverinfo:'skip',showlegend:true,yaxis:shape.yref,line:{...shape.line,width:2.5}}));
    return {shapes,annotations:v2GraphAnnotations(),legends};
  }

  function rainfallMaximum(values) {
    const configured = nullableNumber($('rainAxisMax').value);
    if (configured !== null && configured > 0) return configured;
    // Large zoom windows can contain over 120,000 points. Spreading that array
    // into Math.max exceeds browser argument limits and aborts the graph redraw.
    let peak=0;
    for(const value of values){if(value!==null&&Number.isFinite(Number(value)))peak=Math.max(peak,Number(value));}
    return peak > 0 ? peak * 1.12 : 1;
  }

  function plottedTimestampRange(observedEntries,modelEntries,rainEntry){
    let min=null,max=null;
    const visit=data=>{
      for(const value of data?.timestamp||[]){
        if(value==null)continue;
        const text=String(value);
        if(!text||text==='null')continue;
        if(min===null||text<min)min=text;
        if(max===null||text>max)max=text;
      }
    };
    observedEntries.forEach(x=>visit(x.source?.data));
    modelEntries.forEach(x=>visit(x.source?.data));
    if(rainEntry)visit(rainEntry.source?.data);
    return min&&max&&min<max?[min,max]:null;
  }

  function visibleClockLabel(range){
    if(!Array.isArray(range)||range.length!==2)return 'plotted source period';
    const normalize=value=>{
      const exact=modelClock(value)||String(value);
      const match=exact.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2})(?::(\d{2})(\.\d+)?)?$/);
      if(!match)return {date:null,time:exact};
      const months=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
      return {date:Number(match[3])+' '+months[Number(match[2])-1]+' '+match[1],
        time:match[4]+(match[5]&& (match[5]!=='00'||match[6])?':'+match[5]+(match[6]||''):'')};
    };
    const [a,b]=range.map(normalize);
    if(a.date&&a.date===b.date)return a.date+' '+a.time+'–'+b.time;
    return [a,b].map(value=>[value.date,value.time].filter(Boolean).join(' ')).join(' to ');
  }

  function statisticValue(value, unit='') {
    if (value === null || value === undefined || !Number.isFinite(Number(value))) return '—';
    return `${fmt(Number(value),3)}${unit ? ` ${unit}` : ''}`;
  }

  function graphStatisticRow(row) {
    const s=row.statistics||{},factor=row.factor||1,totalFactor=row.totalFactor??factor;
    const scale=v=>v==null?v:Number(v)*factor;
    const quantity=String(s.quantity||'').toLowerCase();
    const unit=row.unit||s.unit||(quantity==='rainfall'?'mm/h':quantity==='flow'?'m³/s':quantity==='depth'?'m':quantity==='velocity'?'m/s':'—');
    const value=v=>v==null||!Number.isFinite(Number(v))?'—':fmt(Number(v),3);
    const total=s.total==null?s.total:Number(s.total)*totalFactor;
    const totalText=total==null?'—':value(total)+(s.total_unit?' '+s.total_unit:'');
    return {
      series:row.compact_label||row.role||'Series',
      unit,
      samples:Number.isFinite(s.valid_count)?String(s.valid_count):'—',
      min:value(scale(s.minimum)),
      max:value(scale(s.maximum)),
      average:value(scale(s.mean)),
      total:totalText,
    };
  }

  function graphStatisticsTrace(rows,domain=[0,.20]) {
    const data=rows.map(graphStatisticRow);
    return {
      type:'table',
      name:'Statistics',
      domain:{x:[0,1],y:domain},
      columnwidth:[2.1,.9,.8,1,1,1,1.25],
      header:{
        values:['Series','Unit','Native n','Min','Max','Average','Total'],
        align:['left','center','right','right','right','right','right'],
        fill:{color:'#f2f4f7'},
        line:{color:'#d9e1e8',width:1},
        font:{family:window.HydraDesign?.family||'"Inter", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',size:11,color:'#202221'},
        height:27,
      },
      cells:{
        values:[
          data.map(x=>x.series),data.map(x=>x.unit),data.map(x=>x.samples),data.map(x=>x.min),
          data.map(x=>x.max),data.map(x=>x.average),data.map(x=>x.total),
        ],
        align:['left','center','right','right','right','right','right'],
        fill:{color:'#ffffff'},
        line:{color:'#e4e9ed',width:1},
        font:{family:window.HydraDesign?.family||'"Inter", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',size:10.5,color:'#253746'},
        height:25,
      },
      hoverinfo:'skip',
    };
  }

  function graphTitle(fdvMode,observedEntries,modelEntries){
    const hasObserved=observedEntries.length>0,hasModel=modelEntries.length>0;
    const prefix=hasObserved&&hasModel?'Observed vs Simulated':hasModel?'Simulated':'Observed';
    if(fdvMode)return prefix+' — All';
    const quantity=String(observedEntries[0]?.quantity||modelEntries[0]?.quantity||'').toLowerCase();
    const label={depth:'Depth',level:'Level',flow:'Flow',velocity:'Velocity',rainfall:'Rainfall'}[quantity];
    return prefix+(label?' — '+label:'');
  }

  function renderGraphStatistics(rows,displayRange=null,rawRows=[]) {
    const target=$('graphStatistics');
    if(target){
      target.hidden=!rawRows.length;
      target.setAttribute('aria-hidden',rawRows.length?'false':'true');
      target.innerHTML=rawRows.length?'<details><summary>Raw source statistics (before exclusions)</summary><p>Visible window: '+esc(visibleClockLabel(displayRange))+'.</p>'+graphStatisticsHtml(rawRows)+'</details>':'';
    }
    const scaled=(row,key)=>{const value=row.statistics?.[key];if(value==null)return null;const factor=key==='total'?(row.totalFactor??row.factor??1):(row.factor||1);return Number(value)*factor;};
    const rain=rows.find(row=>String(row.statistics?.quantity||row.role).toLowerCase()==='rainfall');
    const flow=rows.find(row=>String(row.role).startsWith('Observed')&&String(row.statistics?.quantity||'').toLowerCase()==='flow')||
      rows.find(row=>String(row.statistics?.quantity||'').toLowerCase()==='flow');
    window.__ICM_WORKBENCH__.lastGraphStatistics=rows;
    window.__ICM_WORKBENCH__.lastGraphPeriodSummary={
      range:displayRange,
      rainfall_total_mm:rain?scaled(rain,'total'):null,
      flow_volume_m3:flow?scaled(flow,'total'):null,
    };
  }

  function renderTimeSeriesComparisonMetrics() {
    const panel=$('v2CalibrationMetrics'),target=$('v2CalibrationMetricsBody');
    if(!panel||!target)return;
    const hasObserved=Boolean(state.mapping.observed),hasModels=Boolean((state.mapping.models||[]).length);
    panel.hidden=!(hasObserved&&hasModels);
    if(panel.hidden){target.innerHTML='';return;}
    const currentSignature=comparisonInputSignature();
    const comparisons=state.comparisonSnapshot?.signature===currentSignature?(state.comparisons||[]):[];
    if(!comparisons.length){
      target.innerHTML='<div class="v2-empty"><strong>Applied analysis period · not current</strong><br>Earlier values are unavailable or stale. Calibration statistics calculate from the complete common series unless an analysis period has been explicitly set.</div>';
      return;
    }
    const metric=(metrics,key,unit='')=>{
      const value=metrics?.[key];
      if(value==null||!Number.isFinite(Number(value)))return '—';
      // Preserve the raw fit. Distinguish a residual below display precision from exact zero.
      const n=Number(value);
      const shown=n===0?'0':Math.abs(n)<0.00005?'≈0':fmt(n,4);
      return shown+(unit?' '+unit:'');
    };
    const rows=comparisons.map(entry=>{
      const scenario=entry.model?.item?sourceDisplayLabel(entry.model.item):'Model';
      const column=entry.model?.col||'series';
      const physical=comparisonPhysicalBasis(mappingObject(state.mapping.observed),entry.model);
      const modelKey=sourceKey(entry.model.id,entry.model.col);
      const label=physical.qualified?'<small>Engineer-declared site · '+esc(new Date(physical.site.review.reviewed_at).toLocaleDateString('en-GB'))+'</small>':
        '<small>Diagnostic · site unreviewed</small> <button type="button" class="btn quiet" data-calibration-readiness="'+esc(modelKey)+'">Review physical site</button>';
      const support=entry.result?.coverage;
      const period=support?.requested_start&&support?.requested_end?
        esc(support.requested_start)+' to '+esc(support.requested_end)+' · '+esc(String(support.supported_pairs??'—'))+' supported pairs · '+esc(String(support.common_support_seconds??'—'))+' s joint support':'Applied support unavailable';
      const heading='<tr><th scope="row"><strong>'+esc(scenario)+'</strong><br><small>'+esc(column)+'</small><br><small>'+period+'</small>'+
        (entry.result&&!entry.result.support_only?'<div>'+label+'</div>':'')+'</th>';
      if(!entry.result||entry.result.support_only){
        const reason=entry.error||entry.result?.reason||'No valid paired data';
        const modelKey=sourceKey(entry.model.id,entry.model.col);
        return heading+'<td colspan="9"><div class="calibration-reason">'+esc(reason)+' <button type="button" class="btn" data-calibration-readiness="'+esc(modelKey)+'">Review comparison basis</button></div></td></tr>';
      }
      const q=entry.result.metrics||{},unit=entry.result.comparison_unit||'';
      return heading+'<td>'+metric(q,'regression_r2')+'</td>'+
        '<td>'+metric(q,'regression_slope')+'</td>'+
        '<td>'+metric(q,'regression_intercept',unit)+'</td>'+
        '<td>'+metric(q,'rmse',unit)+'</td>'+
        '<td>'+metric(q,'mae',unit)+'</td>'+
        '<td>'+metric(q,'mean_bias',unit)+'</td>'+
        '<td>'+metric(q,'nse')+'</td>'+
        '<td>'+metric(q,'kge_2009')+'</td>'+
        '<td>'+metric(q,'correlation')+'</td></tr>';
    }).join('');
    target.innerHTML='<p class="muted"><strong>Applied analysis period</strong> · Independent of visible-window zoom; each row records its exact requested bounds and supported pairs.</p><div class="table-wrap" tabindex="0" role="region" aria-label="Model scenario diagnostics table"><table class="data-table"><thead><tr><th>Model scenario</th><th>Regression R²</th><th>Slope</th><th>Intercept</th><th>RMSE</th><th>MAE</th><th>Bias (M−O)</th><th>NSE</th><th>KGE</th><th>Pearson r</th></tr></thead><tbody>'+rows+'</tbody></table></div>';
    for(const button of target.querySelectorAll('[data-calibration-readiness]')){
      button.onclick=()=>diagnostic.dataComparisonReadiness?.open(button.dataset.calibrationReadiness);
    }
  }

  function timeSeriesRouteActive(){
    const route=window.__ICM_PRECISION_WORKBENCH__?.route?.();
    if(route)return route.workspace==='data'&&route.page==='time-series';
    const panel=$('tab-graph');
    return Boolean(panel&&!panel.hidden&&getComputedStyle(panel).display!=='none');
  }

  function cancelTimeSeriesComparisonTimer(invalidate=false) {
    if(ui.timeSeriesComparisonTimer){
      clearTimeout(ui.timeSeriesComparisonTimer);
      ui.timeSeriesComparisonTimer=null;
    }
    if(invalidate)ui.timeSeriesComparisonGeneration+=1;
  }

  function refreshTimeSeriesComparisonMetrics() {
    renderTimeSeriesComparisonMetrics();
    cancelTimeSeriesComparisonTimer(false);
    if(!timeSeriesRouteActive())return;
    if(!state.mapping.observed||!(state.mapping.models||[]).length){
      ui.timeSeriesComparisonSignature=null;
      ui.timeSeriesComparisonGeneration+=1;
      return;
    }
    const ensure=window.__ICM_WORKBENCH__.ensureTimeSeriesComparisonMetrics;
    if(typeof ensure!=='function')return;
    const signature=comparisonInputSignature();
    if(state.comparisonSnapshot?.signature===signature&&(state.comparisons||[]).length){
      ui.timeSeriesComparisonSignature=signature;
      renderTimeSeriesComparisonMetrics();
      return;
    }

    const target=$('v2CalibrationMetricsBody');
    ui.timeSeriesComparisonSignature=signature;

    // Never queue a second automatic comparison behind an older one. If the
    // analytical inputs changed while a comparison is running, mark the latest
    // generation as desired and let the current request finish; its completion
    // will schedule exactly one calculation for the newest signature.
    if(ui.timeSeriesComparisonPending){
      ui.timeSeriesComparisonGeneration+=1;
      if(target)target.innerHTML='<div class="v2-empty">Applied analysis period · not current. Finishing the earlier calculation before refreshing the latest inputs…</div>';
      return;
    }

    const generation=++ui.timeSeriesComparisonGeneration;
    if(target)target.innerHTML='<div class="v2-empty">Applied analysis period · not current. Calibration statistics will calculate automatically after the adaptive graph settles…</div>';

    // Automatic comparison is deliberately lower priority than the interactive
    // time-series graph. Every graph/zoom refresh cancels this timer. This keeps
    // full-series comparison work from entering the single authoritative Python
    // worker while adaptive display requests are still being refined.
    ui.timeSeriesComparisonTimer=setTimeout(()=>{
      ui.timeSeriesComparisonTimer=null;
      if(generation!==ui.timeSeriesComparisonGeneration||signature!==comparisonInputSignature()||ui.graphRefreshing||ui.graphTimer){
        if(generation===ui.timeSeriesComparisonGeneration&&timeSeriesRouteActive())refreshTimeSeriesComparisonMetrics();
        return;
      }
      if(target)target.innerHTML='<div class="v2-empty">Applied analysis period · recalculating; prior values are not current…</div>';
      let failed=false;
      const promise=Promise.resolve(ensure());
      const pending={signature,generation,promise};
      ui.timeSeriesComparisonPending=pending;
      promise
        .then(()=>{
          if(generation===ui.timeSeriesComparisonGeneration&&signature===comparisonInputSignature())renderTimeSeriesComparisonMetrics();
        })
        .catch(err=>{
          failed=true;
          if(generation===ui.timeSeriesComparisonGeneration)ui.timeSeriesComparisonSignature=null;
          if(generation===ui.timeSeriesComparisonGeneration&&signature===comparisonInputSignature()&&target){
            target.innerHTML='<div class="v2-empty">Applied analysis period · calibration statistics unavailable: '+esc(String(err?.message||err))+'</div>';
          }
        })
        .finally(()=>{
          if(ui.timeSeriesComparisonPending===pending)ui.timeSeriesComparisonPending=null;
          if(timeSeriesRouteActive()&&(generation!==ui.timeSeriesComparisonGeneration||signature!==comparisonInputSignature())){
            refreshTimeSeriesComparisonMetrics();
          }
        });
    },500);
  }
  window.__ICM_WORKBENCH__.renderTimeSeriesComparisonMetrics=renderTimeSeriesComparisonMetrics;
  // Adopt/clear period changes input controls synchronously. Withdraw the
  // previous table immediately, rather than waiting for the graph redraw.
  document.addEventListener('change',event=>{
    if(['analysisStart','analysisEnd','gapInput','offsetInput'].includes(event.target?.id)||event.target?.closest?.('#exclusionRows'))
      renderTimeSeriesComparisonMetrics();
  });
  window.addEventListener('icm:route-changed',event=>{
    const detail=event?.detail||{};
    if(detail.workspace==='data'&&detail.page==='time-series')refreshTimeSeriesComparisonMetrics();
    else cancelTimeSeriesComparisonTimer(true);
  });

  diagnostic.invalidateWorkspaceGraph=()=>{
    clearTimeout(ui.graphTimer);ui.graphTimer=null;
    ui.graphGeneration++;ui.graphRefreshing=false;ui.graphRange=null;
    ui.pointGeneration=(ui.pointGeneration||0)+1;
    cancelTimeSeriesComparisonTimer(true);
    ui.timeSeriesComparisonSignature=null;
  };

  async function v2DrawGraph(range=ui.graphRange,options={}) {
    window.ICMFastPath?.disconnectPreviewHover?.();
    if (!state.mapping.observed && !(state.mapping.models||[]).length && !state.mapping.rain) {
      globalThis.Plotly?.purge('timeChart');
      updatePointNavigator([],[]);syncChartExport();
      return;
    }
    const generation=++ui.graphGeneration;
    syncChartExport();
    cancelTimeSeriesComparisonTimer(true);
    ui.graphRefreshing=true;
    const interruptBackground=window.__ICM_WORKBENCH__?.interruptBackgroundComparison;
    if(typeof interruptBackground==='function'){
      await interruptBackground('Interactive time-series graph refresh');
      if(generation!==ui.graphGeneration)return;
    }
    const pointCounts={};
    try{
      await loadVendorScript('Plotly');
      if(generation!==ui.graphGeneration)return;
      let observedSources=observedGraphSeries();
      const sourceFdvMode=observedSources.length>=2;
      if(ui.channelMode!=='combined')observedSources=observedSources.filter(source=>String(source.quantity||mappedQuantity(source.key)).toLowerCase()===ui.channelMode);
      const fdvMode=sourceFdvMode&&ui.channelMode==='combined';
      const selectedObserved=mappingObject(state.mapping.observed);
      const selectedQuantity=String(selectedObserved?seriesQuantity(selectedObserved.item,selectedObserved.col):'').toLowerCase();
      const observedEntries=[],modelEntries=[];
      const canonical=['flow','depth','level','velocity'];

      for(let observedIndex=0;observedIndex<observedSources.length;observedIndex+=1){
        const source=observedSources[observedIndex],obs=await v2SeriesFor(source.key,range,'observed');
        if(!obs||generation!==ui.graphGeneration)return;
        const quantity=String(seriesQuantity(obs.item,obs.col)||source.quantity||selectedQuantity||'value').toLowerCase();
        pointCounts[observedIndex===0?'observed':`observed_${quantity||observedIndex+1}`]={
          raw:obs.data.raw_count,shown:obs.data.display_count,native:obs.data.native_resolution,topology:obs.data.topology_exceeds_budget
        };
        observedEntries.push({source:obs,quantity});
      }

      let modelIndex=0;
      for(const selectedModel of modelGraphSeries()){
        const key=selectedModel.key;
        if(ui.channelMode!=='combined'&&selectedModel.item.parsed?.format==='fdv_ascii'&&selectedModel.quantity!==ui.channelMode)continue;
        const model=await v2SeriesFor(key,range,'model');
        if(!model||generation!==ui.graphGeneration)return;
        let quantity=String(seriesQuantity(model.item,model.col)||'').toLowerCase();
        if(fdvMode&&!canonical.includes(quantity)&&canonical.includes(selectedQuantity))quantity=selectedQuantity;
        pointCounts[`model_${modelIndex+1}`]={
          raw:model.data.raw_count,shown:model.data.display_count,native:model.data.native_resolution,topology:model.data.topology_exceeds_budget
        };
        modelEntries.push({source:model,quantity,index:selectedModel.index,key:selectedModel.mappingKey});
        modelIndex+=1;
      }

      let rainEntry=null;
      if(state.mapping.rain){
        const rain=await v2SeriesFor(state.mapping.rain,range,'rain');
        if(rain&&generation===ui.graphGeneration){
          const factor=Number($('rainFactor').value||1);
          rainEntry={source:rain,factor,unit:seriesUnit(rain.item,rain.col)||null,values:rain.data.value.map(v=>v==null?null:Number(v)*factor)};
          pointCounts.rainfall={
            raw:rain.data.raw_count,shown:rain.data.display_count,native:rain.data.native_resolution,topology:rain.data.topology_exceeds_budget
          };
        }
      }

      const panelQuantities=new Set([...observedEntries,...modelEntries].map(x=>String(x.quantity||'').toLowerCase()).filter(q=>canonical.includes(q)));
      const multiPanelMode=fdvMode||panelQuantities.size>1;
      const displayUnitForQuantity=quantity=>{
        const representative=observedEntries.find(x=>x.quantity===quantity)?.source||modelEntries.find(x=>x.quantity===quantity)?.source;
        return representative?seriesDisplayUnit(representative.item,representative.col):null;
      };
      const displayFactorForQuantity=quantity=>canonicalToDisplayFactor(quantity,displayUnitForQuantity(quantity));
      const scaledValues=(values,factor)=>factor===1?values:values.map(value=>value==null?null:Number(value)*factor);
      const statisticRows=[],rawStatisticRows=[];
      const addStat=(role,entry,factor=1,unit=null,totalFactor=1)=>{
        const label=compactGraphRole(role,entry.item,entry.col);
        if(entry.data.assessment_statistics){
          rawStatisticRows.push({role,compact_label:label+' · raw',label:seriesLabel(entry.item,entry.col),statistics:entry.data.statistics,factor,unit,totalFactor});
          statisticRows.push({role,compact_label:label+' · assessed',label:seriesLabel(entry.item,entry.col),statistics:entry.data.assessment_statistics,factor,unit,totalFactor});
        }else statisticRows.push({role,compact_label:label,label:seriesLabel(entry.item,entry.col),statistics:entry.data.statistics,factor,unit,totalFactor});
      };
      if(multiPanelMode){
        for(const quantity of canonical){
          const factor=displayFactorForQuantity(quantity),unit=displayUnitForQuantity(quantity);
          for(const item of observedEntries.filter(x=>x.quantity===quantity))addStat('Observed',item.source,factor,unit,1);
          for(const item of modelEntries.filter(x=>x.quantity===quantity))addStat(`Model ${item.index+1}`,item.source,factor,unit,1);
        }
        if(rainEntry)addStat('Rainfall',rainEntry.source,rainEntry.factor,rainEntry.unit,rainEntry.factor);
      }else{
        const quantity=String((observedEntries[0]||modelEntries[0])?.quantity||'').toLowerCase();
        const factor=displayFactorForQuantity(quantity),unit=displayUnitForQuantity(quantity);
        for(const item of observedEntries)addStat('Observed',item.source,factor,unit,1);
        for(const item of modelEntries)addStat(`Model ${item.index+1}`,item.source,factor,unit,1);
        if(rainEntry)addStat('Rainfall',rainEntry.source,rainEntry.factor,rainEntry.unit,rainEntry.factor);
      }

      const plottedRange=plottedTimestampRange(observedEntries,modelEntries,rainEntry);
      const displayRange=range?.length===2?range:plottedRange;
      const traceType=timeGraphTraceType;
      const colourFor=q=>q==='flow'?($('observedFlowColour')?.value||$('obsColor').value):q==='depth'?($('observedDepthColour')?.value||$('obsColor').value):q==='velocity'?($('observedVelocityColour')?.value||$('obsColor').value):$('obsColor').value;
      const observedThreshold=nullableNumber($('obsThreshold').value);
      const modelThreshold=nullableNumber($('modelThreshold').value);
      const statsDomain=[0,.20],statsTop=.20,plotBottom=.285,axisPosition=.27;
      const rainBottom=.865,hydraulicTop=rainEntry?.805:1;
      const rainfallAxisTitle=rainEntry?.unit?'Rainfall ('+rainEntry.unit+')':'Rainfall (unit unresolved)';
      let traces=[],layout,panelOrder=[];

      const commonLayout={
        template:'plotly_white',...(window.HydraDesign?.chartLayout()||{}),
        title:{text:options.title||graphTitle(multiPanelMode,observedEntries,modelEntries),x:.01,xanchor:'left',font:{size:18,color:'#202221'}},
        margin:{l:86,r:42,t:106,b:38},
        hovermode:'x unified',
        hoversubplots:'axis',
        dragmode:ui.exclusionCapture?'select':'zoom',
        selectdirection:'h',
        legend:{orientation:'h',y:1.025,x:1,xanchor:'right',yanchor:'bottom',font:{size:11},traceorder:'normal',groupclick:'togglegroup'},
        xaxis:{title:null,autorange:!displayRange,showgrid:false,zeroline:false,anchor:'free',position:axisPosition,side:'bottom',rangeslider:{visible:false},automargin:true,tickfont:{size:10,color:'#626660'},showspikes:!multiPanelMode,spikemode:'across',spikesnap:'cursor',spikedash:'dot',spikethickness:1,spikecolor:'#9fb0bd'},
        annotations:[...v2GraphAnnotations(),{xref:'paper',x:.5,yref:'paper',y:statsTop+.018,text:'<b>Visible-window statistics</b> · '+esc(visibleClockLabel(displayRange)),showarrow:false,xanchor:'center',yanchor:'bottom',font:{size:11,color:'#202221'}}],
        uirevision:'icm-reference-plot-v2',
        paper_bgcolor:'#fcfcfc',plot_bgcolor:'#fcfcfc',
      };
      if(displayRange?.length===2){commonLayout.xaxis.range=displayRange;commonLayout.xaxis.autorange=false;}

      if(multiPanelMode){
        const available=new Set([...observedEntries,...modelEntries].map(x=>x.quantity).filter(q=>canonical.includes(q)));
        const hydraulicPanels=canonical.filter(q=>available.has(q));
        panelOrder=[...(rainEntry?['rainfall']:[]),...hydraulicPanels];
        const hydGap=hydraulicPanels.length>1?.025:0;
        const share=hydraulicPanels.length?(hydraulicTop-plotBottom-hydGap*(hydraulicPanels.length-1))/hydraulicPanels.length:(hydraulicTop-plotBottom);
        const axisByPanel={},panelDomains={},panelDecorations=[];
        layout={...commonLayout,height:Number(options.height)||1005,bargap:0};
        let top=hydraulicTop;
        hydraulicPanels.forEach((panel,index)=>{
          const bottom=Math.max(plotBottom,top-share);
          const n=(rainEntry?2:1)+index,axisKey=n===1?'yaxis':`yaxis${n}`,axisRef=n===1?'y':`y${n}`;
          axisByPanel[panel]=axisRef;panelDomains[panel]=[bottom,top];
          const representative=observedEntries.find(x=>x.quantity===panel)?.source||modelEntries.find(x=>x.quantity===panel)?.source;
          const unit=displayUnitForQuantity(panel)|| (representative?seriesUnit(representative.item,representative.col):null);
          const reference=representative&&panel==='level'?seriesReference(representative.item,representative.col):null;
          const label={flow:'Flow',depth:'Depth',level:'Level',velocity:'Velocity'}[panel]||panel;
          const defaultUnit={flow:'m³/s',depth:'m',level:'m',velocity:'m/s'}[panel]||'';
          const title=label+' ('+(unit||defaultUnit)+')'+(reference?' · '+reference:'');
          layout[axisKey]={title:{text:title,standoff:10},domain:[bottom,top],anchor:'x',showgrid:true,gridcolor:'#e4e5e3',gridwidth:1,zeroline:false,automargin:true,tickfont:{size:10,color:'#626660'},titlefont:{size:11,color:'#202221'},ticks:'outside',ticklen:3,tickcolor:'#9fb0bd'};
          layout.annotations.push({xref:'paper',x:.5,yref:'paper',y:top,text:'<b>'+title.replace(/ \(.+\)$/,'')+'</b>',showarrow:false,xanchor:'center',yanchor:'bottom',font:{size:11,color:'#202221'}});
          if(index>0){const separator=Math.min(1,top+hydGap/2);panelDecorations.push({type:'line',xref:'paper',x0:0,x1:1,yref:'paper',y0:separator,y1:separator,line:{color:'#dfe7ec',width:1},layer:'below'});}
          top=bottom-hydGap;
        });
        if(rainEntry){
          axisByPanel.rainfall='y';
          panelDomains.rainfall=[rainBottom,1];
          layout.yaxis={title:{text:rainfallAxisTitle,standoff:10},domain:[rainBottom,1],anchor:'x',range:[rainfallMaximum(rainEntry.values),0],showgrid:true,gridcolor:'#e4e5e3',showline:true,linecolor:'#a8b7c4',linewidth:1,ticks:'outside',tickcolor:'#a8b7c4',zeroline:false,automargin:true,tickfont:{size:10,color:'#626660'},titlefont:{size:11,color:'#202221'}};
          layout.annotations.push({xref:'paper',x:.5,yref:'paper',y:1,text:'<b>Rainfall</b>',showarrow:false,xanchor:'center',yanchor:'bottom',font:{size:11,color:'#202221'}});
          traces.push({x:rainEntry.source.data.timestamp,y:rainEntry.values,name:'Rainfall',uid:traceUid('rainfall',rainEntry.source.item.id,rainEntry.source.col),legendgroup:'rainfall',type:traceType(rainEntry.source.data),mode:'lines',connectgaps:false,yaxis:'y',line:{color:$('rainColor').value,width:1},hovertemplate:'%{x}<br>Rainfall %{y:.3f} '+(rainEntry.unit||'unit unresolved')+'<extra></extra>'});
        }
        for(const quantity of canonical){
          const axis=axisByPanel[quantity];if(!axis)continue;
          const factor=displayFactorForQuantity(quantity),unit=displayUnitForQuantity(quantity)||'';
          for(const item of observedEntries.filter(x=>x.quantity===quantity)){
            const d=item.source.data;
            traces.push({x:d.timestamp,y:scaledValues(d.value,factor),name:`Observed ${quantity}`,uid:traceUid('observed',item.source.item.id,item.source.col),legendgroup:'observed',type:traceType(d),mode:'lines',connectgaps:false,line:{color:colourFor(quantity),width:quantity==='depth'?1.8:1.5},yaxis:axis,hovertemplate:'%{x}<br>'+quantity.charAt(0).toUpperCase()+quantity.slice(1)+' %{y:.4g} '+unit+'<extra></extra>'});
          }
          for(const item of modelEntries.filter(x=>x.quantity===quantity)){
            const d=item.source.data;
            traces.push({x:d.timestamp,y:scaledValues(d.value,factor),name:`Model ${item.index+1} · ${item.source.col}`,uid:traceUid('model',item.source.item.id,item.source.col),legendgroup:'model:'+item.source.item.id,meta:item.source.item.displayName,type:traceType(d),mode:'lines',connectgaps:false,line:{color:state.modelColours[item.key]||palette[item.index%palette.length],width:1.6},yaxis:axis,hovertemplate:'%{x}<br>'+quantity.charAt(0).toUpperCase()+quantity.slice(1)+' %{y:.4g} '+unit+'<extra></extra>'});
          }
        }
        const {observed:observedThresholdSeries,model:activeModelThresholdSeries}=
          plottedThresholds(observedGraphSeries(),modelGraphSeries());
        const observedThresholdQuantity=observedThresholdSeries?String(seriesQuantity(observedThresholdSeries.item,observedThresholdSeries.col)||'').toLowerCase():'';
        const modelThresholdQuantity=activeModelThresholdSeries?String(seriesQuantity(activeModelThresholdSeries.item,activeModelThresholdSeries.col)||'').toLowerCase():'';
        const observedThresholdAxis=axisByPanel[observedThresholdQuantity]||null;
        const modelThresholdAxis=axisByPanel[modelThresholdQuantity]||null;
        const showObserved=Boolean(observedThresholdAxis&&$('showGraphObsThreshold')?.checked!==false&&observedThreshold!==null);
        const showModel=Boolean(modelThresholdAxis&&$('showGraphModelThreshold')?.checked!==false&&modelThreshold!==null);
        const coincident=showObserved&&showModel&&observedThresholdAxis===modelThresholdAxis&&Math.abs(Number(observedThreshold)-Number(modelThreshold))<=1e-12;
        layout.shapes=[...panelDecorations,...v2GraphShapes(null,{observedAxis:observedThresholdAxis,modelAxis:modelThresholdAxis,showObserved,showModel,plotBottom,observedFactor:displayFactorForQuantity(observedThresholdQuantity),modelFactor:displayFactorForQuantity(modelThresholdQuantity)})];
        if(coincident)traces.push({x:[null],y:[null],mode:'lines',name:'Observed + model '+observedThresholdQuantity+' threshold',hoverinfo:'skip',showlegend:true,yaxis:observedThresholdAxis,line:{color:$('threshold1Color').value,width:2.5,dash:'dash'}});
        else{
          if(showObserved)traces.push({x:[null],y:[null],mode:'lines',name:$('threshold1Label').value||'Observed / EDM depth / level threshold',hoverinfo:'skip',showlegend:true,yaxis:observedThresholdAxis,line:{color:$('threshold1Color').value,width:2.5,dash:'dash'}});
          if(showModel)traces.push({x:[null],y:[null],mode:'lines',name:$('threshold2Label').value||'Model depth / level threshold',hoverinfo:'skip',showlegend:true,yaxis:modelThresholdAxis,line:{color:$('threshold2Color').value,width:2.5,dash:'dash'}});
        }
        traces.push(graphStatisticsTrace(statisticRows,statsDomain));
        window.__ICM_WORKBENCH__.lastPanelDomains=panelDomains;
      }else{
        const obs=observedEntries[0],primary=obs||modelEntries[0],quantity=String(primary?.quantity||'').toLowerCase();
        const rainfallOnly=!primary&&Boolean(rainEntry);
        panelOrder=rainfallOnly?['rainfall']:[...(rainEntry?['rainfall']:[]),quantity||'hydraulic'];
        layout={...commonLayout,height:Number(options.height)||(rainfallOnly?720:850),bargap:0};
        const hydDomain=[plotBottom,hydraulicTop];
        const primaryUnit=primary?(displayUnitForQuantity(quantity)||seriesUnit(primary.source.item,primary.source.col)):null;
        const primaryDisplayFactor=displayFactorForQuantity(quantity);
        const primaryReference=primary?seriesReference(primary.source.item,primary.source.col):null;
        const quantityTitle=quantity?quantity.charAt(0).toUpperCase()+quantity.slice(1):(primary?.source?.col||'Value');
        const hydraulicAxisTitle=quantityTitle+(primaryUnit?' ('+primaryUnit+')':'')+(quantity==='level'&&primaryReference?' · '+primaryReference:'');
        layout.yaxis=rainfallOnly
          ?{title:{text:rainfallAxisTitle,standoff:10},domain:[plotBottom,1],anchor:'x',range:[rainfallMaximum(rainEntry.values),0],showgrid:true,gridcolor:'#e4e5e3',showline:true,linecolor:'#a8b7c4',linewidth:1,ticks:'outside',tickcolor:'#a8b7c4',zeroline:false,automargin:true}
          :{title:{text:hydraulicAxisTitle,standoff:10},domain:hydDomain,anchor:'x',showgrid:true,gridcolor:'#e4e5e3',zeroline:false,automargin:true};
        if(obs){
          traces.push({x:obs.source.data.timestamp,y:scaledValues(obs.source.data.value,primaryDisplayFactor),name:'Observed '+(quantity?quantity.charAt(0).toUpperCase()+quantity.slice(1):obs.source.col),uid:traceUid('observed',obs.source.item.id,obs.source.col),legendgroup:'observed',type:traceType(obs.source.data),mode:'lines',connectgaps:false,line:{color:$('obsColor').value,width:2.2},yaxis:'y',hovertemplate:'%{x}<br>%{y:.4g} '+(primaryUnit||'')+'<extra></extra>'});
        }
        for(const item of modelEntries){
          traces.push({x:item.source.data.timestamp,y:scaledValues(item.source.data.value,primaryDisplayFactor),name:`Simulated: ${item.source.col}`,uid:traceUid('model',item.source.item.id,item.source.col),legendgroup:'model:'+item.source.item.id,meta:item.source.item.displayName,type:traceType(item.source.data),mode:'lines',connectgaps:false,line:{color:state.modelColours[item.key]||palette[item.index%palette.length],width:2},yaxis:'y',hovertemplate:'%{x}<br>%{y:.4g} '+(primaryUnit||'')+'<extra></extra>'});
        }
        if(primary)layout.annotations.push({xref:'paper',x:.5,yref:'paper',y:hydraulicTop,text:'<b>'+(quantity?quantity.charAt(0).toUpperCase()+quantity.slice(1):'Hydraulic')+'</b>',showarrow:false,xanchor:'center',yanchor:'bottom',font:{size:11,color:'#202221'}});
        if(rainEntry){
          if(!rainfallOnly){
            layout.yaxis2={title:{text:rainfallAxisTitle,standoff:10},domain:[rainBottom,1],anchor:'x',range:[rainfallMaximum(rainEntry.values),0],showgrid:true,gridcolor:'#e4e5e3',showline:true,linecolor:'#a8b7c4',linewidth:1,ticks:'outside',tickcolor:'#a8b7c4',zeroline:false,automargin:true};
          }
          layout.annotations.push({xref:'paper',x:.5,yref:'paper',y:1,text:'<b>Rainfall</b>',showarrow:false,xanchor:'center',yanchor:'bottom',font:{size:11,color:'#202221'}});
          traces.push({x:rainEntry.source.data.timestamp,y:rainEntry.values,name:'Rainfall',uid:traceUid('rainfall',rainEntry.source.item.id,rainEntry.source.col),legendgroup:'rainfall',type:traceType(rainEntry.source.data),mode:'lines',connectgaps:false,yaxis:rainfallOnly?'y':'y2',line:{color:$('rainColor').value,width:1},hovertemplate:'%{x}<br>Rainfall %{y:.3f} '+(rainEntry.unit||'unit unresolved')+'<extra></extra>'});
        }
        // ICM HYD exports commonly describe the vertical hydraulic series as
        // "level" rather than "depth". Both belong to the same threshold-bearing
        // hydraulic axis; flow and velocity remain ineligible. Model-only
        // depth/level review is valid even when no observed series is mapped.
        const singleDepth=isThresholdQuantity(quantity);
        const selected=plottedThresholds(observedGraphSeries(),modelGraphSeries());
        const hasObservedDepth=Boolean(obs&&selected.observed)&&isThresholdQuantity(obs.quantity);
        const hasDepthModel=Boolean(selected.model)&&modelEntries.some(x=>isThresholdQuantity(x.quantity));
        const showObserved=hasObservedDepth&&$('showGraphObsThreshold')?.checked!==false&&observedThreshold!==null;
        const showModel=hasDepthModel&&$('showGraphModelThreshold')?.checked!==false&&modelThreshold!==null;
        const coincident=showObserved&&showModel&&Math.abs(Number(observedThreshold)-Number(modelThreshold))<=1e-12;
        const thresholdQuantityLabel=quantity==='level'?'level':'depth';
        layout.shapes=v2GraphShapes(singleDepth?'y':null,{showObserved,showModel,plotBottom,observedFactor:primaryDisplayFactor,modelFactor:primaryDisplayFactor});
        if(coincident)traces.push({x:[null],y:[null],mode:'lines',name:`Observed + model ${thresholdQuantityLabel} threshold`,hoverinfo:'skip',showlegend:true,yaxis:'y',line:{color:$('threshold1Color').value,width:2.5,dash:'dash'}});
        else{
          if(showObserved)traces.push({x:[null],y:[null],mode:'lines',name:$('threshold1Label').value||'Observed / EDM depth / level threshold',hoverinfo:'skip',showlegend:true,yaxis:'y',line:{color:$('threshold1Color').value,width:2.5,dash:'dash'}});
          if(showModel)traces.push({x:[null],y:[null],mode:'lines',name:$('threshold2Label').value||'Model depth / level threshold',hoverinfo:'skip',showlegend:true,yaxis:'y',line:{color:$('threshold2Color').value,width:2.5,dash:'dash'}});
        }
        traces.push(graphStatisticsTrace(statisticRows,statsDomain));
        window.__ICM_WORKBENCH__.lastPanelDomains=null;
      }

      // Preserve user zoom/legend state only while the mapped graph identity and
      // subplot topology are stable. Rainfall/source removal can renumber y-axes;
      // carrying state across that structural change would be misleading.
      const graphIdentity=JSON.stringify({
        observed:state.mapping.observed||null,
        models:[...(state.mapping.models||[])],
        rain:state.mapping.rain||null,
        channel:ui.channelMode,
        panels:panelOrder,
      });
      layout.uirevision='icm-reference-plot-v2:'+graphIdentity;
      layout.legend={...(layout.legend||{}),uirevision:layout.uirevision};
      // Preserve the user's X zoom and legend choices, but recalculate the
      // inverted rainfall axis for each visible window. Plotly otherwise keeps
      // an earlier Y range because the graph-level uirevision is unchanged.
      if(rainEntry){
        const rainAxis=multiPanelMode||!observedEntries.length&&!modelEntries.length?'yaxis':'yaxis2';
        if(layout[rainAxis])layout[rainAxis].uirevision=layout.uirevision+':rain:'+JSON.stringify(displayRange)+':'+rainfallMaximum(rainEntry.values);
      }
      const chartNode=$('timeChart');
      if(chartNode&&chartNode.__v2GraphIdentity===graphIdentity&&Array.isArray(chartNode.data)){
        const previousVisibility=new Map(
          chartNode.data.filter(trace=>trace?.uid).map(trace=>[trace.uid,trace.visible])
        );
        for(const trace of traces){
          if(!trace?.uid||!previousVisibility.has(trace.uid))continue;
          const visible=previousVisibility.get(trace.uid);
          if(visible!==undefined)trace.visible=visible;
        }
      }
      if(chartNode){chartNode.style.height=layout.height+'px';chartNode.style.minHeight=layout.height+'px';}
      ui.suppressRelayout=true;
      try{
        chartNode.__clearHydraulicClock?.();
        if(multiPanelMode)for(const trace of traces){
          if(!trace.x?.length||trace.x[0]==null)continue;
          delete trace.hovertemplate;
          trace.hoverinfo='none'; // Keep Plotly point clicks, suppress independent nearest-point labels.
        }
        await Plotly.react('timeChart',traces,layout,plotConfig(graphTitle(multiPanelMode,observedEntries,modelEntries),{modeBarButtonsToAdd:timeGraphModebarButtons(),modeBarButtonsToRemove:['select2d','lasso2d']}));
        if(chartNode)chartNode.__v2GraphIdentity=graphIdentity;
      }finally{
        ui.suppressRelayout=false;
      }
      const exactSources=[];
      for(const entry of observedEntries){const quantity=entry.quantity;exactSources.push({uid:traceUid('observed',entry.source.item.id,entry.source.col),key:entry.source.key||sourceKey(entry.source.item.id,entry.source.col),role:'observed',factor:displayFactorForQuantity(quantity),unit:displayUnitForQuantity(quantity)||'unit unresolved'});}
      for(const entry of modelEntries){const quantity=entry.quantity;exactSources.push({uid:traceUid('model',entry.source.item.id,entry.source.col),key:sourceKey(entry.source.item.id,entry.source.col),role:'model',factor:displayFactorForQuantity(quantity),unit:displayUnitForQuantity(quantity)||'unit unresolved'});}
      if(rainEntry)exactSources.push({uid:traceUid('rainfall',rainEntry.source.item.id,rainEntry.source.col),key:state.mapping.rain,role:'rain',factor:rainEntry.factor,unit:rainEntry.unit||'unit unresolved'});
      const unitsByTrace=new Map(exactSources.map(source=>[source.uid,source.unit]));
      linkHydraulicClock(chartNode,multiPanelMode?traces.map(t=>unitsByTrace.get(t.uid)):null);
      updatePointNavigator(traces,exactSources);
      wireAdaptiveZoom();
      wireGraphInteractions();
      if(generation!==ui.graphGeneration)return;
      ui.graphRange=range;
      ui.graphExportGeneration=generation;ui.graphExportAppliedBounds=JSON.stringify(analysisBounds());
      window.__ICM_WORKBENCH__.lastGraphPointCounts=pointCounts;
      window.__ICM_WORKBENCH__.lastGraphRange=range;
      window.__ICM_WORKBENCH__.lastGraphMode=fdvMode?'fdv-multi-variable':multiPanelMode?'multi-quantity':'single-series';
      window.__ICM_WORKBENCH__.lastPanelOrder=panelOrder;
      renderGraphStatistics(statisticRows,displayRange,rawStatisticRows);
      updateThresholdRangeStatus(observedEntries,modelEntries);
      refreshTimeSeriesComparisonMetrics();
      const density=$('graphDensity');
      if(density){
        const native=Object.values(pointCounts).every(x=>x.native),shown=Object.values(pointCounts).reduce((sum,x)=>sum+(x.shown||0),0),raw=Object.values(pointCounts).reduce((sum,x)=>sum+(x.raw||0),0);
        density.innerHTML=`<strong>${native?'Native resolution':'Adaptive display'} · ${shown.toLocaleString()} / ${raw.toLocaleString()} points across plotted series</strong>${native?'Every available timestep in the visible window is plotted; the statistics table gives native counts per series.':'Zoom further to progressively refine the visible window toward native source detail.'}`;
      }
    }finally{
      // A stale draw must never mark the graph idle while a newer generation is
      // still fetching or painting. That false-idle window previously allowed
      // relayout events and background calibration to supersede the live draw.
      if(generation===ui.graphGeneration){ui.graphRefreshing=false;syncChartExport();}
    }
  }

  function relayoutRange(event) {
    if (!event) return undefined;
    if (event['xaxis.autorange'] === true) return null;
    if (Array.isArray(event['xaxis.range']) && event['xaxis.range'].length === 2) return event['xaxis.range'];
    if (event['xaxis.range[0]'] !== undefined && event['xaxis.range[1]'] !== undefined) return [event['xaxis.range[0]'],event['xaxis.range[1]']];
    return undefined;
  }

  function adaptiveZoomRelayout(event) {
    // Plotly.react can emit relayout events while the workbench is replacing
    // display traces. Those are implementation-side redraws, not a user's
    // analytical viewport change, and must not overwrite a pending zoom.
    if(ui.suppressRelayout||ui.graphRefreshing||ui.graphActionBusy)return;
    const range = relayoutRange(event);
    if (range === undefined) return;
    ui.graphRange = range;
    ++ui.graphGeneration;
    cancelTimeSeriesComparisonTimer(true);
    clearTimeout(ui.graphTimer);
    ui.graphTimer = setTimeout(() => {
      ui.graphTimer=null;
      void v2DrawGraph(range).catch(err=>{
        showError('mappingStatus',err?.message||err);
        setGraphInteractionStatus('Adaptive display refresh failed. The previous graph has been retained.','warn');
      });
    }, 220);
  }

  function wireAdaptiveZoom() {
    const chart = $('timeChart');
    if (!chart || typeof chart.on!=='function') return;
    // Plotly.purge removes Plotly event subscriptions but does not guarantee
    // removal of arbitrary DOM properties. Rebind deterministically after each
    // react so a stale marker can never leave zoom refinement disconnected.
    const previous=chart.__v2AdaptiveZoomHandler;
    if(previous&&typeof chart.removeListener==='function'){
      try{chart.removeListener('plotly_relayout',previous);}catch{}
    }
    chart.__v2AdaptiveZoomHandler=adaptiveZoomRelayout;
    chart.on('plotly_relayout',adaptiveZoomRelayout);
  }

  function scheduleGraphRedraw(delay=120) {
    if ((!state.mapping.observed && !(state.mapping.models||[]).length && !state.mapping.rain) || !$('timeChart')) return;
    clearTimeout(ui.graphTimer);
    cancelTimeSeriesComparisonTimer(true);
    ui.graphTimer = setTimeout(() => {
      ui.graphTimer=null;
      void v2DrawGraph(ui.graphRange).catch(err=>{
        showError('mappingStatus',err?.message||err);
        setGraphInteractionStatus('Graph refresh failed. The previous graph has been retained.','warn');
      });
    }, delay);
  }

  function annualRows(result) {
    return result?.yearly_summary || [];
  }

  const spillMonths=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  function spillMonthlyGrid(results,field,comparison=false){
    const years=[...new Set(results.flatMap(([,r])=>(r?.monthly_summary||[]).map(x=>Number(x.year))))].sort((a,b)=>a-b);
    if(!years.length)return '<div class="v2-empty">No assessed months.</div>';
    const rows=years.flatMap(year=>results.map(([label,result])=>{
      const months=new Map((result?.monthly_summary||[]).filter(x=>Number(x.year)===year).map(x=>[Number(x.month),x]));
      return `<tr><th scope="row">${year} · ${esc(label)}</th>${spillMonths.map((_,i)=>{
        const row=months.get(i+1),value=row?.[field];
        let title=row?String(row.count_status||''):'Outside assessment period',rag=null;
        if(comparison){
          const other=(results[0][1]?.monthly_summary||[]).find(x=>Number(x.year)===year&&Number(x.month)===i+1);
          const model=(results[1][1]?.monthly_summary||[]).find(x=>Number(x.year)===year&&Number(x.month)===i+1);
          const support=spillPeriodSupport(other,model,results[0][1],results[1][1]);
          title=support.reason;
          if(label==='Modelled'&&support.comparable)rag=spillDeviationRag(other?.[field],model?.[field]);
        }
        return `<td class="${rag?.rag?'spill-month-'+rag.rag.toLowerCase():''}" title="${esc(title)}">${row&&value!=null?fmt(value,field==='spill_count'?0:2):'—'}${rag?.rag?`<small>${esc(rag.rag)}</small>`:''}</td>`;
      }).join('')}</tr>`;
    })).join('');
    return '<div class="table-wrap spill-month-grid" tabindex="0" role="region" aria-label="Monthly spill evidence table"><table class="data-table"><thead><tr><th>Year / series</th>'+spillMonths.map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody>'+rows+'</tbody></table></div>';
  }
  function annualTable(result) {
    if (!result) return '<div class="v2-empty">Not calculated for this dataset.</div>';
    const rows=annualRows(result);
    const annual=rows.length?'<div class="table-wrap spill-year-summary" tabindex="0" role="region" aria-label="Annual spill evidence table"><table class="data-table"><thead><tr><th>Year</th><th>12/24 count</th><th>Duration (h)</th></tr></thead><tbody>'+rows.map(x=>`<tr title="${esc(x.count_status||'')}"><td>${x.year}</td><td>${fmt(x.spill_count,0)}</td><td>${fmt(x.duration_hours,2)}</td></tr>`).join('')+'</tbody></table></div>':'<div class="v2-empty">No assessed calendar years.</div>';
    return '<div class="v2-yearly-title"><h4>Yearly spill summary</h4></div>'+annual+'<details class="v2-monthly-detail"><summary>Monthly detail</summary><h4>12/24 spill count</h4>'+spillMonthlyGrid([['Count',result]],'spill_count')+'<h4>Spill duration (h)</h4>'+spillMonthlyGrid([['Duration',result]],'duration_hours')+'</details>';
  }

  function spillDeviationRag(observed,model){
    const o=Number(observed),m=Number(model);
    if(observed==null||model==null||!Number.isFinite(o)||!Number.isFinite(m)||o<0||m<0)return {deviation:null,rag:null,label:'Not comparable'};
    if(o===0&&m===0)return {deviation:0,rag:'Green',label:'0.0%'};
    if(o===0)return {deviation:Infinity,rag:'Red',label:'∞'};
    const deviation=Math.abs(m-o)/Math.abs(o)*100;
    const rag=deviation<=5?'Green':deviation<=10?'Amber':'Red';
    return {deviation,rag,label:fmt(deviation,1)+'%'};
  }
  function spillSupport(result){
    if(!result)return null;
    const hours=(hourKey,secondKey)=>{
      const h=result?.[hourKey];if(h!=null&&Number.isFinite(Number(h)))return Number(h);
      const s=result?.[secondKey];return s!=null&&Number.isFinite(Number(s))?Number(s)/3600:null;
    };
    return {valid:hours('valid_hours','valid_seconds'),unknown:hours('unknown_hours','unknown_seconds'),excluded:hours('excluded_hours','excluded_seconds'),requested:hours('requested_hours','analysis_seconds')};
  }
  function spillClock(value){
    const raw=String(value||'').trim().replace(' ','T');
    const date=/^\d{4}-\d{2}-\d{2}$/.test(raw)?raw+'T00:00:00':raw;
    const parts=date.match(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,9}))?$/);
    return parts?parts[1]+'.'+(parts[2]||'').padEnd(9,'0'):'';
  }
  function spillExclusionMask(result){
    const ranges=(result?.exclusion_audit||[]).filter(row=>row?.enabled!==false)
      .map(row=>[spillClock(row?.start),spillClock(row?.end)])
      .filter(([start,end])=>start&&end&&end>start)
      .sort((a,b)=>a[0].localeCompare(b[0])||a[1].localeCompare(b[1]));
    const mask=[];
    for(const [start,end] of ranges){
      const previous=mask.at(-1);
      if(previous&&previous[1]>=start){if(end>previous[1])previous[1]=end;}
      else mask.push([start,end]);
    }
    return mask;
  }
  const spillMatrix={mode:'values',green:5,amber:10,density:'compact',discrepancies:false,selected:null};
  let matrixCache=null;
  const spillNumber=(value,digits=2)=>value==null||!Number.isFinite(Number(value))?'—':fmt(value,digits);
  const spillSigned=(value,digits)=>value==null?'—':(value>=0?'+':'')+spillNumber(value,digits);
  const periodKey=(year,month)=>year+':'+month;
  function indexedSpillRows(result){
    return new Map([...(result?.yearly_summary||[]).map(row=>[periodKey(row.year,0),row]),
      ...(result?.monthly_summary||[]).map(row=>[periodKey(row.year,row.month),row])]);
  }
  function spillSourceBasis(){
    const observed=observedThresholdSelection(state.spillObservedKey??state.mapping.observed);
    const model=thresholdSelectionForKey($('spillModelSelect')?.value);
    if(!observed||!model)return {comparable:false,reason:'Both observed and modelled Depth or Level sources are required.'};
    const readiness=comparisonReadiness(observed,model,{purpose:'spill',offsetMinutes:0,
      thresholds:spillReadinessThresholds(observed,model)});
    const threshold=readiness.checks.thresholds;
    const thresholdReady=['Verified','Engineer confirmed','Not applicable'].includes(threshold?.status);
    const physical=comparisonPhysicalBasis(observed,model,{purpose:'spill',offsetMinutes:0,thresholds:spillReadinessThresholds(observed,model)});
    return {comparable:readiness.canCalculate&&thresholdReady&&physical.qualified,
      reason:!readiness.canCalculate?readiness.reason:!thresholdReady?threshold.reason:
        physical.qualified?'Source basis aligned; physical site and trigger engineer-declared.':physical.reasons.join(' '),
      readiness,physical};
  }
  function spillComparisonSupport(observed,model,{requireMask=true,basis=spillSourceBasis()}={}){
    const withheld=reason=>({comparable:false,reason});
    if(!observed||!model)return withheld('Both observed and modelled results are required.');
    if(!basis.comparable)return basis;
    if([observed,model].some(item=>String(item.count_status||item.status).toLowerCase()==='unavailable')){
      return withheld('One or both spill results are unavailable.');
    }
    const start=spillClock(observed.analysis_start),end=spillClock(observed.analysis_end);
    if(!start||!end||start>=end)return withheld('Period boundaries are unavailable.');
    if(start!==spillClock(model.analysis_start)||end!==spillClock(model.analysis_end)){
      return withheld('Observed and modelled assessment periods differ.');
    }
    const a=spillSupport(observed),b=spillSupport(model),tolerance=1e-6/3600;
    for(const key of ['valid','unknown','excluded','requested']){
      if(![a[key],b[key]].every(value=>Number.isFinite(value)&&value>=0))return withheld('Assessment support is unavailable.');
      if(Math.abs(a[key]-b[key])>tolerance)return withheld('Observed and modelled assessment support differs.');
    }
    if(a.unknown>tolerance||b.unknown>tolerance)return withheld('Unexcluded unknown coverage prevents comparison.');
    if(a.valid<=0||b.valid<=0)return withheld('There is no valid assessable support for comparison.');
    if(requireMask&&JSON.stringify(spillExclusionMask(observed))!==JSON.stringify(spillExclusionMask(model))){
      return withheld('Observed and modelled exclusion masks differ.');
    }
    return {comparable:true,reason:a.excluded>tolerance?'Matched assessable support with deliberate exclusions.':'Assessment support is aligned.'};
  }
  function spillPeriodSupport(o,m,observed,model,basis=spillSourceBasis()){
    const support=spillComparisonSupport(o,m,{requireMask:false,basis});
    if(!support.comparable)return support;
    const start=spillClock(o.analysis_start),end=spillClock(o.analysis_end);
    const mask=result=>spillExclusionMask(result).map(([a,b])=>[a<start?start:a,b>end?end:b]).filter(([a,b])=>a<b);
    return JSON.stringify(mask(observed))===JSON.stringify(mask(model))?support:
      {comparable:false,reason:'Observed and modelled exclusion masks differ in this period.'};
  }
  function matrixFresh(){
    try{return Boolean(state.spillSnapshot&&state.spillSnapshot.signature===spillInputSignature());}
    catch{return false;}
  }
  diagnostic.spillAssessmentSupport=()=>{
    const {observed,model}=state.spills;
    if(!matrixFresh()||!observed||!model)return null;
    const support=spillComparisonSupport(observed,model,{basis:{comparable:true}});
    return {...support,observed:spillSupport(observed),model:spillSupport(model)};
  };
  function assessmentPeriod(year,month){
    const key=periodKey(year,month),{observed,model}=state.spills;
    if(!matrixCache.periods.has(key)){
      const o=matrixCache.observed.get(key),m=matrixCache.model.get(key);
      matrixCache.periods.set(key,{o,m,support:matrixCache.fresh?spillPeriodSupport(o,m,observed,model,matrixCache.basis):
        {comparable:false,reason:'Recalculate for the current inputs.'}});
    }
    return matrixCache.periods.get(key);
  }
  function spillMetric(o,m,field,support){
    const a=o?.[field],b=m?.[field];
    if(!support.comparable||a==null||b==null||![a,b].every(value=>Number.isFinite(value)&&value>=0))return null;
    const difference=b-a,percent=a===0?null:difference/a*100;
    const within=limit=>Math.abs(percent)<=limit+8*Number.EPSILON*Math.max(1,Math.abs(percent),limit);
    return {difference,percent,rag:percent===null?(b===0?'Green':'Red'):within(spillMatrix.green)?'Green':within(spillMatrix.amber)?'Amber':'Red'};
  }
  function matrixDisplay(field,year,month){
    const {o,m,support}=assessmentPeriod(year,month),metric=spillMetric(o,m,field,support);
    const digits=field==='spill_count'?0:2;
    const signed=metric?.percent==null?'Percentage undefined':spillSigned(metric.percent,1)+'%';
    const deviationLabel=metric?.percent===null?(metric.difference===0?'Both zero':'No %'):signed;
    const values=[['O',o],['M',m]];
    const coverage=row=>{
      const hours=spillSupport(row);
      return hours?['V '+spillNumber(hours.valid,1),'U '+spillNumber(hours.unknown,1),'E '+spillNumber(hours.excluded,1)]:['—'];
    };
    let lines,announcement;
    if(spillMatrix.mode==='coverage'){
      lines=values.map(([label,row])=>label+' '+coverage(row).join(' · '));
      announcement=values.map(([label,row])=>{
        const hours=spillSupport(row);
        return (label==='O'?'Observed':'Modelled')+' '+(hours?
          spillNumber(hours.valid,1)+' valid, '+spillNumber(hours.unknown,1)+' unknown and '+spillNumber(hours.excluded,1)+' excluded hours':'unavailable');
      }).join('. ');
    }else{
      lines=spillMatrix.mode==='deviation'?(metric?[deviationLabel,'Δ '+spillSigned(metric.difference,digits),metric.rag]:['—']):
        [...values.map(([label,row])=>label+' '+spillNumber(row?.[field],digits)),
          ...(metric?[deviationLabel,metric.rag]:[])];
      announcement='Observed '+spillNumber(o?.[field],digits)+', modelled '+spillNumber(m?.[field],digits)+'. '+
        (metric?signed+', difference '+spillSigned(metric.difference,digits)+', '+metric.rag:support.reason);
    }
    return {lines,announcement,tone:spillMatrix.mode!=='coverage'&&metric?.rag?metric.rag.toLowerCase():'neutral'};
  }
  const matrixFields=[['spill_count','12/24 spill count'],['duration_hours','Spill duration (h)']];
  function matrixTable(field,title){
    const years=matrixCache.years.filter(year=>!spillMatrix.discrepancies||spillMonths.concat('Annual').some((_,i)=>{
      const {o,m,support}=assessmentPeriod(year,(i+1)%13);
      return ['Amber','Red'].includes(spillMetric(o,m,field,support)?.rag);
    }));
    const rows=years.map(year=>'<tr><th scope="row">'+year+'</th>'+
      spillMonths.concat('Annual').map((_,i)=>{
        const month=(i+1)%13,view=matrixDisplay(field,year,month),name=(month?spillMonths[i]+' ': 'Annual ')+year;
        return '<td class="spill-matrix-cell spill-tone-'+view.tone+'"'+(month===0?' data-annual':month%3===0?' data-quarter':'')+
          '><button type="button" aria-pressed="false" data-matrix-field="'+field+'" data-matrix-year="'+year+
          '" data-matrix-month="'+month+'" aria-label="'+esc(name+' '+title+'. '+view.announcement)+'">'+
          view.lines.map(line=>'<span>'+esc(line)+'</span>').join('')+'</button></td>';
      }).join('')+'</tr>').join('');
    const headers=['Year',...spillMonths,'Annual (canonical)'].map((label,i)=>'<th scope="col"'+(i===13?' data-annual':'')+'>'+label+'</th>').join('');
    return '<section class="spill-matrix-block"><h3>'+title+'</h3>'+
      (rows?'<p class="spill-matrix-overflow-hint">Scroll right to see later months and annual totals.</p><div class="table-wrap spill-matrix-scroll" tabindex="0" role="region" aria-label="'+title+
      ' matrix"><table class="data-table spill-matrix-table"><thead><tr>'+headers+'</tr></thead><tbody>'+rows+
      '</tbody></table></div>':'<p class="v2-empty">'+(matrixCache.years.length?'No years match the filter.':'Calculate spills to populate this matrix.')+'</p>')+'</section>';
  }
  // Direct annual summary below the two monthly matrices. It deliberately
  // uses the same canonical year rows, pairing policy and RAG thresholds
  // as the annual matrix columns, never a sum of monthly spill counts.
  function spillCalendarWindow(row,year,month=0){
    if(!row)return 'Unavailable';
    const start=String(year).padStart(4,'0')+'-'+String(month||1).padStart(2,'0')+'-01T00:00:00';
    const endYear=month&&month<12?year:year+1,endMonth=month&&month<12?month+1:1;
    const end=String(endYear).padStart(4,'0')+'-'+String(endMonth).padStart(2,'0')+'-01T00:00:00';
    return spillClock(row.analysis_start)===spillClock(start)&&spillClock(row.analysis_end)===spillClock(end)?
      (month?'Full calendar month':'Full calendar year'):'Partial source window';
  }
  function spillPublicationYears(){
    return matrixCache.years.filter(year=>!spillMatrix.discrepancies||matrixFields.some(([field])=>spillMonths.concat('Annual').some((_,i)=>{
      const {o,m,support}=assessmentPeriod(year,(i+1)%13);return ['Amber','Red'].includes(spillMetric(o,m,field,support)?.rag);
    })));
  }
  function spillAnnualComparison(){
    const title='<h3>Yearly comparison</h3>';
    if(!matrixCache.fresh)return '<section id="spillAnnualComparison" class="spill-annual-comparison">'+title+
      '<p class="v2-empty">'+(matrixCache.years.length?'Recalculate for the current annual results.':'Calculate spills to populate the yearly comparison.')+'</p></section>';
    const years=spillPublicationYears();
    const value=(row,field,digits,role)=>'<td data-annual-value="'+role+'">'+esc(spillNumber(row?.[field],digits))+'</td>';
    const delta=(o,m,field,digits,support,role)=>{
      const metric=spillMetric(o,m,field,support);
      if(!metric){
        const reason=support.comparable?'Annual metric is unavailable.':support.reason;
        return '<td data-annual-value="'+role+'" class="spill-tone-neutral" aria-label="'+esc('Withheld: '+reason)+'" title="'+esc(reason)+'">— <small>Withheld</small></td>';
      }
      const percent=metric.percent===null?(metric.difference===0?'Both zero':'Percentage undefined'):spillSigned(metric.percent,1)+'%';
      return '<td data-annual-value="'+role+'" class="spill-tone-'+metric.rag.toLowerCase()+'">'+esc(spillSigned(metric.difference,digits))+
        '<small>'+esc(percent+' · '+metric.rag)+'</small></td>';
    };
    const rows=years.map(year=>{
      const {o,m,support}=assessmentPeriod(year,0),partial=[o,m].some(row=>row&&spillCalendarWindow(row,year)==='Partial source window');
      return '<tr data-annual-year="'+year+'"><th scope="row">'+year+(partial?'<small>Partial source window</small>':'')+'</th>'+
        value(o,'spill_count',0,'observed-count')+value(m,'spill_count',0,'model-count')+
        delta(o,m,'spill_count',0,support,'count-delta')+
        value(o,'duration_hours',2,'observed-duration')+value(m,'duration_hours',2,'model-duration')+
        delta(o,m,'duration_hours',2,support,'duration-delta')+'</tr>';
    }).join('');
    return '<section id="spillAnnualComparison" class="spill-annual-comparison">'+title+
      '<p class="spill-matrix-key">Canonical annual results; 12/24 counts are not sums of monthly counts. Deltas are modelled minus observed. Paired differences are withheld when the comparison basis or support is not qualified.'+
      (spillMatrix.discrepancies?' Years with any qualified monthly or annual discrepancy.':'')+'</p>'+
      (rows?'<div class="table-wrap spill-annual-scroll" role="region" aria-label="Yearly spill comparison" tabindex="0"><table class="data-table spill-annual-table"><thead><tr><th scope="col">Year</th><th scope="col">Observed count</th><th scope="col">Modelled count</th><th scope="col">Count Δ</th><th scope="col">Observed (h)</th><th scope="col">Modelled (h)</th><th scope="col">Duration Δ (h)</th></tr></thead><tbody>'+rows+'</tbody></table></div>':
        '<p class="v2-empty">No years match the filter.</p>')+'</section>';
  }
  function publicationContext(){
    const snapshot=state.spillSnapshot||{},analysis=snapshot.config?.analysis||{};
    const source=(role,key)=>{
      const sourceKey=snapshot.evidenceSources?.[role],ref=workspaceSeries(sourceKey),mapped=mappingObject(sourceKey);
      return {role,ref,sourceKey,threshold:analysis[key],bounds:state.spills[role],duplicateTimestamps:Number(mapped?.item?.parsed?.audit?.duplicate_timestamps||0)};
    };
    const sources=[source('observed','observed_threshold'),source('model','model_threshold')];
    const checks=matrixCache?.basis?.readiness?.checks;
    const readiness=checks?[
      ['quantity','Quantity'],['units','Units'],['clock','Time basis'],['datum','Datum'],
    ].map(([id,label])=>label+' '+checks[id].status).join(' · '):'Not applicable';
    const physical=matrixCache?.basis?.physical;
    const paired=sources.every(source=>source.bounds);
    const thresholdStatus=checks?.thresholds?.status;
    const thresholdSettings=thresholdStatus==='Verified'?'Threshold settings valid':thresholdStatus?'Threshold settings · '+thresholdStatus:'Threshold settings unavailable';
    const triggerStatus=paired?(physical?.trigger?.status==='Engineer confirmed'?'Trigger equivalence engineer-declared':'Trigger equivalence unreviewed'):'Trigger equivalence not applicable';
    const whole=paired?spillComparisonSupport(sources[0].bounds,sources[1].bounds,{basis:matrixCache?.basis||{comparable:false,reason:'Basis unavailable'}}):null;
    const duplicateSources=sources.filter(source=>source.bounds&&source.duplicateTimestamps>0);
    const duplicateIssue=duplicateSources.map(source=>(source.role==='observed'?'Observed':'Modelled')+' '+source.duplicateTimestamps+' extra equal-time records; deterministic retention is not engineer attestation').join(' · ');
    const draft=(paired&&whole?.comparable!==true)||duplicateSources.length>0;
    const partialAnnual=matrixCache?.fresh?spillPublicationYears().flatMap(year=>{
      const {o,m}=assessmentPeriod(year,0),roles=[['Observed',o],['Modelled',m]]
        .filter(([,row])=>row&&spillCalendarWindow(row,year)==='Partial source window').map(([role])=>role);
      return roles.length?[year+' ('+roles.join(' and ')+')']:[];
    }):[];
    const rows=[
      {label:'Qualification',text:duplicateIssue?'DRAFT / UNREVIEWED · '+duplicateIssue+' · Raw independent results retained. Review source duplicates before relying on this assessment.':paired?(draft?'DRAFT / UNREVIEWED · '+(whole?.reason||'Paired basis unavailable.')+' Raw independent results retained.':
        'Engineer-declared physical site and trigger · Site declared '+new Date(physical.site.review.reviewed_at).toLocaleDateString('en-GB')+
        ' · Trigger declared '+new Date(physical.trigger.review.reviewed_at).toLocaleDateString('en-GB')):'Independent source scope; no paired claim.'},
      {label:'Scope',text:'Source model clock · '+(spillMatrix.discrepancies?'Discrepant years only':'All assessed years')},
      ...sources.filter(({bounds})=>bounds).map(({role,ref,threshold,bounds})=>{
        const coverage=spillSupport(bounds);
        const count=Number.isSafeInteger(bounds.recorded_sample_count)&&bounds.recorded_sample_count>=0?String(bounds.recorded_sample_count):'Unavailable; recalculate';
        const finite=Number.isSafeInteger(bounds.finite_sample_count)&&bounds.finite_sample_count>=0?String(bounds.finite_sample_count):'Unavailable';
        const identity=[ref?.display_name||ref?.file_name||'Source',...(ref?.asset_id?['Asset '+ref.asset_id]:[]),ref?.column||''];
        const fingerprint=ref?.sha256||'Unavailable';
        const basis=['Threshold '+spillNumber(threshold,3)+' '+(ref?.unit||'unit unresolved'),...(ref?.reference?['Datum '+ref.reference]:[])];
        const sampling=['Recorded samples '+count+' ('+finite+' finite, both bounds, before exclusions)','Interval support '+spillNumber(coverage?.valid)+' h valid, '+spillNumber(coverage?.unknown)+' h unknown, '+spillNumber(coverage?.excluded)+' h excluded',(snapshot.config?.applied_exclusions?.[role]?.length||0)+' configured exclusion periods'];
        return {label:role==='observed'?'Observed source':'Modelled source',
          text:[...identity,'SHA-256 '+fingerprint,...basis,bounds.analysis_start+' to '+bounds.analysis_end,...sampling].join(' · '),
          printSource:{identity,fingerprint,basis,start:bounds.analysis_start,end:bounds.analysis_end,sampling}};
      }),
      ...(partialAnnual.length?[{label:'Partial source window',text:partialAnnual.join('; ')+'. Calendar bounds are not a statement of data coverage.',emphasis:true}]:[]),
      {label:'Applied basis',text:'Interpolation limit '+(analysis.max_gap_seconds??'—')+' s · '+readiness+' · '+thresholdSettings+' · '+triggerStatus},
      {label:'Method',text:'12/24 counts use count-block attribution. Duration is physical discharge time. Annual values are canonical annual results.'},
      {label:'RAG criteria',text:'Green ≤'+spillMatrix.green+'% · Amber ≤'+spillMatrix.amber+'% · Red above amber. Observed zero: percentage undefined; zero against zero green, non-zero modelled red.'}
    ];
    return {analysis,sources,draft,physical,rows,lines:rows.map(row=>row.label+': '+row.text)};
  }
  function annualComparison(){
    const {observed,model}=state.spills;
    const years=[...new Set([observed,model].flatMap(result=>[...(result?.yearly_summary||[]),...(result?.monthly_summary||[])].map(row=>Number(row.year))))].filter(Number.isInteger).sort((a,b)=>a-b);
    const fresh=matrixFresh();
    matrixCache={years,observed:indexedSpillRows(observed),model:indexedSpillRows(model),periods:new Map(),fresh,basis:fresh?spillSourceBasis():null};
    const publicationState=publicationContext();
    const publication=publicationState.rows.map(row=>'<p class="spill-provenance-row'+(row.emphasis?' spill-provenance-emphasis':'')+'"><strong>'+esc(row.label)+':</strong> '+esc(row.text)+'</p>').join('');
    const stale=(observed||model)&&!fresh?'<p class="spill-matrix-stale" role="status">Results are stale. Recalculate for the current inputs.</p>':'';
    let comparison='';
    if(fresh&&observed&&model){
      const basis=matrixCache.basis;
      const support=spillComparisonSupport(observed,model,{basis});
      if(!support.comparable)comparison='<p class="spill-matrix-comparison-note"><strong>'+
        (basis.comparable?'Whole-period comparison withheld.':'Paired comparison withheld.')+'</strong> '+
        esc(support.reason)+(basis.comparable?' Months with matched support may still be comparable.':'')+'</p>';
    }
    const timestampNote=fresh?publicationState.sources.filter(s=>s.bounds&&s.duplicateTimestamps>0).map(s=>'<p class="spill-matrix-comparison-note"><strong>DRAFT / UNREVIEWED.</strong> '+esc(s.role==='observed'?'Observed':'Modelled')+' · '+s.duplicateTimestamps.toLocaleString('en-GB')+' extra equal-time records; source decision unreviewed. Raw independent results retained. <button type="button" class="btn quiet" data-spill-timestamp-audit="'+esc(s.role)+'">Inspect timestamp duplicates</button></p>').join(''):'';
    return '<div class="spill-matrix-publication"><h2>'+(publicationState.draft?'DRAFT / UNREVIEWED · ':'')+'Spill assessment matrix</h2>'+publication+'</div>'+stale+comparison+timestampNote+
      '<div class="spill-matrix-toolbar"><label>Display<select id="spillMatrixMode"><option value="values">Comparison</option><option value="deviation">Deviation</option><option value="coverage">Coverage</option></select></label>'+
      '<label>Density<select id="spillMatrixDensity"><option value="compact">Compact</option><option value="comfortable">Comfortable</option></select></label>'+
      '<label class="spill-matrix-check"><input type="checkbox" id="spillMatrixDiscrepancies"> Discrepant years only</label>'+
      '<details><summary>Comparison criteria</summary><div class="spill-matrix-criteria"><label>Green up to (%)<input id="spillMatrixGreen" type="number" min="0" step="any" value="'+spillMatrix.green+'"></label><label>Amber up to (%)<input id="spillMatrixAmber" type="number" min="0" step="any" value="'+spillMatrix.amber+'"></label></div></details>'+
      '<button type="button" class="btn" id="spillMatrixExport">Export CSV</button><button type="button" class="btn" id="spillMatrixPrint">Print / PDF</button><button type="button" class="btn" id="spillMatrixPng">Export PNG</button><button type="button" class="btn" id="spillMatrixExpand">Expand</button></div>'+
      '<p class="spill-matrix-key">O observed · M modelled · V valid, U unknown and E excluded hours. The annual column uses the canonical result. Select a period for evidence.</p>'+
      '<p id="spillMatrixStatus" role="status"></p>'+matrixFields.map(([field,title])=>matrixTable(field,title)).join('')+spillAnnualComparison()+
      '<aside id="spillMatrixEvidence" class="spill-matrix-evidence" aria-label="Cell evidence" tabindex="-1" hidden></aside>';
  }
  function markMatrixSelection(){
    $('spillComparison')?.querySelectorAll('[data-matrix-field]').forEach(button=>{
      const active=Number(button.dataset.matrixYear)===spillMatrix.selected?.year&&Number(button.dataset.matrixMonth)===spillMatrix.selected?.month;
      button.setAttribute('aria-pressed',String(active));
    });
  }
  function matrixEvidence(moveFocus=false){
    const target=$('spillMatrixEvidence'),selected=spillMatrix.selected;
    if(!target)return;
    const buttonFor=({year,month,field})=>$('spillComparison').querySelector(
      '[data-matrix-field="'+field+'"][data-matrix-year="'+year+'"][data-matrix-month="'+month+'"]');
    if(!selected||!matrixCache.fresh||!buttonFor(selected)){spillMatrix.selected=null;target.hidden=true;markMatrixSelection();return;}
    const {year,month,field}=selected,{o,m,support}=assessmentPeriod(year,month),
      {analysis,sources}=publicationContext(),row=o||m,start=row?.analysis_start,end=row?.analysis_end;
    const period=(month?spillMonths[month-1]+' ': 'Annual ')+year;
    const renderSource=(role,r)=>{
      const result=state.spills[role],label=role==='observed'?'Observed':'Modelled';
      if(!r)return '<section><h4>'+label+'</h4><p>No assessment for this period.</p></section>';
      const a=modelClock(r.analysis_start),b=modelClock(r.analysis_end),hours=spillSupport(r);
      const intersects=item=>modelClock(item.start)<b&&modelClock(item.end)>a;
      const events=(result.events||[]).filter(intersects);
      const counts=(result.counting_windows||[]).flatMap(item=>(item.count_timestamps||[]).filter(t=>modelClock(t)>=a&&modelClock(t)<b)
        .map(t=>[t,item.spill_start,item.spill_stop]));
      const exclusions=(result.exclusion_audit||[]).filter(intersects),source=sources.find(item=>item.role===role);
      const itemList=(items,format)=>items.map(item=>'<li>'+esc(format(item))+'</li>').join('')||'<li>None recorded.</li>';
      return '<section><h4>'+label+'</h4><p>'+esc((source.ref?.display_name||source.ref?.file_name||'Source')+
        ' · Threshold '+spillNumber(source.threshold,3)+' '+(source.ref?.unit||'unit unresolved')+
        (source.ref?.reference?' · Datum '+source.ref.reference:'')+
        ' · Count '+spillNumber(r.spill_count,0)+' · Duration '+spillNumber(r.duration_hours)+' h · '+(r.count_status||''))+
        '</p><p>'+esc('Valid '+spillNumber(hours?.valid)+' h · Unknown '+spillNumber(hours?.unknown)+
        ' h · Excluded '+spillNumber(hours?.excluded)+' h')+
        '</p><details><summary>Counting blocks and physical intervals</summary><p>Counting timestamps use calendar attribution. Physical intervals may cross boundaries.</p>'+
        '<ul>'+itemList(counts,([time,from,to])=>'Count '+time+' · discharge '+(from||'—')+' to '+(to||'—'))+'</ul>'+
        '<ul>'+itemList(events,event=>event.start+' to '+event.end+' · '+spillNumber(event.duration_seconds/3600)+' h total')+
        '</ul></details><details><summary>Applied exclusions</summary><ul>'+
        itemList(exclusions,item=>item.start+' to '+item.end+' · '+(item.reason||'No reason recorded'))+'</ul></details></section>';
    };
    const delta=spillMetric(o,m,field,support),detail=delta?
      delta.rag+' · Difference '+spillSigned(delta.difference,field==='spill_count'?0:2)+' · '+
      (delta.percent===null?'Percentage undefined':spillSigned(delta.percent,1)+'% signed deviation'):support.reason;
    const scoped=state.spillSnapshot.evidenceSources||{},obs=observedGraphSeries(),models=modelGraphSeries();
    const shows=key=>source=>source.key===key&&(ui.channelMode==='combined'||ui.channelMode===source.quantity);
    const onData=Number($('offsetInput')?.value||0)===0&&
      (!scoped.observed||obs.some(shows(scoped.observed)))&&(!scoped.model||models.some(shows(scoped.model)));
    target.innerHTML='<div class="spill-evidence-head"><h3>'+esc(period)+'</h3><button class="btn" type="button" id="spillMatrixEvidenceClose">Close evidence</button></div>'+
      '<p>'+esc((start||'—')+' to '+(end||'—')+' · '+detail)+'</p>'+renderSource('observed',o)+renderSource('model',m)+
      (start&&end?'<button type="button" class="btn" id="spillEvidencePlot">Plot assessed sources</button><div id="spillEvidencePlotOutput" aria-live="polite"></div>':'')+
      (onData&&start&&end?'<button type="button" class="btn" id="spillMatrixChart">Inspect period in Time series</button>':'');
    target.hidden=false;
    const close=()=>{
      target.hidden=true;spillMatrix.selected=null;markMatrixSelection();
      (buttonFor(selected)||$('spillMatrixMode'))?.focus();
    };
    $('spillMatrixEvidenceClose').onclick=close;
    target.onkeydown=event=>{if(event.key==='Escape'){event.preventDefault();close();}};
    $('spillMatrixChart')?.addEventListener('click',()=>{
      window.__ICM_PRECISION_WORKBENCH__.navigate('data','time-series',true);
      void v2DrawGraph([start,end]).catch(error=>showError('mappingStatus',error?.message||error));
    });
    $('spillEvidencePlot')?.addEventListener('click',async event=>{
      const output=$('spillEvidencePlotOutput'),button=event.currentTarget,signature=state.spillSnapshot?.signature;
      button.disabled=true;output.textContent='Loading assessed source evidence…';
      try{
        const traces=await Promise.all(sources.filter(source=>scoped[source.role]).map(async source=>
          ({source,entry:await v2SeriesFor(scoped[source.role],[start,end],source.role)})));
        if(target.hidden||!output.isConnected||state.spillSnapshot?.signature!==signature||!matrixFresh())return;
        output.replaceChildren();
        for(const {source,entry} of traces)plotSpillEvidence(output,source,entry,start,end,analysis.max_gap_seconds);
      }catch(error){if(output.isConnected)output.textContent=conciseErrorMessage(error);}
      finally{button.disabled=false;}
    });
    markMatrixSelection();
    if(moveFocus)target.focus();
  }
  function plotSpillEvidence(output,source,entry,start,end,gap){
    const caption=document.createElement('p');
    const context=(source.role==='observed'?'Observed':'Modelled')+' · '+(source.ref?.column||'')+' · '+(source.ref?.unit||'unit unresolved');
    caption.textContent=context+' · Dashed line: threshold. Shading: excluded support. Gaps: unavailable or excluded samples.';
    output.append(caption);
    const values=entry?.data?.value||[],stamps=entry?.data?.timestamp||[],threshold=source.threshold;
    const finite=values.filter(Number.isFinite);
    if(!finite.length){caption.textContent=context+' · No displayable samples in this period.';return;}
    if(Number.isFinite(threshold))finite.push(threshold);
    const low=Math.min(...finite),high=Math.max(...finite),spread=high-low||1;
    const modelTime=stamp=>Date.parse(modelClock(stamp)+'Z'),t0=modelTime(start),t1=modelTime(end);
    if(!(t1>t0))return;
    const canvas=document.createElement('canvas');
    canvas.width=900;canvas.height=190;canvas.className='spill-evidence-plot';
    canvas.setAttribute('role','img');canvas.setAttribute('aria-label',context+' hydrograph using model-clock coordinates');
    const ctx=canvas.getContext('2d'),left=55,right=885,top=15,bottom=160;
    const x=time=>left+(time-t0)/(t1-t0)*(right-left),y=value=>bottom-(value-low)/spread*(bottom-top);
    ctx.fillStyle='#fff';ctx.fillRect(0,0,900,190);
    ctx.strokeStyle='#c8d5df';ctx.strokeRect(left,top,right-left,bottom-top);
    ctx.fillStyle='#34485a';ctx.font='12px sans-serif';ctx.fillText(spillNumber(high,3),4,top+10);
    ctx.fillText(spillNumber(low,3),4,bottom);ctx.fillText(start,left,183);ctx.fillText(end,right-162,183);
    if(Number.isFinite(threshold)){
      ctx.strokeStyle='#955a16';ctx.setLineDash([5,4]);ctx.beginPath();
      ctx.moveTo(left,y(threshold));ctx.lineTo(right,y(threshold));ctx.stroke();ctx.setLineDash([]);
    }
    ctx.save();ctx.beginPath();ctx.rect(left,top,right-left,bottom-top);ctx.clip();
    ctx.fillStyle='#b453091c';
    for(const exclusion of source.bounds?.exclusion_audit||[]){
      const a=Math.max(t0,modelTime(exclusion.start)),b=Math.min(t1,modelTime(exclusion.end));
      if(a<b)ctx.fillRect(x(a),top,x(b)-x(a),bottom-top);
    }
    ctx.strokeStyle=source.role==='observed'?'#12619a':'#a42b39';ctx.beginPath();let previous=null;
    values.forEach((value,index)=>{
      const time=modelTime(stamps[index]);
      if(!Number.isFinite(value)||!Number.isFinite(time)){previous=null;return;}
      if(previous===null||time-previous>Number(gap)*1000)ctx.moveTo(x(time),y(value));else ctx.lineTo(x(time),y(value));
      previous=time;
    });
    ctx.stroke();ctx.restore();output.append(canvas);
  }
  let spillPublicationInFlight=false;
  function matrixPublicationBasis(){
    const native=['observed','model'].map(role=>{const value=state.spills[role];return value?{
      role,yearly:value.yearly_summary,monthly:value.monthly_summary,analysis_start:value.analysis_start,analysis_end:value.analysis_end,
      recorded_samples:value.recorded_sample_count,finite_samples:value.finite_sample_count,count_policy:value.count_policy,
      support:spillSupport(value)}:null;});
    const context=publicationContext();
    // Fingerprint canonical inputs/results/qualification, never locale-formatted display strings.
    return JSON.stringify([state.spillSnapshot?.signature,native,spillMatrix.discrepancies,spillMatrix.green,spillMatrix.amber,context.draft,context.physical,matrixCache?.basis?.readiness?.checks]);
  }
  async function matrixPublicationStamp(){
    const basis=matrixPublicationBasis(),development=document.querySelector('meta[name=hb-development-preview]')?.content||'';
    const scopeHash=await sha256Bytes(new TextEncoder().encode(basis));
    const previewHash=development?await sha256Bytes(new TextEncoder().encode(development)):null;
    if(!matrixFresh()||basis!==matrixPublicationBasis())throw Error('Assessment changed before export. Retry for the current scope.');
    return {basis,scopeHash,previewHash,development};
  }
  async function exportMatrixCsv(){
    const workspaceGeneration=await beginWorkspacePublication();
    const stamp=await matrixPublicationStamp(),{sources,analysis,draft,physical}=publicationContext(),generated=new Date().toISOString();
    const rows=[['metric','year','month','role','value','count_status','period_start','period_end','source_name','asset','column','sha256',
      'threshold','unit','datum','valid_hours','unknown_hours','excluded_hours','requested_hours','period_support','model_minus_observed',
      'signed_deviation_percent','rag','green_limit_percent','amber_limit_percent','clock_readiness','datum_readiness','exclusion_basis',
      'count_policy','max_interpolation_gap_seconds','publication_qualification','paired_physical_qualification','site_attestation','trigger_attestation','calendar_window','source_scope_recorded_samples','source_scope_finite_samples','source_scope_sample_basis','source_duplicate_extra_records','source_duplicate_decision_status','publication_scope_sha256','build','build_basis','development_snapshot_sha256','generated_at_utc']];
    for(const [field] of matrixFields){
      const visible=[...$('spillComparison').querySelectorAll('[data-matrix-field="'+field+'"][data-matrix-month="0"]')].map(button=>Number(button.dataset.matrixYear));
      for(const year of visible)for(const month of [1,2,3,4,5,6,7,8,9,10,11,12,0]){
        const {o,m,support}=assessmentPeriod(year,month),metric=spillMetric(o,m,field,support);
        for(const [index,row] of [o,m].entries()){
          if(!row)continue;
          const source=sources[index],ref=source.ref,hours=spillSupport(row),checks=matrixCache.basis?.readiness?.checks;
          rows.push([field,year,month||'Annual',source.role,row[field],row.count_status,row.analysis_start,row.analysis_end,
            ref?.display_name||ref?.file_name,ref?.asset_id,ref?.column,ref?.sha256,source.threshold,ref?.unit,ref?.reference,
            hours.valid,hours.unknown,hours.excluded,hours.requested,support.reason,metric?.difference,
            metric?(metric.percent??'Undefined'):null,metric?.rag,spillMatrix.green,spillMatrix.amber,checks?.clock?.status,
            checks?.datum?.status,JSON.stringify(state.spillSnapshot.config.applied_exclusions?.[source.role]||[]),
            source.bounds?.count_policy,analysis.max_gap_seconds,draft?'DRAFT / UNREVIEWED':'Current selected scope',physical?.qualified?'Engineer-declared':physical?'Unreviewed':'Independent source scope',
            JSON.stringify(physical?.site?.review||null),JSON.stringify(physical?.trigger?.review||null),spillCalendarWindow(row,year,month),source.bounds?.recorded_sample_count??null,source.bounds?.finite_sample_count??null,source.bounds?.recorded_sample_basis??'Unavailable; recalculate',source.duplicateTimestamps,source.duplicateTimestamps?'Unreviewed duplicate records; deterministic retention not attested':'No duplicate records reported',stamp.scopeHash,buildToken,stamp.development?'Pinned baseline; development preview not release-approved':'Application build revision',stamp.previewHash,generated]);
        }
      }
    }
    await publishWorkspaceBlob(workspaceGeneration,'hydra-spill-assessment'+(draft?'-DRAFT':'')+'.csv',rows.map(row=>row.map(ICMSafeCSV.cell).join(',')).join('\r\n'),'text/csv;charset=utf-8');
  }
  async function exportMatrixPng(){
    const workspaceGeneration=await beginWorkspacePublication();
    const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d'),width=1800,column=125;
    if(!ctx)return;
    const wrap=(text,limit)=>{
      const lines=[];let line='';
      for(const token of String(text).split(/\s+/)){
        if(line&&ctx.measureText(line+' '+token).width>limit){lines.push(line);line='';}
        if(ctx.measureText(token).width<=limit){line+=(line?' ':'')+token;continue;}
        for(const glyph of token){
          if(line&&ctx.measureText(line+glyph).width>limit){lines.push(line);line='';}
          line+=glyph;
        }
      }
      if(line)lines.push(line);
      return lines;
    };
    ctx.font='17px sans-serif';
    const publication=publicationContext();
    const notes=publication.lines.flatMap(line=>wrap(line,width-56));
    ctx.font='15px sans-serif';
    const blocks=[...$('spillComparison').querySelectorAll('.spill-matrix-block')].map(block=>({
      title:block.querySelector('h3').textContent,
      rows:[...block.querySelectorAll('tr')].map(row=>{
        const cells=[...row.cells].map(cell=>{
          const spans=[...cell.querySelectorAll('span')];
          return {heading:cell.tagName==='TH',tone:[...cell.classList].find(name=>name.startsWith('spill-tone-'))?.slice(11),
            lines:(spans.length?spans:[cell]).flatMap(item=>wrap(item.textContent,column-10))};
        });
        return {cells,height:Math.max(32,...cells.map(cell=>cell.lines.length*16+10))};
      }),
    }));
    const height=95+notes.length*23+blocks.reduce((sum,block)=>sum+65+block.rows.reduce((h,row)=>h+row.height,0),0);
    if(height>10000){$('spillMatrixStatus').textContent='This selection exceeds the PNG size limit. Export CSV or print the assessment.';return;}
    canvas.width=width;canvas.height=height;ctx.fillStyle='#fff';ctx.fillRect(0,0,width,height);
    ctx.fillStyle='#172a39';ctx.font='bold 28px sans-serif';ctx.fillText('Spill assessment matrix',24,42);
    ctx.font='17px sans-serif';let y=72;
    notes.forEach(note=>{ctx.fillText(note,24,y);y+=23;});
    const colours={green:'#e0f3e8',amber:'#fff1c9',red:'#fbe1e0'};
    for(const block of blocks){
      y+=27;ctx.font='bold 20px sans-serif';ctx.fillStyle='#172a39';ctx.fillText(block.title,24,y);y+=12;
      for(const {cells,height:rowHeight} of block.rows){
        for(const [index,cell] of cells.entries()){
          const x=24+index*column;
          ctx.fillStyle=colours[cell.tone]||(cell.heading?'#f4f7fa':'#fff');ctx.fillRect(x,y,column,rowHeight);
          ctx.strokeStyle='#d0dae4';ctx.strokeRect(x,y,column,rowHeight);
          ctx.fillStyle='#172a39';ctx.font='15px sans-serif';
          cell.lines.forEach((line,lineIndex)=>ctx.fillText(line,x+5,y+16+lineIndex*16));
        }
        y+=rowHeight;
      }
    }
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
    if(blob)await publishWorkspaceBlob(workspaceGeneration,'hydra-spill-assessment'+(publication.draft?'-DRAFT':'')+'.png',blob,'image/png');
  }
  async function printMatrix(){
    const workspaceGeneration=await beginWorkspacePublication();
    const matrix=$('spillComparison'),status=$('spillMatrixStatus'),context=publicationContext();
    const mode=spillMatrix.mode,{basis,scopeHash,previewHash,development}=await matrixPublicationStamp();
    if(mode!==spillMatrix.mode||matrix!==$('spillComparison')){status.textContent='Assessment changed before print. Re-open Print / PDF.';return;}
    const publication=document.createElement('article');publication.id='spillMatrixPrintDocument';
    if(context.draft){const watermark=document.createElement('div');watermark.className='spill-draft-repeat';watermark.setAttribute('aria-hidden','true');watermark.textContent='DRAFT / UNREVIEWED';publication.append(watermark);}
    const header=document.createElement('header');header.className='spill-matrix-publication spill-print-title';
    const row=(entry)=>'<p class="spill-provenance-row'+(entry.emphasis?' spill-provenance-emphasis':'')+'"><strong>'+esc(entry.label)+':</strong> '+esc(entry.text)+'</p>';
    const sourceRows=context.rows.filter(r=>/source$/.test(r.label));
    const otherRows=context.rows.filter(r=>!/source$/.test(r.label)&&r.label!=='Qualification'&&r.label!=='Scope');
    const sourceHtml=sourceRows.map(r=>{
      const p=r.printSource;
      if(!p)return '<section class="spill-print-source"><h3>'+esc(r.label)+':</h3><p>'+esc(r.text)+'</p></section>';
      // Render structured fields rather than parsing a source name or column
      // that may itself contain a delimiter or a digest-looking string.
      const field=(text)=>'<span class="spill-print-field">'+esc(text)+'</span>';
      const time=(text)=>'<span class="spill-print-time">'+esc(text)+'</span>';
      const fields=[...p.identity.map(field),...p.basis.map(field),time(p.start)+' to '+time(p.end),...p.sampling.map(field)];
      return '<section class="spill-print-source"><h3>'+esc(r.label)+':</h3><p>'+fields.join(' · ')+'</p><span class="spill-print-hash">SHA-256 '+esc(p.fingerprint)+'</span></section>';
    }).join('');
    const generatedAt=new Date().toISOString();
    const scopeRow={...context.rows[1],text:context.rows[1].text+' · Generated '+generatedAt+' UTC · '+(development?'Pinned baseline '+buildToken+' · Development preview (not release-approved)':'Build '+buildToken)};
    header.innerHTML='<h2>Spill assessment matrix</h2>'+row(context.rows[0])+row(scopeRow)+
      (previewHash?'<p class="spill-print-hash">Development snapshot SHA-256 '+esc(previewHash)+'</p>':'')+
      '<div class="spill-print-sources">'+sourceHtml+'</div>'+otherRows.map(entry=>{
        if(entry.label!=='RAG criteria')return row(entry);
        return '<div class="spill-print-rag"><strong>RAG criteria:</strong> <span>Green ≤'+esc(spillMatrix.green)+'%</span><span>Amber ≤'+esc(spillMatrix.amber)+'%</span><span>Red above amber</span><span>Observed zero: percentage undefined; both zero Green, non-zero model Red.</span></div>';
      }).join('');
    publication.append(header);
    const key=document.createElement('p');key.className='spill-matrix-key';
    key.textContent='O observed · M modelled · V/U/E valid/unknown/excluded h · Period evidence: CSV · Scope SHA-256 '+scopeHash;
    publication.append(key);
    for(const node of matrix.querySelectorAll('.spill-matrix-block,#spillAnnualComparison')){
      const copy=node.cloneNode(true);if(copy.id)copy.removeAttribute('id');copy.classList.add('spill-print-block');
      const years=node.matches('#spillAnnualComparison')?node.querySelectorAll('[data-annual-year]').length:0;
      if(years>3&&years<=12)copy.classList.add('spill-print-keep-yearly');
      copy.querySelectorAll('button[data-matrix-field]').forEach(button=>{const div=document.createElement('div');div.className='spill-print-cell';div.append(...button.childNodes);button.replaceWith(div);});
      copy.querySelectorAll('.spill-matrix-overflow-hint').forEach(el=>el.remove());
      copy.querySelectorAll('[tabindex]').forEach(el=>el.removeAttribute('tabindex'));
      publication.append(copy);
    }
    // Margin-box footer is repeated only on browsers that support it.
    // Full build and generation provenance remain in the printed title block
    // on every browser, so a missing optional margin box never loses basis.
    const printStyle=document.createElement('style');
    const receipt=document.createElement('p');
    const footerText='Hydra Bench · '+generatedAt+' UTC · '+(development?'Baseline ':'Build ')+buildToken.slice(0,12)+(context.draft?' · DRAFT / UNREVIEWED':'');
    printStyle.textContent='@page spillMatrix{@bottom-left{content:'+JSON.stringify(footerText)+';font:7pt system-ui,sans-serif;color:#334657;vertical-align:top;padding-top:1mm}}';
    const current=()=>matrixFresh()&&basis===matrixPublicationBasis()&&mode===spillMatrix.mode&&matrix===$('spillComparison');
    await window.HBWorkspaceSession.publish(workspaceGeneration,()=>{
      if(!current())throw Error('Assessment changed before print. Re-open Print / PDF.');
      const issue=workspacePrintReceipt(workspaceGeneration,'Spill assessment · Scope SHA-256 '+scopeHash);
      receipt.textContent=issue.text;header.append(receipt);
      const cleanup=()=>{document.body.classList.remove('spill-matrix-printing');publication.remove();printStyle.remove();};
      const verify=()=>{if(!current())cleanup();};
      document.head.append(printStyle);document.body.append(publication);document.body.classList.add('spill-matrix-printing');
      window.addEventListener('afterprint',cleanup,{once:true});
      window.addEventListener('beforeprint',verify,{once:true});
      try{window.print();}
      finally{
        window.removeEventListener('afterprint',cleanup);window.removeEventListener('beforeprint',verify);
        cleanup();
      }
    });
  }
  function matrixKeyNavigation(event){
    const button=event.target.closest('[data-matrix-field]');
    if(!button||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(event.key))return;
    const cell=button.closest('td'),row=cell.parentElement;
    const adjacent={
      ArrowLeft:cell.previousElementSibling,ArrowRight:cell.nextElementSibling,
      ArrowUp:row.previousElementSibling?.cells[cell.cellIndex],ArrowDown:row.nextElementSibling?.cells[cell.cellIndex],
      Home:row.cells[1],End:row.cells[row.cells.length-1],
    }[event.key]?.querySelector('button');
    if(adjacent){event.preventDefault();adjacent.focus();}
  }
  function bindSpillMatrix(){
    const root=$('spillComparison'),mode=$('spillMatrixMode');
    if(!root||!mode)return;
    root.classList.toggle('spill-matrix-comfortable',spillMatrix.density==='comfortable');
    root.classList.toggle('spill-matrix-coverage',spillMatrix.mode==='coverage');
    root.querySelectorAll('[data-spill-timestamp-audit]').forEach(button=>button.onclick=()=>{
      const role=button.dataset.spillTimestampAudit,s=mappingObject(state.spillSnapshot?.evidenceSources?.[role]);
      if(s&&matrixFresh())diagnostic.openTimestampDuplicateAudit?.(s.item.id,s.col);
    });
    const settings=[['spillMatrixMode','mode','value'],['spillMatrixDensity','density','value'],['spillMatrixDiscrepancies','discrepancies','checked']];
    for(const [id,key,property] of settings){
      const control=$(id);control[property]=spillMatrix[key];
      control.onchange=()=>{spillMatrix[key]=control[property];renderSpillsV2();};
    }
    for(const [id,key] of [['spillMatrixGreen','green'],['spillMatrixAmber','amber']]){
      $(id).onchange=event=>{
        const value=Number(event.target.value);
        if(event.target.value===''||!Number.isFinite(value)||value<0||(key==='green'?value>spillMatrix.amber:value<spillMatrix.green)){
          $('spillMatrixStatus').textContent='Enter non-negative limits with green no greater than amber.';return;
        }
        spillMatrix[key]=value;renderSpillsV2();
      };
    }
    const exportReady=matrixFresh()&&Boolean(state.spills.observed||state.spills.model);
    const blockedReason='Calculate spills for the current inputs before exporting.';
    for(const id of ['spillMatrixExport','spillMatrixPng','spillMatrixPrint']){
      const button=$(id);button.disabled=!exportReady;button.setAttribute('aria-describedby','spillMatrixStatus');
    }
    if(!exportReady)$('spillMatrixStatus').textContent=blockedReason;
    const ready=method=>async()=>{
      if(spillPublicationInFlight||document.body.classList.contains('spill-matrix-printing'))return;
      if(!matrixFresh()||!(state.spills.observed||state.spills.model)){$('spillMatrixStatus').textContent=blockedReason;return;}
      spillPublicationInFlight=true;
      try{await method();}catch(error){$('spillMatrixStatus').textContent=String(error?.message||error);}
      finally{spillPublicationInFlight=false;}
    };
    $('spillMatrixExport').onclick=ready(exportMatrixCsv);
    $('spillMatrixPng').onclick=ready(exportMatrixPng);
    $('spillMatrixPrint').onclick=ready(printMatrix);
    $('spillMatrixExpand').onclick=()=>{
      const mode=root.classList.toggle('spill-matrix-expanded');
      $('spillMatrixExpand').textContent=mode?'Close expanded view':'Expand';
      $('spillMatrixExpand').setAttribute('aria-pressed',String(mode));
    };
    root.onkeydown=matrixKeyNavigation;
    // Native focus scrolling can leave a month behind the sticky year.
    // Only adjust the owning scroller when a keyboard target is obscured.
    for(const region of root.querySelectorAll('.spill-matrix-scroll')){
      region.addEventListener('focusin',({target})=>{
        if(!target.matches('button[data-matrix-field]:focus-visible'))return;
        const cell=target.getBoundingClientRect();
        const left=target.closest('tr').querySelector('th').getBoundingClientRect().right;
        const right=region.getBoundingClientRect().left+region.clientLeft+region.clientWidth;
        if(cell.left<left)region.scrollLeft-=Math.ceil(left-cell.left);
        else if(cell.right>right)region.scrollLeft+=Math.ceil(cell.right-right);
      });
    }
    root.querySelectorAll('[data-matrix-field]').forEach(button=>button.onclick=()=>{
      if(!matrixFresh()){$('spillMatrixStatus').textContent='Calculate spills for the current inputs before inspecting evidence.';return;}
      spillMatrix.selected={field:button.dataset.matrixField,year:Number(button.dataset.matrixYear),month:Number(button.dataset.matrixMonth)};
      matrixEvidence(true);
    });
    matrixEvidence();
  }
  diagnostic.spillDeviationRag=spillDeviationRag;
  diagnostic.spillComparisonSupport=spillComparisonSupport;
  diagnostic.spillPeriodSupport=spillPeriodSupport;
  diagnostic.spillMetric=spillMetric;
  diagnostic.spillSourceBasis=spillSourceBasis;
  window.addEventListener('icm:comparison-readiness-changed',()=>{
    // A declared physical scope is review evidence, not a numerical dependency.
    // Clear only when the actual calculation basis (e.g. clock) has changed.
    if(state.comparisonSnapshot&&state.comparisonSnapshot.signature!==comparisonInputSignature()){
      state.comparisonSnapshot=null;state.comparisons=[];
    }
    if(state.spills.observed||state.spills.model)renderSpillsV2();
    refreshTimeSeriesComparisonMetrics();
  });
  for(const name of ['icm:source-pool-changed','icm:comparison-mapping-changed','icm:comparison-interpretation-changed']){
    window.addEventListener(name,()=>{
      if($('spillComparison')&&(state.spillSnapshot||$('spillMatrixMode')))renderSpillsV2();
    });
  }
  diagnostic.spillMatrixPreferences=()=>({
    mode:spillMatrix.mode,green:spillMatrix.green,amber:spillMatrix.amber,density:spillMatrix.density,discrepancies:spillMatrix.discrepancies,
  });
  diagnostic.restoreSpillMatrixPreferences=(saved={})=>{
    spillMatrix.mode=['values','deviation','coverage'].includes(saved.mode)?saved.mode:'values';
    spillMatrix.density=saved.density==='comfortable'?'comfortable':'compact';
    spillMatrix.discrepancies=saved.discrepancies===true;
    spillMatrix.green=Number.isFinite(saved.green)&&saved.green>=0?saved.green:5;
    spillMatrix.amber=Number.isFinite(saved.amber)&&saved.amber>=spillMatrix.green?saved.amber:Math.max(10,spillMatrix.green);
    spillMatrix.selected=null;
    state.spills={};state.spillSnapshot=null;renderSpillsV2();
  };
  function renderSpillsV2() {
    $('obsSpillSummary').innerHTML = '';
    $('obsSpillSummary').hidden = true;
    $('modelSpillSummary').innerHTML = '';
    $('modelSpillSummary').hidden = true;
    $('obsMonthly').innerHTML = annualTable(state.spills.observed);
    $('modelMonthly').innerHTML = annualTable(state.spills.model);
    const matrix=$('spillComparison'),active=document.activeElement;
    const hadFocus=matrix.contains(active),focusId=hadFocus&&active.id;
    const priorScroll=[...matrix.querySelectorAll('.spill-matrix-scroll')].map(element=>[element.scrollLeft,element.scrollTop]);
    const expanded=matrix.classList.contains('spill-matrix-expanded');
    const criteria=matrix.querySelector('.spill-matrix-toolbar details')?.open;
    matrix.innerHTML=annualComparison();
    bindSpillMatrix();
    if(expanded){$('spillMatrixExpand').textContent='Close expanded view';$('spillMatrixExpand').setAttribute('aria-pressed','true');}
    if(criteria)matrix.querySelector('.spill-matrix-toolbar details').open=true;
    matrix.querySelectorAll('.spill-matrix-scroll').forEach((element,index)=>{
      if(priorScroll[index])element.scrollTo(...priorScroll[index]);
    });
    if(hadFocus){
      const {matrixField,matrixYear,matrixMonth}=active.dataset;
      const focusedCell=matrixField&&matrix.querySelector('[data-matrix-field="'+matrixField+'"][data-matrix-year="'+matrixYear+'"][data-matrix-month="'+matrixMonth+'"]');
      const focusedControl=focusId?$(focusId):null;
      const restore=focusedCell||(focusedControl?.closest('[hidden]')?null:focusedControl)||$('spillMatrixMode');
      restore?.focus({preventScroll:true});
    }
    const rows = [];
    for (const [name,result] of [['Observed',state.spills.observed],['Modelled',state.spills.model]]) {
      for (const e of result?.events || []) rows.push(`<tr><td>${name}</td><td>${esc(e.start)}</td><td>${esc(e.end)}</td><td>${fmt(Number(e.duration_seconds)/3600,3)}</td></tr>`);
    }
    $('eventBody').innerHTML = rows.join('');
    const applied=state.spillSnapshot?.config?.applied_exclusions||{};
    window.__ICM_WORKBENCH__.lastSpills = {
      observed:state.spills.observed?{excluded_seconds:state.spills.observed.excluded_seconds,applied_exclusion_count:(applied.observed||[]).length,count:state.spills.observed.total_spill_count,yearly:state.spills.observed.yearly_summary}:null,
      modelled:state.spills.model?{excluded_seconds:state.spills.model.excluded_seconds,applied_exclusion_count:(applied.model||[]).length,count:state.spills.model.total_spill_count,yearly:state.spills.model.yearly_summary}:null,
    };
  }

  diagnostic.renderSpillsV2=renderSpillsV2;

  const spillJobs=workspaceJobSlot();
  async function v2RunSpills() {
    const observed = observedThresholdSelection(state.spillObservedKey??state.mapping.observed);
    const activeModelKey=$('spillModelSelect').value;
    const model = thresholdSelectionForKey(activeModelKey);
    const observedThreshold = numericThreshold('obsThreshold','Observed threshold');
    const modelThreshold = numericThreshold('modelThreshold','Model threshold');
    if (observedThreshold!==null&&!observed) throw new Error('Observed spill threshold requires a mapped Depth or Level series. Flow and Velocity cannot consume a hydraulic-level threshold.');
    if (modelThreshold!==null&&activeModelKey&&!model) throw new Error('Model spill threshold requires the active model to be a Depth or Level series. Flow and Velocity cannot consume a hydraulic-level threshold.');
    if (!observed && !model) throw new Error('Map an eligible observed or model Depth / Level series before calculating hydraulic-level spills.');
    if (observedThreshold===null && (!model || modelThreshold===null)) throw new Error('Enter at least one spill threshold.');

    syncExclusionsFromEditor();
    const exclusionsFor=(role,key)=>exclusionPayload(true,role,key);
    const observedExclusions=observed?exclusionsFor('observed',sourceKey(observed.item.id,observed.col)):[];
    const modelExclusions=model?exclusionsFor('model',sourceKey(model.item.id,model.col)):[];
    const bounds=analysisBounds();
    const config=JSON.parse(JSON.stringify(workspaceObject()));
    config.applied_exclusions={observed:observedExclusions,model:modelExclusions};
    const signature=spillInputSignature();
    const gap = Number($('gapInput').value || 900);
    const results={};
    const started = performance.now();
    const view=workspaceViewAuthority({transport:false}), job=spillJobs.start(view);
    let workerView=view;
    const current=()=>job.current()&&workerView.current()&&signature===spillInputSignature();
    try{

    // Spill assessment is an explicit action. Do not leave it queued behind a
    // lower-priority automatic comparison of every observed/modelled pair.
    if(window.__ICM_WORKBENCH__.interruptBackgroundComparison){
      setOperationStatus('Preparing spill calculation…','running');
      await window.__ICM_WORKBENCH__.interruptBackgroundComparison('Spill calculation');
    }
    if(!current())return;
    // Interrupting a background comparison can deliberately replace the transport.
    workerView=workspaceViewAuthority();

    if (observed && observedThreshold !== null) {
      setOperationStatus('Calculating observed EDM spills…', 'running');
      await nextPaint();
      if(!current())return;
      results.observed = await job.worker.call('spill_result',{path:observed.item.virtualPath,column:observed.col,threshold:observedThreshold,exclusions_json:JSON.stringify(observedExclusions),max_gap_seconds:gap,...bounds});
    }
    if(!current())return;
    if (model && modelThreshold !== null) {
      setOperationStatus('Calculating modelled spills…', 'running');
      await nextPaint();
      if(!current())return;
      results.model = await job.worker.call('spill_result',{path:model.item.virtualPath,column:model.col,threshold:modelThreshold,exclusions_json:JSON.stringify(modelExclusions),max_gap_seconds:gap,...bounds});
    }
    if(!current())return;
    const evidenceSources={
      observed:results.observed?sourceKey(observed.item.id,observed.col):null,
      model:results.model?sourceKey(model.item.id,model.col):null,
    };
    state.spills=results;spillMatrix.selected=null;
    state.spillSnapshot={config:{...config,comparison_physical_reviews:comparisonPhysicalReviews.slice(),comparison_readiness:comparisonAudit()},signature,evidenceSources,results:JSON.parse(JSON.stringify(results))};
    renderSpillsV2();
    window.dispatchEvent(new Event('icm:spill-assessment-complete'));
    const elapsed = (performance.now()-started)/1000;
    const excludedHours=result=>Number(result?.excluded_seconds||0)/3600;
    const exclusionAudit=[
      observed?`Observed: ${observedExclusions.length} exclusion periods, ${excludedHours(state.spills.observed).toFixed(3)} h excluded`:null,
      model?`Model: ${modelExclusions.length} exclusion periods, ${excludedHours(state.spills.model).toFixed(3)} h excluded`:null,
    ].filter(Boolean).join(' · ');
    const rawDuplicate=publicationContext().sources.some(source=>source.bounds&&source.duplicateTimestamps>0);
    setOperationStatus(`Completed in ${elapsed.toFixed(1)} s. ${exclusionAudit}. ${rawDuplicate?'DRAFT / UNREVIEWED: source timestamp duplicates require review. Raw results retained.':'Review count, duration and qualification in the assessment matrices.'}`,rawDuplicate?'warn':'done');
    }catch(error){if(current())throw error;}
    finally{
      if(job.finish()&&$('spillRunStatus')?.classList.contains('running'))
        setOperationStatus('Run spills to calculate for the current workspace and inputs.');
    }
  }

  function installHijacks() {
    hijackButton('applyMappingBtn','mappingStatus','Applying…',v2ApplyMapping);
    hijackButton('refreshGraphBtn','mappingStatus','Refreshing…',()=>v2DrawGraph(ui.graphRange));
    hijackButton('runSpillsBtn','spillRunStatus','Calculating…',v2RunSpills);

    // Graph-affecting appearance controls in the original runtime are intercepted so
    // they use the new two-band adaptive graph rather than reverting to the old overlay.
    for (const id of ['obsColor','observedFlowColour','observedDepthColour','observedVelocityColour','rainColor','rainFactor','rainAxisMax','threshold1Label','threshold1Color','threshold2Label','threshold2Color','showEventOverlay','rainEventColor']) {
      const el = $(id);
      if (!el) continue;
      el.addEventListener('change', event => {
        event.stopImmediatePropagation();
        scheduleGraphRedraw(80);
      }, {capture:true});
    }
  }

  window.ICMGraph = {reportOverlays,draw:v2DrawGraph,applyMapping:v2ApplyMapping,setChannel:setChannelMode,channel:()=>ui.channelMode,useVisiblePeriod:useVisiblePeriodFromGraph,fitVisibleY,setExclusionCapture,captureExclusionRange:(range)=>captureGraphExclusion({range:{x:range}}),inspectPoint:inspectGraphPoint};
  const exActions=$('addExclusionBtn').parentElement;
  const rangeButton=document.createElement('button');rangeButton.className='btn quiet';rangeButton.textContent='Exclude visible period';rangeButton.onclick=()=>{const range=ui.graphRange;if(!range)return;addExclusionRow({start:modelClock(range[0]),end:modelClock(range[1])});};exActions.appendChild(rangeButton);
  const undoButton=document.createElement('button');undoButton.className='btn quiet';undoButton.textContent='Undo removal';undoButton.onclick=()=>{const row=state.deletedExclusions?.pop();if(row){state.exclusions.push(row);renderExclusions();void guarded('spillRunStatus',()=>drawTimeChart());}};exActions.appendChild(undoButton);
  installSourcePoolControl();
  installGraphControls();
  installSpillStatus();
  configureExistingCopy();
  installHijacks();
  renderSpillsV2();
})();
