/* SPDX-FileCopyrightText: 2026 Anzar Sajid and other applicable rights holders
 * SPDX-License-Identifier: AGPL-3.0-only */
import assert from 'node:assert/strict';
import '../assets/assessment-revision-core.js';

const {readSnapshot,compareSnapshots,detrimentAssessmentRecord,storageAssessmentRecords,verificationMatrixRecords,snapshotQualification,revisionQualification}=globalThis.HydraAssessmentRevision;
const field=(key,value,unit)=>({key,label:key,value,unit});
const baseline={schema_version:1,timestamp_record_policy:'stable-original-last-retained-v1',name:'Baseline',build:'1'.repeat(40),records:[{
  id:'hydraulic:pipe:S1',workspace:'Hydraulic calculations',title:'Pipe S1',method:'method-v1',
  basis:[field('Quantity','Flow'),field('Numerical basis','uniform-flow')],
  inputs:[field('Diameter',.3,'m')],results:[field('Capacity',.2,'m³/s'),field('Unknown',null,'m')],
  review:[field('Decision','Review')],actions:[field('Next action','Check roughness')]
}]};
const current=structuredClone(baseline);
current.name='Proposal';current.build='2'.repeat(40);
const pipe=current.records[0];
pipe.basis.reverse();pipe.inputs[0].value=.4;pipe.results[0].value=.3;
pipe.review[0].value='Review recorded';pipe.actions=[];
const compare=(a,b)=>compareSnapshots(readSnapshot(JSON.stringify(a)),readSnapshot(JSON.stringify(b)));
const comparison=compare(baseline,current);
const find=(rows,key)=>rows.find(row=>row.field===key);
assert.equal(find(comparison,'Diameter').status,'Changed');
assert.equal(find(comparison,'Capacity').status,'Changed');
assert.equal(find(comparison,'Decision').status,'Changed');
assert.equal(find(comparison,'Next action').status,'Removed');
assert.equal(find(comparison,'Unknown').status,'Not comparable');
pipe.method='method-v2';
const changedMethod=compare(baseline,current);
assert.equal(find(changedMethod,'Capacity').status,'Not comparable');
assert.match(find(changedMethod,'Capacity').note,/method/i);
assert.equal(find(changedMethod,'Diameter').status,'Changed');
pipe.method='method-v1';pipe.results[0].unit='L/s';
assert.match(find(compare(baseline,current),'Capacity').note,/unit/i);
pipe.results[0].unit='m³/s';pipe.basis[0].value='different-support';
assert.match(find(compare(baseline,current),'Capacity').note,/basis/i);
assert.equal(compare(baseline,{...current,records:[]}).filter(row=>row.group==='Evidence')[0].status,'Removed');
assert.throws(()=>readSnapshot(JSON.stringify({...baseline,records:[pipe,pipe]})),/duplicate evidence/i);
assert.throws(()=>readSnapshot(JSON.stringify({...baseline,records:[{...pipe,results:[field('Bad',[]) ]}]})),/invalid value/i);
assert.throws(()=>readSnapshot('{"schema_version":3}'),/snapshot schema/i);
const cells={...baseline,records:[{...baseline.records[0],id:'__proto__',review:[field('__proto__','Safe text')]}]};
assert.equal(find(compare(cells,cells),'__proto__').status,'Unchanged');

const levelSource=(name,fingerprint)=>({name,sha256:fingerprint,report_kind:'level',mapping:{asset_id:'ID',value:'Max level (m)'},scope:'Matched summer storms',datum:'AOD',unit:'m'});
const criterion={kind:'level',status:'complete',method:'test criterion version',criteria:{threshold:.1,freeboard_required:.5,counting_mode:'summary'},
  scenario_a:levelSource('baseline.csv','a'.repeat(64)),scenario_b:levelSource('proposal.csv','b'.repeat(64))};
