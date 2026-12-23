import vm from 'node:vm';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const source=fs.readFileSync('web/assets/runtime.release.js','utf8').replace(/start\(\);\s*$/,'');
const sandbox={window:{},document:{getElementById:()=>null,querySelector:()=>null},console,setTimeout,clearTimeout};
vm.createContext(sandbox);vm.runInContext(source,sandbox);
const run=code=>vm.runInContext(code,sandbox);
assert.deepEqual(Array.from(run('reportSectionOrder(null)')),['time-series','spill-storage','comparison','survey','network','calculations','simulation']);
assert.deepEqual(Array.from(run("reportSectionOrder(['network','comparison','network','obsolete',null])")),
  ['network','comparison','time-series','spill-storage','survey','calculations','simulation']);
assert.equal(run("arrangeReportSections({survey:'Survey',network:'Network',comparison:'Comparison'},['network','comparison'])"),
  'NetworkComparisonSurvey');
assert.equal(run("arrangeReportSections({network:'Network',calculations:'Calculations'},['calculations','network'])"),
  'CalculationsNetwork');
const storageEvidence=run(`monthlyVolumeHtml([{year:2026,month:1,volume_m3:null,volume_m3_partial:48,valid_seconds:480,gap_seconds:0,uncovered_seconds:0,excluded_seconds:0,assessment_excluded_seconds:120,coverage_fraction:.8,status:'partial'}])`);
assert(storageEvidence.includes('48 retained'));
assert(storageEvidence.includes('80%'));
assert(storageEvidence.includes('0.03'));
const storageReport=run(`state.storage={calculation_status:'complete',threshold_canonical_m:1,method:'whole-episode capture',screening:[{year:2025,required_storage_m3:360,physical_blocks:1,compatibility_spill_count:1,remaining_spill_count:0,target_count:0,annual_block_volume_m3:360,status:'complete'}],calendar_volumes:[{year:2025,volume_m3:180,status:'complete'},{year:2026,volume_m3:180,status:'complete'}]};reportStorageHtml()`);
assert(storageReport.includes('episode-attributed volume'));
assert(storageReport.includes('Calendar year'));
assert(storageReport.includes('2026'));
assert(storageReport.includes('180'));
assert(storageReport.includes('screened remaining count'));
const layout=run(`hydraulicGraphLayout({fdvMode:true,quantities:['flow','depth','velocity'],hasRain:true,rainMax:66,statistics:[{role:'Observed',statistics:{quantity:'flow',unit:'m³/s'}},{role:'Observed',statistics:{quantity:'depth',unit:'m'}},{role:'Observed',statistics:{quantity:'velocity',unit:'m/s'}},{role:'Rainfall',statistics:{quantity:'rainfall',unit:'mm/h'}}]})`);
assert(layout.yaxis4.domain[1]<layout.yaxis.domain[0]);
assert(layout.yaxis.domain[1]<layout.yaxis3.domain[0]);
assert(layout.yaxis3.domain[1]<layout.yaxis2.domain[0]);
assert.equal(layout.yaxis2.range[1],0);
assert.equal(layout.xaxis.rangeslider.visible,false);
assert.equal(layout.yaxis3.title.text,'Flow (m³/s)');
assert(!layout.yaxis3.overlaying);
assert.equal(layout.xaxis.anchor,'y4');
const mixed=run("hydraulicGraphLayout({fdvMode:true,quantities:['depth','level'],statistics:[{role:'Observed',statistics:{quantity:'depth',unit:'m'}},{role:'Model 1',reference:'AD',statistics:{quantity:'level',unit:'m'}}]})");
assert.equal(mixed.yaxis.title.text,'Depth (m)');
assert.equal(mixed.yaxis5.title.text,'Level (m) · AD');
assert(mixed.yaxis5.domain[1]<mixed.yaxis.domain[0]);
assert.equal(mixed.xaxis.anchor,'y5');
const levelLayout=run(`hydraulicGraphLayout({fdvMode:true,quantities:['level'],statistics:[{role:'Observed',statistics:{quantity:'level',unit:'m'}}]})`);
assert.equal(levelLayout.yaxis.title.text,'Level (m)');
const absoluteLevelLayout=run(`hydraulicGraphLayout({fdvMode:false,quantities:['level'],statistics:[{role:'Observed',reference:'AD',statistics:{quantity:'level',unit:'m'}}]})`);
assert.equal(absoluteLevelLayout.yaxis.title.text,'Level (m) · AD');
const thresholdSettings=run(`reportSettingsTable({time_basis:'model clock',mapping:{observed:{quantity:'level',unit:'m'},models:[{quantity:'level',unit:'m'}]},analysis:{observed_threshold:1.5,model_threshold:1.6,time_offset_minutes:0,rain_factor:1}})`);
assert(thresholdSettings.includes('Observed / EDM hydraulic threshold'));
assert(thresholdSettings.includes('Model hydraulic threshold'));
assert(thresholdSettings.includes('1.5 m · level'));
assert(thresholdSettings.includes('1.6 m · level'));
const stats=run(`graphStatisticsHtml([{role:'Rainfall',label:'RG <script>',factor:0,statistics:{unit:'mm/h',minimum:1,maximum:12,mean:6,total:85,total_unit:'mm',valid_support_seconds:3600,coverage_fraction:.5,status:'partial'}}])`);
assert(stats.includes('RG &lt;script&gt;'));
assert(stats.includes('0 mm'));
assert(stats.includes('50%'));
assert(stats.includes('raw statistics'));
const figure=run(`reportPlotFigure('test',[{name:'</script><script>bad</script>',x:[null,'2026-01-01'],y:[null,1]}],hydraulicGraphLayout(),[{role:'Observed',label:'Depth',statistics:{quantity:'depth',unit:'m',minimum:1,maximum:2,mean:1.5,valid_support_seconds:3600,status:'complete'}}],'A')`);
assert(!figure.includes('<script>bad'));
assert(figure.includes('\\u003c/script>'));
assert(figure.includes('application/json'));
assert(figure.includes('Graph metrics'));
assert(figure.includes('report-figure-metrics'));
assert(!figure.includes('<h3>Graph statistics</h3>'));
sandbox.document.getElementById=id=>id==='meaningful'?{data:[{x:['2026-01-01'],y:[1]}]}:id==='blank'?{data:[{x:[],y:[]}]}:null;
assert.equal(run(`chartHasReportData('meaningful')`),true);
assert.equal(run(`chartHasReportData('blank')`),false);

