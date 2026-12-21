import vm from 'node:vm';
import fs from 'node:fs';
import assert from 'node:assert/strict';

const source=fs.readFileSync('web/assets/runtime.release.js','utf8').replace(/start\(\);\s*$/, '');
const store=new Map();
const localStorage={
  getItem:k=>store.has(k)?store.get(k):null,
  setItem:(k,v)=>store.set(k,String(v)),
  removeItem:k=>store.delete(k),
};

class FakeWorker {
  constructor(){
    this.listeners={message:[],error:[]};
    this.ready=false;
    this.failNext=false;
    this.started=[];
  }
  addEventListener(type,fn){(this.listeners[type]||(this.listeners[type]=[])).push(fn);}
  _emit(type,data){for(const fn of this.listeners[type]||[])fn({data,...data});}
  postMessage(message){
    if(message.type==='call')this.started.push(message.args.start);
    setTimeout(()=>{
      if(this.failNext){
        this.failNext=false;
        this._emit('message',{type:'result',id:message.id,ok:false,error:'expected'});
        return;
      }
      if(message.type==='boot'){
        this.ready=true;
        this._emit('message',{type:'result',id:message.id,ok:true,result:{ready:true,manifestCount:42,execution:'web-worker',buildToken:'test-build'}});
        return;
      }
      if(message.type==='call'){
        this._emit('message',{type:'result',id:message.id,ok:true,result:message.args});
        return;
      }
      if(message.type==='clear'||message.type==='addFile'){
        this._emit('message',{type:'result',id:message.id,ok:true,result:true});
      }
    },message?.args?.start==='10:00'?2:1);
  }
  terminate(){this.terminated=true;}
}

const sandbox={
  window:{},
  console,
  document:{getElementById:()=>null,querySelector:selector=>selector==='meta[name="icm-build-sha"]'?{content:'test-build'}:null},
  setTimeout,clearTimeout,
  requestAnimationFrame:fn=>setTimeout(fn,0),
  crypto:globalThis.crypto,
  localStorage,store,
  Worker:FakeWorker,
};
vm.createContext(sandbox);
vm.runInContext(source,sandbox);

// Every unit spelling accepted by the parser must select the correct display
// unit and inverse scale; otherwise reliable header units can be misplotted.
for(const [quantity,unit,display,factor] of [
  ['depth','millimetres','mm',1000],
  ['level','millimeters','mm',1000],
  ['level','m AD','m',1],
  ['flow','cumecs','m³/s',1],
  ['flow','megalitres/d','Ml/d',86.4],
  ['flow','L/s','L/s',1000],
  ['flow','litres per sec','L/s',1000],
  ['velocity','metres per sec','m/s',1],
  ['flow','m³/d','m³/d',86400],
]){
  assert.equal(vm.runInContext(`normaliseDisplayUnit(${JSON.stringify(quantity)},${JSON.stringify(unit)})`,sandbox),display);
  const actual=vm.runInContext(`canonicalToDisplayFactor(${JSON.stringify(quantity)},${JSON.stringify(unit)})`,sandbox);
  assert(Math.abs(actual-factor)<1e-10,`${quantity} ${unit}: ${actual} != ${factor}`);
}

await vm.runInContext(`(async()=>{
  const boot=await engine.boot();
  window.bootInfo=boot;
  const results=await Promise.all([
    engine.call('series_data',{start:'00:00',end:'02:00'}),
    engine.call('series_data',{start:'10:00',end:'12:00'})
  ]);
  window.queueResults=results;
  engine.worker.failNext=true;
  try{await engine.call('series_data',{start:'failed'});}catch(err){window.expectedFailure=String(err.message||err);}
  window.recovered=await engine.call('series_data',{start:'recovered'});
  const first=engine.call('series_data',{start:'first'});
  const background=engine.call('series_data',{start:'background'},'python_bridge','background');
  const urgent=engine.call('series_data',{start:'urgent'});
  window.beforePriority=engine.queueSnapshot();
  engine.prioritise(window.beforePriority.waiting.find(job=>job.label==='series_data'&&job.priority===0).id);
  await Promise.all([first,background,urgent]);
  window.priorityOrder=engine.worker.started.slice(-3);
  const running=engine.call('series_data',{start:'running'});
  const cancelled=engine.call('series_data',{start:'never'}).catch(error=>String(error.message));
  engine.cancelQueued(engine.queueSnapshot().waiting[0].id);
  window.cancelledQueue=await cancelled;
  await running;
  window.queueAfterCancel=engine.queueSnapshot();
  const stalledFastPath=new BrowserFastPathEngine(10);
  try{await stalledFastPath.parse({file:{name:'stalled.csv'}},new ArrayBuffer(8));}
  catch(err){window.fastPathTimeout=String(err.message||err);}
  try{await stalledFastPath.parse({file:{name:'stalled-again.csv'}},new ArrayBuffer(8));}
  catch(err){window.fastPathDisabled=String(err.message||err);}
  state.exclusions=[
    {id:'observed',start:'2026-01-01T00:00',end:'2026-01-01T01:00',reason:'EDM',scope:'observed'},
    {id:'model',start:'2026-01-01T00:00',end:'2026-01-01T01:00',reason:'model',scope:'model'},
    {id:'disabled',start:'2026-01-01T00:00',end:'2026-01-01T01:00',reason:'disabled',scope:'both',enabled:false}
  ];
  window.observedMasks=exclusionPayload(true,'observed');
  window.modelMasks=exclusionPayload(true,'model');
  window.audit=exclusionPayload();
  window.migratedWorkspace=migrateBrowserWorkspace({schema_version:1,mappings:{},source_references:{},navigation:{workspace:'verification',page:'storage'}});
  localStorage.setItem('icm-workbench-named','{bad json');
  window.recoveredNamedStore=readNamedWorkspaces();
  window.quarantinedKeys=[...store.keys()].filter(k=>k.startsWith('icm-workbench-named-corrupt-'));
})()`,sandbox);

