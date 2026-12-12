// SPDX-License-Identifier: AGPL-3.0-only
import {chromium,firefox} from 'playwright';
import {readFile,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {installPrivacyGuard,resourcePaths} from '../../web/tests/privacy-network.mjs';
const base=process.env.ICM_BASE_URL;
assert.equal(new URL(base).hostname,'127.0.0.1');
const paths=resourcePaths();
for(const file of ['input-contract.mjs','session.mjs','worker.mjs','profile-pilot.mjs','artifacts/swmm-5.2.4.mjs','artifacts/swmm-5.2.4.wasm'])paths.add('pilot/'+file);
const fixture='docs/reviews/consolidated-enhancement/evidence/swmm-dynamic-control/';
for(const engine of [chromium,firefox]){
  const browser=await engine.launch();
  try{
    const context=await browser.newContext({viewport:{width:1280,height:960}});
    const guard=installPrivacyGuard(context,base,{paths,canaries:['reversal.inp','dynamic-control.inp','Synthetic local datum']});
    const page=await context.newPage();
    const errors=[];
    page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
    await guard.navigate(page,base);
    await page.evaluate(()=>window.__ICM_PRECISION_WORKBENCH__.navigate('network','schematic',true));
    const click=name=>page.getByRole('button',{name,exact:true}).click({timeout:8000});
    await click('Simulation setup');
    const dialog=page.getByRole('dialog',{name:'Simulation setup'});
    assert.match(await dialog.innerText(),/dynamic-control.inp[\s\S]*reversal.inp[\s\S]*swmm-dynamic-control/);
    const file=dialog.locator('input[type=file]');
    await file.setInputFiles({name:'bad.inp',mimeType:'text/plain',buffer:Buffer.from('[FILES]')});
    await dialog.getByText(/Unsupported input/).waitFor();
    for(const reversal of [false,true]){
      const name=engine.name()+(reversal?'-reverse':'');
      await file.setInputFiles(fixture+(reversal?'reversal.inp':'dynamic-control.inp'));
      await dialog.getByText(/Validated/).waitFor();
      await dialog.evaluate(d=>{
        const [start,stop]=d.querySelectorAll('button');start.click();stop.click();
      });
      await dialog.getByText(/Run cancelled/).waitFor();
      await click('Run simulation');
      await dialog.getByText(/359 frames/).waitFor({timeout:8000});
      await click('Open long section');
      const slider=dialog.getByRole('slider');
      assert.match(await slider.getAttribute('aria-valuetext'),/00:00:10 model clock, frame 1 of 359/);
      await slider.fill(reversal?'118':'238');await slider.press('ArrowRight');
      await dialog.getByText(reversal?/00:20:00/:/00:40:00/).waitFor({timeout:3000});
      assert.match(await slider.getAttribute('aria-valuetext'),reversal?/00:20:00 model clock, frame 120/:/00:40:00 model clock, frame 240/);
      const download=page.waitForEvent('download',{timeout:5000});
      await click('Download SVG');
      const svg=await readFile(await (await download).path(),'utf8');
      const metrics=reversal?['C1 flow +0.01440401 m³/s','C2 flow -0.03756211 m³/s (reverse)','00:20:00','J1 → J2 → OUT','Chainage 0 to 180 m']:['J1 head 1.066672 m','C1 flow +0.01466432 m³/s','00:40:00'];
      for(const part of [...metrics,'Synthetic local datum','SWMM 5.2.4','Chainage (m)'])assert(svg.includes(part),part);
      await writeFile(fixture+name+'.svg',svg);
      await dialog.screenshot({path:fixture+name+'.png'});
      const rendered=await context.newPage();
      await rendered.setContent(svg);
      await rendered.locator('body > svg').screenshot({path:fixture+name+'-export.png'});
      await rendered.close();
      if(reversal){
        await page.setViewportSize({width:800,height:700});
        assert(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
        assert(await dialog.locator('svg').evaluate(el=>el.getBoundingClientRect().width>=780));
        const region=dialog.getByRole('region',{name:'Long section profile'});
        await dialog.getByText(/Scroll the profile horizontally/).waitFor();
        assert.equal(await region.getAttribute('aria-describedby'),'pilotPanHelp');
        await region.focus();await region.press('ArrowRight');
        await page.waitForFunction(()=>document.querySelector('[aria-label="Long section profile"]').scrollLeft>0,null,{timeout:4000});
        await slider.press('End');
        assert.match(await dialog.innerText(),/00:59:50/);
        assert.doesNotMatch(await dialog.innerText(),/\(reverse\)/);
      }
    }
    await dialog.getByRole('button',{name:'Close',exact:true}).click();
    assert.deepEqual(errors,[]);guard.assertClean();console.log(engine.name(),'profile PASS');
  }finally{await browser.close();}
}
