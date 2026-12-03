import assert from 'node:assert/strict';
import '../assets/network-schematic-core.js';
import '../assets/network-review-core.js';
import '../assets/network-diagram-core.js';
const C=globalThis.ICMNetworkCore,D=globalThis.ICMNetworkDiagram;
const net=C.empty();
net.nodes=[['a','manhole'],['b','manhole'],['c','cso'],['d','manhole'],['e','tank'],['f','pump'],['g','outfall'],['isolated','manhole']].map(([id,type],i)=>({id,name:id,type,x:i*50,y:i*17,bindings:[]}));
net.edges=[['ab','a','b'],['bc','b','c'],['cd','c','d'],['de','d','e'],['ef','e','f'],['fg','f','g']].map(([id,from,to])=>({id,from,to,colour:'blue'}));
const before=structuredClone(net);
const simplified=D.project(net,'simplified'),engineering=D.project(net,'engineering'),strategic=D.project(net,'strategic'),system=D.project(net,'system');
assert(simplified.nodes.length<net.nodes.length,'simplified contracts ordinary chains');
for(const node of simplified.nodes){const source=net.nodes.find(item=>item.id===node.id);assert.deepEqual([node.x,node.y],[source.x,source.y]);}
assert(system.nodes.length<strategic.nodes.length,'system is coarser than strategic');
for(const id of ['c','e','f','g','isolated'])assert(system.nodes.some(node=>node.id===id),'System retains protected asset '+id);
for(const diagram of [simplified,engineering,strategic,system]){
  const owners=[];
  for(const edge of diagram.edges){
    assert.equal(edge.sourceRefs.length,edge.sourceEdges.length*2+1);
    assert.deepEqual(edge.sourceRefs,edge.sourceNodes.flatMap((id,i)=>i<edge.sourceEdges.length?[{kind:'node',id},{kind:'edge',id:edge.sourceEdges[i]}]:[{kind:'node',id}]));
    owners.push(...edge.sourceEdges);
  }
  for(const group of diagram.groups)owners.push(...group.sourceEdges);
  assert.deepEqual(owners.sort(),net.edges.map(edge=>edge.id).sort());
}
const collapsed=system.groups[0];
assert(collapsed);
assert(collapsed.sourceRefs.every(ref=>['node','edge'].includes(ref.kind)));
const expanded=D.project(net,'system',{expanded:[collapsed.key]});
assert(expanded.nodes.length>system.nodes.length);
for(const mode of ['strategic','system']){
  const projection=D.project(net,mode,{expanded:[collapsed.key]});
  const revealed=projection.nodes.filter(node=>projection.expandedByNode.get(node.id)===collapsed.key);
  assert(revealed.length>0,mode+' restores the original branch assets');
  assert(revealed.every(node=>node.diagramLabel),mode+' exposes labels for expanded branch assets');
}
assert.deepEqual(net,before);
console.log('Network projection levels passed');
const complex=C.empty();
complex.nodes=['a','b','c','d','e','f','lonely'].map((id,i)=>({id,type:'manhole',name:id,x:i,y:i,bindings:[]}));
complex.edges=[['unknown','a','b'],['parallel1','b','c'],['parallel2','b','c'],['loop1','d','e'],['loop2','e','f'],['loop3','f','d']].map(([id,from,to])=>({id,from,to,colour:'blue',sourceAttributes:{fields:id==='unknown'?[{name:'direction',value:'unknown'}]:[]}}));
complex.overviewPins=[{kind:'node',id:'e'}];
for(const mode of ['simplified','engineering','strategic','system']){
  const result=D.project(complex,mode);
  for(const id of ['a','b','e','lonely'])assert(result.nodes.some(node=>node.id===id),`${mode} retains ${id}`);
  assert.equal(result.edgeToReach.get('unknown').direction,'unknown');
  assert.notEqual(result.edgeToReach.get('parallel1'),result.edgeToReach.get('parallel2'));
  for(const id of ['loop1','loop2','loop3'])assert(result.edgeToReach.has(id));
}

// Explicit source changes are visible on geographic simplified chains; absent
// or invalid values do not invent changes. Engineering retains its own rules.
const geometry=C.empty();
geometry.nodes=['a','b','c','d','e'].map((id,i)=>({id,type:'manhole',x:i,y:i,bindings:[]}));
geometry.edges=[['ab','a','b',100,0.01],['bc','b','c',200,0.01],['cd','c','d',200,-0.01],['de','d','e',null,-0.01]].map(([id,from,to,width,gradient])=>({id,from,to,icm:{table:'hw_conduit',shape:'CIRC',conduit_width:width,gradient}}));
const geo=D.project(geometry,'simplified');
assert(geo.nodes.some(node=>node.id==='b'));
assert(geo.nodes.some(node=>node.id==='c'));
assert(!geo.nodes.some(node=>node.id==='d'));
const guarded=C.empty();
guarded.nodes=['a','b','junction','out','x','y'].map((id,i)=>({id,type:id==='out'?'outfall':'manhole',x:i,y:i,bindings:[]}));
guarded.edges=[['ab','a','b'],['bj','b','junction'],['jo','junction','out'],['xj','x','junction'],['xy','x','y']].map(([id,from,to])=>({id,from,to}));
const guardedSystem=D.project(guarded,'system');
assert(guardedSystem.nodes.some(node=>node.id==='x'),'alternative route is retained');
assert(guardedSystem.edges.some(edge=>edge.sourceEdges.includes('xy')),'disconnected outlet remains');
guarded.overviewPins=[{kind:'edge',id:'ab'}];
const pinned=D.project(guarded,'system');
assert(pinned.edges.some(edge=>edge.sourceEdges.includes('ab')),'pinned edge remains visible');


// Turning off secondary emphasis must never fold a typed control into a feeder.
const controlNetwork=structuredClone(net);
controlNetwork.edges.find(edge=>edge.id==='ab').icm={table:'hw_orifice'};
for(const mode of ['simplified','engineering','strategic','system']){
  const {edges,edgeToGroup}=D.project(controlNetwork,mode,{controls:false,level:'compact'});
  assert(!edgeToGroup.has('ab'),mode+' keeps the typed orifice outside folded feeder groups');
  assert(edges.some(reach=>reach.structures.some(structure=>structure.id==='ab')));
}