function qualifyDetriment(result){
  const source=s=>s?{sha256:s.sha256,report_kind:s.report_kind,mapping:s.mapping,unit:s.unit||'auto',
    duration_unit:'auto',ground_unit:'auto',flood_measure:'auto',scope:s.scope,datum:s.datum,period_start:'',period_end:'',
    template:'',source_context:{},attribute_value:''}:null;
  const attestation={kind:'detriment-source-scope-v1',reviewed_at:'2025-12-22T01:00:00Z',
    basis:{category:result.kind,counting_mode:'summary',scenario_a:source(result.scenario_a),scenario_b:source(result.scenario_b),ground:null,detail_a:null,detail_b:null}};
  result.qualification={reviewed:true,basis:'engineer_declared_source_scope',reviewed_at:attestation.reviewed_at,attestation};
  result.criteria.scope_attestation=structuredClone(attestation);
  return result;
}
qualifyDetriment(criterion);
const flood={asset_id:'001',a:10.25,b:10.7,delta:.45,unit:'m',status:'detriment',freeboard_a:.75,freeboard_b:.30,
  freeboard_change:-.45,flags:['new_freeboard_breach'],evidence_a:{'Water level (m)':'10.25'},evidence_b:{'Water level (m)':'10.7'}};
const capture=(example,values,assetKind='node')=>({...baseline,records:[detrimentAssessmentRecord(example,values,{assetKind,proposal:'Design'})]});
const assessed=capture(criterion,flood);
const improved=capture(criterion,{...flood,b:10.4,delta:.15,freeboard_b:.6,freeboard_change:-.15,flags:['level_detriment']});
assert.equal(find(compare(assessed,improved),'Freeboard B').status,'Changed');
assert.equal(find(compare(assessed,improved),'Freeboard B').current,'0.6 m');
const scopeChanged=structuredClone(criterion);
scopeChanged.scenario_a.scope=scopeChanged.scenario_b.scope='Different events';qualifyDetriment(scopeChanged);
assert.match(find(compare(assessed,capture(scopeChanged,flood)),'Maximum level B').note,/basis changed/);
const unspecified=structuredClone(criterion);
unspecified.scenario_a.scope=unspecified.scenario_b.scope='';
assert.match(find(compare(capture(unspecified,flood),capture(unspecified,flood)),'Maximum level B').note,/dated Detriment source-scope review/);
const changedProposal=structuredClone(criterion);
changedProposal.scenario_b.sha256='c'.repeat(64);qualifyDetriment(changedProposal);
assert.equal(find(compare(assessed,capture(changedProposal,{...flood,b:10.4,delta:.15,freeboard_b:.6})),'Freeboard B').status,'Changed');
const legacyScope=structuredClone(criterion);delete legacyScope.qualification;delete legacyScope.criteria.scope_attestation;
const legacyRecord=capture(legacyScope,flood);
assert.equal(find(compare(legacyRecord,legacyRecord),'Maximum level B').status,'Not comparable');
assert.equal(find(compare(legacyRecord,legacyRecord),'Maximum level B').current,'10.7 m');
const forged=structuredClone(assessed);forged.records[0].review=[];
assert.equal(find(compare(forged,forged),'Maximum level B').status,'Not comparable');
const mismatchedScope=structuredClone(criterion);mismatchedScope.qualification.attestation.basis.scenario_b.sha256='d'.repeat(64);
assert.equal(find(compare(assessed,capture(mismatchedScope,flood)),'Maximum level B').status,'Not comparable');
const futureReview=structuredClone(criterion);futureReview.qualification.attestation.reviewed_at='2099-01-01T00:00:00Z';
assert.equal(find(compare(assessed,capture(futureReview,flood)),'Maximum level B').status,'Not comparable');
assert.equal(snapshotQualification(assessed).status,'CURRENT RECORDED EVIDENCE');
assert.equal(revisionQualification(assessed,capture(changedProposal,{...flood,b:10.4,delta:.15,freeboard_b:.6}),compare(assessed,capture(changedProposal,{...flood,b:10.4,delta:.15,freeboard_b:.6}))).status,'CURRENT COMPARABLE EVIDENCE');
assert.equal(snapshotQualification(legacyRecord).status,'DRAFT / UNREVIEWED');
assert.equal(revisionQualification(assessed,legacyRecord,compare(assessed,legacyRecord)).status,'DRAFT / UNREVIEWED');
assert.equal(snapshotQualification(forged).status,'DRAFT / UNREVIEWED');
const partialScope=capture({...criterion,status:'partial'},flood);
assert.equal(snapshotQualification(partialScope).status,'DRAFT / UNREVIEWED','A valid selected asset cannot launder an incomplete applied result');
assert.equal(find(compare(partialScope,partialScope),'Maximum level B').status,'Unchanged','Retain independently valid asset evidence');
assert.equal(snapshotQualification({...baseline,records:[]}).status,'DRAFT / UNREVIEWED');
const renamed=structuredClone(criterion);
renamed.scenario_a.name='same-source-new-filename.csv';
assert.equal(find(compare(assessed,capture(renamed,flood)),'Maximum level B').status,'Unchanged');
assert.deepEqual(compare(assessed,capture(criterion,flood,'link')).map(row=>row.status),['Removed','Added']);

