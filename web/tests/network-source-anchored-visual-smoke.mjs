import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {chromium,firefox} from 'playwright';
import {browserLaunchOptions,browserContextOptions} from './browser-environment.mjs';
import {installPrivacyGuard} from './privacy-network.mjs';
const engine=process.env.ICM_BROWSER||'chromium',candidate=process.env.ICM_BASE_URL||'http://127.0.0.1:8000/',baseline=process.env.ICM_BASELINE_URL,evidence=process.env.ICM_EVIDENCE_DIR;
const browser=await {chromium,firefox}[engine].launch(browserLaunchOptions());
const modes=[['detailed','nsDetailed'],['simplified','nsSimplified'],['engineering','nsOverview'],['strategic','nsStrategic'],['system','nsSystem']];
const fixture=()=>{
 const network=ICMNetworkCore.empty(),x0=450000,y0=-320000;
 const node=(id,type,x,y)=>network.nodes.push({id,name:id,type,x:x+x0,y:y+y0,sourcePosition:{x:x+x0,y:y+y0},contextSource:true,colour:'blue',bindings:[],exclusions:[],defaults:{observed:'',model:''},gap:900,confirmed:false});
 const edge=(id,from,to,table='hw_conduit',routeType='gravity')=>network.edges.push({id,name:id,from,to,contextSource:true,colour:'blue',arrow:true,icm:{table},sourceAttributes:{table,file:'synthetic-source.csv',row:network.edges.length+2,fields:[{name:'route_type',label:'Route type',unit:'',value:routeType}]}});
 const y=i=>260*Math.sin(i*.29)+45*Math.sin(i*.81);
 for(let i=0;i<31;i++){
   const type=i===0?'manhole':i===8?'pump':i===14||i===24?'cso':i===19?'tank':i===30?'wwtw':'manhole';
   node('T-'+String(i).padStart(2,'0'),type,i*100,y(i));
   if(i)edge('P-'+i,'T-'+String(i-1).padStart(2,'0'),'T-'+String(i).padStart(2,'0'),i===9?'hw_pump':'hw_conduit',i===9?'pumped':'gravity');
   if(type==='cso'){node('O-'+i,'outfall',i*100+110,y(i)+350);edge('W-'+i,'T-'+String(i).padStart(2,'0'),'O-'+i,'hw_weir','overflow');}
   if(i>0&&i<30){
    const count=i%3===0?5:1,dir=i%2?1:-1;
    for(let j=0;j<count;j++){
      const id='B-'+i+'-'+j;
      node(id,j===count-1&&i%9===0?'pump':'manhole',i*100-(j+1)*37,y(i)+dir*(150+j*110));
      edge('L-'+i+'-'+j,id,j?'B-'+i+'-'+(j-1):'T-'+String(i).padStart(2,'0'));
    }
   }
 }
 ICMNetworkSchematic.restore(network);
};
try{
 const results=[];
 for(const [version,base] of [['baseline',baseline],['candidate',candidate]]){
  if(!base)continue;
  const context=await browser.newContext({...browserContextOptions(),viewport:{width:1660,height:1000},reducedMotion:'reduce'});
  const guard=installPrivacyGuard(context,base),page=await context.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  try{
   await guard.navigate(page,base);
   await page.getByRole('link',{name:'Open network schematic'}).click();
   await page.locator('#nsSvg').waitFor();
   await page.evaluate(fixture);
   await page.waitForFunction(()=>ICMNetworkSchematic.snapshot().nodes.length>70);
   const original=await page.evaluate(()=>ICMNetworkSchematic.snapshot());
   for(const [mode,id] of modes){
    await page.locator('#'+id).click();
    await page.locator('#nsFit').click();
    await page.locator('#nsWorkbench').evaluate(el=>{const topbar=document.querySelector('.topbar');window.scrollTo(0,el.getBoundingClientRect().top+scrollY-(topbar?.getBoundingClientRect().height||0)-8);});
    const data=await page.evaluate(()=>{
     const n=ICMNetworkSchematic.snapshot(),els=[...document.querySelectorAll('#nsSvg [data-ns-node]')];
     return {nodes:els.length,links:document.querySelectorAll('#nsSvg [data-ns-edge]').length,labels:document.querySelectorAll('#nsSvg [data-ns-label]').length,anchored:els.every(g=>{const p=n.nodes.find(a=>a.id===g.dataset.nsNode)?.sourcePosition;if(!p)return false;const m=g.transform.baseVal.consolidate().matrix;return Math.abs(m.e-(p.x*n.camera.zoom+n.camera.x))<.015&&Math.abs(m.f-(p.y*n.camera.zoom+n.camera.y))<.015;})};
    });
    if(version==='candidate')assert(data.anchored,'Every rendered retained point uses exact source coordinates in '+mode);
    results.push({version,mode,...data});
    if(evidence){await mkdir(evidence,{recursive:true});await page.screenshot({path:evidence+'/'+engine+'-'+version+'-source-anchored-'+mode+'.png',animations:'disabled',fullPage:false});}
   }
   const final=await page.evaluate(()=>ICMNetworkSchematic.snapshot());
   assert.deepEqual(final.nodes,original.nodes);assert.deepEqual(final.edges,original.edges);guard.assertClean();assert.deepEqual(errors,[]);
  }finally{await context.close();}
 }
 if(evidence)await writeFile(evidence+'/'+engine+'-source-anchored-metrics.json',JSON.stringify(results,null,2));
 console.log('NETWORK_SOURCE_ANCHORED_VISUAL_PASS',JSON.stringify(results));
}finally{await browser.close();}
