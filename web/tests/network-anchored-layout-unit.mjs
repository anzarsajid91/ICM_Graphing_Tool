import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import '../assets/network-schematic-core.js';
import '../assets/network-review-core.js';
import '../assets/network-diagram-core.js';
const C=globalThis.ICMNetworkCore,R=globalThis.ICMNetworkReviewCore,D=globalThis.ICMNetworkDiagram;
const code=readFileSync(new URL('../assets/network-schematic.js',import.meta.url),'utf8');
const begin=code.indexOf('function geographicProjectionLayout('),end=code.indexOf('function overviewGraph(',begin);
const source=C.empty();
source.nodes=[
 {id:'P',type:'pump',x:800,y:900,sourcePosition:{x:100,y:200}},
 {id:'M',type:'manhole',x:810,y:890,sourcePosition:{x:160,y:230}},
 {id:'W',type:'wwtw',x:850,y:870,sourcePosition:{x:300,y:310}},
 {id:'O',type:'outfall',x:870,y:890,sourcePosition:{x:340,y:360}},
].map(n=>({...n,name:n.id,colour:'blue',bindings:[]}));
source.edges=[{id:'PM',from:'P',to:'M',sourceBends:[{x:110,y:205}],bends:[{x:805,y:895}]},{id:'MW',from:'M',to:'W'},{id:'WO',from:'W',to:'O'}].map(e=>({...e,colour:'blue',name:e.id}));
const original=structuredClone(source);
for(const mode of ['engineering','strategic','system','simplified']){
 assert.equal(D.defaults(mode).layout,'spatial');
 const diagram=D.project(source,mode);
 const layout=runInNewContext(code.slice(begin,end)+';geographicProjectionLayout(graph,source)',{graph:diagram,source,R});
 for(const node of diagram.nodes)assert.deepEqual(JSON.parse(JSON.stringify(layout.positions.get(node.id))),source.nodes.find(n=>n.id===node.id).sourcePosition);
 const reach=diagram.edges.find(e=>e.sourceEdges.includes('PM'));
 assert(layout.routes.get(reach.id).some(p=>p.x===110&&p.y===205),'source connector bend retained');
 assert(!layout.routes.get(reach.id).some(p=>p.x===805&&p.y===895),'manual display bend does not become source geometry');
}
assert.deepEqual(source,original);
const oldOptions={...D.defaults('engineering'),camera:{x:100,y:100,zoom:1}};
delete oldOptions.layout;
source.diagrams={version:1,engineering:oldOptions};
assert.equal(C.validateNetwork(source).diagrams.engineering.layout,'logical','preserve existing saved logical camera');
source.diagrams={version:1,engineering:{...oldOptions,layout:'spatial'}};
assert.equal(C.validateNetwork(source).diagrams.engineering.layout,'spatial');
source.views=[{name:'Legacy logical view',camera:oldOptions.camera,preferences:{...source.preferences,diagramMode:'engineering',overview:true},positions:[],diagrams:{version:1,engineering:oldOptions}}];
assert.equal(C.validateNetwork(source).views[0].diagrams.engineering.layout,'logical');
source.views=[{...source.views[0],diagrams:{version:1}}];
assert.equal(C.validateNetwork(source).views[0].diagrams.engineering.layout,'logical','legacy view camera without active mode settings still means legacy logical');
source.views=[];
source.diagrams.engineering.layout='nonsense';
assert.throws(()=>C.validateNetwork(source),/Invalid diagram/);
const controls=C.empty();
 controls.nodes=[{id:'P',type:'pump',x:0,y:0},{id:'M',type:'manhole',x:5,y:0},{id:'W',type:'wwtw',x:1005,y:0}].map(n=>({...n,name:n.id,colour:'blue',bindings:[]}));
 controls.edges=[{id:'OR',from:'P',to:'M',icm:{table:'hw_orifice'}},{id:'PIPE',from:'M',to:'W',icm:{table:'hw_conduit'}}].map(e=>({...e,name:e.id,colour:'blue'}));
 for(const mode of ['engineering','strategic','system']){
   const spatial=D.project(controls,mode,{layout:'spatial',controls:false});
   assert.deepEqual(spatial.edgeToReach.get('OR').sourceEdges,['OR'],'spatial control must retain its exact original segment');
   assert(spatial.nodes.some(n=>n.id==='M'));
   const logical=D.project(controls,mode,{layout:'logical',controls:false});
   assert(logical.edgeToReach.has('OR'));
 }
 const hiddenStart=code.indexOf('function hiddenDiagramRefs('),hiddenEnd=code.indexOf('function matchingRoute(',hiddenStart);
 assert(hiddenStart>=0);
 const hidden=runInNewContext(code.slice(hiddenStart,hiddenEnd)+';hiddenDiagramRefs(item,"edge")',{item:{id:'e1',sourceEdges:['e1','e2'],sourceNodes:['P','M','W']}});
 assert.deepEqual(JSON.parse(JSON.stringify(hidden)),[{kind:'edge',id:'e1'},{kind:'edge',id:'e2'},{kind:'node',id:'M'}]);
 console.log('NETWORK_ANCHORED_LAYOUT_UNIT_PASS');
