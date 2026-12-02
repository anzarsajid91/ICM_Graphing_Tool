// Reproducible local synthetic layout benchmark; timings are observations, not gates.
import {readFileSync} from 'node:fs';
import '../assets/network-schematic-core.js';
import '../assets/network-review-core.js';
import '../assets/network-diagram-core.js';
const C=ICMNetworkCore,D=ICMNetworkDiagram;
const reference=C.importNativeContext([{name:'synthetic.csv',text:readFileSync(new URL('../../docs/reviews/v3.0.1/evidence/branched-network.csv',import.meta.url),'utf8')}]).network;
function synthetic(count,kind){
  const nodes=Array.from({length:count},(_,i)=>({id:'n'+i,name:'Node '+i,type:'manhole',x:i,y:0})),edges=[];
  const add=(from,to)=>{const id='e'+edges.length;edges.push({id,key:id,from:'n'+from,to:'n'+to,sourceEdges:[id]});};
  for(let i=1;i<count;i++)add(i,Math.floor((i-1)/2));
  if(kind==='loop')for(let i=12;i<count;i+=12)add(Math.floor((i-1)/2),i);
  if(kind==='dense')for(let i=3;i<count;i++)for(let j=1;j<=3;j++)if(i-j*2>=0)add(i,i-j*2);
  return {nodes,edges};
}
const cases=[['reference-101',D.project(reference,'engineering')],['branched-100',synthetic(100,'branched')],['loop-100',synthetic(100,'loop')],['dense-60',synthetic(60,'dense')]];
for(const [name,graph] of cases){
  D.layout(graph);const times=[];let result;
  for(let i=0;i<5;i++){const start=performance.now();result=D.layout(graph);times.push(performance.now()-start);}
  times.sort((a,b)=>a-b);
  console.log(JSON.stringify({name,nodes:graph.nodes.length,edges:graph.edges.length,medianMs:+times[2].toFixed(1),strategy:result.strategies[0]}));
}
