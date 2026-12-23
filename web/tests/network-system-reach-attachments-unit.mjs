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

function attachmentIntegrity(source,diagram){
 const groupByKey=new Map(diagram.groups.map(g=>[g.key,g])),seen=new Set(),byNode=new Map(source.nodes.map(n=>[n.id,n]));
 for(const node of diagram.nodes)for(const g of node.systemFeeders||[]){
  assert.equal(groupByKey.get(g.key),g);assert.equal(g.outlet,node.id);assert.deepEqual(g.host,{kind:'node',id:node.id});assert(!seen.has(g.key));seen.add(g.key);
 }
 for(const reach of diagram.edges)for(const a of reach.feederAttachments||[]){
  const g=groupByKey.get(a.groupKey);assert(g);assert.deepEqual(g.host,{kind:'reach',id:reach.id,sourceNodeIndex:a.sourceNodeIndex});
  assert.equal(reach.sourceNodes[a.sourceNodeIndex],g.outlet);assert(a.sourceNodeIndex>0&&a.sourceNodeIndex<reach.sourceNodes.length-1);
  assert.equal(a.outlet,g.outlet);assert.equal(a.connector,g.connector);assert.deepEqual(a.sourcePosition,byNode.get(g.outlet).sourcePosition||{x:byNode.get(g.outlet).x,y:byNode.get(g.outlet).y});
  assert.equal(a.sourceNodeCount,g.sourceNodes.length);assert.equal(a.sourceEdgeCount,g.sourceEdges.length);assert.equal(diagram.nodeToReach.get(g.outlet),reach);assert(!seen.has(g.key));seen.add(g.key);
 }
 for(const g of diagram.groups)if(g.outlet)assert(seen.has(g.key));
}
function quality(diagram){
 const l=D.layout(diagram),p=[...l.positions.values()];return {points:diagram.nodes.length,edges:diagram.edges.length,labels:diagram.nodes.filter(n=>n.diagramLabel).length,groups:diagram.groups.length,reachHosts:diagram.edges.reduce((s,e)=>s+(e.feederAttachments?.length||0),0),width:Math.max(...p.map(n=>n.x))-Math.min(...p.map(n=>n.x)),height:Math.max(...p.map(n=>n.y))-Math.min(...p.map(n=>n.y)),routing:D.routingQuality(diagram.nodes,diagram.edges,l.positions,l.routes)};
}
for(const mixed of [false,true]){
 const source=fixture(208,mixed),outlet=source.nodes.find(n=>n.id==='T1');
 outlet.sourcePosition={x:outlet.x,y:outlet.y};outlet.x+=3;outlet.y+=7;
 const original=JSON.stringify(source),strategic=D.project(source,'strategic'),system=D.project(source,'system');
 assert(system.nodes.length<strategic.nodes.length*.35,'system must collapse ordinary receiving junctions in a dense feeder trunk');assert(system.edges.some(r=>(r.feederAttachments||[]).length>10));
 provenance(source,system);attachmentIntegrity(source,system);
 const group=system.nodeToGroup.get('L1');assert.equal(group.outlet,'T1');assert.equal(group.host.kind,'reach');const reach=system.nodeToReach.get('T1');
 const expandedGroup=D.project(source,'system',{expanded:[group.key]});assert(expandedGroup.nodes.some(n=>n.id==='L1'&&n.diagramLabel));assert(expandedGroup.nodes.some(n=>n.id==='T1'));assert(expandedGroup.edgeToReach.has('feeder1'));assert(!expandedGroup.edgeToGroup.has('feeder1'));provenance(source,expandedGroup);attachmentIntegrity(source,expandedGroup);
 const expandedReach=D.project(source,'system',{expanded:[reach.key]});assert(expandedReach.nodes.some(n=>n.id==='T1'));assert.deepEqual(expandedReach.nodeToGroup.get('L1').host,{kind:'node',id:'T1'});provenance(source,expandedReach);attachmentIntegrity(source,expandedReach);
 const trace=R.trace(source.nodes,source.edges,'T55','down'),cohort={...source,nodes:source.nodes.filter(n=>trace.ids.has(n.id)),edges:source.edges.filter(e=>trace.wires.has(e.id))};
 const isolated=D.project(cohort,'system');assert(!isolated.nodeToGroup.has('L1'));assert(!isolated.nodeToReach.has('T1'));provenance(cohort,isolated);attachmentIntegrity(cohort,isolated);assert.equal(JSON.stringify(source),original);
 console.log(JSON.stringify({mixed,strategic:quality(strategic),system:quality(system)}));
}
const guardedSource=fixture(40,true);guardedSource.overviewPins=[{kind:'node',id:'T9'},{kind:'edge',id:'trunk11'}];guardedSource.monitorLocations=[{monitor:'FM-1',asset:{kind:'node',id:'T18'},identity:'["manhole"]'}];
guardedSource.edges.find(e=>e.id==='trunk3').sourceAttributes.fields.push({name:'direction',value:'unknown'});guardedSource.edges.find(e=>e.id==='trunk6').sourceAttributes.fields.push({name:'route_type',value:'overflow'});guardedSource.edges.find(e=>e.id==='trunk8').icm.table='hw_orifice';
guardedSource.edges.push({id:'loop',from:'T15',to:'T14',icm:{table:'hw_conduit'}},{id:'parallel',from:'T16',to:'T17',icm:{table:'hw_conduit'}});
guardedSource.nodes.find(n=>n.id==='T22').monitorId='MAPPED-1';
const options={positions:[{id:'T12',x:20,y:40}],hidden:[{kind:'node',id:'T13'}],routes:[{key:'reach:trunk20',members:['trunk20','trunk21'],points:[{x:50,y:120}]}]};
const guarded=D.project(guardedSource,'system',options);for(const id of ['T2','T3','T5','T6','T7','T8','T9','T10','T11','T12','T13','T14','T15','T16','T17','T18','T19','T21','T22'])assert(guarded.nodes.some(n=>n.id===id),'protected receiver '+id);
assert.equal(guarded.edgeToReach.get('trunk3').direction,'unknown');assert.equal(guarded.edgeToReach.get('trunk6').routeKind,'overflow');assert.notEqual(guarded.edgeToReach.get('parallel'),guarded.edgeToReach.get('trunk17'));for(const id of ['trunk8','loop','trunk11','trunk20','trunk21'])assert(guarded.edgeToReach.has(id));provenance(guardedSource,guarded);attachmentIntegrity(guardedSource,guarded);console.log('NETWORK_SYSTEM_REACH_ATTACHMENTS_PASS');
