// SPDX-License-Identifier: AGPL-3.0-only
import {chromium,firefox} from 'playwright';
import {readFile,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {installPrivacyGuard,resourcePaths} from '../../web/tests/privacy-network.mjs';
const base=process.env.ICM_BASE_URL;
assert.equal(new URL(base).hostname,'127.0.0.1');
const paths=resourcePaths();
for(const file of ['session.mjs','worker.mjs','profile-pilot.mjs','artifacts/swmm-5.2.4.mjs','artifacts/swmm-5.2.4.wasm'])paths.add('pilot/'+file);
const fixture='docs/reviews/consolidated-enhancement/evidence/swmm-dynamic-control/';
for(const engine of [chromium,firefox]){
  const browser=await engine.launch();
  try{
    const context=await browser.newContext({viewport:{width:1280,height:960}});
    const guard=installPrivacyGuard(context,base,{paths,canaries:['dynamic-control.inp','Synthetic local datum']});
    const page=await context.newPage();
    const errors=[];
    page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
    await guard.navigate(page,base);
    await page.evaluate(()=>window.__ICM_PRECISION_WORKBENCH__.navigate('network','schematic',true));
    const click=name=>page.getByRole('button',{name,exact:true}).click({timeout:8000});
    await click('Simulation setup');
    const dialog=page.getByRole('dialog',{name:'Simulation setup'});
    const file=dialog.locator('input[type=file]');
    await file.setInputFiles({name:'bad.inp',mimeType:'text/plain',buffer:Buffer.from('[FILES]')});
    await dialog.getByText(/Unsupported input/).waitFor();
    await file.setInputFiles(fixture+'dynamic-control.inp');
    await dialog.getByText(/Validated/).waitFor();
    await dialog.evaluate(d=>{
      const [start,stop]=d.querySelectorAll('button');start.click();stop.click();
    });
    await dialog.getByText(/Run cancelled/).waitFor();
    await click('Run simulation');
    await dialog.getByText(/359 frames/).waitFor({timeout:8000});
    await click('Open long section');
    const slider=dialog.getByRole('slider');
    await slider.fill('238');await slider.press('ArrowRight');
    await dialog.getByText(/00:40:00/).waitFor({timeout:3000});
    const download=page.waitForEvent('download',{timeout:5000});
    await click('Download SVG');
    const svg=await readFile(await (await download).path(),'utf8');
    for(const part of ['J1 head 1.066672 m','C1 flow +0.01466432 m³/s','00:40:00','Synthetic local datum','SWMM 5.2.4','Chainage (m)'])assert(svg.includes(part),part);
    await writeFile(fixture+engine.name()+'.svg',svg);
    await dialog.screenshot({path:fixture+engine.name()+'.png'});
    const rendered=await context.newPage();
    await rendered.setContent(svg);
    await rendered.locator('body > svg').screenshot({path:fixture+engine.name()+'-export.png'});
    await rendered.close();
    await dialog.getByRole('button',{name:'Close',exact:true}).click();
    assert.deepEqual(errors,[]);guard.assertClean();console.log(engine.name(),'profile PASS');
  }finally{await browser.close();}
}
