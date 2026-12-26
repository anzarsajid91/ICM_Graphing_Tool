import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
// Audit the real comparison-readiness event handler: a declared physical review
// changes reportability, not the numeric calculation signature.
const src=fs.readFileSync(new URL('../assets/workbench-v2.js',import.meta.url),'utf8');
const start=src.indexOf("  window.addEventListener('icm:comparison-readiness-changed',()=>{");
const end=src.indexOf("  for(const name",start);
assert(start>=0&&end>start);
let handler,rerendered=0,signature='same';
const state={comparisonSnapshot:{signature:'same',results:[{value:1}]},comparisons:[{result:{value:1}}],spills:{observed:{count:1}}};
const snapshot=state.comparisonSnapshot,rows=state.comparisons;
vm.runInNewContext(src.slice(start,end),{state,window:{addEventListener:(_,fn)=>handler=fn},
  comparisonInputSignature:()=>signature,renderSpillsV2:()=>rerendered++,refreshTimeSeriesComparisonMetrics:()=>rerendered++});
handler();
assert.equal(state.comparisonSnapshot,snapshot,'review-only event must preserve exact current numeric result');
assert.equal(state.comparisons,rows);
assert.equal(rerendered,2);
signature='changed';handler();
assert.equal(state.comparisonSnapshot,null,'changed numerical signature must invalidate');
assert.equal(state.comparisons.length,0);
console.log('PHYSICAL_REVIEW_PRESERVES_CALCULATION_UNIT_PASS');
