// SPDX-License-Identifier: AGPL-3.0-only
import {chromium,firefox} from 'playwright';
import {readFile,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {installPrivacyGuard} from './privacy-network.mjs';
import {prepared} from '../../validation/swmm/canonical-check.mjs';
const base=process.env.ICM_BASE_URL;
assert.equal(new URL(base).hostname,'127.0.0.1');
const control=await readFile('docs/reviews/consolidated-enhancement/evidence/swmm-dynamic-control/dynamic-control.inp','utf8');
for(const engine of [chromium,firefox]){
  const browser=await engine.launch();
  try{
    const context=await browser.newContext({viewport:{width:1280,height:940}});
    const guard=installPrivacyGuard(context,base,{canaries:['private-model.inp','Test local datum','east-2']});
    const page=await context.newPage();
    page.setDefaultTimeout(9000);
    const errors=[];
    page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
    page.on('dialog',async d=>{console.log(d.message());await d.dismiss();});
    await guard.navigate(page,base);
    await page.evaluate(()=>window.__ICM_PRECISION_WORKBENCH__.navigate('network','schematic',true));
    await page.getByRole('button',{name:'Simulation setup',exact:true}).click();
    const dialog=page.locator('.ns-simulation');
    const button=name=>dialog.getByRole('button',{name,exact:true});
    const status=dialog.getByRole('status');
    const file=dialog.locator('input[type=file]');
    const datum=dialog.getByLabel(/Vertical datum/);
    const run=button('Run simulation'),open=button('Open long section');
    const load=text=>file.setInputFiles({name:'private-model.inp',mimeType:'text/plain',buffer:Buffer.from(text)});
    async function wait(pattern){
      try{await status.filter({hasText:pattern}).waitFor();}
      catch(e){console.error(await status.textContent());throw e;}
    }
    await load(control);assert(await run.isDisabled());
    await datum.fill('Test local datum');await wait(/Validated/);
    await run.evaluate(el=>{el.click();el.nextElementSibling.click();});
    await wait(/cancelled/);assert(await open.isDisabled());
    await run.click();await wait(/359 saved frames/);await open.click();
    const slider=dialog.getByRole('slider');
    await slider.evaluate(el=>{el.value='239';el.dispatchEvent(new Event('input'));});
    assert.match(await dialog.locator('h3').textContent(),/00:40:00/);
    assert.equal(await dialog.locator('.sim-times strong').textContent(),'00:40:00 · Frame 240 of 359');
    assert.equal(await dialog.locator('svg rect > title').count(),2);
    assert.match(await dialog.locator('tbody').textContent(),/1\.066672.*\+0\.01466432/);
    const [download]=await Promise.all([page.waitForEvent('download'),button('Download SVG').click()]);
    const svg=await readFile(await download.path(),'utf8');
    for(const expected of ['Test local datum','1.066672','+0.01466432','SWMM 5.2.4','00:40:00','m³/s','Source SHA-256','Normalized SHA-256'])assert(svg.includes(expected),expected);
    if(process.env.SIM_EVIDENCE){
      const path=process.env.SIM_EVIDENCE+'/'+engine.name();
      await page.screenshot({path:path+'.png'});await writeFile(path+'.svg',svg);
    }
    await page.setViewportSize({width:1024,height:768});
    assert(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth));
    await slider.press('ArrowRight');assert.match(await slider.getAttribute('aria-valuetext'),/00:40:10/);
    await datum.fill('Revised datum');assert.equal(await dialog.locator('svg').count(),0);
    await load('[FILES]\nUSE HOTSTART example.hsf');await wait(/Unsupported/);assert(await run.isDisabled());
    for(const [text,pattern] of [[prepared[3].text,/saved frames/],[prepared[6].text,/1440 saved frames/],[prepared[7].text,/withheld.*1 unconverged/],[control.replaceAll('0.020','0').replaceAll('0.080','0.00000001'),/withheld.*-4\.2/]]){
      await load(text);await wait(/Validated/);await run.click();await wait(pattern);
      if((await status.textContent()).includes('withheld'))assert(await open.isDisabled());
      else{
        await open.click();assert(await dialog.locator('svg').isVisible());
        if(text===prepared[3].text)assert.match(await dialog.locator('tbody').textContent(),/00127/);
      }
    }
    await load(prepared[8].text);await wait(/Validated/);await run.click();await wait(/720 saved frames/);await open.click();
    await slider.evaluate(el=>{el.value='294';el.dispatchEvent(new Event('input'));});
    assert.match(await dialog.locator('h3').textContent(),/00:49:10/);
    assert.match(await dialog.locator('tbody tr').first().textContent(),/C1J1 → J2.*-0\.00353862 reverse/);
    const [reversal]=await Promise.all([page.waitForEvent('download'),button('Download SVG').click()]);
    const signed=await readFile(await reversal.path(),'utf8');
    assert(signed.includes('C1 · J1 → J2')&&signed.includes('-0.00353862 reverse m³/s')&&signed.includes(prepared[8].sourceHash));
    if(process.env.SIM_EVIDENCE)await writeFile(process.env.SIM_EVIDENCE+'/'+engine.name()+'-reverse.svg',signed);
    const longId='W'.repeat(30);
    await datum.fill('W'.repeat(80));
    await load(control.replaceAll('J1',longId+'1').replaceAll('C1',longId+'2').replace(/\bOUT\b/g,longId+'3'));
    await wait(/Validated/);await run.click();await wait(/saved frames/);await open.click();
    const [wide]=await Promise.all([page.waitForEvent('download'),button('Download SVG').click()]);
    const wideSvg=await readFile(await wide.path(),'utf8');
    assert(wideSvg.includes('W'.repeat(80))&&wideSvg.includes(longId+'3'));
    const bounds=await page.evaluate(xml=>{
      const svg=new DOMParser().parseFromString(xml,'image/svg+xml').documentElement;
      document.body.append(svg);
      const width=svg.viewBox.baseVal.width;
      const ok=Array.from(svg.querySelectorAll(':scope > text')).every(el=>{
        const box=el.getBBox();return box.width>0&&box.x+box.width<width;
      });
      svg.remove();return ok;
    },wideSvg);
    assert(bounds);
    await page.keyboard.press('Escape');await dialog.waitFor({state:'detached'});
    assert.deepEqual(errors,[]);guard.assertClean();console.log(engine.name(),'SWMM route PASS');
  }finally{await browser.close();}
}
