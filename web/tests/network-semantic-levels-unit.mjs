import assert from 'node:assert/strict';
import '../assets/network-schematic-core.js';
import '../assets/network-review-core.js';
import '../assets/network-diagram-core.js';
const C=globalThis.ICMNetworkCore,R=globalThis.ICMNetworkReviewCore,D=globalThis.ICMNetworkDiagram;
function fixture(n=208,mixed=false){
 const graph=C.empty();
 const node=(id,type,x,y)=>graph.nodes.push({id,type,name:id,x,y,bindings:[]});
 const edge=(id,from,to,table='hw_conduit',fields=[])=>graph.edges.push({id,name:id,from,to,colour:'blue',icm:{table},sourceAttributes:{fields:fields.map(([name,value])=>({name,value}))}});
 for(let i=0;i<n;i++){
  const type=i===0?'pump':i===n-1?'wwtw':i%37===0?'cso':i%53===0?'tank':'manhole';
  node('T'+i,type,i*5,0);
  if(i>0)edge('trunk'+i,'T'+(i-1),'T'+i);
  if(i>0&&i<n-1){node('L'+i,'manhole',i*5,i%2?20:-20);edge('feeder'+i,'L'+i,'T'+i);if(mixed&&i%7===0){node('L2-'+i,'manhole',i*5,40);edge('extra'+i,'L2-'+i,'L'+i);}}
  if(type==='cso'){node('O'+i,'outfall',i*5,70);edge('weir'+i,'T'+i,'O'+i,'hw_weir',[['route_type','overflow']]);}
  if(type==='tank'&&i>1)edge('return'+i,'T'+i,'T'+(i-1),'hw_conduit',[['route_type','storm return']]);
 }
 return graph;
}
function provenance(source,diagram){
 const byId=new Map(source.edges.map(edge=>[edge.id,edge])),accounted=[],visible=new Set(diagram.nodes.map(node=>node.id));
 for(const reach of diagram.edges){
  assert.equal(reach.sourceNodes[0],reach.from);assert.equal(reach.sourceNodes.at(-1),reach.to);assert.equal(reach.sourceEdges.length+1,reach.sourceNodes.length);
  reach.sourceEdges.forEach((id,index)=>{assert.deepEqual([byId.get(id).from,byId.get(id).to],reach.sourceNodes.slice(index,index+2));accounted.push(id);});
 }
 for(const group of diagram.groups){
  assert(group.sourceNodes.length>0);const members=new Set(group.sourceNodes);
  for(const id of group.sourceEdges){const sourceEdge=byId.get(id);assert(members.has(sourceEdge.from));assert(members.has(sourceEdge.to)||id===group.connector&&sourceEdge.to===group.outlet);assert.equal(diagram.edgeToGroup.get(id),group);accounted.push(id);}
  if(group.connector)assert.equal(group.sourceEdges.filter(id=>!members.has(byId.get(id).to)).length,1);
  for(const id of group.sourceNodes)assert.equal(diagram.nodeToGroup.get(id),group);
 }
 assert.deepEqual(accounted.sort(),[...byId.keys()].sort(),'source links must have exactly one owner');
 for(const node of source.nodes)assert(visible.has(node.id)||diagram.nodeToGroup.has(node.id)||diagram.nodeToReach.has(node.id),'every source node must have an inspectable owner: '+node.id);
 const trace=(graph,id)=>[...R.trace(graph.nodes,graph.edges.filter(edge=>!D.describeLink(edge).uncertain),id).ids].filter(id=>visible.has(id)).sort();
 for(const id of visible)assert.deepEqual(trace(diagram,id),trace(source,id),'retained nominal reachability '+id);
}
const measure=d=>({nodes:d.nodes.length,edges:d.edges.length,groups:d.groups.length,labels:d.nodes.filter(n=>n.diagramLabel).length});
const report={};
for(const mixed of [false,true]){
 const source=fixture(208,mixed),original=JSON.stringify(source);
 const views=Object.fromEntries(['simplified','engineering','strategic','system'].map(mode=>[mode,D.project(source,mode)]));
 const {engineering,strategic,system}=views;
 if(!mixed)assert.equal(D.project(source,'engineering',{level:'compact'}).groups.length,0,'optional compact engineering retains singleton lateral junctions');
 assert(strategic.nodes.length<engineering.nodes.length*.65,'strategic should represent singleton feeders without a separate redundant point');
 assert(system.nodes.length<=strategic.nodes.length);if(mixed)assert(system.nodes.length<strategic.nodes.length*.95,'system should also attach multi-node feeder groups, unlike strategic');
 assert(strategic.nodes.filter(n=>n.diagramLabel).length<engineering.nodes.length*.5);assert(system.nodes.filter(n=>n.diagramLabel).length<=strategic.nodes.filter(n=>n.diagramLabel).length);
 for(const diagram of Object.values(views))provenance(source,diagram);
 for(const n of source.nodes.filter(n=>['pump','wwtw','cso','outfall','tank'].includes(n.type)))for(const diagram of [engineering,strategic,system])assert(diagram.nodes.some(node=>node.id===n.id&&node.diagramLabel));
 const group=strategic.nodeToGroup.get('L1');assert.equal(group.outlet,'T1');assert.deepEqual(group.sourceEdges,['feeder1']);
 const expanded=D.project(source,'strategic',{expanded:[group.key]});assert(expanded.nodes.some(n=>n.id==='L1'));assert(expanded.edgeToReach.has('feeder1'));assert(!expanded.edgeToGroup.has('feeder1'));assert(expanded.nodes.find(n=>n.id==='L1').diagramLabel);provenance(source,expanded);
 assert.equal(JSON.stringify(source),original);report[mixed?'mixed':'singleton']=Object.fromEntries(Object.entries(views).map(([m,d])=>[m,measure(d)]));
}
const protectedSource=fixture(25,true);protectedSource.overviewPins=[{kind:'node',id:'L1'},{kind:'edge',id:'feeder2'}];
protectedSource.edges.find(e=>e.id==='feeder3').sourceAttributes.fields.push({name:'direction',value:'unknown'});
protectedSource.edges.find(e=>e.id==='feeder4').sourceAttributes.fields.push({name:'route_type',value:'overflow'});
for(const mode of ['strategic','system']){
 const graph=D.project(protectedSource,mode);for(const id of ['L1','L2','L3','L4'])assert(graph.nodes.some(n=>n.id===id));assert.equal(graph.edgeToReach.get('feeder3').direction,'unknown');assert.equal(graph.edgeToReach.get('feeder4').routeKind,'overflow');provenance(protectedSource,graph);
}
console.log(JSON.stringify(report));console.log('NETWORK_SEMANTIC_LEVELS_PASS');
