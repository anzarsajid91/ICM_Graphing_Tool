// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {chromium,firefox} from 'playwright';
import {browserLaunchOptions,browserContextOptions} from './browser-environment.mjs';
import {installPrivacyGuard} from './privacy-network.mjs';
import {nativeNetwork} from './network-route-fixture.mjs';
const base=process.env.ICM_BASE_URL;
const engine=process.env.ICM_BROWSER||'chromium';
const output=process.env.ICM_EVIDENCE_DIR;
const browser=await {chromium,firefox}[engine].launch(browserLaunchOptions());
async function exercise(dense){
  const context=await browser.newContext({...browserContextOptions(),viewport:{width:1366,height:768},acceptDownloads:true});
  const guard=installPrivacyGuard(context,base,{canaries:['synthetic-node-volume.csv','Synthetic node capture']});
  const page=await context.newPage();
  page.setDefaultTimeout(15000);
  try{
    const network=dense?await fs.readFile(new URL('../../docs/reviews/v3.0.1/evidence/branched-network.csv',import.meta.url),'utf8'):nativeNetwork;
    const ids=dense?network.split('\n').slice(2,42).map(row=>row.split(',')[0]):['B'];
    const series=['Timestamp,'+ids.join(','),','+ids.map(()=>'L').join(','),
      '2025-01-01 00:00:00,'+ids.map((_,i)=>5000+i*1000).join(',')].join('\n')+'\n';
    await guard.navigate(page,base);
    await page.getByRole('link',{name:'Open network schematic'}).click();
    await page.setInputFiles('#nsLoadInput',{name:'synthetic-network.csv',mimeType:'text/csv',buffer:Buffer.from(network)});
    await page.check('#nsContextUnits');await page.click('#nsContextApply');
    if(!dense)await page.evaluate(()=>{
      const saved=ICMNetworkSchematic.snapshot();
      saved.preferences.detail='full';
      saved.nodes.find(node=>node.id==='B').nameOffset={x:300,y:0};
      ICMNetworkSchematic.restore(saved);
    });
    await page.getByRole('tab',{name:'Simulation results',exact:true}).click();
    const panel=page.locator('#tab-simulation-results');
    await panel.getByLabel('Local results CSV').setInputFiles({name:'synthetic-node-volume.csv',mimeType:'text/csv',buffer:Buffer.from(series)});
    await panel.getByText('Preview ready.',{exact:false}).waitFor();
    await panel.getByLabel('Asset type',{exact:true}).selectOption('node');
    await panel.getByLabel('Result quantity',{exact:true}).selectOption('storage-volume');
    await panel.getByLabel('Source unit',{exact:true}).selectOption('L');
    for(const [name,value] of Object.entries({'Scenario':'Baseline','Simulation ID':'Synthetic node capture','Model revision':'Synthetic test','Event':'Test storm','Source result attribute':'VOLUME'})){
      await panel.getByLabel(name,{exact:true}).fill(value);
    }
    for(const [i,id] of ids.entries()){
      if(i)await panel.getByRole('button',{name:'Add mapped column'}).click();
      await panel.getByLabel('Mapping '+(i+1)+' CSV column number',{exact:true}).fill(String(i+2));
      await panel.getByLabel('Mapping '+(i+1)+' Node or upstream ID',{exact:true}).fill(id);
    }
    await panel.getByLabel('The next record contains units',{exact:true}).check();
    await panel.getByLabel('The file contains instantaneous samples on the confirmed project clock',{exact:true}).check();
    await panel.getByRole('button',{name:'Index simulation results'}).click();
    await page.locator('#hbResultImportStatus').filter({hasText:'1 timestamps indexed for '+ids.length+' result series'}).waitFor();
    await page.getByRole('tab',{name:'Schematic',exact:true}).click();
    const playback=page.locator('#nsSimulation');
    await playback.locator('summary').click();
    await playback.getByLabel('Indexed results').selectOption({label:'Baseline · synthetic-node-volume.csv'});
    await playback.getByLabel('Scale minimum',{exact:true}).fill('0');
    await playback.getByLabel('Scale maximum',{exact:true}).fill('25');
    await playback.getByLabel('I reviewed the model revision',{exact:false}).check();
    const visibleLabels=()=>page.locator('#nsSvg [data-ns-label], #nsSvg [data-ns-edge-label]').evaluateAll(items=>
      items.filter(item=>getComputedStyle(item).visibility==='visible').map(item=>item.textContent).sort());
    const originalLabels=await visibleLabels();
    await playback.getByRole('button',{name:'Apply results layer'}).click();
    await page.locator('[data-ns-node] [data-ns-result-marker]').first().waitFor({state:'attached'});
    await page.evaluate(()=>{const create=URL.createObjectURL.bind(URL);URL.createObjectURL=blob=>{if(blob.type==='image/svg+xml')window.__captureSvg=blob.text();return create(blob);};});
    const [png]=await Promise.all([page.waitForEvent('download'),page.click('#nsCapture')]);
    if(output){
      await fs.mkdir(output,{recursive:true});
      await png.saveAs(output+(dense?'/dense-node-volume-':'/node-volume-')+engine+'.png');
    }
    if(dense){
      const key=await page.evaluate(async()=>{
        const xml=new DOMParser().parseFromString(await window.__captureSvg,'image/svg+xml');
        const refs=[...xml.querySelectorAll('[data-ns-capture-reference]')];
        return {text:[...xml.querySelectorAll('text')].map(n=>n.textContent).join(' '),
          markers:refs.map(n=>[Number(n.getAttribute('cx')),Number(n.getAttribute('cy'))])};
      });
      assert.equal(key.markers.length,12);
      assert.match(key.text,/Up to 12 readings shown/);
      for(const [i,[x,y]] of key.markers.entries()){
        for(const [a,b] of key.markers.slice(0,i))assert(Math.hypot(x-a,y-b)>=24);
      }
      const annotatedLabels=await visibleLabels();
      assert(originalLabels.some(label=>!annotatedLabels.includes(label)),'Reserve space for result markers');
      await playback.getByRole('button',{name:'Remove results layer'}).click();
      assert.equal(await page.locator('#nsSvg [data-ns-result-marker]').count(),0);
      assert.deepEqual(await visibleLabels(),originalLabels);
      console.log('DENSE_KEY_PASS',engine,ids.length,key.markers.length);
      return;
    }
    const coords=await page.evaluate(async()=>{
      const xml=new DOMParser().parseFromString(await window.__captureSvg,'image/svg+xml');
      const marker=xml.querySelector('[data-ns-capture-reference="1"]');
      const symbol=document.querySelector('[data-ns-node="B"] [data-ns-symbol]').getBoundingClientRect();
      const result=document.querySelector('[data-ns-node="B"] [data-ns-result-marker]').getBoundingClientRect();
      const viewport=document.querySelector('#nsSvg').getBoundingClientRect();
      const label=document.querySelector('[data-ns-node="B"] [data-ns-label]').getBoundingClientRect();
      const nodeText=[...xml.querySelectorAll('text')].map(node=>node.textContent).find(text=>text.includes('Node B'));
      const center=box=>({x:(box.left+box.right)/2-viewport.left,y:(box.top+box.bottom)/2-viewport.top});
      return {nodeText,badge:marker?{x:Number(marker.getAttribute('cx')),y:Number(marker.getAttribute('cy'))}:null,
        symbol:center(symbol),result:center(result),label:center(label)};
    });
    console.log('NODE_REFERENCE_PROBE',engine,JSON.stringify(coords));
    assert.match(coords.nodeText,/1\. Node B.*5 m³/);
    assert(coords.badge&&Math.hypot(coords.badge.x-coords.result.x,coords.badge.y-coords.result.y)<1);
    assert(Math.hypot(coords.label.x-coords.badge.x,coords.label.y-coords.badge.y)>250);
  }finally{guard.assertClean();await context.close();}
}
try{
  await exercise(false);
  await exercise(true);
}finally{await browser.close();}
