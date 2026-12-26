import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// Pure qualification projection over native calculated evidence; actual browser
// fixtures separately cover imported FDV/R sources and exports.
const source=fs.readFileSync(new URL('../assets/workflow-26.js',import.meta.url),'utf8');
const start=source.indexOf('  function eventResponseQualification('),end=source.indexOf('  function eventResponseSummaryHtml(',start);
assert(start>=0&&end>start);
const scope=vm.createContext({survey:{batch:null},wb:{},surveyFresh:()=>true,modelClock:value=>String(value||'').trim().replace(' ','T').slice(0,19)});
const qualify=vm.runInContext(source.slice(start,end)+'\neventResponseQualification;',scope);
const event=(id,start,end)=>({event:id,start,end,qualifies_network_wapug:true});
const inside=event(1,'2026-01-05T08:00:00','2026-01-05T10:00:00');
const outside=event(2,'2026-01-03T08:00:00','2026-01-03T10:00:00');
const response=(attributes={})=>({event:1,event_start:inside.start,event_end:inside.end,network_wapug:true,
  rain_peak_time:inside.start,diameter_mm:450,depth_velocity_response:'No (DQ: No)',q_peak_m3s:.2,q_initial_m3s:.1,q_dwf_m3s:.1,
  response_window_support_complete:true,rain_event_support_complete:true,depth_velocity_support_complete:true,q_peak_window_support_complete:true,
  depth_at_peak_alignment_complete:true,q_initial_alignment_complete:true,q_dwf_support_complete:true,
  min_depth_pass:false,response_ratio_pass:false,comments:[],...attributes});
const monitor=(name,row,diameter=450)=>({monitor:name,diameter_mm:diameter,status:'complete',event_response:{rows:[row]}});
const batch=(monitors,qualified=[inside,outside])=>({analysis_controls:{start:'2026-01-05T00:00:00',end:'2026-01-05T23:59:59'},network:{candidate_wapug_events:[inside,outside],qualified_wapug_events:qualified},monitors});
const plain=value=>JSON.parse(JSON.stringify(value));
let q=plain(qualify(batch([monitor('FM01',response())]),[{monitor:'FM01',monitor_type:'FM'}]));
assert.equal(q.status,'assessed');assert.equal(q.full_qualified,2);assert.equal(q.qualified,1);
assert.equal(q.assessed,1);assert.equal(q.flagged,1);assert.equal(q.unavailable,0);
// Legitimate negative calculated criterion results do not become "unavailable".
q=plain(qualify(batch([monitor('FM01',response({diameter_mm:225,min_depth_pass:null,response_ratio_pass:null,q_peak_m3s:null}))]),[{monitor:'FM01',monitor_type:'FM'}]));
assert.equal(q.status,'assessed');assert.equal(q.flow_criteria_not_applicable,1);
q=plain(qualify(batch([monitor('DM01',response({min_depth_pass:null,response_ratio_pass:null,q_peak_m3s:null}))]),[{monitor:'DM01',monitor_type:'DM'}]));
assert.equal(q.status,'assessed');assert.equal(q.flow_criteria_not_applicable,1);
q=plain(qualify(batch([monitor('FM01',response({diameter_mm:null,min_depth_pass:null,response_ratio_pass:null}))]),[{monitor:'FM01',monitor_type:'FM'}]));
assert.equal(q.status,'incomplete');assert.equal(q.groups[0].code,'diameter-unavailable');
q=plain(qualify(batch([monitor('FM01',response({rain_peak_time:null,min_depth_pass:null,response_ratio_pass:null}))])));
assert.equal(q.status,'incomplete');assert.deepEqual(q.groups.map(g=>g.code),['rain-peak-unavailable']);
q=plain(qualify(batch([monitor('FM01',response({event_start:'2026-01-05T09:00:00'}))])));
assert.equal(q.groups[0].code,'missing-response');
q=plain(qualify(batch([monitor('FM01',response())],[outside])));
assert.equal(q.status,'not-assessed');assert.equal(q.qualified,0);
assert.match(q.reasons[0],/outside the applied period/);assert.match(q.reasons[0],/not a monitor-response failure/);
const unsupported=response({q_peak_m3s:null,min_depth_pass:null,response_ratio_pass:null,depth_velocity_response:'No (DQ: Yes)'});
q=plain(qualify(batch([monitor('FM01',unsupported),monitor('FM02',unsupported)]),[{monitor:'FM01',monitor_type:'FM'},{monitor:'FM02',monitor_type:'FM'}]));
assert.equal(q.status,'incomplete');assert.equal(q.unavailable,2);
assert.equal(q.groups.find(g=>g.code==='flow-window-unavailable').count,2);
assert.deepEqual(q.groups.find(g=>g.code==='flow-window-unavailable').monitors,['FM01','FM02']);
assert.equal(q.groups.find(g=>g.code==='response-dq').count,2);
console.log('EVENT_RESPONSE_SCOPE_UNIT_PASS: exact window, rejected/missing network opportunity, valid negative findings, applicable vs inapplicable derived criteria, grouped unsupported responses.');

const partial=response({response_window_support_complete:false,depth_velocity_support_complete:false,
  q_peak_window_support_complete:false,min_depth_pass:null,response_ratio_pass:null,
  observed_min_depth_pass:true,observed_response_ratio_pass:false});
q=plain(qualify(batch([monitor('FM01',partial)]),[{monitor:'FM01',monitor_type:'FM'}]));
assert.equal(q.status,'incomplete');assert.equal(q.unavailable,1);assert.equal(q.flagged,0);
assert.deepEqual(q.groups.map(g=>g.code),['dv-window-incomplete','flow-window-incomplete']);
const misaligned=response({min_depth_pass:null,depth_at_peak_alignment_complete:false});
q=plain(qualify(batch([monitor('FM01',misaligned)])));
assert.equal(q.status,'incomplete');assert.equal(q.groups[0].code,'peak-depth-unaligned');
const rainMissing=response({rain_event_support_complete:false,response_window_support_complete:false,
  depth_velocity_support_complete:false,min_depth_pass:null,response_ratio_pass:null});
q=plain(qualify(batch([monitor('FM01',rainMissing)])));
assert.equal(q.status,'incomplete');assert(q.groups.some(g=>g.code==='rain-event-incomplete'));
const legacy=response({response_window_support_complete:undefined,depth_velocity_support_complete:undefined,
  rain_event_support_complete:undefined,q_peak_window_support_complete:undefined});
q=plain(qualify(batch([monitor('FM01',legacy)])));
assert.equal(q.status,'incomplete');assert.equal(q.flagged,0);
console.log('EVENT_RESPONSE_18H_SCOPE_UNIT_PASS: incomplete raw diagnostics, alignment, missing support, legacy evidence.');
