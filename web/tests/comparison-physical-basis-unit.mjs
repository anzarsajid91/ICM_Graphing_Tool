import assert from 'node:assert/strict';
import '../assets/comparison-readiness-core.js';
const api=globalThis.ICMComparisonReadiness;
const a={fingerprint:'a'.repeat(64),column:'Depth',quantity:'depth',unit:'m',canonicalUnit:'m',clock:'Shared clock',timestampConvention:'instantaneous',
  interpretation:{asset:'observed site A'}};
const b={...a,fingerprint:'b'.repeat(64),interpretation:{asset:'model site B'}};
const pair={observed:a,model:b};
const threshold=(role,source,value)=>({source:role,fingerprint:source.fingerprint,column:source.column,quantity:source.quantity,unit:source.canonicalUnit,datum:source.datum,value});
const spill={...pair,thresholds:[threshold('observed',a,.5),threshold('model',b,.75)]};
const now=new Date().toISOString();
let state=api.physicalBasis(pair,[]);
assert.equal(state.qualified,false);assert.equal(state.site.status,'Review required');
assert.equal(state.trigger.status,'Not applicable');
state=api.physicalBasis(spill,[],true);
assert.equal(state.qualified,false);assert.equal(state.trigger.status,'Review required');
const site=api.recordPhysicalReview(pair,false,now);
assert.equal(site.length,1);assert.equal(site[0].reviewed_at,now);
assert.equal(api.physicalBasis(pair,site).qualified,true);
assert.equal(api.physicalBasis(spill,site,true).qualified,false,'Data site review is reusable, not trigger review');
const full=api.recordPhysicalReview(spill,true,now);
assert.equal(full.length,2);
assert.equal(api.physicalBasis(spill,full,true).qualified,true,'One declared site + exact physical trigger confirmation');
const changedThreshold={...spill,thresholds:[threshold('observed',a,.5),threshold('model',b,.8)]};
assert.equal(api.physicalBasis(changedThreshold,full,true).site.status,'Engineer confirmed');
assert.equal(api.physicalBasis(changedThreshold,full,true).trigger.status,'Review required');
assert.equal(api.physicalBasis(changedThreshold,full,true).qualified,false);
for(const changed of [{...b,fingerprint:'c'.repeat(64)},{...b,column:'Other'},{...b,interpretation:{asset:'another point'}},{...b,unit:'mm'}]){
  assert.equal(api.physicalBasis({...pair,model:changed},full).qualified,false);
}
assert.equal(api.physicalBasis({observed:b,model:a},full).qualified,false,'ordered roles matter');
assert.equal(api.physicalBasis({...pair,unrelatedSource:'c',offsetMinutes:5},site).qualified,true,'physical site review separate from time and other sources');
assert.equal(api.physicalBasis(pair,[{...site[0],reviewed_at:null}]).qualified,false,'undated legacy no current review');
assert.equal(api.physicalBasis(pair,[{...site[0],reviewed_at:'2099-01-01T00:00:00.000Z'}]).qualified,false,'future review is not current');
assert.equal(api.physicalBasis(pair,[{...site[0],scope:site[0].scope.replace('observed site A','different site')}]).qualified,false,'tampered scope not current');
assert.equal(api.restorePhysicalReviews([site[0],site[0],{...site[0],schemaVersion:99}]).length,1);
assert.equal(api.physicalBasis({...spill,thresholds:[threshold('observed',b,.5),threshold('model',b,.75)]},full,true).qualified,false,'cross-source threshold invalid');
assert.equal(api.recordPhysicalReview({...spill,thresholds:[threshold('observed',b,.5),threshold('model',b,.75)]},true,now).length,0);
console.log('PHYSICAL_BASIS_UNIT_PASS: exact ordered source and trigger scope, dated record, legacy/future rejection, selective invalidation and independent site reuse.');
