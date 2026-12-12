// SPDX-License-Identifier: AGPL-3.0-only
import {chromium,firefox} from 'playwright';
import {readFile,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {installPrivacyGuard} from './privacy-network.mjs';

const base=process.env.ICM_BASE_URL;
const heads=await readFile('docs/reviews/consolidated-enhancement/evidence/epanet-eps/heads.csv');
const geometry='**** hw_node\nnode_id,node_type,x,y\nA,manhole,0,0\nB,manhole,150,0\n'+
  '**** hw_conduit\nus_node_id,ds_node_id,link_suffix,conduit_length,shape,conduit_width,conduit_height\nA,B,1,150,CIRC,200,200\n';
for(const engine of [chromium,firefox]){
  const browser=await engine.launch();
  try{
    const context=await browser.newContext({viewport:{width:1440,height:1000}});
    const guard=installPrivacyGuard(context,base,{canaries:['heads.csv','eps-local-model']});
    const page=await context.newPage();
    page.setDefaultTimeout(5000);
    await guard.navigate(page,base);
    await page.locator('button[data-workspace="network"]').click();
    await page.getByRole('tab',{name:'Simulation results'}).click();
    const panel=page.locator('#tab-simulation-results');
    await panel.getByLabel('Local results CSV').setInputFiles({name:'heads.csv',mimeType:'text/csv',buffer:heads});
    await panel.getByText('Preview ready.',{exact:false}).waitFor();
    await panel.getByLabel('Asset type').selectOption('node');
    await panel.getByLabel('Result quantity').selectOption('level');
    await panel.getByLabel('Source unit').selectOption('m');
    for(const [label,value] of Object.entries({'Simulation ID':'eps-local-model','Model revision':'v1',
        Scenario:'Baseline',Event:'EPS','Source result attribute':'Hydraulic head','Vertical datum':'Synthetic',
        'Mapping 1 CSV column number':'2','Mapping 1 Node or upstream ID':'B'})){
      await panel.getByLabel(label,{exact:true}).fill(value);
    }
    await panel.getByLabel('The next record contains units').check();
    await panel.getByLabel('The file contains instantaneous samples on the confirmed project clock').check();
    await panel.getByRole('button',{name:'Index simulation results'}).click();
    await page.locator('#hbResultImportStatus').filter({hasText:'3 timestamps indexed'}).waitFor();
    await page.getByRole('tab',{name:'Schematic',exact:true}).click();
    const playback=page.locator('#nsSimulation');
    await playback.locator('summary').click();
    await page.setInputFiles('#nsLoadInput',{name:'network.csv',mimeType:'text/csv',buffer:Buffer.from(geometry)});
    await page.check('#nsContextUnits');await page.click('#nsContextApply');
    await page.click('#nsLongSection');
    await page.selectOption('#nsRouteStart','A');await page.selectOption('#nsRouteEnd','B');
    await page.click('#nsOpenProfile');
    const button=page.locator('#nsProfileSvgDownload');
    assert(await button.isDisabled());
    await playback.getByLabel('Indexed results').selectOption({label:'Baseline · heads.csv'});
    await playback.getByLabel('Geometry datum').fill('Synthetic');
    await playback.getByLabel('I reviewed the model revision',{exact:false}).check();
    await playback.getByRole('button',{name:'Apply results layer'}).click();
    await page.locator('#nsProfilePlot svg').waitFor();
    assert(await page.locator('#nsProfilePlot svg').evaluate(svg=>{
      const dot=svg.querySelector('circle'),clip=svg.querySelector('clipPath rect');
      return clip.x.baseVal.value+clip.width.baseVal.value>=dot.cx.baseVal.value+dot.r.baseVal.value;
    }),'Terminal sample clipped by plot edge');
    for(const [hour,level] of ['99.811','99.318','99.948'].entries()){
      if(hour)await playback.getByRole('button',{name:'Next sample'}).click();
      const label='B · modelled node level '+level+' m';
      await page.locator('#nsProfilePlot title').filter({hasText:label}).waitFor({state:'attached'});
      assert(await button.isEnabled(),engine.name()+' has a plotted head but no export');
      const pending=page.waitForEvent('download');
      await button.click();
      const svg=await readFile(await (await pending).path(),'utf8');
      for(const part of [label,'0'+hour+':00:00','Synthetic','Chainage 0 to 150 m'])assert(svg.includes(part),part);
      if(hour===1&&process.env.ICM_EVIDENCE_DIR){
        await writeFile(process.env.ICM_EVIDENCE_DIR+'/'+engine.name()+'.svg',svg);
      }
    }
    await playback.getByRole('button',{name:'Remove results layer'}).click();
    await page.locator('#nsProfilePlot svg').waitFor({state:'detached'});
    assert(await button.isDisabled());
    guard.assertClean();
    console.log(engine.name(),'EPS profile export PASS');
  }finally{await browser.close();}
}