await run(`(async()=>{reportPlotlyBundle='var Plotly={};/*$&*/';window.embeddedReport=await interactiveReportHtml('<html><body>ORIGINAL</body></html>');})()`);
assert(sandbox.window.embeddedReport.includes('/*$&*/'));
assert.equal((sandbox.window.embeddedReport.match(/<\/body>/g)||[]).length,1);
assert(!sandbox.window.embeddedReport.includes('/*</body>*/'));
console.log('Graph/report regressions passed: stacked domains, units, no slider, zero scale, support, safe payload and literal Plotly bundle embedding.');
sandbox.document.getElementById=id=>({value:id==='gapInput'?'900':id==='rainFactor'?'1':(id==='analysisStart'||id==='analysisEnd')?'':'#ff0000'});
await run(`(async()=>{
 state.files.set('test',{id:'test',displayName:'sample.csv',virtualPath:'/sample.csv',parsed:{start:'2026-01-01T00:00:00',end:'2026-01-01T01:00:00',metadata:{quantity:'depth',canonical_unit:'m'}}});
 state.mapping={observed:sourceKey('test','depth'),models:[],rain:''};
 window.requests=[];
 engine.call=async(name,args)=>{window.requests.push({name,args});return {timestamp:['2026-01-01T00:00:00',null,'2026-01-01T01:00:00'],value:[1,null,2],statistics:{quantity:'depth',unit:'m'}};};
 window.period=await reportTraces(['2026-01-01','2026-02-01']);
 window.partition=await reportTraces(['2026-01-01','2026-02-01'],{endExclusive:true});
})()`);
const neutralPeriod=run(`reportAnalysisPeriod()`);
assert.deepEqual(Array.from(neutralPeriod),['2026-01-01T00:00:00','2026-01-01T01:00:00']);
assert(!neutralPeriod.some(x=>String(x).endsWith('Z')));
assert.equal(sandbox.window.requests.length,2);
assert.equal(sandbox.window.requests[0].args.start,'2026-01-01');
assert.equal(sandbox.window.requests[0].args.end,'2026-02-01');
// Full assessment includes the last sample; adjacent calendar segments do not.
assert.equal(sandbox.window.requests[0].args.end_exclusive,false);
assert.equal(sandbox.window.requests[1].args.end_exclusive,true);
assert.equal(sandbox.window.period.traces[0].x[1],null);
assert.equal(sandbox.window.period.traces[0].y[1],null);
console.log('Report period retrieval retains gap separators and uses a single bounded native-statistics request per inclusive assessment / half-open partition.');

