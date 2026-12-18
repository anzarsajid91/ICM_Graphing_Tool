import vm from "node:vm";
import fs from "node:fs";
import assert from "node:assert/strict";
const source = fs.readFileSync("web/assets/workbench-v2.js", "utf8");
const helper = source.slice(
  source.indexOf("  let webGLAvailable;"),
  source.indexOf("  function displayPointBudget"),
);
assert.ok(helper.includes("function timeGraphTraceType"));
for (const available of [true, false]) {
  let created = 0,
    lost = 0;
  const sandbox = {
    document: {
      createElement: () => {
        created++;
        return {
          getContext: () =>
            available
              ? { getExtension: () => ({ loseContext: () => lost++ }) }
              : null,
        };
      },
    },
  };
  vm.createContext(sandbox);
  vm.runInContext(helper, sandbox);
  const type = (count) =>
    vm.runInContext(
      "timeGraphTraceType({display_count:" + count + "})",
      sandbox,
    );
  assert.equal(type(24), "scatter");
  assert.equal(type(8000), "scatter");
  assert.equal(created, 0);
  assert.equal(type(8001), available ? "scattergl" : "scatter");
  assert.equal(type(120000), available ? "scattergl" : "scatter");
  assert.equal(created, 1);
  assert.equal(lost, available ? 1 : 0);
}
console.log(
  "Adaptive graph renderer: SVG for small traces and unavailable WebGL; one released capability probe for large traces.",
);

// The native inspector must seek the precise record even within one second.
let sought;
const observed = {item:{id:"monitor"},col:"depth"};
const spill = {item:{id:"monitor"},col:"level"};
const other = {item:{id:"other"},col:"depth"};
const sandbox = {
  ui:{pointSources:[{uid:"t",label:"depth",unit:"m"}]},
  $:()=>null, modelClock:value=>String(value).slice(0,19),
  loadPointSample:request=>{sought=request.timestamp;},
  state:{mapping:{observed},spillObservedKey:spill},
  observedThresholdSelection:key=>key,thresholdSelectionForKey:key=>key,
  sourceKey:(id,col)=>id+":"+col,
};
vm.createContext(sandbox);
vm.runInContext(source.slice(source.indexOf("  function sampleClock("),source.indexOf("  async function loadPointSample(")),sandbox);
const time="2026-01-01T04:00:00.600000";
sandbox.inspectGraphPoint({points:[{x:time,y:0.2,fullData:{uid:"t"}}]});
assert.equal(sought,time);
assert(sandbox.ui.lastInspectedPoint.text.startsWith(time));
vm.runInContext(source.slice(source.indexOf("  function plottedThresholds("),source.indexOf("  function reportOverlays(")),sandbox);
let model=other;
sandbox.$=()=>({value:model});
const match=()=>sandbox.plottedThresholds([{key:"monitor:depth"}],[{key:"design:depth"}]);
assert.equal(match().observed,null,"A separate level threshold cannot follow the depth trace");
assert.equal(match().model,null,"Another model at the same quantity is not the selected source");
sandbox.state.spillObservedKey=undefined;
model="";
assert.equal(match().observed,observed);
assert.equal(match().model,null);
model={item:{id:"design"},col:"depth"};
assert.equal(match().model,model);