const spillIdentity={sha256:'f'.repeat(64),display_name:'Observed 001.csv',column:'Depth',asset_id:'001',quantity:'depth',unit:'m',reference:null,duplicate_review:null};
const spillMeta=JSON.stringify([spillIdentity.sha256,spillIdentity.column,spillIdentity.quantity,spillIdentity.unit,spillIdentity.reference]);
const definitiveSpill={...baseline.records[0],id:'spill:observed:001:2026',method:'12/24',basis:[
  field('Count support','definitive'),field('Period start','2026-01-05T00:00:00'),field('Period end','2026-01-05T01:00:00'),field('Requested time',1,'h'),field('Valid time',1,'h'),field('Unknown time',0,'h'),field('Excluded time',0,'h'),field('Asset','001'),field('Spill source identity',JSON.stringify(spillIdentity)),
  field('Hydraulic threshold basis',.5,'m'),field('Source-specific exclusions','[]'),field('Count basis','12-24; first discharge; half-open intervals')],
  inputs:[field('Source',spillMeta),field('Hydraulic threshold',.5,'m')],results:[field('Count',3)]};
const spillPacket=r=>({...baseline,records:[r]});
assert.equal(snapshotQualification(spillPacket(definitiveSpill)).status,'CURRENT RECORDED EVIDENCE');
assert.equal(snapshotQualification(spillPacket({...definitiveSpill,basis:definitiveSpill.basis.filter(f=>f.key!=='Spill source identity')})).status,'DRAFT / UNREVIEWED');
assert.equal(snapshotQualification(spillPacket({...definitiveSpill,basis:[field('Count support','partial/unknown-gap')]})).status,'DRAFT / UNREVIEWED');
const changedThreshold=structuredClone(definitiveSpill);
changedThreshold.basis.find(f=>f.key==='Hydraulic threshold basis').value=1;changedThreshold.inputs.find(f=>f.key==='Hydraulic threshold').value=1;
changedThreshold.results[0].value=0;
assert.equal(find(compare(spillPacket(definitiveSpill),spillPacket(changedThreshold)),'Count').status,'Not comparable');
const tamperedThreshold=structuredClone(definitiveSpill);tamperedThreshold.inputs[1].value=1;
assert.equal(snapshotQualification(spillPacket(tamperedThreshold)).status,'DRAFT / UNREVIEWED');
assert.equal(find(compare(spillPacket(definitiveSpill),spillPacket(tamperedThreshold)),'Count').status,'Not comparable');
const changedSpillSource=structuredClone(definitiveSpill);const newIdentity={...spillIdentity,sha256:'e'.repeat(64)};
changedSpillSource.basis.find(f=>f.key==='Spill source identity').value=JSON.stringify(newIdentity);
changedSpillSource.inputs[0].value=JSON.stringify([newIdentity.sha256,newIdentity.column,newIdentity.quantity,newIdentity.unit,newIdentity.reference]);
assert.equal(find(compare(spillPacket(definitiveSpill),spillPacket(changedSpillSource)),'Count').status,'Not comparable');
assert.equal(find(compare(spillPacket(definitiveSpill),spillPacket(definitiveSpill)),'Count').status,'Unchanged');
const contradictoryCoverage=structuredClone(definitiveSpill);
contradictoryCoverage.basis.find(f=>f.key==='Unknown time').value=.25;
contradictoryCoverage.basis.find(f=>f.key==='Valid time').value=.75;
assert.equal(snapshotQualification(spillPacket(contradictoryCoverage)).status,'DRAFT / UNREVIEWED');
assert.equal(find(compare(spillPacket(contradictoryCoverage),spillPacket(contradictoryCoverage)),'Count').status,'Not comparable');
const storage={method:'whole episode test',level_contract:{quantity:'depth',canonical_unit:'m',unit_status:'resolved',scale_to_canonical:1},flow_contract:{quantity:'flow',canonical_unit:'m³/s',unit_status:'resolved',scale_to_canonical:1},physical:{analysis_start:'2026-01-01',analysis_end:'2026-01-02',valid_seconds:86400},
  calculation_status:'complete',threshold_canonical_m:1,screening:[{year:2026,required_storage_m3:24,coverage_fraction:1,status:'complete'}],
  calendar_volumes:[{year:2026,volume_m3:24,requested_seconds:240,valid_seconds:240,status:'complete'}]};
