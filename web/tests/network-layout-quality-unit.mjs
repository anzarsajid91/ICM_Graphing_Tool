import assert from 'node:assert/strict';
import '../assets/network-schematic-core.js';
import '../assets/network-review-core.js';
import '../assets/network-diagram-core.js';
const D=ICMNetworkDiagram,C=ICMNetworkCore;
// Deliberately independent exhaustive oracle: strict interior crossings, collinear
// overlaps and obstructions, excluding pairs of links sharing an endpoint.
function exhaustive(nodes,edges,positions,routes){
  const boxes=nodes.map(n=>{const p=positions.get(n.id),b=n.diagramGroup?{x:22,y:18}:C.bounds(n.type);return {id:n.id,l:p.x-b.x-6,r:p.x+b.x+6,t:p.y-b.y-28,b:p.y+b.y+6};});
  const spans=[];let obstructions=0,crossings=0,overlaps=0,bends=0;
  for(const edge of edges){const points=routes.get(edge.id);bends+=Math.max(0,points.length-2);
    for(let i=1;i<points.length;i++){
      const a=points[i-1],b=points[i],s={l:Math.min(a.x,b.x),r:Math.max(a.x,b.x),t:Math.min(a.y,b.y),b:Math.max(a.y,b.y)};
      for(const q of boxes)if(q.id!==edge.from&&q.id!==edge.to&&s.l<q.r&&s.r>q.l&&s.t<q.b&&s.b>q.t)obstructions++;
      for(const p of spans){if([p.edge.from,p.edge.to].some(id=>id===edge.from||id===edge.to))continue;const q=p.s;
        if(s.l===s.r&&q.t===q.b&&s.l>q.l&&s.l<q.r&&q.t>s.t&&q.t<s.b||s.t===s.b&&q.l===q.r&&q.l>s.l&&q.l<s.r&&s.t>q.t&&s.t<q.b)crossings++;
        if(s.t===s.b&&q.t===q.b&&s.t===q.t&&Math.max(s.l,q.l)<Math.min(s.r,q.r)||s.l===s.r&&q.l===q.r&&s.l===q.l&&Math.max(s.t,q.t)<Math.min(s.b,q.b))overlaps++;
      }spans.push({edge,s});
    }
  }return {obstructions,crossings,overlaps,bends};
}
let seed=123456;const random=()=>((seed=(seed*1664525+1013904223)>>>0)/2**32);
for(let trial=0;trial<30;trial++){
  const nodes=Array.from({length:24},(_,i)=>({id:'n'+i,type:'manhole'}));
  const positions=new Map(nodes.map(n=>[n.id,{x:Math.floor(random()*40-20)*180,y:Math.floor(random()*40-20)*180}]));
  const edges=Array.from({length:60},(_,i)=>({id:'e'+i,from:'n'+Math.floor(random()*24),to:'n'+Math.floor(random()*24)}));
  const routes=new Map(edges.map(e=>{const a=positions.get(e.from),b=positions.get(e.to),x=Math.floor(random()*40-20)*180;return [e.id,[a,{x,y:a.y},{x,y:b.y},b]];}));
  assert.deepEqual(D.routingQuality(nodes,edges,positions,routes),exhaustive(nodes,edges,positions,routes));
}
console.log('NETWORK_LAYOUT_QUALITY_PASS: indexed scoring matches exhaustive oracle');