assert.equal(sandbox.window.bootInfo.execution,'web-worker');
assert.equal(sandbox.window.queueResults[0].start,'00:00');
assert.equal(sandbox.window.queueResults[1].start,'10:00');
assert.match(sandbox.window.expectedFailure,/expected/);
assert.equal(sandbox.window.recovered.start,'recovered');
assert.equal(sandbox.window.beforePriority.waiting.length,2);
assert.deepEqual(Array.from(sandbox.window.priorityOrder),['first','background','urgent']);
assert.match(sandbox.window.cancelledQueue,/Queued analysis cancelled/);
assert.equal(sandbox.window.queueAfterCancel.waiting.length,0);
assert.match(sandbox.window.fastPathTimeout,/timed out/i);
assert.match(sandbox.window.fastPathDisabled,/timed out/i);
assert.equal(sandbox.window.observedMasks.length,1);
assert.equal(sandbox.window.observedMasks[0].id,'observed');
assert.equal(sandbox.window.modelMasks[0].id,'model');
assert.equal(sandbox.window.audit.length,3);
assert.equal(sandbox.window.migratedWorkspace.schema_version,3);
assert.equal(sandbox.window.migratedWorkspace.navigation.workspace,'spills');
assert.equal(sandbox.window.migratedWorkspace.navigation.page,'storage');
assert.deepEqual(Object.keys(sandbox.window.recoveredNamedStore),[]);
assert.equal(sandbox.window.quarantinedKeys.length,1);
console.log('Runtime regressions passed: worker RPC isolation/recovery, bounded FastPath failure fallback, scoped masks, workspace migration and corrupt local-state recovery.');

// FastPath can select a Flow column that the initial Observed suggestions
// skipped. Its interpretation controls must use the final key immediately.
await vm.runInContext(`(async()=>{
  const selectors={
    observedSelect:{value:'',after:node=>{selectors[node.id]=node;}},
    modelSelect:{options:[],selectedOptions:[]},
    rainSelect:{value:'',after:node=>{selectors[node.id]=node;}},
    pendingAssignmentNotice:{hidden:true},
    seriesSemanticsPanel:{hidden:true},
    seriesSemanticsRows:{innerHTML:'',querySelectorAll:()=>[]}
  };
  document.getElementById=id=>selectors[id]||null;
  document.createElement=tag=>({tagName:tag.toUpperCase(),textContent:''});
  const item={id:'synthetic-source',status:'ready',displayName:'synthetic.csv',parsed:{
    columns:['Flow (L/s)'],
    metadata:{}
  }};
  state.files.set(item.id,item);
  const key=sourceKey(item.id,'Flow (L/s)');
  allSeries=()=>[{item,col:'Flow (L/s)',key,quantity:'flow'}];
  window.ICMFastPath={active:()=>({sourceId:item.id,mode:'flow'}),clear:()=>{}};
  window.ICMGraph={applyMapping:()=>{
    window.handoffControls={
      selected:selectors.observedSelect.value,
      key,
      hidden:selectors.seriesSemanticsPanel.hidden,
      markup:selectors.seriesSemanticsRows.innerHTML,
      channel:selectors.observedSelectChannel.textContent,
      noticeHidden:selectors.pendingAssignmentNotice.hidden
    };
  }};
  await handoffFastPath(item);
})()`,sandbox);
const handoff=sandbox.window.handoffControls;
assert.equal(handoff.selected,handoff.key);
assert.equal(handoff.hidden,false);
assert.match(handoff.markup,/data-series-quantity-key/);
assert.match(handoff.markup,/data-series-unit-key/);
assert.equal(handoff.channel,'Column: Flow (L/s) · Calculation unit: unresolved');
assert.equal(handoff.noticeHidden,false);
console.log('FastPath renders interpretation controls for the automatically selected Observed series.');