const storageRefs={level:{sha256:'a'.repeat(64),display_name:'Depth.csv',column:'Depth (m)'},flow:{sha256:'b'.repeat(64),display_name:'Flow.csv',column:'Flow (m3/s)'}};
const storageCapture=(value,settings)=>({...baseline,records:storageAssessmentRecords(value,{...storageRefs,...settings},[])});
const firstStorage=storageCapture(storage,{target_count:0});
const shortSupport=storageCapture({...storage,calendar_volumes:[{year:2026,volume_m3:null,volume_m3_partial:12,
  requested_seconds:240,valid_seconds:120,status:'partial'}]},{target_count:0});
assert.equal(find(compare(firstStorage,shortSupport),'Required storage').status,'Unchanged');
assert.equal(find(compare(firstStorage,shortSupport),'Physical discharge').status,'Not comparable');
assert.equal(find(compare(firstStorage,storageCapture(storage,{target_count:1})),'Required storage').status,'Not comparable');
assert.equal(find(compare(firstStorage,storageCapture(storage,{target_count:0,flow:{...storageRefs.flow,sha256:'c'.repeat(64)}})),'Required storage').status,'Not comparable');
assert.equal(find(compare(firstStorage,firstStorage),'Physical discharge').status,'Unchanged');
assert.equal(firstStorage.records.find(r=>r.id==='storage:calendar:2026').results.some(r=>r.key==='Retained supported discharge'),false);
const missingStorage=structuredClone(firstStorage);for(const rec of missingStorage.records)rec.basis=rec.basis.filter(f=>f.key!=='Storage source pair');
assert.match(snapshotQualification(missingStorage).status,/DRAFT/);
assert.equal(find(compare(missingStorage,missingStorage),'Required storage').status,'Not comparable');

const verificationRow={start:'2025-01-01T10:00:00',end:'2025-01-01T10:10:00',observed_name:'Observed 001',
  observed_sha256:'c'.repeat(64),observed_column:'Flow',model_sha256:'d'.repeat(64),model_column:'Modelled Q',model_name:'Proposed ICM run',
  rainfall_provenance:'a'.repeat(64),checks:{peak:{unit:'%',status:'Meets',value:10}},complete_support:true,
  evidence:{status:'complete',requested_seconds:600,common_support_seconds:600,excluded_seconds:0,unit:'m³/s',observed_peak:1,modelled_peak:1.1}};
