import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import '../assets/network-schematic-core.js';
import '../assets/network-review-core.js';
import '../assets/network-diagram-core.js';
const C=ICMNetworkCore,R=ICMNetworkReviewCore,D=ICMNetworkDiagram;
const network=C.importNativeContext([{name:'synthetic-branched.csv',text:readFileSync(new URL('../../docs/reviews/v3.0.1/evidence/branched-network.csv',import.meta.url),'utf8')}]).network;
const matches=R.monitorMatches({rows:[['FM-01','W-06'],['FM-02','R-04.1']]},0,network);
assert.ok(matches.every(row=>row.state==='Matched'));
network.monitorLocations=matches.map(row=>({monitor:row.monitor,asset:{kind:row.match.kind,id:row.match.id},identity:row.match.identity}));
const original=structuredClone(network),engineering=D.project(network,'engineering',{layout:'logical'}),strategic=D.project(network,'strategic',{layout:'logical'}),system=D.project(network,'system',{layout:'logical'});
assert(system.nodes.length<strategic.nodes.length);
assert(system.edges.length<strategic.edges.length);
assert(system.nodes.some(node=>node.systemFeeders?.length));
for(const node of system.nodes)for(const group of node.systemFeeders||[]){
  assert.equal(group.outlet,node.id);
  assert(group.sourceEdges.includes(group.connector));
  assert(system.groups.includes(group));
  for(const id of group.sourceNodes)assert.equal(system.nodeToGroup.get(id),group);
  for(const id of group.sourceEdges)assert.equal(system.edgeToGroup.get(id),group);
  const expanded=D.project(network,'system',{layout:'logical',expanded:[group.key]});
  assert(expanded.nodes.some(item=>item.id===group.id));
  assert(expanded.edgeToReach.has(group.connector));
}
assert.equal(engineering.nodes.length,14);
assert.equal(strategic.nodes.length,11,'ordinary weir/pump endpoint manholes become ordered reach interiors');
const sourceStructures=network.edges.filter(edge=>edge.icm?.table&&edge.icm.table!=='hw_conduit').map(edge=>edge.id).sort();
assert.deepEqual(strategic.edges.flatMap(edge=>edge.structures.map(item=>item.id)).sort(),sourceStructures);
for(const diagram of [engineering,strategic,system]){
  const owned=[...diagram.edges.flatMap(edge=>edge.sourceEdges),...diagram.groups.flatMap(group=>group.sourceEdges)];
  assert.equal(owned.length,101);assert.equal(new Set(owned).size,101);
  const source=new Map(network.edges.map(edge=>[edge.id,edge]));
  for(const reach of diagram.edges)reach.sourceEdges.forEach((id,index)=>assert.deepEqual([source.get(id).from,source.get(id).to],reach.sourceNodes.slice(index,index+2)));
  const retained=new Set(diagram.nodes.map(node=>node.id));
  for(const node of diagram.nodes){
    const trace=n=>[...R.trace(n.nodes,n.edges,node.id).ids].filter(id=>retained.has(id)).sort();
    assert.deepEqual(trace(diagram),trace(network));
  }
  for(const monitor of network.monitorLocations){
    assert.ok(monitor.asset.kind==='node'?diagram.nodes.some(node=>node.id===monitor.asset.id):diagram.edges.some(edge=>edge.id===monitor.asset.id));
  }
  assert.deepEqual(D.layout(diagram),D.layout(diagram),'automatic layout is stable');
}
assert.deepEqual(network,original);
// Parallel and long bypasses stress the SCC-layered/backbone comparison.
const nodes=Array.from({length:10},(_,index)=>({id:'n'+index,name:'Node '+index,type:'manhole'}));
const pairs=[...Array.from({length:9},(_,index)=>[index,index+1]),[1,2],[0,8],[0,8],[5,6],[2,5],[6,9],[7,8],[0,9]];
const edges=pairs.map(([from,to],index)=>({id:'edge'+index,key:'edge'+index,from:'n'+from,to:'n'+to,sourceEdges:['edge'+index]}));
const diagram={nodes,edges},layout=D.layout(diagram),method=layout.strategies[0];
assert.equal(method.method,'SCC source-membership backbone');
assert.equal(method.comparison.balanced.crossings,1);assert.equal(method.crossings,0);
assert.equal(method.obstructions,0);assert.equal(method.overlaps,0);
for(const route of layout.routes.values())for(let index=1;index<route.length;index++)assert.ok(route[index].x===route[index-1].x||route[index].y===route[index-1].y);
assert.notDeepEqual(layout.routes.get('edge10'),layout.routes.get('edge11'),'parallel bypasses have distinct routes');
assert.deepEqual(D.layout(diagram),layout);
const mixed=C.importNativeContext([{name:'synthetic-mixed-route.csv',text:`**** hw_node
node_id,node_type,x,y
A,Pumping station,0,0
B,Manhole,100,0
C,Manhole,200,0
D,Outfall,300,0
**** hw_pump
us_node_id,ds_node_id,link_suffix
A,B,1
**** hw_conduit
us_node_id,ds_node_id,link_suffix,route_type
B,C,1,Gravity
C,D,1,Overflow
`}]).network;
const mixedReach=D.project(mixed,'strategic',{layout:'logical'}).edges.find(edge=>edge.from==='A'&&edge.to==='D');
assert.equal(mixedReach.routeKind,'mixed');
assert.deepEqual(mixedReach.memberKinds,['pumped','gravity','overflow']);
assert.equal(mixedReach.sourceEdges.length,3);
console.log('NETWORK_PROJECTION_CONTRACT_PASS: matched101-node ownership, monitor retention, controls-in-reaches, nominal reachability and crossing-reducing hierarchy');

const overlappingClassifications=C.importNativeContext([{name:'synthetic-pumped-overflow.csv',text:`**** hw_node
node_id,node_type,x,y
A,Manhole,0,0
B,Outfall,100,0
**** hw_conduit
us_node_id,ds_node_id,link_suffix,route_type,hydraulic_type,flow_direction
A,B,1,Overflow,Pumped,Unconfirmed
`}]).network;
const overlappingInitial=structuredClone(overlappingClassifications);
for(const mode of ['simplified','engineering','strategic','system']){
  const reach=D.project(overlappingClassifications,mode).edges[0];
  assert.equal(reach.routeKind,'mixed');
  assert.deepEqual(reach.routeKinds,['pumped','overflow']);
  assert.deepEqual(reach.memberRouteKinds,[['pumped','overflow']]);
  assert.equal(reach.direction,'unknown','Route classification cannot confirm direction');
  assert.deepEqual(reach.sourceEdges,[overlappingClassifications.edges[0].id]);
}
assert.deepEqual(overlappingClassifications,overlappingInitial);
