/* SPDX-FileCopyrightText: 2026 Anzar Sajid and other applicable rights holders
 * SPDX-License-Identifier: AGPL-3.0-only */
(function(){
'use strict';
const names={clock:'Time basis',quantity:'Hydraulic quantity',units:'Units',datum:'Vertical datum',support:'Common support',thresholds:'Threshold settings',physicalSite:'Physical site',physicalTrigger:'Physical trigger equivalence'};
const element=(tag,content)=>{const node=document.createElement(tag);if(content!==undefined)node.textContent=content;return node;};
const refreshEvents=['icm:source-pool-changed','icm:comparison-mapping-changed','icm:assessment-context-restored',
  'icm:route-changed','icm:exclusions-changed','icm:spill-assessment-complete','icm:comparison-readiness-results','icm:comparison-readiness-changed','icm:comparison-interpretation-changed'];
const watchedControls=new Set(['analysisStart','analysisEnd','offsetInput','gapInput','obsThreshold','modelThreshold','spillModelSelect',
  'spillObservedSelect','graphObsThreshold','graphModelThreshold','verificationEventModel','verificationEventSelect',
  'ratingObsDepth','ratingModelDepth','ratingObsDepthUnit','ratingModelDepthUnit','ratingObsFlow','ratingModelFlow',
  'ratingObsFlowUnit','ratingModelFlowUnit']);
function mountComparisonReadiness(host,getPairs,{hideWithoutPair=false}={}){
  const details=element('details'),summary=element('summary'),body=element('div');
  host.classList.add('comparison-readiness');
  body.className='comparison-readiness-body';
  details.append(summary,body);
  host.replaceChildren(details);
  let selected='';
  function refresh(){
    const pairs=getPairs().filter(pair=>pair.observed&&pair.model);
    const pair=pairs.find(item=>item.key===selected)||pairs[0];
    host.hidden=hideWithoutPair&&!pair;
    if(!pair){
      summary.textContent='Comparison readiness · Not applicable';
      body.replaceChildren(element('p','Select both observed and modelled sources to assess a pair. Independent assessments remain available.'));
      return;
    }
    selected=pair.key;
    const readiness=comparisonReadiness(pair.observed,pair.model,pair.options);
    const assessedSupport=pair.getAssessmentSupport?.();
    const checks={...readiness.checks};
    const physical=pair.options?.physicalReview?comparisonPhysicalBasis(pair.observed,pair.model,pair.options):null;
    if(physical){checks.physicalSite=physical.site;if(pair.options.purpose==='spill')checks.physicalTrigger=physical.trigger;}
    if(assessedSupport){
      checks.support={status:assessedSupport.comparable?'Verified':'Insufficient evidence',reason:assessedSupport.reason};
    }
    const assumed=Object.values(checks).some(check=>check.status==='Engineer confirmed');
    const thresholdReady=!checks.thresholds||['Verified','Engineer confirmed','Not applicable'].includes(checks.thresholds.status);
    let status=readiness.status;
    if(readiness.canCalculate&&thresholdReady&&checks.support){
      if(assessedSupport)status=assessedSupport.comparable?(assumed?'Engineer confirmed':'Verified'):checks.support.status;
      else if(!readiness.canUseMetrics)status=assumed?'Engineer confirmed · calculate support':'Verified basis · calculate support';
    }
    const rainfallChecks=pairs.filter(item=>item.options?.purpose==='event-clock').map(item=>
      item===pair?readiness:comparisonReadiness(item.observed,item.model,item.options));
    const rainfallStatus=rainfallChecks.find(item=>item.status==='Incompatible')||
      rainfallChecks.find(item=>!item.canCalculate);
    if(rainfallStatus&&readiness.canCalculate)status=rainfallStatus.status+' · rainfall clock';
    if(physical&&!physical.qualified&&readiness.canCalculate)status='Physical basis review required';
    summary.textContent='Comparison readiness · '+status+
      (pairs.length>1?' · '+pairs.length+(rainfallChecks.length?' evidence sources':' scenarios'):'');
    if(!details.open)return;
    body.replaceChildren();
    if(pairs.length>1){
      const label=element('label','Comparison scenario'),select=element('select');
      for(const item of pairs)select.add(new Option(item.label||seriesLabel(item.model.item,item.model.col),item.key));
      select.value=selected;
      select.onchange=()=>{selected=select.value;refresh();body.querySelector('select')?.focus();};
      label.append(select);
      body.append(label);
    }else body.append(element('p',seriesLabel(pair.observed.item,pair.observed.col)+' compared with '+seriesLabel(pair.model.item,pair.model.col)));
    const conditions=element('dl');
    for(const [id,check] of Object.entries(checks)){
      const definition=element('dd',check.reason);
      if(id==='clock')for(const [label,source] of [['Observed',pair.observed],['Modelled',pair.model]]){
        const extra=Number(source?.item?.parsed?.audit?.duplicate_timestamps||0);
        if(extra>0){
          const action=element('button',label+' · '+extra.toLocaleString('en-GB')+' extra equal-time records · inspect');
          action.type='button';action.className='btn quiet';
          action.onclick=()=>diagnostic.openTimestampDuplicateAudit?.(source.item.id,source.col);
          definition.append(' ',action);
        }
      }
      if(readiness.confirmable.includes(id)){
        const action=element('button',id==='clock'?(pair.options?.purpose==='event-clock'?
          'Confirm the rainfall evidence shares the hydraulic project clock':'Confirm the selected sources share the assessment clock'):
          'Confirm the selected sources share the vertical datum');
        action.type='button';action.className='btn';
        action.dataset.readinessConfirm=id;
        action.onclick=()=>{confirmComparisonReadiness(pair.observed,pair.model,id,pair.options);summary.focus();};
        definition.append(' ',action);
      }
      if(physical&&physical.canConfirm&&(readiness.canCalculate||readiness.canConfirm)&&
          (id==='physicalSite'&&physical.site.confirmable||id==='physicalTrigger'&&!physical.site.confirmable&&physical.trigger.confirmable)){
        const label=physical.site.confirmable&&physical.trigger.confirmable?'Confirm same physical site and equivalent overflow trigger':
          physical.site.confirmable?'Confirm same physical measurement site':'Confirm equivalent physical overflow trigger';
        const action=element('button',label);action.type='button';action.className='btn';
        action.dataset.physicalConfirm=physical.site.confirmable?'site':'trigger';
        action.onclick=()=>{confirmComparisonPhysicalBasis(pair.observed,pair.model,pair.options);summary.focus();};
        definition.append(' ',action);
      }
      if(check.review?.reviewed_at)definition.append(' · Engineer-declared '+new Date(check.review.reviewed_at).toLocaleDateString('en-GB'));
      conditions.append(element('dt',(names[id]||id)+' · '+check.status),definition);
    }
    body.append(conditions);
  }
  details.addEventListener('toggle',refresh);
  for(const event of refreshEvents)window.addEventListener(event,refresh);
  for(const type of ['input','change'])document.addEventListener(type,({target})=>{
    if(watchedControls.has(target.id)||target.closest?.('#exclusionRows'))refresh();
  });
  refresh();
  return {refresh,open(key){
    if(key)selected=key;
    for(let parent=host.parentElement;parent;parent=parent.parentElement){
      if(parent.tagName==='DETAILS')parent.open=true;
      if(parent.classList.contains('tool-collapsed'))parent.querySelector('.tool-collapse-toggle')?.click();
    }
    details.open=true;
    refresh();
    summary.focus();
  }};
}
diagnostic.mountComparisonReadiness=mountComparisonReadiness;
diagnostic.mountDataComparisonReadiness=()=>{
  const host=$('comparisonBasisNotice');
  if(!host||host.dataset.readinessMounted)return;
  host.dataset.readinessMounted='true';
  diagnostic.dataComparisonReadiness=mountComparisonReadiness(host,()=>{
    const observed=mappingObject(state.mapping.observed);
    const fresh=state.comparisonSnapshot&&state.comparisonSnapshot.signature===comparisonInputSignature();
    return currentModels().map(model=>({
      key:sourceKey(model.id,model.col),observed,model,
      options:{physicalReview:true,coverage:fresh?state.comparisons.find(row=>row.model.id===model.id&&row.model.col===model.col)?.result?.coverage:null},
    }));
  },{hideWithoutPair:true});
};
document.addEventListener('DOMContentLoaded',()=>{
  const result=$('ratingSummary');
  if(!result)return;
  const host=element('div');
  host.id='ratingComparisonReadiness';
  result.before(host);
  diagnostic.ratingComparisonReadiness=mountComparisonReadiness(host,()=>{
    if($('ratingObsFlow').value&&$('ratingModelFlow').value)return [];
    const observed=mappingObject($('ratingObsDepth').value),model=mappingObject($('ratingModelDepth').value);
    const fresh=state.rating?.kind==='depth-agreement'&&state.rating.signature===ratingInputSignature();
    return [{key:$('ratingModelDepth').value,observed,model,options:{...ratingAgreementOptions(),
      coverage:fresh?state.rating.result.coverage:null}}];
  });
  const invalidateAgreement=()=>{
    if(state.rating?.kind!=='depth-agreement'||state.rating.signature===ratingInputSignature())return;
    state.rating=null;
    diagnostic.lastRating=null;
    globalThis.Plotly?.purge('ratingChart');
    result.textContent='Depth / level agreement inputs changed. Recalculate to refresh the assessment.';
    diagnostic.ratingComparisonReadiness.refresh();
  };
  for(const event of refreshEvents)window.addEventListener(event,invalidateAgreement);
  for(const type of ['input','change'])document.addEventListener(type,({target})=>{
    if(watchedControls.has(target.id)||target.closest?.('#exclusionRows'))invalidateAgreement();
  },true);
});
diagnostic.mountSpillConfiguration=(threshold,map,exclude)=>{
  const config=element('details'),summary=element('summary'),observed=element('select'),label=element('label','Observed depth or level');
  config.className='spill-assessment-configuration';config.open=true;
  config.append(summary,map);threshold.append(config);
  const status=$('spillRunStatus');
  if(status){status.setAttribute('role','status');config.after(status);}
  observed.id='spillObservedSelect';label.append(observed);map.prepend(label);
  const modelSelect=()=>$('spillModelSelect');
  let previousModelKey=modelSelect()?.value||'';
  const note=element('p'),advanced=element('details'),basis=element('div');
  note.className='spill-basis-note';basis.id='spillComparisonReadiness';
  advanced.append(element('summary','Exclusions and interpolation'),linkedField('gapInput','Maximum interpolation gap (s)'));
  if(exclude)advanced.append(exclude);
  map.append(linkedField('analysisStart','Assessment start'),linkedField('analysisEnd','Assessment end'));
  config.append(note,basis,advanced);
  function linkedField(id,caption){
    const input=$(id),copy=input.cloneNode(),field=element('label',caption);
    copy.id='spill-'+id;field.append(copy);
    const sync=()=>{copy.value=$(id)?.value??'';};
    for(const type of ['input','change']){
      copy.addEventListener(type,()=>{
        const original=$(id);
        if(!original)return;
        original.value=copy.value;
        original.dispatchEvent(new Event(type,{bubbles:true}));
      });
      document.addEventListener(type,event=>{if(event.target.id===id)sync();});
    }
    for(const type of ['icm:assessment-context-restored','icm:route-changed'])window.addEventListener(type,sync);
    sync();return field;
  }
  function updateSummary(){
    const selections=[['Observed',thresholdWorkspaceSeries('observed'),'obsThreshold'],
      ['Model',thresholdWorkspaceSeries('model'),'modelThreshold']].filter(([,ref])=>ref);
    const labels=selections.map(([role,ref,id])=>role+' '+(ref.asset_id||ref.display_name)+' · '+ref.column+
      ($(id).value!==''?' · threshold '+$(id).value+' '+(ref.unit||'unit unresolved'):'')+
      (ref.reference?' · '+ref.reference:''));
    const bounds=analysisBounds();
    summary.textContent='Assessment configuration'+(labels.length?' · '+labels.join(' / '):'')+
      (bounds.start||bounds.end?' · '+(bounds.start||'First sample')+' to '+(bounds.end||'Last sample'):' · Available period');
    note.textContent=Number($('offsetInput')?.value||0)
      ?'Spill assessment uses source model-clock timestamps. The Data time offset applies to paired graph metrics.'
      :'Thresholds use each series’ analysis unit and reference. Coverage separates missing and excluded time.';
  }
  function refreshChoices(){
    const eligible=allSeries().filter(row=>['depth','level'].includes(seriesQuantity(row.item,row.col)));
    observed.replaceChildren(new Option('Use the Data observed mapping','inherit'),new Option('No observed series',''),
      ...eligible.filter(row=>row.role!=='model').map(row=>new Option(row.label,row.key)));
    observed.value=state.spillObservedKey??'inherit';
    if(observed.selectedIndex<0){state.spillObservedKey=undefined;observed.value='inherit';}
    const model=modelSelect();
    if(model){
      const caption=model.closest('label')?.firstChild;
      if(caption?.nodeType===Node.TEXT_NODE)caption.textContent='Model scenario';
      const available=eligible.filter(row=>row.role!=='observed'||state.mapping.models.includes(row.key));
      const desired=state.spillModelKey??model.value;
      model.replaceChildren(new Option('No model selected',''),...available.map(row=>new Option(row.label,row.key)));
      model.value=available.some(row=>row.key===desired)?desired:'';
      previousModelKey=model.value;
    }
    updateSummary();
  }
  observed.addEventListener('change',()=>{
    state.spillObservedKey=observed.value==='inherit'?undefined:observed.value;
    $('obsThreshold').value='';
    $('obsThreshold').dispatchEvent(new Event('change',{bubbles:true}));
  });
  config.addEventListener('change',event=>{
    const model=event.target;
    if(model.id!=='spillModelSelect')return;
    const appliedKey=state.spillSnapshot?.evidenceSources?.model;
    const priorKey=state.spillModelKey??appliedKey??previousModelKey;
    if(priorKey&&priorKey!==model.value&&$('modelThreshold').value!==''){
      $('modelThreshold').value='';
      if($('graphModelThreshold'))$('graphModelThreshold').value='';
      $('spillRunStatus').textContent='Review and enter the model threshold for the selected scenario and reference.';
    }
    state.spillModelKey=model.value;
    previousModelKey=model.value;
    updateSummary();
    diagnostic.renderSpillsV2?.();
  });
  for(const type of ['icm:source-pool-changed','icm:comparison-mapping-changed','icm:assessment-context-restored',
    'icm:comparison-interpretation-changed'])window.addEventListener(type,refreshChoices);
  window.addEventListener('icm:route-changed',({detail})=>{
    if(detail.workspace!=='spills')return;
    refreshChoices();
    refreshSpillEvidence();
  });
  window.addEventListener('icm:spill-assessment-complete',updateSummary);
  const spillInputs=new Set(['analysisStart','analysisEnd','offsetInput','gapInput','modelThreshold','obsThreshold',
    'graphObsThreshold','graphModelThreshold']);
  function refreshSpillEvidence(){
    updateSummary();
    if(state.spillSnapshot)diagnostic.renderSpillsV2?.();
  }
  window.addEventListener('icm:exclusions-changed',refreshSpillEvidence);
  for(const type of ['input','change'])document.addEventListener(type,event=>{
    if(spillInputs.has(event.target.id)||event.target.closest?.('#exclusionRows'))refreshSpillEvidence();
  });
  refreshChoices();
  mountComparisonReadiness(basis,()=>{
    const observedSource=mappingObject(findSeriesFromWorkspace(thresholdWorkspaceSeries('observed')));
    const key=modelSelect()?.value||'',modelSource=mappingObject(key);
    return [{key,observed:observedSource,model:modelSource,getAssessmentSupport:diagnostic.spillAssessmentSupport,
      options:{physicalReview:true,purpose:'spill',offsetMinutes:0,thresholds:spillReadinessThresholds(observedSource,modelSource)}}];
  });
};
})();
