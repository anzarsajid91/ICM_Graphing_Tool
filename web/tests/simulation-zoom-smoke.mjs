// SPDX-License-Identifier: AGPL-3.0-only
// Run manually with full Playwright Chromium installed, against a local build.
import {chromium} from 'playwright';
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {installPrivacyGuard} from './privacy-network.mjs';

const base=process.env.ICM_BASE_URL;
assert.equal(new URL(base).hostname,'127.0.0.1');
const profile=await mkdtemp(join(tmpdir(),'hb-zoom-'));
let context;
try{
  // Chromium zoom steps scale by 1.2. Set the browser preference, not CSS or DPR.
  await mkdir(join(profile,'Default'));
  await writeFile(join(profile,'Default','Preferences'),JSON.stringify({
    partition:{default_zoom_level:{x:Math.log(2)/Math.log(1.2)}}
  }));
  context=await chromium.launchPersistentContext(profile,{
    channel:'chromium',headless:true,viewport:null,args:['--window-size=1024,800']
  });
  const page=context.pages()[0];
  const guard=installPrivacyGuard(context,base,{canaries:['private-model.inp','Test local datum','P-main','R-01']});
  await guard.navigate(page,base);
  const [width,height,scale]=await page.evaluate(()=>[innerWidth,innerHeight,devicePixelRatio]);
  console.log('CSS viewport',width,height,'scale',scale);
  assert.equal(width,512);
  assert.equal(scale,2);
  await page.evaluate(()=>window.__ICM_PRECISION_WORKBENCH__.navigate('network','schematic',true));
  const start=page.getByRole('button',{name:'Simulation setup',exact:true});
  for(const [engine,fixture] of [['swmm','swmm-dynamic-control/dynamic-control.inp'],['epanet','epanet-eps/route-withdrawals.inp']]){
    await start.focus();
    await page.keyboard.press('Enter');
    const dialog=page.locator('.ns-simulation');
    await dialog.getByLabel('Hydraulic engine').selectOption(engine);
    await dialog.getByLabel(/Vertical datum/).fill('Test local datum');
    const buffer=await readFile('docs/reviews/consolidated-enhancement/evidence/'+fixture);
    await dialog.locator('input[type=file]').setInputFiles({name:'private-model.inp',mimeType:'text/plain',buffer});
    for(const [message,name] of [[/Validated/,'Run simulation'],[/saved frames/,'Open long section']]){
      await dialog.getByRole('status').filter({hasText:message}).waitFor();
      await dialog.getByRole('button',{name,exact:true}).focus();
      await page.keyboard.press('Enter');
    }
    const slider=dialog.getByRole('slider');
    await slider.focus();
    await page.keyboard.press('End');
    assert(await slider.evaluate(el=>el.value===el.max&&el.valueAsNumber>0));
    assert(await dialog.evaluate(d=>d.scrollWidth===d.clientWidth&&d.offsetHeight<=innerHeight));
    if(process.env.SIM_EVIDENCE){
      const session=await context.newCDPSession(page);
      const {data}=await session.send('Page.captureScreenshot',{format:'png',fromSurface:true});
      await session.detach();
      await writeFile(join(process.env.SIM_EVIDENCE,engine+'-zoom.png'),Buffer.from(data,'base64'));
    }
    for(const name of ['Route profile','Saved hydraulic results']){
      const region=dialog.getByRole('region',{name});
      await region.focus();
      await page.keyboard.press('ArrowRight');
      await page.waitForFunction(el=>el.scrollLeft>0,await region.elementHandle());
    }
    const download=page.waitForEvent('download');
    await dialog.getByRole('button',{name:'Download SVG'}).focus();
    await page.keyboard.press('Enter');
    const svg=await readFile(await (await download).path(),'utf8');
    assert.match(svg,/<svg\b/);
    assert(svg.includes('Test local datum'));
    await page.keyboard.press('Escape');
    await dialog.waitFor({state:'detached'});
    assert(await start.evaluate(b=>document.activeElement===b));
    console.log(engine,'200% keyboard and export PASS');
  }
  guard.assertClean();
}finally{
  await context?.close();
  await rm(profile,{recursive:true,force:true});
}
