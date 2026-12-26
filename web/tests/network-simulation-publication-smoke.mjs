import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {chromium,firefox} from 'playwright';
import {browserLaunchOptions,browserContextOptions} from './browser-environment.mjs';
import {installPrivacyGuard} from './privacy-network.mjs';
import {nativeNetwork} from './network-route-fixture.mjs';

const engine=process.env.ICM_BROWSER||'chromium',base=process.env.ICM_BASE_URL||'http://127.0.0.1:8000/';
const browser=await (engine==='firefox'?firefox:chromium).launch(browserLaunchOptions());
const context=await browser.newContext({...browserContextOptions(),viewport:{width:1366,height:768},acceptDownloads:true});
const guard=installPrivacyGuard(context,base,{canaries:['SYNTHETIC-PRIVATE-SIM','SYNTHETIC-REV-ID']});
const page=await context.newPage(),errors=[];
page.on('pageerror',error=>errors.push(error.message));
const panel=page.locator('#tab-simulation-results'),status=page.locator('#hbResultImportStatus');
const fixture='Time,00127.B,B.1\r\n,L/s,L/s\r\n2025-01-01 00:00:00,0,1200\r\n'+
  '2025-01-01 00:07:00,#N/A,500\r\n2025-01-01 00:15:00,-400,1000\r\n';
const upload=(name,text)=>panel.getByLabel('Local results CSV').setInputFiles({name,mimeType:'text/csv',buffer:Buffer.from(text)});

