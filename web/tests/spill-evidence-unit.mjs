import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const run = code => vm.runInContext(code, sandbox);
const sandbox = vm.createContext({
  console,
  window: {__ICM_WORKBENCH__: {}, addEventListener() {}},
  document: {getElementById: () => null, querySelector: () => null},
  setTimeout,
  clearTimeout,
});
run(fs.readFileSync('web/assets/runtime.release.js', 'utf8').replace(/start\(\);\s*$/, ''));
const overlay = fs.readFileSync('web/assets/workbench-v2.js', 'utf8');
run(overlay.slice(overlay.indexOf('  function annualRows('), overlay.indexOf('  async function v2RunSpills(')));
run(`
  const row={year:2025,spill_count:100,duration_hours:200,valid_hours:8760,unknown_hours:0,excluded_hours:0,requested_hours:8760,analysis_start:'2025-01-01T00:00:00',analysis_end:'2026-01-01T00:00:00',count_status:'definitive'};
  const month={...row,month:1,valid_hours:744,requested_hours:744,analysis_end:'2025-02-01T00:00:00'};
  state.spills={observed:{analysis_start:'2024-01-01',analysis_end:'2026-01-01',yearly_summary:[row],monthly_summary:[month]},model:{analysis_start:'2025-01-01',analysis_end:'2027-01-01',yearly_summary:[{...row,spill_count:107,duration_hours:230}],monthly_summary:[{...month,spill_count:104,duration_hours:230}]}};
  let fixtureBasis={comparable:true};
  spillSourceBasis=()=>fixtureBasis;
  matrixFresh=()=>true;
`);

const html = run('annualComparison()');
for (const tone of ['amber', 'red', 'green']) assert(html.includes('spill-tone-' + tone), tone);
assert.match(html, /12\/24 spill count/);
assert.match(html, /Spill duration \(h\)/);
assert.doesNotMatch(html, /<th>(Count|Duration) deviation|summary-box/);
assert.match(html, />Jan<.*>Dec<.*>Annual</);
assert.equal(run('spillDeviationRag(null,0).rag'),null);
assert.equal(run('spillDeviationRag(0,0).rag'),'Green');
assert.equal(run('spillDeviationRag(0,1).rag'),'Red');
assert.equal(run("spillMetric({spill_count:0},{spill_count:1},'spill_count',fixtureBasis).percent"),null);
assert.equal(run("spillMetric({spill_count:100},{spill_count:105},'spill_count',fixtureBasis).rag"),'Green');
assert.equal(run("spillMetric({spill_count:100},{spill_count:110},'spill_count',fixtureBasis).rag"),'Amber');
assert.match(run(`spillComparisonSupport(
  {...row,analysis_start:'2025-01-01T00:00:00.100000'},
  {...row,analysis_start:'2025-01-01T00:00:00.500000'},
  {basis:fixtureBasis}
).reason`),/assessment periods differ/);
assert.match(run(`spillComparisonSupport(
  {...row,unknown_hours:.2/3600},{...row,unknown_hours:.2/3600},{basis:fixtureBasis}
).reason`),/unknown coverage/);
run('state.spills.observed.yearly_summary[0].unknown_hours=1; state.spills.model.yearly_summary[0].unknown_hours=1');
assert.match(run('annualComparison()'),/unexcluded unknown coverage/i);
run('state.spills.observed.yearly_summary[0].unknown_hours=0; state.spills.model.yearly_summary[0].unknown_hours=0; state.spills.model.exclusion_audit=[{start:"2025-03-01",end:"2025-03-02"}]');
assert.match(run('annualComparison()'),/exclusion masks differ in this period/);
run('state.spills.model.exclusion_audit=[]; fixtureBasis={comparable:false,reason:"Review the project clock."}');
assert.match(run('annualComparison()'),/Review the project clock/);
assert.doesNotMatch(run('annualComparison()'),/spill-tone-(green|amber|red)/);
assert.match(run('annualTable(state.spills.observed)'),/Yearly spill summary/);
assert.doesNotMatch(run('annualTable(state.spills.observed)'),/<th>Status<\/th>/);
console.log('Spill evidence regressions passed: independent common-year RAG, missing values, gap and exclusion withholding, compact tables and Jan–Dec comparisons.');

// Report calculations use the same matrix support and the active criteria.
run(`
  fixtureBasis={comparable:true};
  diagnostic.spillSourceBasis=()=>fixtureBasis;
  spillInputSignature=()=>'synthetic';
  state.spillSnapshot={signature:'synthetic'};
`);
const comparison=field=>run('reportMonthlySpillComparison(state.spills.observed,state.spills.model,"'+field+'")');
assert.match(comparison('spill_count'),/Matching|Over-predicting/);
assert.match(comparison('spill_count'),/\+4%<\/td><td>Green/);
assert.match(comparison('duration_hours'),/\+15%<\/td><td>Red/);
run('spillMatrix.green=3');
assert.match(comparison('spill_count'),/\+4%<\/td><td>Amber/);
run('state.spills.observed.monthly_summary[0].duration_hours=0');
assert.match(comparison('duration_hours'),/Undefined<\/td><td>Red/);
run('state.spills.model.monthly_summary[0].duration_hours=0');
assert.match(comparison('duration_hours'),/Undefined<\/td><td>Green/);
run('state.spills.model.monthly_summary[0].unknown_hours=1');
assert.doesNotMatch(comparison('duration_hours'),/Green|Amber|Red/);
assert.equal(run('reportSpillValue({count_status:"unavailable",duration_hours:0},"duration_hours")'),'—');
assert.equal(run('reportSpillValue({duration_hours:0},"duration_hours")'),'0');
console.log('Report count/duration criteria, coverage and undefined percentages passed');