const scatterPop=run(`scatterPopulation({paired:[{obs:-1,sim:1},{obs:0,sim:2},{obs:2,sim:4},{obs:3,sim:7}],metrics:{pairs:4},positive_metrics:{pairs:2,regression_slope:3,regression_intercept:-2},positive_removed_count:2},true)`);
assert.equal(scatterPop.pairs.length,2);
assert.equal(scatterPop.removed_count,2);
assert.equal(scatterPop.metrics.pairs,2);
const fit=run(`regressionLinePoints({regression_slope:2,regression_intercept:1},[{obs:1,sim:3},{obs:4,sim:9}],false)`);
assert.deepEqual(Array.from(fit.x),[1,4]);
assert.deepEqual(Array.from(fit.y),[3,9]);
const clippedLogFit=run(`regressionLinePoints({regression_slope:2,regression_intercept:-3},[{obs:1,sim:1},{obs:4,sim:5}],true)`);
assert(clippedLogFit,'A raw-scale fit crossing zero must retain its positive segment on a log view.');
assert(clippedLogFit.x[0]>1.5&&clippedLogFit.x[1]===4);
assert(clippedLogFit.y.every(v=>v>0));
const unavailableLogFit=run(`regressionLinePoints({regression_slope:-1,regression_intercept:-1},[{obs:1,sim:1},{obs:4,sim:5}],true)`);
assert.equal(unavailableLogFit,null);
const largeBounds=run(`finiteBounds(Array.from({length:160000},(_,i)=>i===119999?250000:i%11))`);
assert.deepEqual(Array.from(largeBounds),[0,250000]);
const largeFit=run(`regressionLinePoints({regression_slope:1,regression_intercept:0},Array.from({length:160000},(_,i)=>({obs:i,sim:i})),false)`);
assert.deepEqual(Array.from(largeFit.x),[0,159999]);
console.log('Scatter regressions passed: log population is positive-only and raw-scale fitted lines clip only their nonpositive portion.');

run(`{
 const item={id:'fdv-picker',displayName:'FM01.fdv',file:{name:'FM01.fdv'},status:'ready',parsed:{format:'fdv_ascii',columns:['flow','depth','velocity'],metadata:{quantity_by_column:{flow:'flow',depth:'depth',velocity:'velocity'}}}};
 state.files.clear();state.files.set(item.id,item);
 const rows=allSeries(),grouped=sourcePickerSeries(rows),flowKey=sourceKey(item.id,'flow');
 window.fdvPicker={grouped:grouped.map(s=>s.col),legacy:sourcePickerSeries(rows,[flowKey]).map(s=>s.col)};
 const options=grouped.map(s=>({value:s.key}));let selected='';
 window.pickerSelect={options,get value(){return selected;},set value(v){selected=options.some(o=>o.value===v)?v:'';}};
 window.rainPicker={value:'',options:[{value:''}]};
 window.fdvPickerRows=rows;
}`);
sandbox.document.getElementById=id=>id==='observedSelect'?sandbox.window.pickerSelect:id==='rainSelect'?sandbox.window.rainPicker:null;
run(`autoSuggestMappings(window.fdvPickerRows);window.fdvPicker.suggested=window.pickerSelect.value;`);
assert.deepEqual(Array.from(sandbox.window.fdvPicker.grouped),['depth']);
assert.deepEqual(Array.from(sandbox.window.fdvPicker.legacy),['flow']);
assert.equal(sandbox.window.fdvPicker.suggested,run(`sourceKey('fdv-picker','depth')`));
console.log('FDV picker regression passed: one file option, legacy channel preference and valid automatic selection.');

run(`{
 const item={id:'combined-csv',displayName:'Observed and Model.csv',file:{name:'Observed and Model.csv'},status:'ready',parsed:{format:'tabular_csv',columns:['Observed Depth','Model Depth'],metadata:{quantity_by_column:{'Observed Depth':'depth','Model Depth':'depth'}}}};
 state.files.clear();state.files.set(item.id,item);
 window.combinedObservedKey=sourceKey(item.id,'Observed Depth');window.combinedModelKey=sourceKey(item.id,'Model Depth');
 state.mapping.observed=window.combinedObservedKey;state.mapping.models=[window.combinedModelKey];
 window.combinedSelects={observedSelect:{value:window.combinedObservedKey},modelSelect:{selectedOptions:[{value:window.combinedModelKey}]},ratingObsDepth:{},ratingObsFlow:{},ratingModelDepth:{},ratingModelFlow:{}};
 setOptions=(select,rows)=>{select.rows=rows.map(s=>s.key);};
}`);
sandbox.document.getElementById=id=>sandbox.window.combinedSelects[id]||null;
run(`refreshDiagnosticSelectors();`);
assert.deepEqual(Array.from(sandbox.window.combinedSelects.ratingModelDepth.rows),[sandbox.window.combinedModelKey]);
assert.deepEqual(Array.from(sandbox.window.combinedSelects.ratingObsDepth.rows),[sandbox.window.combinedObservedKey]);
console.log('Diagnostic selector regression passed: explicit model columns in a shared CSV remain selectable independently of observed columns.');