try {
  await guard.navigate(page,base);
  await page.locator('button[data-workspace="network"]').click();
  await page.setInputFiles('#nsLoadInput',{name:'synthetic-network.csv',mimeType:'text/csv',buffer:Buffer.from(nativeNetwork)});
  await page.check('#nsContextUnits');await page.click('#nsContextApply');
  page.setDefaultTimeout(22000);
  await page.fill('#nsAssetSearch','B');await page.press('#nsAssetSearch','Enter');
  await page.click('#nsInspectorTab-properties');
  assert.equal(await page.locator('#nsInspectorPanel').isVisible(),true);
  await page.locator('[data-ns-node="B"]').click({button:'right'});await page.locator('#nsContextActions').getByRole('button',{name:'Trace downstream'}).click();
  if(process.env.ICM_EVIDENCE_DIR){
    await fs.mkdir(process.env.ICM_EVIDENCE_DIR,{recursive:true});
    await page.locator('#nsCanvas').screenshot({path:process.env.ICM_EVIDENCE_DIR+'/simulation-trace-'+engine+'.png'});
  }
  await page.click('#nsLongSection');await page.selectOption('#nsRouteStart','00127');await page.selectOption('#nsRouteEnd','E');
  await page.selectOption('#nsRouteBranch select',await page.evaluate(()=>ICMNetworkSchematic.snapshot().edges.find(e=>e.name==='B.1').id));await page.click('#nsOpenProfile');
  assert.match(await page.locator('#nsProfileRows').innerText(),/100 → 220/);await page.locator('#nsProfilePlot').scrollIntoViewIfNeeded();
  if(process.env.ICM_EVIDENCE_DIR)await page.locator('#nsProfilePlot').screenshot({path:process.env.ICM_EVIDENCE_DIR+'/simulation-profile-'+engine+'.png'});
  await page.getByRole('tab',{name:'Simulation results'}).click();
  await upload('synthetic-link-flow.csv',fixture.replaceAll('00127.B','00127.1'));
  await panel.getByText('Preview ready.',{exact:false}).waitFor();
  assert.match(await panel.getByRole('table',{name:'First records (six columns shown)'}).innerText(),/00127.1/);
  const fields={
    'Simulation ID':'SYNTHETIC-PRIVATE-SIM','Model revision':'SYNTHETIC-REV-ID','Scenario':'Baseline',Event:'Design storm',
    'Optional missing-value token':'#N/A','Source result attribute':'DS flow'
  };
  for(const [label,value] of Object.entries(fields)) await panel.getByLabel(label,{exact:true}).fill(value);
  await panel.getByLabel('Asset type').selectOption('link');
  await panel.getByLabel('Link table').selectOption('conduit');
  await panel.getByLabel('Result quantity').selectOption('flow');
  await panel.getByLabel('Link end').selectOption('downstream');
  await panel.getByLabel('Source unit').selectOption('L/s');
  await panel.getByLabel('The next record contains units').check();
  await panel.getByLabel('The file contains instantaneous samples on the confirmed project clock').check();
  await panel.getByLabel('Mapping 1 CSV column number').fill('2');
  await panel.getByLabel('Mapping 1 Node or upstream ID').fill('00127');
  await panel.getByLabel('Mapping 1 Link suffix').fill('1');
  await panel.getByRole('button',{name:'Add mapped column'}).click();
  await panel.getByRole('button',{name:'Mapping 2 Remove'}).click();
  await panel.getByRole('button',{name:'Add mapped column'}).click();
  await panel.getByLabel('Mapping 3 CSV column number').fill('3');
  await panel.getByLabel('Mapping 3 Node or upstream ID').fill('B');
  await panel.getByLabel('Mapping 3 Link suffix').fill('1');
  const submit=panel.getByRole('button',{name:'Index simulation results'});
  await submit.click();
  await status.filter({hasText:'3 timestamps indexed for 2 result series'}).waitFor();
  await upload('synthetic-proposed-conduit-flow.csv',fixture.replaceAll('00127.B','00127.1').replace('-400','-900'));
  await panel.getByLabel('Simulation ID',{exact:true}).fill('SYNTHETIC-PROPOSAL-FLOW');
  await panel.getByLabel('Model revision',{exact:true}).fill('SYNTHETIC-REV-FLOW-PROPOSAL');
  await panel.getByLabel('Scenario',{exact:true}).fill('Capacity proposal');
  await submit.click();await panel.locator('#hbResultDetails').getByText('SYNTHETIC-REV-FLOW-PROPOSAL',{exact:false}).waitFor();
  await page.getByRole('tab',{name:'Schematic',exact:true}).click();
  const playback=page.locator('#nsSimulation');
  await playback.locator('summary').click();
  await playback.getByLabel('Indexed results').selectOption({label:'Baseline · synthetic-link-flow.csv'});
  await playback.getByLabel('Proposal results',{exact:true}).selectOption({label:'Capacity proposal · synthetic-proposed-conduit-flow.csv'});
  await playback.getByLabel('I reviewed the model revision',{exact:false}).check();await playback.getByLabel('The proposal uses these same assets',{exact:false}).check();await playback.getByRole('button',{name:'Apply results layer'}).click();
  await playback.getByRole('slider',{name:'Simulation sample'}).press('End');
  await page.locator('#nsSimulationStamp').getByText('2025-01-01 00:15:00',{exact:false}).waitFor();
  await page.locator('#nsCanvas').scrollIntoViewIfNeeded();
  assert.equal(await page.locator('#nsInspectorPanel').isVisible(),true);
  await page.evaluate(()=>{const create=URL.createObjectURL.bind(URL);URL.createObjectURL=blob=>{
    if(blob.type==='image/svg+xml')window.__captureSvg=blob.text();return create(blob);
  };});
  const capture=async()=>{
    const [download]=await Promise.all([page.waitForEvent('download'),page.click('#nsCapture')]);
    const svg=await page.evaluate(()=>window.__captureSvg);
    const results=await page.evaluate(text=>{
      const doc=new DOMParser().parseFromString(text,'image/svg+xml');
      return [...doc.querySelectorAll('[data-ns-edge][data-ns-sample]')].map(edge=>({
        band:edge.getAttribute('data-ns-sample'),text:edge.querySelector('[data-ns-result-value]')?.textContent
      }));
    },svg);
    assert.equal(download.suggestedFilename(),'hydra-simulation-capture.png');
    assert((await fs.stat(await download.path())).size>0);
    const visibleText=await page.evaluate(text=>[...new DOMParser().parseFromString(text,'image/svg+xml').querySelectorAll('text')].map(node=>node.textContent).join(' '),svg);
    return {download,svg,results,visibleText};
  };
  // Inspect pixels in the mapped link's actual geometry, independent of SVG attributes.
  const wire=page.locator('[data-ns-edge]').filter({has:page.locator('[data-ns-result-value]',{hasText:'Baseline -0.4 m³/s · Proposal -0.9 m³/s'})}).locator('[data-ns-wire]').first();
  const bounds=await wire.boundingBox(),viewport=await page.locator('#nsCanvas').boundingBox();
  assert(bounds&&viewport);
  const assertWireColor=async(download,rgb,area=bounds,canvasBounds=viewport)=>{
    const encoded=(await fs.readFile(await download.path())).toString('base64');
    const pixels=await page.evaluate(async({encoded,bounds,viewport,rgb})=>{
      const img=new Image();img.src='data:image/png;base64,'+encoded;await img.decode();
      const canvas=document.createElement('canvas');canvas.width=img.naturalWidth;canvas.height=img.naturalHeight;
      const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0);
      const x=Math.max(0,Math.floor((bounds.x-viewport.x)*2)-4),y=Math.max(0,Math.floor((bounds.y-viewport.y)*2)-4);
      const right=Math.min(canvas.width,Math.ceil((bounds.x+bounds.width-viewport.x)*2)+4);
      const bottom=Math.min(Math.round(viewport.height*2),Math.ceil((bounds.y+bounds.height-viewport.y)*2)+4);
      if(right<=x||bottom<=y)return 0;
      const data=ctx.getImageData(x,y,right-x,bottom-y).data;let count=0;
      for(let i=0;i<data.length;i+=4)if(data[i]===rgb[0]&&data[i+1]===rgb[1]&&data[i+2]===rgb[2])count++;
      return count;
    },{encoded,bounds:area,viewport:canvasBounds,rgb});
    assert(pixels>=4,'Mapped link must contain the exact legend colour in the downloaded PNG');
  };
  const baseline=await capture(),{svg}=baseline;
  const holdViewportPng=()=>page.evaluate(()=>{
    window.releaseViewportPng=null;
    const revoke=URL.revokeObjectURL;
    const create=URL.createObjectURL;
    window.heldViewportRevoked=false;
    let heldUrl;
    URL.createObjectURL=function(blob){
      const url=create.call(this,blob);
      if(blob.type==='image/svg+xml'){
        heldUrl=url;
        URL.createObjectURL=create;
      }
      return url;
    };
    URL.revokeObjectURL=function(url){
      revoke.call(this,url);
      if(url===heldUrl){
        window.heldViewportRevoked=true;
        URL.revokeObjectURL=revoke;
      }
    };
    const toBlob=HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob=function(callback,...args){
      HTMLCanvasElement.prototype.toBlob=toBlob;
      toBlob.call(this,blob=>{window.releaseViewportPng=()=>callback(blob);},...args);
    };
  });
  await holdViewportPng();
  let lateViewportDownloads=0;
  const onViewportDownload=()=>lateViewportDownloads++;
  page.on('download',onViewportDownload);
  await page.click('#nsCapture');
  await page.waitForFunction(()=>window.releaseViewportPng);
  const sample=playback.getByRole('slider',{name:'Simulation sample'});
  await sample.press('Home');
  await page.locator('#nsSimulationStamp').getByText('2025-01-01 00:00:00',{exact:false}).waitFor();
  await sample.press('End');
  await page.locator('#nsSimulationStamp').getByText('2025-01-01 00:15:00',{exact:false}).waitFor();
  await page.evaluate(()=>window.releaseViewportPng());
  await page.locator('#nsStatus').filter({hasText:'Viewport changed. Capture the current view again.'}).waitFor();
  assert.equal(lateViewportDownloads,0);
  const freshViewport=await capture();
  assert.equal(lateViewportDownloads,1);
  assert.match(freshViewport.visibleText,/2025-01-01 00:15:00/);
  console.log('PASS R1.simulation.viewport.capture-aba holds old PNG bytes after A → B → A and issues a fresh PNG');
  await holdViewportPng();
  await page.click('#nsCapture');
  await page.waitForFunction(()=>window.releaseViewportPng);
  await capture();
  await page.locator('#nsStatus').filter({hasText:'Simulation PNG captured.'}).waitFor();
  await page.evaluate(()=>window.releaseViewportPng());
  await page.waitForFunction(()=>window.heldViewportRevoked);
  assert.equal(lateViewportDownloads,2);
  assert.match(await page.locator('#nsStatus').textContent(),/Simulation PNG captured/);
  page.off('download',onViewportDownload);
  console.log('PASS R1.simulation.viewport.capture-owner superseded capture issues no bytes and preserves the winner status');
  assert.match(baseline.visibleText,/1\. Link 00127\.1/);
  assert.match(svg,/data-ns-capture-reference="1"/);
  assert.match(baseline.visibleText,/2\. Link B\.1 · Flow · Baseline 1 m³\/s · Proposal 1 m³\/s/);
  const references=await page.evaluate(text=>{
    const doc=new DOMParser().parseFromString(text,'image/svg+xml');
    const viewport=document.querySelector('#nsSvg').getBoundingClientRect();
    const refs=[...doc.querySelectorAll('[data-ns-capture-reference]')].map(mark=>({
      number:mark.getAttribute('data-ns-capture-reference'),x:Number(mark.getAttribute('cx')),y:Number(mark.getAttribute('cy'))
    }));
    const groups=[...document.querySelectorAll('#nsSvg [data-ns-edge][data-ns-sample]')];
    return refs.map(ref=>({ ...ref, distances:groups.map(group=>{
      const wire=group.querySelector('[data-ns-wire]'),matrix=wire.getScreenCTM(),length=wire.getTotalLength();
      let distance=Infinity;
      for(let i=0;i<=1000;i++){
        const point=wire.getPointAtLength(length*i/1000).matrixTransform(matrix);
        distance=Math.min(distance,Math.hypot(point.x-viewport.left-ref.x,point.y-viewport.top-ref.y));
      }
      return {reading:group.querySelector('[data-ns-result-value]').textContent,distance};
    })}));
  },svg);
  assert.equal(references.length,2);
  assert(Math.hypot(references[0].x-references[1].x,references[0].y-references[1].y)>=24);
  assert(references[0].distances.some(item=>item.distance<2&&item.reading.includes('Baseline -0.4 m³/s')));
  assert(references[1].distances.some(item=>item.distance<2&&item.reading.includes('Baseline 1 m³/s')));
  await assertWireColor(baseline.download,[51,119,125]);
  assert.match(svg,/SYNTHETIC-PRIVATE-SIM/);assert.match(svg,/Capacity proposal/);
  assert.match(svg,/2025-01-01 00:15:00/);assert.match(svg,/Flow · Baseline \(m³\/s\)/);
  assert.match(svg,/matched assets have a sample/);assert.match(svg,/Displayed layer · Baseline · Instantaneous sample/);
  assert.match(svg,/A trace fades unmatched assets outside it/);
  assert.match(baseline.visibleText,/Link 00127\.1 · Flow · Baseline -0\.4 m³\/s · Proposal -0\.9 m³\/s/);
  assert.match(baseline.visibleText,/Grey links have no displayed result/);
  assert.doesNotMatch(baseline.visibleText,/retain their schematic styling|Signs are available in asset labels/);
  assert.doesNotMatch(baseline.visibleText,/Signs are available in asset labels/);
  const unmatched=page.locator('#nsSvg [data-ns-edge]:not([data-ns-sample])').filter({has:page.locator('[data-ns-wire]')});
  const neutral=await unmatched.evaluateAll(groups=>groups.map(group=>({opacity:getComputedStyle(group).opacity,wire:group.querySelector('[data-ns-wire]')})).filter(item=>item.opacity==='1').map(item=>{const r=item.wire.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};}).find(r=>r.width>10));
  assert(neutral);await assertWireColor(baseline.download,[131,146,155],neutral,await page.locator('#nsCanvas').boundingBox());
  assert.match(svg,/Viewport scope/);assert.doesNotMatch(svg,/Asset properties|nsDrawer|nsPopup/);assert.doesNotMatch(svg,/All years · Observed/);
  assert.doesNotMatch(svg,/data-ns-selection|data-ns-bend|data-ns-add-bend/);
  assert.match(svg,/data-ns-sample="[0-4]"/);assert.match(svg,/stroke: rgb\(/);
  const measured=result=>result.text?.includes('Baseline -0.4 m³/s · Proposal -0.9 m³/s');
  assert(baseline.results.some(result=>measured(result)&&result.band==='1'));
  await playback.getByLabel('Map shading').selectOption('proposal');
  const proposal=await capture();
  await assertWireColor(proposal.download,[38,92,158]);
  assert.match(proposal.svg,/2025-01-01 00:15:00/);
  assert.match(proposal.svg,/Displayed layer · Proposal · Instantaneous sample/);
  assert.match(proposal.visibleText,/Link 00127\.1 · Flow · Baseline -0\.4 m³\/s · Proposal -0\.9 m³\/s/);
  assert.match(proposal.svg,/Flow · Proposal \(m³\/s\)/);
  assert(proposal.results.some(result=>measured(result)&&result.band==='0'));
  if(process.env.ICM_EVIDENCE_DIR){
    await fs.mkdir(process.env.ICM_EVIDENCE_DIR,{recursive:true});
    await proposal.download.saveAs(process.env.ICM_EVIDENCE_DIR+'/simulation-proposal-'+engine+'.png');
  }
  await playback.getByRole('slider',{name:'Simulation sample'}).press('ArrowLeft');
  await page.locator('#nsSimulationStamp').getByText('2025-01-01 00:07:00',{exact:false}).waitFor();
  const missing=await capture();
  assert.match(missing.svg,/2025-01-01 00:07:00/);
  assert.match(missing.visibleText,/Link 00127\.1 · Flow · Baseline Missing sample · Proposal Missing sample/);
  assert.doesNotMatch(missing.svg,/2025-01-01 00:15:00/);
  assert.match(missing.svg,/Displayed layer · Proposal · Instantaneous sample/);
  assert.match(missing.svg,/Flow · Proposal \(m³\/s\)/);
  assert(missing.results.some(result=>result.band==='missing'&&
    result.text?.includes('Baseline Missing sample · Proposal Missing sample')));
  // An offscreen diagonal can have a bounding box that overlaps the viewport.
  await page.evaluate(()=>{
    const path=document.querySelector('#nsSvg [data-ns-edge][data-ns-sample] [data-ns-wire]');
    const v=document.querySelector('#nsSvg').getBoundingClientRect();
    path.getScreenCTM=()=>new DOMMatrix();path.getTotalLength=()=>170;
    path.getPointAtLength=t=>new DOMPoint(v.left-100+t,v.top+70-t);
  });
  const offscreen=await capture();
  assert.equal((offscreen.svg.match(/data-ns-capture-reference=/g)||[]).length,1);
  assert.doesNotMatch(offscreen.visibleText,/Link 00127\.1 · Flow/);
  await page.evaluate(()=>{
    const path=document.querySelector('#nsSvg [data-ns-edge][data-ns-sample] [data-ns-wire]');
    delete path.getScreenCTM;delete path.getTotalLength;delete path.getPointAtLength;
  });
  // A horizontal or vertical link can have a zero-sized bounding dimension.
  // Long unbroken identifiers and readings must wrap without losing characters.
  const longReading='W'.repeat(600);
  await page.evaluate(value=>{
    const group=document.querySelector('#nsSvg [data-ns-edge][data-ns-sample]');
    group.querySelector('[data-ns-result-value]').textContent=value;
    const viewport=document.querySelector('#nsSvg').getBoundingClientRect();
    group.getBoundingClientRect=()=>({left:viewport.left+10,right:viewport.left+100,top:viewport.top+10,bottom:viewport.top+10,width:90,height:0});
  },longReading);
  const longCapture=await capture();
  assert(longCapture.visibleText.replaceAll(' ','').includes(longReading));
  const wrapped=await page.evaluate(text=>{
    const doc=new DOMParser().parseFromString(text,'image/svg+xml');
    return [...doc.querySelectorAll('text')].filter(node=>node.textContent.includes('WWWW')).map(node=>node.textContent);
  },longCapture.svg);
  assert(wrapped.length>1,'Long unbroken reading must wrap across lines');
  if(process.env.ICM_EVIDENCE_DIR){
    await fs.mkdir(process.env.ICM_EVIDENCE_DIR,{recursive:true});
    await baseline.download.saveAs(process.env.ICM_EVIDENCE_DIR+'/simulation-publication-'+engine+'.png');
    await baseline.download.saveAs(process.env.ICM_EVIDENCE_DIR+'/simulation-multiple-readings-'+engine+'.png');
    await page.locator('#nsCanvas').screenshot({path:process.env.ICM_EVIDENCE_DIR+'/simulation-viewport-'+engine+'.png'});
  }
  // The reviewed direction changes arrows and must not be described as topology only.
  await playback.getByRole('button',{name:'Remove results layer'}).click();
  await playback.getByLabel('Positive link flow points',{exact:true}).selectOption('upstream-to-downstream');
  await playback.getByLabel('I reviewed the model revision',{exact:false}).check();
  await playback.getByLabel('The proposal uses these same assets',{exact:false}).check();
  await playback.getByRole('button',{name:'Apply results layer'}).click();
  await playback.getByRole('slider',{name:'Simulation sample'}).press('End');
  await page.locator('#nsSvg [data-ns-flow-direction="reverse"]').first().waitFor();
  const directional=await capture();
  assert.match(directional.visibleText,/reviewed sign convention/);
  assert.doesNotMatch(directional.visibleText,/Connections show topology only/);
  assert.match(directional.visibleText,/recorded downstream to upstream/);
  assert.deepEqual(errors,[]);
  console.log('NETWORK_SIMULATION_PUBLICATION_PASS '+engine);
}finally{guard.assertClean();await browser.close();}