const matrix=(rows,criteria={peak:10})=>({...baseline,records:verificationMatrixRecords({method:'project-event-screens-v1',quantity:'flow',
  rainfall_basis:'survey',maximum_gap_seconds:120,model_offset_minutes:5,criteria,rows})});
function attested(row){
  return {...row,site_attestation:{kind:'same-site-and-quantity',reviewed_at:'2025-12-23T01:00:00.000Z',
    basis:{quantity:'flow',observed:{role:'observed',source:{fingerprint:row.observed_sha256,column:row.observed_column,quantity:'flow',unit:'m³/s',canonicalUnit:'m³/s',interpretation:{asset:'SYNTHETIC-MONITOR'}}},
      modelled:{role:'modelled',source:{fingerprint:row.model_sha256,column:row.model_column,quantity:'flow',unit:'m³/s',canonicalUnit:'m³/s',interpretation:{asset:'SYNTHETIC-MODEL'}}}}}};
}
const firstMatrix=matrix([attested(verificationRow)]);
const newModel=attested({...verificationRow,model_sha256:'e'.repeat(64),checks:{peak:{unit:'%',status:'Meets',value:-5}}});
const reportField=(record,group,key)=>record[group].find(item=>item.key===key)?.value;
assert.equal(reportField(firstMatrix.records[0],'basis','Site review recorded'),true,'A report records current qualification');
assert.equal(JSON.parse(reportField(firstMatrix.records[0],'review','Site attestation')).basis.observed.source.fingerprint,verificationRow.observed_sha256);
const unreviewed=matrix([verificationRow]);
assert.equal(reportField(unreviewed.records[0],'basis','Site review recorded'),false);
assert.match(find(compare(unreviewed,unreviewed),'Peak error').note,/site review/i);
const legacy=structuredClone(firstMatrix);legacy.records[0].basis=legacy.records[0].basis.filter(f=>f.key!=='Site review recorded');
assert.match(find(compare(legacy,firstMatrix),'Peak error').note,/site review/i);
const mismatch=matrix([{...newModel,site_attestation:attested(verificationRow).site_attestation}]);
assert.equal(reportField(mismatch.records[0],'basis','Site review recorded'),false);
assert.match(find(compare(firstMatrix,mismatch),'Peak error').note,/site review/i);
assert.equal(find(compare(firstMatrix,matrix([newModel])),'Peak error').status,'Changed');
assert.equal(find(compare(firstMatrix,matrix([newModel],{peak:8})),'Peak error').status,'Not comparable');
assert.match(find(compare(firstMatrix,matrix([{...newModel,complete_support:false}])),'Peak error').note,/full event window/);
const futureSite=attested(verificationRow);futureSite.site_attestation.reviewed_at='2099-01-01T00:00:00Z';
assert.equal(find(compare(firstMatrix,matrix([futureSite])),'Peak error').status,'Not comparable');
const changedObserved=attested(verificationRow);changedObserved.site_attestation.basis.observed.source.interpretation.asset='different monitor';
assert.equal(find(compare(firstMatrix,matrix([changedObserved])),'Peak error').status,'Not comparable');
const oldSiteBasis=structuredClone(firstMatrix);oldSiteBasis.records[0].basis=oldSiteBasis.records[0].basis.filter(f=>f.key!=='Observed reviewed interpretation');
assert.equal(find(compare(oldSiteBasis,firstMatrix),'Peak error').status,'Not comparable');
const forgedSupport=structuredClone(firstMatrix);forgedSupport.records[0].basis.find(f=>f.key==='Requested support').value=300;forgedSupport.records[0].basis.find(f=>f.key==='Common support').value=300;
assert.match(find(compare(forgedSupport,forgedSupport),'Peak error').note,/full event window/);
const competing=matrix([attested(verificationRow),newModel]);
assert.notEqual(competing.records[0].id,competing.records[1].id);
assert.match(find(compare(competing,competing),'Peak error').note,/More than one scenario/);
console.log('Assessment revision comparisons passed: method and unit compatibility, changed inputs and decisions, missing evidence and bounded validation.');