run(`{
 const item={id:'level-fdv-picker',displayName:'Level.fdv',status:'ready',parsed:{format:'fdv_ascii',columns:['flow','level','velocity'],metadata:{quantity_by_column:{flow:'flow',level:'level',velocity:'velocity'}}}};
 state.files.clear();state.files.set(item.id,item);
 window.levelFdvPicker=sourcePickerSeries(allSeries())[0].label;
}`);
assert.equal(sandbox.window.levelFdvPicker,'Level.fdv · FDV (Flow / Level / Velocity)');
console.log('FDV source caption reflects actual Level channels.');

// Same model file, two channels. Preserve the selected failure for audit,
// even if a new automatic comparison replaces the active snapshot mid-export.
sandbox.document.getElementById=id=>id==='reportScenarioSelect'?{selectedOptions:[{value:run("sourceKey('model','B')")}]}:null;
const captured=run(`(()=>{
  const config={analysis:{max_gap:300},verification_reviews:[{comments:'old'}],report_options:{scenarios:[]}};
  const rows=[{model:{id:'model',col:'A'},result:{metrics:{pairs:4}}},
    {model:{id:'model',col:'B'},error:'No common support'}];
  state.comparisons=rows;
  state.comparisonSnapshot={config,results:rows};
  const scope=reportComparisonScope();
  state.comparisons=[];
  state.comparisonSnapshot=null;
  return {scope,config};
})()`);
assert.equal(captured.scope.results.length,0);
assert.equal(captured.scope.allSelected,false);
assert.equal(captured.scope.unavailable[0].model.col,'B');
assert.equal(captured.scope.audit.results.length,1);
assert.equal(captured.scope.audit.results[0].error,'No common support');
assert.deepEqual(Object.keys(captured.scope.audit.config),['analysis']);
assert.equal(captured.config.verification_reviews[0].comments,'old');
console.log('Comparison audit retained only the selected channel and preserved the saved workspace.');

// R7: arithmetic finite-sample means are not temporal means; distinguish
// sparse coverage, zero support, no samples, and quantity-inapplicable totals.
const evidenceRows=`[
 {role:'Sparse depth',statistics:{quantity:'depth',unit:'m',valid_count:10,mean:2.5,valid_support_seconds:5400,coverage_fraction:.0002,status:'partial'}},
 {role:'Single level',statistics:{quantity:'level',unit:'m',valid_count:1,mean:9,valid_support_seconds:0,coverage_fraction:null,status:'unavailable'}},
 {role:'No flow',statistics:{quantity:'flow',unit:'m³/s',valid_count:0,mean:null,valid_support_seconds:0,coverage_fraction:0,status:'unavailable'}},
 {role:'Full rainfall',statistics:{quantity:'rainfall',unit:'mm/h',valid_count:4,mean:2,total:2,total_unit:'mm',valid_support_seconds:3600,coverage_fraction:1,status:'complete'}},
 {role:'Unresolved',statistics:{quantity:'unknown',unit:null,valid_count:1,mean:0,valid_support_seconds:null,coverage_fraction:null,status:'unavailable'}}
]`;
const qualifierTrace=run(`reportEngineeringStatisticsTrace(${evidenceRows})`);
const column=name=>Array.from(qualifierTrace.cells.values[qualifierTrace.header.values.indexOf(name)]);
assert.deepEqual(column('Sample avg.'),['2.5','9','—','2','0']);
assert.deepEqual(column('Total'),['N/A','N/A','Unavailable','2 mm','Unavailable']);
assert(column('Valid support')[0].includes('Partial'));
assert(column('Valid support')[1].includes('No valid intervals'));
assert(column('Valid support')[2].includes('No valid intervals'));
assert(column('Valid support')[3].includes('Complete'));
assert(column('Valid support')[4].includes('Unavailable'));
const qualifierHtml=run(`graphStatisticsHtml(${evidenceRows})`);
assert(qualifierHtml.includes('Arithmetic sample mean'));
assert(qualifierHtml.includes('not time-weighted'));
assert(qualifierHtml.includes('No valid intervals'));
assert(qualifierHtml.includes('Partial'));
assert(qualifierHtml.includes('Not applicable'));
assert.match(run("reportShell('test','period','')"),/Generated [^<]*Z \(UTC\)/);
console.log('R7 report mean and interval-support display acceptance passed.');
