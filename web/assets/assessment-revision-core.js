/* SPDX-FileCopyrightText: 2026 Anzar Sajid and other applicable rights holders
 * SPDX-License-Identifier: AGPL-3.0-only */
(() => {
'use strict';

const maximumSnapshotSize=4*1024*1024;
const timestampRecordPolicy='stable-original-last-retained-v1';
const timestampSensitive=record=>/^(spill:|storage:|verification:|verification-matrix:|survey:)/.test(record.id)&&record.results.length>0;
const sections=[['basis','Evidence basis'],['inputs','Input'],['results','Result'],['review','Review'],['actions','Action']];
const own=(object,key)=>Object.hasOwn(object,key)?object[key]:undefined;
const object=value=>Boolean(value&&typeof value==='object'&&!Array.isArray(value));

function text(value,field,limit,optional=false){
  if(typeof value!=='string'||value.length>limit||(!optional&&!value.trim())||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value))
    throw new Error(`The assessment snapshot has an invalid ${field}.`);
  return value;
}

function readSnapshot(raw){
  if(typeof raw!=='string'||raw.length===0||raw.length>maximumSnapshotSize)
    throw new Error('Choose an assessment snapshot up to 4 MiB of decoded text.');
  if(new Blob([raw]).size>maximumSnapshotSize)throw new Error('Choose an assessment snapshot up to 4 MiB.');
  let packet;
  try{packet=JSON.parse(raw);}catch{throw new Error('The assessment snapshot is not valid JSON.');}
  if(!object(packet)||own(packet,'schema_version')!==1||!Array.isArray(own(packet,'records')))
    throw new Error('Choose a supported assessment snapshot schema.');
  const name=text(own(packet,'name'),'revision name',160);
  const build=text(own(packet,'build'),'build identity',40);
  if(!/^(?:local|[a-f0-9]{40})$/.test(build))throw new Error('The assessment snapshot has an invalid build identity.');
  const created=text(own(packet,'created')??'','timestamp label',64,true);
  if(packet.records.length>1024)throw new Error('An assessment snapshot can contain up to 1,024 evidence records.');
  let total=0;
  const identities=new Set();
  const records=packet.records.map(record=>{
    if(!object(record))throw new Error('The assessment snapshot has an invalid evidence record.');
    const id=text(own(record,'id'),'evidence identity',768);
    if(identities.has(id))throw new Error('The assessment snapshot contains duplicate evidence identities.');
    identities.add(id);
    const workspace=text(own(record,'workspace'),'workspace',96), title=text(own(record,'title'),'evidence title',384);
    const method=text(own(record,'method')??'','method version',192,true);
    const content=Object.fromEntries(sections.map(([key])=>{
      const fields=own(record,key);
      if(!Array.isArray(fields)||fields.length>2048||(total+=fields.length)>32000)
        throw new Error('The assessment snapshot exceeds the supported evidence field limit.');
      const unique=new Set();
      return [key,fields.map(field=>{
        if(!object(field))throw new Error('The assessment snapshot contains an invalid evidence field.');
        const identifier=text(own(field,'key'),'field identity',384);
        if(unique.has(identifier))throw new Error('The assessment snapshot contains duplicate field identities.');
        unique.add(identifier);
        const label=text(own(field,'label'),'field label',384);
        const unit=text(own(field,'unit')??'','result unit',160,true), value=own(field,'value');
        if(typeof value==='string')text(value,'value',10000,true);
        else if(value!==null&&typeof value!=='boolean'&&!Number.isFinite(value))
          throw new Error('The assessment snapshot has an invalid value.');
        return {key:identifier,label,unit,value};
      })];
    }));
    return {id,workspace,title,method,...content};
  });
  const candidateProvenance=own(packet,'candidate_provenance'), timestampPolicy=own(packet,'timestamp_record_policy');
  return {schema_version:1,name,build,created,...(timestampPolicy!=null?{timestamp_record_policy:text(timestampPolicy,'timestamp record policy',128,true)}:{}),...(candidateProvenance!=null?{candidate_provenance:text(candidateProvenance,'candidate provenance',4000,true)}:{}),records};
}

function compareSnapshots(baseline,current){
  const earlier=new Map(baseline.records.map(record=>[record.id,record]));
  const later=new Map(current.records.map(record=>[record.id,record]));
  const rows=[];
  const index=fields=>new Map(fields.map(field=>[field.key,field]));
  const sameValue=(left,right)=>left?.value===right?.value&&left?.unit===right?.unit;
  function methodReason(left,right){
    if(left.method!==right.method)return 'The recorded calculation method changed.';
    if(!left.method)return 'The calculation method is unavailable.';
    if((timestampSensitive(left)||timestampSensitive(right))&&(baseline.timestamp_record_policy!==timestampRecordPolicy||current.timestamp_record_policy!==timestampRecordPolicy))
      return 'Historical timestamp retention policy is not qualified; recalculate affected results. Raw recorded values remain available.';
    const other=index(right.basis);
    if(left.id.startsWith('verification-matrix:')||right.id.startsWith('verification-matrix:')){
      if(!recordedMatrixReview(left)||!recordedMatrixReview(right))return 'A matching dated site review is missing or incompatible; retain the recorded values as unqualified evidence.';
      if(!recordedMatrixSupport(left)||!recordedMatrixSupport(right))return 'The verification comparison requires the full event window with zero exclusions.';
      if(!recordedMatrixRain(left)||!recordedMatrixRain(right))return 'The recorded rainfall qualification fingerprint is unavailable.';
    }
    if(left.id.startsWith('verification:')||right.id.startsWith('verification:')){
      if(!recordedPhysicalSiteReview(left)||!recordedPhysicalSiteReview(right))
        return 'A matching dated physical site declaration is missing or incompatible; raw diagnostics are retained as unqualified evidence.';
    }
    if(left.id.startsWith('detriment:')||right.id.startsWith('detriment:')){
      if(!recordedDetrimentReview(left)||!recordedDetrimentReview(right))
        return 'A matching dated Detriment source-scope review is missing or incompatible; retain raw values as unqualified evidence.';
    }
    if(left.id.startsWith('storage:')||right.id.startsWith('storage:')){
      if(!recordedStorageBasis(left)||!recordedStorageBasis(right))
        return 'The exact storage level/flow source and conversion basis is missing or incompatible; raw volumes and storage values are retained.';
    }
    if(left.id.startsWith('spill:')||right.id.startsWith('spill:')){
      if(!recordedSpillBasis(left)||!recordedSpillBasis(right))
        return 'The exact recorded spill source, threshold or counting basis is missing or incompatible; raw counts and durations are retained.';
      if(!recordedSpillSupport(left)||!recordedSpillSupport(right))
        return 'Definitive count support is unavailable; retain the independent raw recorded values.';
    }
    if(left.basis.some(field=>field.key==='Reviewed scope supplied'&&field.value===false)||other.get('Reviewed scope supplied')?.value===false)
      return 'A reviewed assessment scope or dated period is unavailable.';
    if(left.basis.some(field=>field.key==='Complete discharge support'&&field.value===false)||other.get('Complete discharge support')?.value===false)
      return 'Complete discharge support is unavailable for a calendar volume comparison.';
    if(left.basis.some(field=>field.key==='Complete verification window'&&field.value===false)||other.get('Complete verification window')?.value===false)
      return 'The verification comparison requires the full event window with zero exclusions.';
    if(left.basis.some(field=>field.key==='Unique verification baseline'&&field.value===false)||other.get('Unique verification baseline')?.value===false)
      return 'More than one scenario uses this observed record and event. Review the pairings in Verification.';
    return left.basis.length!==other.size||left.basis.some(field=>!sameValue(field,other.get(field.key)))?
      'The recorded assessment basis changed.':null;
  }
  for(const id of new Set([...earlier.keys(),...later.keys()])){
    const left=earlier.get(id),right=later.get(id);
    const {workspace,title}=right||left;
    const record=(group,field,status,baselineValue,currentValue,note='')=>
      rows.push({id,workspace,title,group,field,status,baseline:baselineValue,current:currentValue,note});
    if(!left||!right){
      record('Evidence','Evidence record',right?'Added':'Removed',left?.title??null,right?.title??null);
      continue;
    }
    record('Method','Method version',left.method===right.method?'Unchanged':'Changed',left.method||null,right.method||null);
    const reason=methodReason(left,right);
    for(const [key,group] of sections){
      const first=index(left[key]),second=index(right[key]);
      for(const fieldId of new Set([...first.keys(),...second.keys()])){
        const a=first.get(fieldId),b=second.get(fieldId),field=(b||a).label;
        const render=cell=>cell?.value==null?null:cell.unit?`${cell.value} ${cell.unit}`:cell.value;
        const issue=key!=='results'?null:reason||(!a||!b||a.value===null||b.value===null?'Comparable values are missing.':
          a.unit!==b.unit?'The recorded result unit changed.':typeof a.value!==typeof b.value?'The reported value types differ.':null);
        const status=issue?'Not comparable':!a?'Added':!b?'Removed':sameValue(a,b)?'Unchanged':'Changed';
        record(group,field,status,render(a),render(b),issue||'');
      }
    }
  }
  return rows;
}

const checkedValue=value=>typeof value==='number'&&!Number.isFinite(value)?null:value??null;
function fields(entries){
  return entries.map(([label,value,unit])=>({key:label,label,value:checkedValue(value),unit:unit||''}));
}
function evidence(id,workspace,title,method,{basis=[],inputs=[],results=[],review=[],actions=[]}={}){
  return {id,workspace,title,method,...Object.fromEntries(Object.entries({basis,inputs,results,review,actions}).map(([key,values])=>[key,fields(values)]))};
}

const recordedJSON=value=>value==null?null:JSON.stringify(value,(_key,item)=>object(item)?
  Object.fromEntries(Object.entries(item).sort(([a],[b])=>a<b?-1:a>b?1:0)):item);

function storageAssessmentRecords(result,settings,workspaceBasis){
  const physical=result.physical||{};
  const sourcePair=recordedJSON({level:settings.level,flow:settings.flow,
    level_contract:result.level_contract,flow_contract:result.flow_contract});
  const basis=[...workspaceBasis,['Storage source pair',sourcePair],['Coverage start',physical.analysis_start],['Coverage end',physical.analysis_end],
    ['Supported level time',physical.valid_seconds,'s'],['Unknown level time',physical.unknown_seconds,'s'],
    ['Excluded level time',physical.excluded_seconds,'s'],['Level quantity',result.level_contract?.quantity],
    ['Threshold',result.threshold_canonical_m,'m'],['Target 12/24 count',settings.target_count],
    ['Applied source exclusions',recordedJSON(settings.exclusions)]];
  const sources=[['Level source',recordedJSON(settings.level)],['Flow source',recordedJSON(settings.flow)],
    ['Level conversion',recordedJSON(result.level_contract)],['Flow conversion',recordedJSON(result.flow_contract)],
    ['Entered threshold',settings.threshold,settings.threshold_unit]];
  const saved=[evidence('storage:assessment','Spills','Storage Assessment',result.method,{
    basis,inputs:sources,results:[['Assessment status',result.calculation_status]],
    review:[['Volume accounting',result.volume_year_basis]]
  })];
  for(const year of result.screening||[]){
    saved.push(evidence(`storage:episode:${year.year}`,'Spills',`Storage Assessment · episode year ${year.year}`,result.method,{
      basis:[...basis,['Volume attribution','Episode year'],['Discharge coverage fraction',year.coverage_fraction]],
      results:[['Required storage',year.required_storage_m3,'m³'],['Physical episodes',year.physical_blocks],
        ['Original 12/24 count',year.compatibility_spill_count],['Remaining 12/24 count',year.remaining_spill_count],
        ['Episode-attributed discharge',year.annual_block_volume_m3,'m³'],['Screening status',year.status]],
      review:[['Applicability',year.reason]]
    }));
  }
  for(const year of result.calendar_volumes||[]){
    saved.push(evidence(`storage:calendar:${year.year}`,'Spills',`Storage Assessment · calendar year ${year.year}`,result.method,{
      basis:[...basis,['Volume attribution','Calendar year'],['Complete discharge support',year.status==='complete']],
      results:[['Physical discharge',year.volume_m3,'m³'],
        // A complete year has no separate partial-volume diagnostic. Do not
        // turn a non-applicable null into a false unqualified self-comparison.
        ...(year.status!=='complete'||year.volume_m3_partial!=null?[['Retained supported discharge',year.volume_m3_partial,'m³']]:[]),
        ['Volume status',year.status]]
    }));
  }
  return saved;
}

function reportSource(source,includeName=true){
  if(!source)return null;
  const {path,id,name,reference,...provenance}=source;
  return includeName?{name,...provenance}:provenance;
}

// Compare a saved declaration with the actual recorded extraction objects;
// neither a sticky boolean nor an arbitrary attached review is sufficient.
// The review timestamp and proposal SHA are audit fields, not decision criteria.
function detrimentScopeSource(source){
  if(source==null)return null;
  if(!object(source)||typeof source.sha256!=='string'||!/^[a-f0-9]{64}$/.test(source.sha256)||!object(source.mapping)||!Object.keys(source.mapping).length)
    throw new Error('Missing source fingerprint or applied mapping.');
  const distinct=source.duplicate_review;
  if(distinct!=null&&(!object(distinct)||distinct.kind!=='distinct-source-declaration-v1'||!validReviewDate(distinct.reviewed_at)||
    distinct.sha256!==source.sha256||distinct.duplicate_of?.sha256!==source.sha256||
    typeof distinct.display_name!=='string'||!distinct.display_name.trim()||
    (source.name!=null&&source.name!==distinct.display_name)||typeof distinct.duplicate_of?.display_name!=='string'||
    !distinct.duplicate_of.display_name.trim()||distinct.display_name===distinct.duplicate_of.display_name||
    typeof distinct.reason!=='string'||!distinct.reason.trim()||distinct.reason.length>1000))throw new Error('Invalid distinct-source declaration.');
  return {sha256:source.sha256,...(distinct?{duplicate_review:distinct}:{}),report_kind:source.report_kind,mapping:source.mapping,
    unit:source.unit||'auto',duration_unit:source.duration_unit||'auto',ground_unit:source.ground_unit||'auto',
    flood_measure:source.flood_measure||source.measure||'auto',scope:(source.scope||'').trim(),datum:source.datum||'',
    period_start:source.period_start||'',period_end:source.period_end||'',template:(source.template||'').trim(),
    source_context:source.source_context||{},attribute_value:(source.attribute_value||'').trim()};
}
function validReviewDate(value){
  return typeof value==='string'&&/(?:Z|[+-]\d{2}:\d{2})$/.test(value)&&
    Number.isFinite(Date.parse(value))&&Date.parse(value)<=Date.now();
}
function matchesDetrimentScope(review,result){
  try{
    if(review?.kind!=='detriment-source-scope-v1'||!validReviewDate(review.reviewed_at))return false;
    const a=detrimentScopeSource(result.scenario_a),b=detrimentScopeSource(result.scenario_b);
    if(!a?.scope||a.scope!==b?.scope)return false;
    const expected={category:result.kind,counting_mode:result.criteria?.counting_mode||'summary',
      scenario_a:a,scenario_b:b,ground:detrimentScopeSource(result.ground_source),
      detail_a:detrimentScopeSource(result.detail_source_a),detail_b:detrimentScopeSource(result.detail_source_b)};
    return recordedJSON(expected)===recordedJSON(review.basis);
  }catch{return false;}
}
function recordedDetrimentReview(record){
  try{
    const basis=new Map(record.basis.map(field=>[field.key,field.value]));
    const inputs=new Map(record.inputs.map(field=>[field.key,field.value]));
    const review=new Map(record.review.map(field=>[field.key,field.value]));
    if(basis.get('Reviewed scope supplied')!==true||review.get('Source scope review basis')!=='engineer_declared_source_scope')return false;
    const [kind]=JSON.parse(record.id.slice('detriment:'.length));
    return matchesDetrimentScope(JSON.parse(review.get('Source scope attestation')),{
      kind,criteria:JSON.parse(basis.get('Criteria')),scenario_a:JSON.parse(basis.get('Baseline extraction')),
      scenario_b:JSON.parse(inputs.get('Proposed extraction')),ground_source:JSON.parse(basis.get('Ground extraction')),
      detail_source_a:JSON.parse(basis.get('Baseline detail extraction')),detail_source_b:JSON.parse(inputs.get('Proposal detail extraction'))
    });
  }catch{return false;}
}
function proposalExtractionBasis(source){
  if(!source)return null;
  // The proposed report can be a different file, but a changed measure,
  // mapping, unit or role is a different evidence basis, not a performance delta.
  try{
    const {sha256,source_context,scope,datum,period_start,period_end,template,...extraction}=detrimentScopeSource(source);
    return extraction;
  }catch{return null;}
}

function detrimentAssessmentRecord(result,row,{assetKind='report',baseline=null,proposal=null}={}){
  const anchor=reportSource(result.scenario_a),candidate=reportSource(result.scenario_b);
  const categories={flooding:'Flood volume',level:'Maximum level',spill:result.count_unit==='spills'?'Spill count':'Exported count'};
  const category=categories[result.kind],title=[row.asset_id,category,proposal].filter(Boolean).join(' · ');
  const attestation=result.qualification?.attestation;
  const reviewedScope=result.qualification?.reviewed===true&&result.qualification?.basis==='engineer_declared_source_scope'&&matchesDetrimentScope(attestation,result);
  const {scope_attestation:ignoredReview,...decisionCriteria}=result.criteria||{};
  const basis=[['Asset identity',assetKind],['Reviewed scope supplied',reviewedScope],['Reviewed common baseline revision',baseline],
    ['Baseline extraction',recordedJSON(reportSource(result.scenario_a,false))],
    ['Proposal scope',candidate.scope],['Proposal period start',candidate.period_start],['Proposal period end',candidate.period_end],
    ['Proposal datum',candidate.datum],['Proposal template',candidate.template],
    ['Proposal flood volume interpretation',candidate.flood_measure],['Proposal attribute filter',candidate.attribute_value],
    ['Proposal extraction basis',recordedJSON(proposalExtractionBasis(result.scenario_b))],
    ['Proposal detail extraction basis',recordedJSON(proposalExtractionBasis(result.detail_source_b))],
    ['Criteria',recordedJSON(decisionCriteria)],['New flooding policy',result.new_flooding_policy],
    ['Spill combination policy',result.spill_combination_policy],['Count tolerance',result.count_tolerance,row.unit],
    ['Duration tolerance',result.duration_tolerance_hours,'h'],['Counting mode',result.counting_mode],
    ['Date convention',result.date_convention],['Boundary policy',result.boundary_policy],
    ['Ground extraction',recordedJSON(reportSource(result.ground_source,false))],
    ['Baseline detail extraction',recordedJSON(reportSource(result.detail_source_a,false))]];
  const results=[[`${category} A`,row.a,row.unit],[`${category} B`,row.b,row.unit],[`Change in ${category.toLowerCase()}`,row.delta,row.unit],
    ['Assessment status',row.status],['Assessment flags',row.flags.join('; ')]];
  if(result.kind==='level')results.push(['Freeboard A',row.freeboard_a,'m'],['Freeboard B',row.freeboard_b,'m'],
    ['Change in freeboard',row.freeboard_change,'m']);
  if(result.kind==='spill')results.push(['Actual duration A',row.duration_a_hours,'h'],['Actual duration B',row.duration_b_hours,'h'],
    ['Change in actual duration',row.duration_delta_hours,'h'],['Count criterion status',row.count_status],
    ['Duration criterion status',row.duration_status]);
  return evidence('detriment:'+JSON.stringify([result.kind,assetKind,row.asset_id,proposal]),'Detriment assessment',title,result.method,{
    basis,inputs:[['Baseline report',anchor.name],['Proposed extraction',recordedJSON(candidate)],
      ['Proposal detail extraction',recordedJSON(reportSource(result.detail_source_b))],
      ['Baseline raw report values',recordedJSON(row.evidence_a)],['Proposed raw report values',recordedJSON(row.evidence_b)]],results,
    review:[['Source scope review basis',result.qualification?.basis||'legacy_declaration'],['Source scope attestation',recordedJSON(attestation)],['Applied assessment status',result.status]],
    actions:reviewedScope?[]:[['Review qualification','Matching dated source-scope review missing or incompatible; raw values are unqualified evidence.']]
  });
}

function includeDetriment(records,assetId){
  let matches=0,bytes=new Blob([JSON.stringify(records)]).size;
  const exact=row=>!assetId||row.asset_id===assetId;
  function append(result,row,identity){
    const record=detrimentAssessmentRecord(result,row,identity);
    bytes+=new Blob([JSON.stringify(record)]).size+1;
    if(records.length>=1024||bytes>=maximumSnapshotSize)
      throw new Error('The snapshot exceeds its evidence limit. Specify an exact Detriment asset ID or use the full Detriment audit export.');
    records.push(record);matches++;
  }
  for(const {result,assetIds} of window.ICMDetriment?.assessmentPairs()||[]){
    const selected=new Set(assetIds);
    for(const row of result.rows)if(exact(row)&&(!selected.size||selected.has(row.asset_id)))append(result,row);
  }
  for(const {assetKind,baseline,data} of window.HydraDetrimentScenarios?.assessmentGroups()||[]){
    for(const {label:proposal,result} of data.scenarios){
      for(const row of result?.rows||[])if(exact(row))append(result,row,{assetKind,baseline,proposal});
    }
  }
  if(assetId&&!matches)throw new Error('No current Detriment evidence matched that exact asset ID. Review the assessment and its applied asset list.');
}

function matchesSiteReview(attestation,row){
  const basis=attestation?.basis;
  const unitToken=value=>String(value||'').toLowerCase().replace(/³/g,'3').replace(/\s/g,'');
  const validUnits=row.quantity==='flow'?['m3/s','m3s','l/s','ls','lps','ml/d','mld','m3/d','m3d']:['m','mm'];
  const canonical=row.quantity==='flow'?'m3/s':'m';
  const valid=(pair,role,fingerprint,column,registered)=>pair?.role===role&&registered.includes(pair.registered_role??null)&&
    /^[a-f0-9]{64}$/.test(fingerprint||'')&&pair.source?.fingerprint===fingerprint&&pair.source?.column===column&&pair.source?.quantity===row.quantity&&
    unitToken(pair.source.canonicalUnit)===canonical&&validUnits.includes(unitToken(pair.source.unit))&&object(pair.source.interpretation);
  return Boolean(['flow','depth'].includes(row.quantity)&&attestation?.kind==='same-site-and-quantity'&&validReviewDate(attestation.reviewed_at)&&
    basis?.quantity===row.quantity&&valid(basis.observed,'observed',row.observed_sha256,row.observed_column,[null,'observed'])&&
    valid(basis.modelled,'modelled',row.model_sha256,row.model_column,[null,'model','modelled']));
}
function matrixSupport(start,end,requested,common,excluded){
  const timestamp=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?$/;
  if(!timestamp.test(start||'')||!timestamp.test(end||''))return false;
  const duration=(Date.parse(end+'Z')-Date.parse(start+'Z'))/1000;
  return Number.isFinite(duration)&&duration>0&&Number.isFinite(requested)&&Number.isFinite(common)&&excluded===0&&
    Math.abs(requested-duration)<=.001&&Math.abs(common-duration)<=.001;
}

const recordValue=(record,group,key)=>record[group].find(field=>field.key===key)?.value;
function recordedMatrixReview(record){
  const value=(group,key)=>recordValue(record,group,key);
  if(value('basis','Site review recorded')!==true)return false;
  try{
    const declaration=JSON.parse(value('review','Site attestation'));
    return matchesSiteReview(declaration,{
      quantity:value('basis','Quantity'),observed_sha256:value('basis','Observed SHA-256'),
      observed_column:value('basis','Observed channel'),model_sha256:value('inputs','Model SHA-256'),model_column:value('inputs','Model channel')
    })&&value('basis','Observed reviewed interpretation')===recordedJSON(declaration.basis.observed.source);
  }catch{return false;}
}
function recordedMatrixSupport(record){
  const get=key=>recordValue(record,'basis',key);
  return get('Complete verification window')===true&&matrixSupport(get('Event start'),get('Event end'),get('Requested support'),get('Common support'),get('Exclusions'));
}
function recordedMatrixRain(record){return /^[a-f0-9]{64}$/.test(recordValue(record,'basis','Rainfall evidence SHA-256')||'');}

function verificationMatrixRecords(snapshot){
  if(!snapshot)return [];
  const keys=['coverage','peak','volume','timing'],labels={coverage:'Common event coverage',peak:'Peak error',volume:'Volume error',timing:'Peak delay'};
  const identity=row=>JSON.stringify([snapshot.quantity,row.observed_sha256,row.observed_column,row.start,row.end]);
  const count=new Map();
  for(const row of snapshot.rows){const key=identity(row);count.set(key,(count.get(key)||0)+1);}
  return snapshot.rows.map(row=>{
    const key=identity(row),unique=count.get(key)===1,raw=row.evidence||{};
    const siteReviewed=matchesSiteReview(row.site_attestation,{...row,quantity:snapshot.quantity});
    const checks=keys.filter(item=>Object.hasOwn(row.checks,item)).map(item=>[labels[item],row.checks[item]]);
    const full=row.complete_support===true&&raw.status==='complete'&&matrixSupport(row.start,row.end,raw.requested_seconds,raw.common_support_seconds,raw.excluded_seconds);
    const id='verification-matrix:'+key+(unique?'':':'+JSON.stringify([row.model_sha256,row.model_column]));
    return evidence(id,'Verification',`${row.observed_name} · ${row.start} to ${row.end}`,snapshot.method,{
      basis:[['Quantity',snapshot.quantity],['Observed channel',row.observed_column],['Observed SHA-256',row.observed_sha256],
        ['Event start',row.start],['Event end',row.end],['Rainfall qualification',snapshot.rainfall_basis],
        ['Rainfall evidence SHA-256',row.rainfall_provenance],['Maximum sample gap',snapshot.maximum_gap_seconds,'s'],
        ['Model clock shift',snapshot.model_offset_minutes,'min'],['Project criteria',recordedJSON(snapshot.criteria)],
        ['Site review recorded',siteReviewed],['Observed reviewed interpretation',siteReviewed?recordedJSON(row.site_attestation.basis.observed.source):null],['Unique verification baseline',unique],['Complete verification window',Boolean(full)],['Requested support',raw.requested_seconds,'s'],
        ['Common support',raw.common_support_seconds,'s'],['Exclusions',raw.excluded_seconds,'s'],['Observed peak',raw.observed_peak,raw.unit],
        ['Observed event volume',raw.observed_volume_m3,'m³']],
      inputs:[['Model source',row.model_name],['Model channel',row.model_column],['Model SHA-256',row.model_sha256],
        ['Observed exclusions',recordedJSON(row.observed_exclusions)],['Model exclusions',recordedJSON(row.model_exclusions)]],
      results:[['Modelled peak',raw.modelled_peak,raw.unit],['Modelled event volume',raw.modelled_volume_m3,'m³'],
        ...checks.map(([label,metric])=>[label,metric.status==='Withheld'?null:metric.value,metric.unit])],
      review:[['Site attestation',recordedJSON(row.site_attestation)],['Engineer comment',row.comment],...checks.map(([label,metric])=>[label+' review',[metric.status,metric.reason].filter(Boolean).join(' · ')])],
      actions:[...(!siteReviewed?[['Review qualification','Matching dated site review missing; values are unqualified evidence.']]:[]),...(row.error?[['Result investigation',row.error]]:[])]
    });
  });
}

function surveyReviewFields(state){
  const review=state?.review;
  return review?[['Review evidence',state.review_current?'Current':'Historical'],['Recorded engineer rating',review.reviewed_status],
    ['Reported rating',state.review_current?state.reviewed:state.calculated],['Calculated at review',review.calculated_status_at_review],
    ['Engineer rationale',review.reason],['Reviewer',review.reviewer],['Reviewed at',review.reviewed_at]]:[];
}

function* surveyAssessmentRecords(batch,balance,context,analysisBasis,monitorId,sourceAt,reviews){
  const specs=context.monitor_sources||[],rain=context.rain_sources||[];
  const names=new Map((context.association||[]).map(entry=>[entry.monitor,entry]));
  const monitorSources=new Map(specs.map(({path,monitor,match_status,depth_col,velocity_col,flow_col})=>
    [monitor,{source:sourceAt(path),match:match_status,depth:depth_col,velocity:velocity_col,flow:flow_col}]));
  const gaugeSources=new Map(rain.map(({path,gauge,column,rainfall_semantics,match_status})=>
    [gauge,{source:sourceAt(path),column,interpretation:rainfall_semantics,match:match_status}]));
  const networkGauges=recordedJSON([...gaugeSources]);
  const base=[...analysisBasis,['Workbook SHA-256',context.association_source?.sha256],['Workbook sheet',context.association_source?.sheet],
    ['Population basis exceeds 50,000',context.population_above_50k],['Rain gauge fault cutoff applied',context.apply_fault_cutoff]];
  const applies=name=>!monitorId||name===monitorId;
  if(batch&&!monitorId){
    const monitors=batch.monitors||[],complete=monitors.filter(row=>row.status==='complete').length,network=batch.network;
    yield evidence('survey:overview','Flow survey','Complete survey assessment',network?.method||'',{
      basis:[...base,['Rainfall criteria',recordedJSON(network?.criteria)],['Mapped gauges',networkGauges]],
      results:[['Monitor count',monitors.length],['Fully assessed monitors',complete],['Partial or unavailable monitors',monitors.length-complete],
        ['Network-qualified WAPUG events',network?.qualified_wapug_events?.length??0]]
    });
  }
  for(const monitor of batch?.monitors||[]){
    if(!applies(monitor.monitor))continue;
    const id=monitor.monitor,weekly=monitor.weekly,response=monitor.event_response,comment=reviews?.monitorComment(id);
    const basis=[...base,['Monitor ID',id],['Hydraulic channels',recordedJSON(monitorSources.get(id))],
      ['Mapped rainfall gauge',monitor.rain_gauge],['Mapped rain source',recordedJSON(gaugeSources.get(monitor.rain_gauge))],
      ['Workbook diameter',monitor.diameter_mm,'mm'],['Channel interpretation',recordedJSON(monitor.contracts)]];
    yield evidence('survey:monitor:'+id,'Flow survey',id,weekly?.method||'complete-survey-context-v1',{
      basis,results:[['Survey assessment status',monitor.status],['Assessed weeks',weekly?.weeks?.length],['Response events',response?.rows?.length]],
      review:comment?[['Monitor engineering comment',comment.text],['Comment author',comment.author],['Comment recorded at',comment.updated_at]]:[],
      actions:monitor.reason?[['Investigation',monitor.reason]]:[]
    });
    for(const week of weekly?.weeks||[]){
      yield evidence('survey:week:'+JSON.stringify([id,week.week_ending]),'Flow survey',`${id} · week ending ${week.week_ending}`,weekly.method,{
        basis:[...basis,['Week start',week.start],['Week end',week.end],['Weekly criteria',recordedJSON(weekly.criteria)]],
        results:[['Rainfall',week.rain_total_mm,'mm'],['Depth coverage',week.depth_coverage_percent,'%'],
          ['Velocity coverage',week.velocity_coverage_percent,'%'],['Flow coverage',week.flow_coverage_percent,'%'],
          ['Assessable samples',week.assessable_samples],['Excluded samples',week.excluded_samples],['RAG decision',week.rag],
          ['WAPUG storm',week.wapug_storm],['Survey suitability',week.iw_suitability]],
        review:[['Decision basis',week.decision_path],...surveyReviewFields(reviews?.reviewedWeekState('monitor-week',id,week))]
      });
    }
    for(const event of response?.rows||[]){
      yield evidence('survey:event:'+JSON.stringify([id,event.event,event.event_start,event.event_end]),'Flow survey',`${id} · ${event.event_start}`,response.method,{
        basis:[...basis,['Event start',event.event_start],['Event end',event.event_end],['Event label',event.event],
          ['Event criteria',recordedJSON(response.criteria)],['Response-window start',event.response_window_start],['Response-window end',event.response_window_end],['Rain event support',event.rain_event_support_complete],['D/V response support',event.depth_velocity_support_complete],['Flow peak window support',event.q_peak_window_support_complete],['Depth at peak aligned',event.depth_at_peak_alignment_complete],['Initial flow aligned',event.q_initial_alignment_complete],['DWF window support',event.q_dwf_support_complete],['Network qualification criteria',recordedJSON(batch.network?.criteria)],
          ['Network rainfall sources',networkGauges]],
        results:[['Observed depth and velocity response',event.depth_velocity_response],['Response-window support complete',event.response_window_support_complete],['Observed depth at peak flow',event.min_depth_at_peak_flow_m,'m'],
          ['Minimum depth criterion',event.min_depth_threshold_m,'m'],['Depth criterion status',event.min_depth_pass],['Observed depth criterion (diagnostic if unsupported)',event.observed_min_depth_pass],
          ['Observed response ratio',event.response_ratio],['Response ratio criterion',event.response_ratio_threshold],
          ['Ratio criterion status',event.response_ratio_pass],['Observed ratio criterion (diagnostic if unsupported)',event.observed_response_ratio_pass]],review:[['Recorded comments',(event.comments||[]).join(' · ')]]
      });
    }
  }
  for(const row of balance?.rows||[]){
    if(!applies(row.downstream_monitor))continue;
    const id=row.downstream_monitor,upstream=row.upstream_monitors||[];
    const scope=[id,...upstream].map(name=>[name,monitorSources.get(name),names.get(name)]);
    yield evidence('survey:balance:'+JSON.stringify([id,row.week_ending]),'Flow survey',`${id} · volume balance ${row.week_ending}`,balance.method,{
      basis:[...base,['Monitored branch',recordedJSON(scope)],['Week ending',row.week_ending],['Scope start',balance.period?.start],
        ['Scope end',balance.period?.end],['Balance criteria',recordedJSON(balance.criteria)],['Least common coverage',row.minimum_coverage_fraction]],
      results:[['Downstream volume',row.downstream_volume_m3,'m³'],['Upstream volume',row.upstream_sum_m3,'m³'],
        ['Deficit',row.deficit_m3,'m³'],['Deficit percentage',row.deficit_percent,'%'],['Balance ratio',row.balance_ratio],
        ['Analytical RAG',row.rag],['Legacy FSAT status',row.legacy_fsat_status]],
      review:[['RAG rationale',row.rag_reason],['Applicability',balance.caveat],...surveyReviewFields(reviews?.reviewedBalanceState(row))],
      actions:[['Review',row.recommendation]]
    });
  }
}

async function collectAssessment(name,note,action,assetId,monitorId){
  text(name,'revision name',160);
  const verification=await window.HydraVerificationMatrix?.assessmentSnapshot(name);
  const settings=workspaceObject(false),analysis=settings.analysis||{},signature=comparisonInputSignature();
  const analysisBasis=[['Project clock',settings.time_basis],['Start',analysis.analysis_start],['End',analysis.analysis_end],
    ['Maximum sample gap',analysis.max_gap_seconds,'s'],['Applied exclusions',JSON.stringify(settings.exclusions||[])]];
  const sourceMetadata=source=>JSON.stringify([source?.sha256,source?.column,source?.quantity,source?.unit,source?.reference]);
  const notes=$('reviewNotes')?.value||'';
  const records=[evidence('project-context','Reports','Assessment record','workspace-context-v1',{
    inputs:[...analysisBasis,['Model shift',analysis.time_offset_minutes,'min'],['Rainfall scale',analysis.rain_factor],
      ['Detriment capture asset ID',assetId||null],['Survey capture monitor ID',monitorId||null]],
    review:[['Workspace review note',notes],['Revision review note',note]],actions:[['Engineer action',action]]
  }),...(window.HydraDesignCalculations?.assessmentRecords()||[]),...verificationMatrixRecords(verification)];
  const comparison=state.comparisonSnapshot;
  if(comparison?.signature===signature){
    const observed=comparison.config?.mapping?.observed;
    const baseTitle=model=>`${model.asset_id||model.display_name||'Scenario'} · ${model.column}`;
    const titleCounts=new Map();
    for(const item of comparison.results){if(item.model){const base=baseTitle(item.model);titleCounts.set(base,(titleCounts.get(base)||0)+1);}}
    for(const result of comparison.results){
      const {model,result:outcome,error}=result;
      if(!model)continue;
      const base=baseTitle(model),collision=titleCounts.get(base)>1;
      // Keep the established ID for unambiguous comparisons; a coincident
      // label needs explicit source identity instead of dropping both records.
      const id='verification:'+(collision?JSON.stringify([base,model.display_name,model.sha256]):base);
      const title=collision?`${base} · ${model.display_name} [SHA ${model.sha256.slice(0,10)}]`:base;
      const unit=outcome?.comparison_unit||'';
      const values=outcome?.metrics||{};
      // Match the exact recorded source reference, not just equal bytes/channel.
      // Explicitly declared distinct source contexts may share a fingerprint.
      const matches=(settings.comparison_readiness||[]).filter(row=>row.kind==='Data / Verification'&&recordedJSON(row.model)===recordedJSON(model));
      const physical=matches.length===1?matches[0].physical_basis:null;
      const quantities=[['RMSE',values.rmse,unit],['MAE',values.mae,unit],['Mean bias',values.mean_bias,unit],
        ['NSE',values.nse],['KGE 2009',values.kge_2009]];
      records.push(evidence(id,'Verification',title,[outcome?.pairing_method,outcome?.coverage?.comparison_method].filter(Boolean).join(' · '),{
        basis:[...analysisBasis,['Observed source',sourceMetadata(observed)],['Observed site identity',observed?.asset_id],
          ...(observed?.duplicate_review?[['Observed distinct source declaration',recordedJSON(observed.duplicate_review)]]:[]),['Quantity',outcome?.observed_quantity],
          ['Metric weighting',outcome?.metric_weighting],['Requested support',outcome?.coverage?.requested_seconds,'s'],
          ['Common valid support',outcome?.coverage?.common_support_seconds,'s'],['Coverage',outcome?.coverage_fraction]],
        inputs:[['Model source',sourceMetadata(model)],['Model site identity',model.asset_id],
          ...(model.duplicate_review?[['Model distinct source declaration',recordedJSON(model.duplicate_review)]]:[]),['Model shift',analysis.time_offset_minutes,'min']],
        results:quantities,review:[['Calculation status',outcome?.calculation_status||'Unavailable'],['Physical site declaration',recordedJSON(physical?.site?.review)]],
        actions:[...(!physical?.qualified?[['Site qualification','Dated physical site declaration is missing or incompatible; raw diagnostics only.']]:[]),...(error?[['Result investigation',error]]:[])]
      }));
    }
  }else if(comparison)records.push(evidence('stale:verification','Verification','Comparison freshness','',{
    actions:[['Recalculate','Verification evidence is stale for the current inputs.']]}));

  const spills=state.spillSnapshot;
  if(spills?.signature===spillInputSignature()){
    for(const [key,label] of [['observed','Observed EDM'],['model','Modelled spill']]){
      const result=spills.results[key];
      for(const year of result?.yearly_summary||[]){
        const source=workspaceSeries(spills.evidenceSources[key]);
        const id=`spill:${key}:${source?.asset_id||source?.column||label}:${year.year}`;
        records.push(evidence(id,'Spills',`${label} · ${year.year}`,result.method||result.count_method||'',{
          basis:[...analysisBasis.filter(([key])=>key!=='Applied exclusions'),['Asset',source?.asset_id||source?.column],['Period start',year.analysis_start],
            ['Period end',year.analysis_end],['Count support',year.count_status],['Requested time',year.requested_hours,'h'],['Valid time',year.valid_hours,'h'],
            ['Unknown time',year.unknown_hours,'h'],['Excluded time',year.excluded_hours,'h'],
            ['Spill source identity',recordedJSON(source?{sha256:source.sha256,display_name:source.display_name,column:source.column,
              asset_id:source.asset_id,quantity:source.quantity,unit:source.unit,reference:source.reference,duplicate_review:source.duplicate_review||null}:null)],
            ['Hydraulic threshold basis',result.threshold,source?.unit],['Source-specific exclusions',recordedJSON(spills.config?.applied_exclusions?.[key])],
            ['Count basis',result.count_policy]],
          inputs:[['Source',sourceMetadata(source)],['Hydraulic threshold',result.threshold,source?.unit]],
          results:[['12/24 count',year.spill_count],['Physical duration',year.duration_hours,'h']]
        }));
      }
    }
  }else if(spills)records.push(evidence('stale:spills','Spills','Spill evidence freshness','',{
    actions:[['Recalculate','Spill evidence is stale for the current inputs.']]}));

  if(state.storage){
    const storageSignature=storageInputSignature();
    if(state.storageSignature===storageSignature)records.push(...storageAssessmentRecords(state.storage,JSON.parse(storageSignature),analysisBasis));
    else records.push(evidence('stale:storage','Spills','Storage evidence freshness','',{
      actions:[['Recalculate','Storage evidence is stale for the current inputs.']]}));
  }

  const reviews=diagnostic.verificationReviews?.report()||[];
  for(const review of reviews)records.push(evidence('review:'+JSON.stringify([review.asset,review.scenario,review.period]),
    'Verification',`${review.asset} · ${review.scenario}`,'engineer-review-v1',{
      basis:[['Period start',review.period?.start],['Period end',review.period?.end]],
      review:[['Decision',review.decision],['Comments',review.comments],['References',review.references]]
    }));

  const survey=diagnostic.survey,batch=diagnostic.surveyFresh?.('complete')?survey.batch:null;
  const separateBalance=diagnostic.surveyFresh?.('balance')?survey.balance:null;
  if(batch||separateBalance){
    const context=JSON.parse(batch?survey.batchSignature:survey.balanceSignature);
    const byPath=new Map([...state.files.values()].filter(item=>item.status==='ready').map(item=>[item.virtualPath,item.hash]));
    let bytes=new Blob([JSON.stringify(records)]).size,matches=0;
    for(const record of surveyAssessmentRecords(batch,separateBalance||batch?.volume_balance,context,analysisBasis,monitorId,
      path=>byPath.get(path)||null,diagnostic.workflow26)){
      bytes+=new Blob([JSON.stringify(record)]).size+1;
      if(records.length>=1024||bytes>=maximumSnapshotSize)
        throw new Error('The snapshot exceeds its evidence limit. Specify an exact Flow survey monitor ID or use the Flow survey report.');
      records.push(record);matches++;
    }
    if(monitorId&&!matches)throw new Error('No current survey evidence matched that exact monitor ID.');
  }else if(monitorId)throw new Error('Calculate a current survey assessment before filtering by monitor ID.');
  if(survey?.batch&&!batch)records.push(evidence('stale:survey','Flow survey','Survey evidence freshness','',{
    actions:[['Recalculate','The complete survey assessment is stale for the current inputs.']]}));

  includeDetriment(records,assetId);
  return readSnapshot(JSON.stringify({schema_version:1,name,build:buildToken,created:new Date().toISOString(),timestamp_record_policy:timestampRecordPolicy,candidate_provenance:document.querySelector('meta[name="hb-development-preview"]')?.content,records}));
}

function recordedPhysicalSiteReview(record){
  try{
    const review=JSON.parse(recordValue(record,'review','Physical site declaration')||'null');
    const valid=globalThis.ICMComparisonReadiness?.restorePhysicalReviews([review])||[];
    if(valid.length!==1||valid[0].kind!=='site')return false;
    const basis=JSON.parse(valid[0].scope);
    const observed=JSON.parse(recordValue(record,'basis','Observed source')||'null');
    const model=JSON.parse(recordValue(record,'inputs','Model source')||'null');
    const declaration=(section,key)=>JSON.parse(recordValue(record,section,key)||'null');
    const distinctValid=(distinct,sha)=>distinct==null||(
      object(distinct)&&distinct.kind==='distinct-source-declaration-v1'&&validReviewDate(distinct.reviewed_at)&&
      distinct.sha256===sha&&distinct.duplicate_of?.sha256===sha&&
      typeof distinct.display_name==='string'&&distinct.display_name.trim()&&
      typeof distinct.duplicate_of?.display_name==='string'&&distinct.duplicate_of.display_name.trim()&&
      distinct.display_name!==distinct.duplicate_of.display_name&&
      typeof distinct.reason==='string'&&distinct.reason.trim()&&distinct.reason.length<=1000);
    const matches=(source,meta,asset,distinct)=>Array.isArray(meta)&&source?.fingerprint===meta[0]&&
      source.column===meta[1]&&source.quantity===meta[2]&&source.canonicalUnit===meta[3]&&
      String(source.datum||'').trim().toLowerCase()===String(meta[4]||'').trim().toLowerCase()&&
      (source.interpretation?.asset??null)===(asset??null)&&distinctValid(distinct,meta[0])&&
      recordedJSON(source.interpretation?.distinct_source_declaration??null)===recordedJSON(distinct??null);
    return matches(basis.observed,observed,recordValue(record,'basis','Observed site identity'),
      declaration('basis','Observed distinct source declaration'))&&
      matches(basis.model,model,recordValue(record,'inputs','Model site identity'),
      declaration('inputs','Model distinct source declaration'));
  }catch{return false;}
}
// Independently valid spill counts do not need a second source to be shown.
// Between revisions, however, an unchanged physical trigger and exact source
// interpretation are required. A change of source bytes, alias declaration,
// threshold, period, coverage or count policy is a basis change, not a delta.
function recordedSpillBasis(record){
  try{
    const source=JSON.parse(recordValue(record,'basis','Spill source identity')||'null');
    const metadata=JSON.parse(recordValue(record,'inputs','Source')||'null');
    const threshold=record.basis.find(f=>f.key==='Hydraulic threshold basis');
    const input=record.inputs.find(f=>f.key==='Hydraulic threshold');
    const exclusions=JSON.parse(recordValue(record,'basis','Source-specific exclusions')||'null');
    const policy=recordValue(record,'basis','Count basis');
    if(!object(source)||!/^[a-f0-9]{64}$/.test(source.sha256||'')||typeof source.column!=='string'||!source.column.trim()||
      typeof source.display_name!=='string'||!source.display_name.trim()||!['depth','level'].includes(source.quantity)||
      typeof source.unit!=='string'||!source.unit.trim()||!Array.isArray(metadata)||
      recordedJSON(metadata)!==recordedJSON([source.sha256,source.column,source.quantity,source.unit,source.reference??null])||
      (source.asset_id||source.column)!==recordValue(record,'basis','Asset')||!threshold||!input||
      !Number.isFinite(threshold.value)||threshold.value!==input.value||threshold.unit!==input.unit||
      threshold.unit!==source.unit||!Array.isArray(exclusions)||typeof policy!=='string'||!policy.trim())return false;
    const distinct=source.duplicate_review;
    if(distinct!=null&&(!object(distinct)||distinct.kind!=='distinct-source-declaration-v1'||!validReviewDate(distinct.reviewed_at)||
      distinct.sha256!==source.sha256||distinct.display_name!==source.display_name||
      distinct.duplicate_of?.sha256!==source.sha256||typeof distinct.duplicate_of?.display_name!=='string'||
      !distinct.duplicate_of.display_name.trim()||distinct.duplicate_of.display_name===source.display_name||
      typeof distinct.reason!=='string'||!distinct.reason.trim()||distinct.reason.length>1000))return false;
    return true;
  }catch{return false;}
}
// Storage results bind both worker-local source references and physical
// conversion contracts. Earlier episode/calendar records lack that basis.
function recordedStorageBasis(record){
  try{
    const pair=JSON.parse(recordValue(record,'basis','Storage source pair')||'null');
    const sourceValid=(source,contract,quantities,unit)=>{
      if(!object(source)||!/^[a-f0-9]{64}$/.test(source.sha256||'')||
        typeof source.column!=='string'||!source.column.trim()||typeof source.display_name!=='string'||!source.display_name.trim()||
        !object(contract)||!quantities.includes(contract.quantity)||contract.canonical_unit!==unit||
        contract.unit_status!=='resolved'||!Number.isFinite(contract.scale_to_canonical)||contract.scale_to_canonical<=0)return false;
      const alias=source.duplicate_review;
      if(alias!=null&&(!object(alias)||alias.kind!=='distinct-source-declaration-v1'||!validReviewDate(alias.reviewed_at)||
        alias.sha256!==source.sha256||alias.display_name!==source.display_name||alias.duplicate_of?.sha256!==source.sha256||
        typeof alias.duplicate_of?.display_name!=='string'||!alias.duplicate_of.display_name.trim()||alias.duplicate_of.display_name===alias.display_name||
        typeof alias.reason!=='string'||!alias.reason.trim()||alias.reason.length>1000))return false;
      return true;
    };
    if(!object(pair)||!sourceValid(pair.level,pair.level_contract,['depth','level'],'m')||
      !sourceValid(pair.flow,pair.flow_contract,['flow'],'m³/s'))return false;
    if(record.id==='storage:assessment')return ['Level source','Flow source','Level conversion','Flow conversion'].every((label,index)=>
      recordedJSON(JSON.parse(recordValue(record,'inputs',label)||'null'))===recordedJSON([pair.level,pair.flow,pair.level_contract,pair.flow_contract][index]));
    return true;
  }catch{return false;}
}
function recordedSpillSupport(record){
  const get=key=>recordValue(record,'basis',key);
  const modelClockHours=value=>typeof value==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?$/.test(value)?Date.parse(value+'Z')/3600000:NaN;
  const requested=get('Requested time'),valid=get('Valid time'),unknown=get('Unknown time'),excluded=get('Excluded time');
  const span=modelClockHours(get('Period end'))-modelClockHours(get('Period start'));
  return get('Count support')==='definitive'&&[requested,valid,unknown,excluded,span].every(Number.isFinite)&&
    requested>0&&valid>0&&span>0&&unknown>=0&&excluded>=0&&unknown<=1e-6/3600&&excluded<=1e-6/3600&&
    Math.abs(requested-span)<=1e-6&&Math.abs(valid+unknown+excluded-requested)<=1e-6;
}
function snapshotQualification(packet){
  const groups=new Map(),add=(reason)=>groups.set(reason,(groups.get(reason)||0)+1);
  let evidenceCount=0;
  for(const record of packet?.records||[]){
    const value=(group,key)=>recordValue(record,group,key),id=record.id;
    if(record.results.length)evidenceCount++;
    if(id.startsWith('stale:'))add('Stale assessment evidence');
    if(id.startsWith('detriment:')){
      if(!recordedDetrimentReview(record))add('Detriment source-scope review missing or incompatible');
      if(value('review','Applied assessment status')!=='complete'||
          ['unmatched','unavailable'].includes(value('results','Assessment status'))||
          String(value('results','Assessment flags')||'').includes('freeboard_unavailable')||
          ['Count criterion status','Duration criterion status'].some(key=>value('results',key)==='unavailable'))
        add('Detriment applied assessment has incomplete evidence');
    }
    if(id.startsWith('verification-matrix:')){
      if(!recordedMatrixReview(record))add('Verification site review missing or incompatible');
      if(!recordedMatrixSupport(record))add('Verification event coverage incomplete');
      if(!recordedMatrixRain(record))add('Verification rainfall fingerprint missing');
      if(value('basis','Unique verification baseline')!==true)add('Verification baseline ambiguous');
    }
    if(id.startsWith('survey:week:')||id.startsWith('survey:balance:')){
      if(value('review','Review evidence')!=='Current'||!String(value('review','Reviewer')||'').trim()||!validReviewDate(value('review','Reviewed at')))
        add('Survey dated review missing or historical');
      if((id.startsWith('survey:week:')&&value('results','RAG decision')==='Grey')||
         (id.startsWith('survey:balance:')&&value('results','Analytical RAG')==='Grey'))add('Survey calculated support incomplete');
    }
    if(id.startsWith('survey:event:'))add('Event Response record lacks dedicated scoped review qualification');
    if(id.startsWith('survey:monitor:')&&value('results','Survey assessment status')!=='complete')add('Survey monitor assessment incomplete');
    if(id.startsWith('survey:overview')&&Number(value('results','Partial or unavailable monitors'))>0)add('Complete survey context has unavailable monitors');
    if(id.startsWith('storage:')&&!recordedStorageBasis(record))add('Storage exact level/flow source or conversion basis missing or incompatible');
    if(id.startsWith('storage:calendar:')&&value('basis','Complete discharge support')!==true)add('Storage calendar volume support incomplete');
    if(id.startsWith('spill:')){
      if(!recordedSpillSupport(record))add('Spill count support incomplete or inconsistent');
      if(!recordedSpillBasis(record))add('Spill exact source, threshold or counting basis missing or incompatible');
    }
    if(id==='storage:assessment'&&value('results','Assessment status')!=='complete')add('Storage assessment incomplete');
    if(id.startsWith('storage:episode:')&&value('results','Screening status')!=='complete')add('Storage episode screening incomplete');
    if(id.startsWith('verification:')){
      if(value('review','Calculation status')!=='complete')add('Verification comparison calculation incomplete');
      if(!recordedPhysicalSiteReview(record))add('Verification physical site declaration missing or incompatible');
    }
    if(timestampSensitive(record)&&packet.timestamp_record_policy!==timestampRecordPolicy)add('Historical timestamp retention policy not qualified; recalculate affected result');
    if(record.results.length&&!record.method)add('Calculation method not recorded');
  }
  if(!evidenceCount)add('No calculated assessment evidence captured');
  const reasons=[...groups].map(([reason,count])=>reason+' ('+count+' record'+(count===1?'':'s')+')');
  return {status:reasons.length?'DRAFT / UNREVIEWED':'CURRENT RECORDED EVIDENCE',reasons,evidenceCount};
}
function revisionQualification(a,b,rows){
  const baseline=snapshotQualification(a),proposed=snapshotQualification(b);
  const incomparable=rows.filter(row=>row.group==='Result'&&row.status==='Not comparable').length;
  const reasons=[...baseline.reasons.map(reason=>'Baseline: '+reason),...proposed.reasons.map(reason=>'Proposed: '+reason)];
  if(incomparable)reasons.push(incomparable+' result field'+(incomparable===1?' is':'s are')+' not comparable; raw recorded values are retained.');
  if(!rows.length)reasons.push('No comparison records available.');
  return {status:reasons.length?'DRAFT / UNREVIEWED':'CURRENT COMPARABLE EVIDENCE',reasons,incomparable};
}

function draftRevisionPrintHtml(html){
  // Redundant CSS-only page marks: margin box where supported, plus a
  // body-level fixed watermark that repeats independently of table layout.
  // No script or new network path. Other print engines remain release tests.
  return html.replace('</head>','<style>.hb-draft-repeat{display:none}@page{size:A4 landscape;margin:16mm 12mm 12mm;@top-right{content:"DRAFT / UNREVIEWED";font:700 11pt system-ui;color:#873b24;vertical-align:middle}}@media print{.hb-draft-repeat{display:block;position:fixed;z-index:10000;top:50%;left:50%;transform:translate(-50%,-50%) rotate(-25deg);color:#873b24;opacity:.26;font:800 27pt system-ui;white-space:nowrap;pointer-events:none}}</style></head>')
    .replace('</body>','<div class="hb-draft-repeat" aria-hidden="true">DRAFT / UNREVIEWED</div></body>');
}

function mount(){
  const root=document.getElementById('tab-assessment-revision');
  root.innerHTML=`<article class="panel"><div class="panel-head"><div><h2>Assessment revision comparison</h2>
    <p>Capture current evidence or open a local snapshot. Compare reviewed inputs, results and decisions with their recorded basis.</p></div></div>
    <div class="mapping-grid hb-revision-capture"><label>Revision name<input id="hbAssessmentName" type="text" maxlength="160"></label>
    <div><label>Detriment asset ID (optional)<input id="hbAssessmentAsset" type="text" maxlength="384" placeholder="Exact report ID" aria-describedby="hbAssessmentAssetHelp"></label>
    <small id="hbAssessmentAssetHelp">Limits Detriment evidence to this exact ID. Other assessment evidence is included as usual.</small></div>
    <label>Flow survey monitor ID (optional)<input id="hbAssessmentMonitor" type="text" maxlength="384" placeholder="Exact monitor ID"></label>
    <label>Revision review note<textarea id="hbAssessmentNote" maxlength="10000" rows="3"></textarea></label>
    <label>Outstanding engineering action<textarea id="hbAssessmentAction" maxlength="10000" rows="3"></textarea></label></div>
    <div id="hbAssessmentSides" class="mapping-grid"></div>
    <p id="hbAssessmentStatus" role="status"></p>
    <div class="actions"><button id="hbAssessmentCompare" class="primary" type="button" disabled>Compare assessment snapshots</button></div>
    <section id="hbAssessmentComparison" hidden><div class="actions">
      <label>Change status<select id="hbAssessmentFilter" aria-label="Change status"><option value="">All changes</option></select></label>
      <button id="hbAssessmentPrev" type="button">Previous page</button><button id="hbAssessmentNext" type="button">Next page</button>
      <button id="hbAssessmentCsv" type="button">Download revision audit CSV</button>
      <button id="hbAssessmentReport" type="button">Download revision report</button></div>
      <p id="hbAssessmentPage" role="status"></p><div id="hbAssessmentRows"></div></section>
  </article>`;
  const $=id=>root.querySelector('#'+id),status=$('hbAssessmentStatus'),compare=$('hbAssessmentCompare'),filter=$('hbAssessmentFilter');
  const comparison=$('hbAssessmentComparison'),previous=$('hbAssessmentPrev'),next=$('hbAssessmentNext');
  const sides=new Map(),pageSize=30;
  let rows=[],page=0;
  const elem=(tag,caption)=>{const node=document.createElement(tag);if(caption!==undefined)node.textContent=caption;return node;};
  function reset(){
    rows=[];page=0;comparison.hidden=true;$('hbAssessmentCsv').disabled=true;$('hbAssessmentReport').disabled=true;compare.disabled=Array.from(sides.values()).some(side=>!side.packet);
  }
  function announce(side,packet){
    side.packet=packet;side.download.disabled=side.clear.disabled=!packet;reset();
    side.summary.textContent=packet?`${packet.name} · ${packet.records.length} evidence records · ${packet.candidate_provenance?'Development candidate · pinned baseline ':''}${packet.build.slice(0,12)} · ${snapshotQualification(packet).status}${packet.timestamp_record_policy!==timestampRecordPolicy&&packet.records.some(timestampSensitive)?' · Historical — recalculate to compare':''}`:'No snapshot selected.';
  }
  for(const name of ['Baseline','Proposed']){
    const group=elem('fieldset'),upload=elem('input'),label=elem('label','Open '+name.toLowerCase()+' snapshot');
    upload.type='file';upload.accept='.json,application/json';label.append(upload);
    const summary=elem('p'),capture=elem('button','Capture '+name.toLowerCase()),download=elem('button','Download '+name.toLowerCase()+' snapshot');
    const clear=elem('button','Clear '+name.toLowerCase());
    capture.type=download.type=clear.type='button';
    const side={packet:null,summary,download,clear,generation:0};sides.set(name,side);announce(side,null);
    capture.onclick=async()=>{
      const generation=++side.generation;
      try{
        const packet=await collectAssessment($('hbAssessmentName').value.trim(),$('hbAssessmentNote').value,$('hbAssessmentAction').value,
          $('hbAssessmentAsset').value.trim(),$('hbAssessmentMonitor').value.trim());
        if(generation!==side.generation)return;
        announce(side,packet);
        {const qualification=snapshotQualification(packet);status.textContent=name+' assessment captured from current local evidence.'+(qualification.reasons.length?' '+qualification.status+' · '+qualification.reasons.join(' '):'');}
      }catch(error){if(generation===side.generation)status.textContent=error.message;}
    };
    upload.onchange=async()=>{
      const generation=++side.generation,file=upload.files[0];upload.value='';if(!file)return;
      try{
        if(file.size>maximumSnapshotSize)throw new Error('Choose an assessment snapshot up to 4 MiB.');
        const packet=readSnapshot(await file.text());
        if(generation!==side.generation)return;
        announce(side,packet);const qualification=snapshotQualification(packet);status.textContent=name+' snapshot opened locally.'+(qualification.reasons.length?' '+qualification.status+' · '+qualification.reasons.join(' '):'');
      }catch(error){if(generation===side.generation)status.textContent=error.message;}
    };
    download.onclick=()=>{if(side.packet){const qualification=snapshotQualification(side.packet);downloadBlob('hydra-'+name.toLowerCase()+'-assessment'+(qualification.reasons.length?'-DRAFT':'')+'.json',JSON.stringify({...side.packet,qualification}),'application/json');}};
    clear.onclick=()=>{++side.generation;announce(side,null);status.textContent=name+' snapshot cleared.';};
    const actions=elem('div');actions.className='actions';
    capture.className='btn';download.className=clear.className='btn quiet';summary.className='hb-revision-side-summary';
    actions.append(capture,download,clear);
    group.append(elem('legend',name),label,summary,actions);$('hbAssessmentSides').append(group);
  }
  const labels=['Workspace','Evidence','Category','Field','Baseline','Proposed','Change','Reason'];
  const cells=row=>[row.workspace,row.title,row.group,row.field,row.baseline,row.current,row.status,row.note];
  const display=value=>value===null?'Unavailable':String(value);
  function renderTable(records){
    const wrapper=elem('div'),table=elem('table'),heading=table.createTHead().insertRow();
    wrapper.className='table-wrap';wrapper.tabIndex=0;wrapper.setAttribute('role','region');wrapper.setAttribute('aria-label','Assessment change table');
    table.className='data-table';table.createCaption().textContent='Assessment changes';
    for(const label of labels){const th=elem('th',label);th.scope='col';heading.append(th);}
    const body=table.createTBody();
    for(const record of records){const row=body.insertRow();for(const value of cells(record))row.insertCell().textContent=display(value);}
    wrapper.append(table);return wrapper;
  }
  function revisionReportEvidence(){
    const section=elem('section'),mainGroups=new Set(['Evidence','Method','Result','Action']);
    const highlights=rows.filter(row=>mainGroups.has(row.group));
    const audit=rows.filter(row=>!mainGroups.has(row.group));
    section.append(elem('h2','Assessment results and decisions'));
    if(highlights.length){
      const primary=renderTable(highlights),table=primary.querySelector('table');
      table.classList.add('hb-revision-print-table');
      const columns=elem('colgroup');
      for(const width of [10,15,9,16,15,15,9,11]){const col=elem('col');col.style.width=width+'%';columns.append(col);}
      table.insertBefore(columns,table.tHead);section.append(primary);
    }else section.append(elem('p','No result or decision records available.'));
    if(audit.length){
      section.append(elem('h2','Audit appendix · recorded basis, inputs and review'));
      section.append(elem('p','Every captured comparison field is retained below. Long provenance is displayed at readable width; the audit CSV retains the original field values.'));
      for(const row of audit){
        const card=elem('article');card.className='hb-revision-audit-record';
        card.append(elem('h3',row.group+' · '+row.field),elem('p',row.workspace+' · '+row.title+' · '+row.status));
        const pair=elem('div');pair.className='hb-revision-audit-pair';
        for(const [label,value] of [['Baseline',row.baseline],['Proposed',row.current]]){
          const cell=elem('div'),caption=elem('strong',label),text=elem('pre',display(value));
          cell.append(caption,text);pair.append(cell);
        }
        card.append(pair);
        if(row.note)card.append(elem('p',row.note));
        section.append(card);
      }
    }
    return section.outerHTML;
  }
  function render(){
    const filtered=filter.value?rows.filter(row=>row.status===filter.value):rows;
    const shown=filtered.slice(page*pageSize,page*pageSize+pageSize);
    previous.disabled=page===0;next.disabled=(page+1)*pageSize>=filtered.length;
    $('hbAssessmentRows').replaceChildren(renderTable(shown));
    $('hbAssessmentPage').textContent=filtered.length?`Showing ${page*pageSize+1}–${page*pageSize+shown.length} of ${filtered.length} entries.`:'No matching entries.';
  }
  compare.onclick=()=>{
    const [a,b]=[...sides.values()].map(side=>side.packet);
    rows=compareSnapshots(a,b);page=0;
    filter.replaceChildren(new Option('All changes',''),...['Changed','Not comparable','Added','Removed','Unchanged'].map(state=>new Option(state,state)));
    const qualification=revisionQualification(a,b,rows);
    status.textContent=`Compared ${a.name} with ${b.name}. ${qualification.status}. ${qualification.reasons.length?qualification.reasons.join(' '):'Review method, support and unit differences before drawing conclusions.'}`;
    $('hbAssessmentCsv').disabled=!rows.length;$('hbAssessmentReport').disabled=!rows.length||rows.length>5000;
    comparison.hidden=false;render();
  };
  filter.onchange=()=>{page=0;render();};previous.onclick=()=>{page--;render();};next.onclick=()=>{page++;render();};
  $('hbAssessmentCsv').onclick=()=>{
    const [a,b]=[...sides.values()].map(side=>side.packet);
    if(!rows.length){status.textContent='No comparison records available for export.';return;}
    const qualification=revisionQualification(a,b,rows);
    const output=[['Qualification',qualification.status],['Export scope','Full captured revision comparison; transient table filters ignored'],...qualification.reasons.map(reason=>['Reason',reason]),
      ['Baseline',a.name,a.build],['Proposed',b.name,b.build],
      ...(a.candidate_provenance?[['Baseline candidate provenance',a.candidate_provenance]]:[]),
      ...(b.candidate_provenance?[['Proposed candidate provenance',b.candidate_provenance]]:[]),
      labels,...rows.map(cells)];
    downloadBlob('hydra-assessment-revision'+(qualification.reasons.length?'-DRAFT':'')+'.csv',output.map(line=>line.map(value=>ICMSafeCSV.cell(value??'')).join(',')).join('\r\n'),'text/csv');
  };
  $('hbAssessmentReport').onclick=()=>{
    if(rows.length>5000){status.textContent='This comparison exceeds the 5,000-entry HTML limit. Download the full revision audit CSV.';return;}
    const [a,b]=[...sides.values()].map(side=>side.packet);
    if(!rows.length){status.textContent='No comparison records available for export.';return;}
    const qualification=revisionQualification(a,b,rows),draft=qualification.reasons.length>0;
    const introduction=`<h2>${esc(a.name)} and ${esc(b.name)}</h2><p>${a.candidate_provenance?'Pinned baseline revision (development candidate)':'Baseline revision'} ${esc(a.build)} · ${b.candidate_provenance?'Pinned proposed revision (development candidate)':'Proposed revision'} ${esc(b.build)}</p>`+
      '<div class="note"><strong>'+esc(qualification.status)+'</strong>'+(draft?'<p>Recorded raw evidence remains available; not a qualified engineering comparison.</p><ul>'+qualification.reasons.map(reason=>'<li>'+esc(reason)+'</li>').join('')+'</ul>':'')+'</div>'+
      '<p>Full captured comparison; transient table filters are ignored. Results with different methods, assessment support or units require engineering review.</p>';
    const provenance=(a.candidate_provenance||b.candidate_provenance)?'<h2>Build provenance · development candidate</h2>'+
      (a.candidate_provenance?'<h3>Baseline</h3><pre>'+esc(a.candidate_provenance)+'</pre>':'')+(b.candidate_provenance?'<h3>Proposed</h3><pre>'+esc(b.candidate_provenance)+'</pre>':''):'';
    const layout='<style>.hb-revision-print-table{table-layout:fixed;width:100%;min-width:0}.hb-revision-print-table th,.hb-revision-print-table td{overflow-wrap:anywhere;word-break:normal}.hb-revision-print-table th:nth-child(7),.hb-revision-print-table td:nth-child(7){overflow-wrap:normal}.hb-revision-audit-record{border-top:1px solid #e4e5e3;padding:8px 0;margin:10px 0}.hb-revision-audit-record h3{margin:4px 0;break-after:avoid}.hb-revision-audit-record p{font-size:11px;color:#626660;margin:4px 0}.hb-revision-audit-pair{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:12px}.hb-revision-audit-pair pre{margin:4px 0;white-space:pre-wrap;overflow-wrap:anywhere}@media print{.hb-revision-print-table th,.hb-revision-print-table td{font-size:10px;padding:5px}.hb-revision-audit-record h3,.hb-revision-audit-pair strong{break-after:avoid}.hb-revision-audit-pair pre{font-size:10px}.table-wrap{overflow:visible}.hb-revision-print-table thead{display:table-header-group}.hb-revision-print-table tr{break-inside:avoid}}</style>';
    let report=reportShell((draft?'DRAFT / UNREVIEWED — ':'')+'Hydra Bench — Assessment Revision Review','Change register with evidence and applicability',introduction+revisionReportEvidence()+provenance,true).replace('</head>',layout+'</head>');
    if(draft)report=draftRevisionPrintHtml(report);
    downloadBlob('hydra-assessment-revision'+(draft?'-DRAFT':'')+'.html',report,'text/html');
  };
}

globalThis.HydraAssessmentRevision={readSnapshot,compareSnapshots,snapshotQualification,revisionQualification,storageAssessmentRecords,detrimentAssessmentRecord,verificationMatrixRecords,mount};
})();