// Standalone Data/Verification paired diagnostics: full numerical support alone
// does not establish physical site equivalence. Imported legacy evidence cannot
// become a qualified revision simply because the metric exists.
await import('../assets/comparison-readiness-core.js');
const obsPhys={fingerprint:'a'.repeat(64),column:'Depth',quantity:'depth',unit:'m',canonicalUnit:'m',interpretation:{asset:'Site A'}};
const modPhys={...obsPhys,fingerprint:'b'.repeat(64),interpretation:{asset:'Model node B'}};
const physMeta=s=>JSON.stringify([s.fingerprint,s.column,s.quantity,s.canonicalUnit,null]);
const physRecord=(model,value,review=null)=>({
  id:'verification:Site comparison',workspace:'Verification',title:'Standalone comparison',method:'joint-support-v2',
  basis:[field('Observed source',physMeta(obsPhys)),field('Observed site identity',obsPhys.interpretation.asset),field('Quantity','depth')],
  inputs:[field('Model source',physMeta(model)),field('Model site identity',model.interpretation.asset)],
  results:[field('RMSE',value,'m')],review:[field('Calculation status','complete'),field('Physical site declaration',review?JSON.stringify(review):null)],actions:[]
});
const physPacket=(record,name='Physical')=>({...baseline,name,records:[record]});
const rawA=physPacket(physRecord(modPhys,.1)),rawB=physPacket(physRecord(modPhys,.2));
assert.equal(find(compare(rawA,rawB),'RMSE').status,'Not comparable');
assert.match(find(compare(rawA,rawB),'RMSE').note,/physical site/i);
assert.match(snapshotQualification(readSnapshot(JSON.stringify(rawA))).status,/DRAFT/);
const siteA=globalThis.ICMComparisonReadiness.recordPhysicalReview({observed:obsPhys,model:modPhys})[0];
const revisedPhys={...modPhys,fingerprint:'c'.repeat(64)};
const siteB=globalThis.ICMComparisonReadiness.recordPhysicalReview({observed:obsPhys,model:revisedPhys})[0];
const qualifiedA=physPacket(physRecord(modPhys,.1,siteA)),qualifiedB=physPacket(physRecord(revisedPhys,.2,siteB));
assert.equal(find(compare(qualifiedA,qualifiedB),'RMSE').status,'Changed');
assert.equal(snapshotQualification(readSnapshot(JSON.stringify(qualifiedA))).status,'CURRENT RECORDED EVIDENCE');
const tampered=physPacket(physRecord(revisedPhys,.2,siteA));
assert.equal(find(compare(qualifiedA,tampered),'RMSE').status,'Not comparable');
console.log('Standalone physical-site revision qualification: unreviewed retains raw metrics, verified matching declarations compare, mismatched source withheld.');

// Legacy snapshot still readable and raw values retained; timestamp-sensitive
// calculations cannot silently qualify just because both historical methods match.
const historic={...qualifiedA};delete historic.timestamp_record_policy;
const historicalPacket=readSnapshot(JSON.stringify(historic));
assert.equal(snapshotQualification(historicalPacket).status,'DRAFT / UNREVIEWED');
const historicalCompared=find(compare(historic,qualifiedA),'RMSE');
assert.equal(historicalCompared.status,'Not comparable');
assert.match(historicalCompared.note,/timestamp retention policy/i);
assert.equal(historicalCompared.baseline,'0.1 m');
const legacyUnaffected={...baseline};delete legacyUnaffected.timestamp_record_policy;
assert.equal(find(compare(legacyUnaffected,baseline),'Capacity').status,'Unchanged');
console.log('Legacy timestamp-sensitive revision preserved as historical and incomparable; unaffected hydraulic calculation remains comparable.');
