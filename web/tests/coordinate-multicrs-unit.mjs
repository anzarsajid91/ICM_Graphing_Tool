/* SPDX-FileCopyrightText: 2026 Anzar Sajid and other applicable rights holders
 * SPDX-License-Identifier: AGPL-3.0-only */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {webcrypto} from 'node:crypto';
import vm from 'node:vm';
const script=await readFile(new URL('../assets/network-coordinate-worker.js',import.meta.url),'utf8');
const library=await readFile(new URL('../vendor/proj4js-2.23.0/proj4.js',import.meta.url),'utf8');
const grid=await readFile(new URL('../vendor/ostn15-2016/OSTN15_NTv2_OSGBtoETRS.gsb.gz',import.meta.url));
class DedicatedWorkerGlobalScope{}
class MessageEvent{constructor(data){Object.assign(this,{data,isTrusted:true,origin:'',source:null,ports:[]})}}
const self=new DedicatedWorkerGlobalScope();self.location={origin:'https://example.test'};
const sent=[];let handler,fetches=0;let context;
context=vm.createContext({self,DedicatedWorkerGlobalScope,MessageEvent,Float64Array,Uint8Array,ArrayBuffer,DataView,DecompressionStream,crypto:webcrypto,console:{log(){}},
  addEventListener(_,callback){handler=callback},postMessage(msg){sent.push(msg)},
  importScripts(url){assert.equal(url,'../vendor/proj4js-2.23.0/proj4.js');vm.runInContext(library,context);},
  fetch(url,options){assert.equal(url,'../vendor/ostn15-2016/OSTN15_NTv2_OSGBtoETRS.gsb.gz');assert.equal(options.mode,'same-origin');assert.equal(options.credentials,'omit');assert.equal(options.referrerPolicy,'no-referrer');fetches++;return new Response(grid)}
});
vm.runInContext(script,context);
async function convert(source,target,coordinates){await handler(new MessageEvent({source,target,points:new Float64Array(coordinates)}));return sent.pop()}
function near(actual,expected,tolerance){assert.ok(Math.abs(actual-expected)<=tolerance,`${actual} vs ${expected}, tolerance ${tolerance}`)}
assert.match((await convert('4326','27700',[0,52])).error,/different supported/);
assert.equal(fetches,0);
let result=await convert('27700','4258',[91492.146,11318.804]);
if(result.error)throw Error(result.error);
assert.equal(result.errors[0],null);near(result.points[0],-6.29977752,3e-7);near(result.points[1],49.92226394,3e-7);
result=await convert('4258','27700',[-6.29977752,49.92226394]);
assert.equal(result.errors[0],null);near(result.points[0],91492.146,.04);near(result.points[1],11318.804,.04);
// Independent central-meridian northing: integrate GRS80 meridional radius
// of curvature from equator to 52° with composite Simpson rule, then multiply
// by UTM central scale 0.9996. No Proj4js in this reference calculation.
const a=6378137,f=1/298.257222101,e2=f*(2-f),radians=52*Math.PI/180,n=4096,h=radians/n;
const radius=phi=>a*(1-e2)/(1-e2*Math.sin(phi)**2)**1.5;
let sum=radius(0)+radius(radians);
for(let i=1;i<n;i++)sum+=(i%2?4:2)*radius(i*h);
const expectedNorthing=0.9996*h*sum/3;
for(const [zone,lon] of [['25829',-9],['25830',-3],['25831',3]]){
  result=await convert('4258',zone,[lon,52]);assert.equal(result.errors[0],null);near(result.points[0],500000,.001);near(result.points[1],expectedNorthing,.001);
  const back=await convert(zone,'4258',result.points);assert.equal(back.errors[0],null);near(back.points[0],lon,1e-8);near(back.points[1],52,1e-8);
}
const tpUTM=await convert('27700','25829',[91492.146,11318.804]);
assert.equal(tpUTM.errors[0],null);
const tpBNG=await convert('25829','27700',tpUTM.points);
assert.equal(tpBNG.errors[0],null);
near(tpBNG.points[0],91492.146,.04);near(tpBNG.points[1],11318.804,.04);
result=await convert('4258','25830',[-3,52,52,-3,-7,52]);
assert.equal(result.errors[0],null);assert.equal(result.errors.filter(Boolean).length,2);assert.ok(Number.isNaN(result.points[2]));assert.ok(Number.isNaN(result.points[4]));
result=await convert('4258','27700',[-12,49,-6.29977752,49.92226394]);
assert.ok(result.errors[0]);assert.equal(result.errors[1],null);assert.equal(fetches,1);
const many=Array.from({length:6000},()=>[-3,52]).flat();
result=await convert('4258','25830',many);
assert.equal(result.errors.length,6000);assert.ok(result.errors.every(error=>error===null));
near(result.points[11998],500000,.001);near(result.points[11999],expectedNorthing,.001);
assert.equal(fetches,1,'Fixed resources must be reused across batches in a worker');
console.log('multi-CRS worker tests passed (official TP01 forward/inverse, UTM central meridians, domain and fixed resource constraints)');
