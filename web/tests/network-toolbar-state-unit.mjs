// Focused state-contract test of the production toolbar update block.
// A DOM adapter proves visibility/focus flags; browser smoke covers real rendering.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const source=readFileSync(new URL('../assets/network-schematic.js',import.meta.url),'utf8');
const start=source.indexOf('function updateDiagramControls(){');
const finish=source.indexOf('  const classes=new Set(graph.edges',start);
assert(start>=0&&finish>start);
const update=source.slice(start,finish)+'}';
function state({mode='engineering',selection=null,kind='node',positions=[],routes=[],hidden=[],expanded=[],history=[],redo=[]}={}){
  const nodes=new Map();
  const element=(id)=>{
    if(!nodes.has(id)){
      const e={id,hidden:false,disabled:false,open:true,parentElement:{hidden:false},setAttribute(){},toggleAttribute(){},replaceChildren(){},closest(){return this.parentElement;},querySelector(){return this;},querySelectorAll(){return [];},focus(){this.focused=true;}};
      nodes.set(id,e);
    }return nodes.get(id);
  };
  const ids=['nsDiagramAuto','nsDiagramEdit','nsDiagramResetLayout','nsPinDiagramPosition','nsHideDiagramAsset','nsRestoreDiagramAssets','nsDiagramCollapseSelection','nsDiagramCollapse','nsDiagramUndo','nsDiagramRedo','nsDiagramWaypoint','nsDiagramResetRoute'];
  let panel=element('nsDiagramOptions');
  const focus=selection?{id:selection,sourceEdges:kind==='edge'?['edge']:null}:null;
  const context={usesSpatialLayout:mode=>mode==='simplified',$:element,viewMode:()=>mode,inOverview:()=>true,detailLevels:[],editing:false,network:{nodes:[{}]},
    diagramEditing:false,diagramModeName:()=>mode,diagramOptions:()=>({positions,routes,hidden,expanded,controls:true,orientation:'horizontal',level:'standard',layout:mode==='simplified'?'spatial':'logical'}),
    overviewGraph:()=>({nodes:[],edges:[],parts:[],groups:[]}),diagramSelection:()=>focus,selectionKind:kind,selectedExpansion:()=>expanded.length&&focus?expanded[0]:null,
    history,redo,matchingRoute:()=>false,Option:class{constructor(){}},document:{activeElement:null}};
  runInNewContext(update+'\nupdateDiagramControls()',context);
  return Object.fromEntries(ids.map(id=>[id,{hidden:element(id).hidden,disabled:element(id).disabled}]));
}
const geo=state({mode:'simplified'});
for(const id of ['nsDiagramAuto','nsDiagramEdit','nsDiagramResetLayout','nsPinDiagramPosition','nsDiagramWaypoint','nsDiagramResetRoute'])
  assert.equal(geo[id].hidden,true,id+' is irrelevant to geographic mode');
const idle=state();
assert.equal(idle.nsDiagramAuto.hidden,false,'Automatic arrange is available in an engineering diagram');
assert.equal(idle.nsDiagramEdit.hidden,false,'Enter layout edit is available');
for(const id of ['nsDiagramResetLayout','nsPinDiagramPosition','nsHideDiagramAsset','nsRestoreDiagramAssets','nsDiagramCollapseSelection','nsDiagramCollapse','nsDiagramUndo','nsDiagramRedo','nsDiagramWaypoint','nsDiagramResetRoute'])assert.equal(idle[id].hidden,true,id+' should not occupy the toolbar when unavailable');
const selected=state({selection:'A',history:[1],hidden:[{id:'other'}]});
assert.equal(selected.nsPinDiagramPosition.hidden,false);
assert.equal(selected.nsHideDiagramAsset.hidden,false);
assert.equal(selected.nsDiagramUndo.hidden,false);
assert.equal(selected.nsRestoreDiagramAssets.hidden,false);
assert.equal(selected.nsDiagramWaypoint.hidden,true);
const connector=state({selection:'AB',kind:'edge'});
assert.equal(connector.nsDiagramWaypoint.hidden,false);
assert.equal(connector.nsPinDiagramPosition.hidden,true);
console.log('Network toolbar state contract passed');
