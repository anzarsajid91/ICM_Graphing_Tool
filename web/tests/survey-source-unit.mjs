import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const source=fs.readFileSync('web/assets/workbench-survey.js','utf8');
const start=source.indexOf('  function rainSourceSpecs()');
const end=source.indexOf('\n  function ',start+10);
const sources={RG01:{status:'exact'},RG02:{status:'confirmed'},RG03:{status:'candidate'}};
for(const [gauge,match] of Object.entries(sources))match.item={virtualPath:'/'+gauge,displayName:gauge+'.R',parsed:{columns:['rainfall'],metadata:{rainfall_semantics:'intensity'}}};
const context={survey:{association:{records:[{rain_gauge:'RG01'},{rain_gauge:'RG01'},{rain_gauge:'RG02'},{rain_gauge:'RG03'}]}},
  token:x=>x.toLowerCase(),matchRain:gauge=>sources[gauge],rainSourceFingerprint:item=>item.virtualPath,
  rainfallSemanticsFor:item=>item.virtualPath==='/RG02'?'incremental_depth':'intensity'};
vm.createContext(context);
vm.runInContext(source.slice(start,end)+'\n result=rainSourceSpecs();',context);
assert.deepEqual(JSON.parse(JSON.stringify(context.result)).map(x=>[x.gauge,x.rainfall_semantics]),[['RG01','intensity'],['RG02','incremental_depth']]);
assert.ok(context.result.every(x=>x.network_member));
console.log('Survey source RPC specs passed: shared semantics helper, confirmations, deduplication and candidate isolation.');

// Association imports precede hydraulic files in a mixed drop. They must boot
// the authoritative engine themselves when the application starts idle.
const coldSource=fs.readFileSync('web/assets/workbench-survey.js','utf8');
const functionText=name=>{const start=coldSource.indexOf('  async function '+name+'(');const end=coldSource.indexOf('\n  ',start+3);return coldSource.slice(start,coldSource.indexOf('\n  }',start)+5);};
const sequence=[];
const cold={survey:{},document:{getElementById:()=>({textContent:''})},window:{ICMWorkbookReader:{read:()=>({})}},
 extractAssociationMatrix:()=>({headers:['monitor'],rows:[['FM01']],sheetName:'Sheet1'}),
 inferredSurveyMetadata:()=>[],sha256:async()=> 'hash',renderAssociation:()=>{},invalidateSurveyResults:()=>{},
 loadVendorScript:async name=>{assert.equal(name,'XLSX');sequence.push('reader');},
 ensureEngineBoot:async()=>{sequence.push('boot');},engine:{call:async()=>{assert.equal(sequence.at(-1),'boot');sequence.push('call');return {records:[{monitor:'FM01',upstream:[]}]};}},
 file:{name:'fm_rg_assoc.xlsx',size:1,lastModified:1,arrayBuffer:async()=>new ArrayBuffer(1)}};
vm.createContext(cold);vm.runInContext(functionText('loadAssociationWorkbook')+'\n'+functionText('refreshAssociationConflicts'),cold);
await vm.runInContext('loadAssociationWorkbook(file)',cold);
await vm.runInContext('refreshAssociationConflicts()',cold);
assert.deepEqual(sequence,['reader','boot','call','boot','call']);
console.log('Cold workbook import and association refresh boot the engine before authoritative RPC.');

// Source confirmation binds actual SHA, not a persisted virtual path or name.
const fingerprintStart=source.indexOf('  function exactSourceSha('),fingerprintEnd=source.indexOf('  function quantityColumn(',fingerprintStart);
const alias={displayName:'Station-RG01.R',virtualPath:'/data/old-path',hash:'a'.repeat(64)};
const exactItem={displayName:'RG01.R',virtualPath:'/data/exact-path',hash:'b'.repeat(64)};
let pool=[alias];
const fingerprintContext={survey:{rainConfirmations:{rg01:{source_fingerprint:alias.virtualPath}}},
  token:x=>String(x).toLowerCase().replace(/[^a-z0-9]+/g,''),rainfallItems:()=>pool,
  rainIdentity:item=>item.displayName.toLowerCase().replace(/\.r$/,'').replace(/[^a-z0-9]+/g,'')};
vm.createContext(fingerprintContext);vm.runInContext(source.slice(fingerprintStart,fingerprintEnd)+'\n globalThis.checkRain=matchRain;',fingerprintContext);
assert.equal(fingerprintContext.checkRain('RG01').status,'candidate','Legacy path-only review never silently qualifies');
fingerprintContext.survey.rainConfirmations.rg01.source_fingerprint=alias.hash;
assert.equal(fingerprintContext.checkRain('RG01').status,'candidate','Legacy hash-only review has no physical source context');
fingerprintContext.survey.rainConfirmations.rg01={kind:'survey-rain-mapping-v2',source_fingerprint:alias.hash,display_name:alias.displayName,duplicate_review:null};
assert.equal(fingerprintContext.checkRain('RG01').status,'confirmed','Exact byte scope matches saved review');
alias.hash='c'.repeat(64);
assert.equal(fingerprintContext.checkRain('RG01').status,'candidate','Changed bytes require another explicit review');
pool=[exactItem];
assert.equal(fingerprintContext.checkRain('RG01').status,'exact','Unambiguous exact name needs no extra confirmation');
pool=[exactItem,{...exactItem,hash:'d'.repeat(64)}];
assert.equal(fingerprintContext.checkRain('RG01').status,'conflict');
console.log('Rain alias scope: exact hash confirmation, legacy path rejection, changed source and conflict.');

// A previously confirmed mapping is not transferable to another separately
// declared source with identical bytes. A gauge label is a physical context.
pool=[alias];alias.hash='a'.repeat(64);
alias.duplicateReview={kind:'distinct-source-declaration-v1',sha256:alias.hash,display_name:alias.displayName,reason:'North context',duplicate_of:{sha256:alias.hash,display_name:'Other.R'},reviewed_at:'2026-01-01T00:00:00Z'};
fingerprintContext.survey.rainConfirmations.rg01={kind:'survey-rain-mapping-v2',source_fingerprint:alias.hash,display_name:alias.displayName,duplicate_review:{...alias.duplicateReview,reason:'South context'}};
assert.equal(fingerprintContext.checkRain('RG01').status,'candidate','A different declared context cannot inherit a hash-only gauge mapping');
fingerprintContext.survey.rainConfirmations.rg01.duplicate_review={...alias.duplicateReview};
assert.equal(fingerprintContext.checkRain('RG01').status,'confirmed','Matching declared context remains confirmed');
alias.duplicateReview=null;
assert.equal(fingerprintContext.checkRain('RG01').status,'candidate','A canonical source cannot inherit a declared alias mapping');
console.log('Distinct physical rain gauge mapping context verified.');
