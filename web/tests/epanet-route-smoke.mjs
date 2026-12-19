// SPDX-License-Identifier: AGPL-3.0-only
import {chromium,firefox} from 'playwright';
import {readFile,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {installPrivacyGuard} from './privacy-network.mjs';
const base=process.env.ICM_BASE_URL;
assert.equal(new URL(base).hostname,'127.0.0.1');
const fixtures='docs/reviews/consolidated-enhancement/evidence/epanet-eps/';
for(const engine of [chromium,firefox]){
  const browser=await engine.launch();
  try{
    const context=await browser.newContext({viewport:{width:1280,height:950}});
    const guard=installPrivacyGuard(context,base,{canaries:['local-series.inp','P-main','R-01','Survey datum']});
    const page=await context.newPage(),errors=[];
    page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
    page.setDefaultTimeout(12000);
    await guard.navigate(page,base);
    await page.evaluate(()=>window.__ICM_PRECISION_WORKBENCH__.navigate('network','schematic',true));
    await page.getByRole('button',{name:'Simulation setup',exact:true}).click();
    const dialog=page.locator('.ns-simulation'),file=dialog.locator('input[type=file]');
    const selector=dialog.getByLabel('Hydraulic engine');
    const button=name=>dialog.getByRole('button',{name,exact:true});
    const run=button('Run simulation'),open=button('Open long section');
    const status=dialog.getByRole('status');
    const load=buffer=>file.setInputFiles({name:'local-series.inp',mimeType:'text/plain',buffer});
    const wait=async pattern=>{
      try{await status.filter({hasText:pattern}).waitFor();}
      catch(e){console.error(await status.textContent());throw e;}
    };
    await selector.selectOption('epanet');
    await dialog.getByLabel(/Vertical datum/).fill('Survey datum');
    for(const name of ['control','reverse','route-series','route-withdrawals']){
      const table=(await readFile(fixtures+name+'.csv','utf8')).trim().split('\n').slice(1).map(line=>line.split(',').map(Number));
      await load(await readFile(fixtures+name+'.inp'));
      await wait(/Validated/);
      assert(await open.isDisabled());
      if(name==='control'){
        await run.evaluate(el=>{el.click();el.nextElementSibling.click();});
        await wait(/cancelled/);assert(await open.isDisabled());
      }
      await run.click();await wait(/saved frames/);await open.click();
      const slider=dialog.getByRole('slider');
      for(const [i,[seconds,...row]] of table.entries()){
        if(i)await slider.press('ArrowRight');
        const time=new Date(seconds*1000).toISOString().slice(11,19)+' elapsed';
        assert((await dialog.locator('h3').textContent()).includes(time));
        const cells=await dialog.locator('tbody tr').evaluateAll(rows=>rows.map(r=>Array.from(r.cells,c=>c.textContent)));
        const count=(row.length-1)/2;
        assert.equal(cells.length,count);
        for(const [j,[id,ends,from,to,q]] of cells.entries()){
          const reverse=j===1&&name!=='control';
          if(reverse)assert.equal(ends,name==='reverse'?'B → A':'J-02 → 001');
          assert(Math.abs(+from-row[reverse?j+1:j])<=1e-6,id);
          assert(Math.abs(+to-row[reverse?j:j+1])<=1e-6,id);
          assert(Math.abs(parseFloat(q)-row[count+1+j])<=1e-6,id);
        }
        if(name==='route-withdrawals'&&i===1){
          const [download]=await Promise.all([page.waitForEvent('download'),button('Download SVG').click()]);
          const svg=await readFile(await download.path(),'utf8');
          for(const part of ['Demand pattern P-main · Factor 2','001 · Base 2 L/s · Requested 4.000000 L/s',
            'J-02 · Base 3 L/s · Requested 6.000000 L/s','003 · Base 10 L/s · Requested 20.000000 L/s',
            '+30.00000000 L/s','-26.00000000 reverse L/s','+20.00000000 L/s','97.943067','Survey datum'])
            assert(svg.includes(part),part);
          if(process.env.SIM_EVIDENCE)await writeFile(process.env.SIM_EVIDENCE+'/'+engine.name()+'-demands.svg',svg);
        }
        if(name==='route-series'&&i===1){
          const labels=await dialog.locator('svg > text').allTextContents();
          for(const id of ['R-01','001','J-02','003'])assert(labels.includes(id),id);
          const [download]=await Promise.all([page.waitForEvent('download'),button('Download SVG').click()]);
          const svg=await readFile(await download.path(),'utf8');
          for(const text of ['Saved 00:00:00 to 03:00:00 elapsed · every 3600 s','EPANET 2.2','01:00:00 elapsed','Survey datum','J-02 → 001','-20.00000000 reverse L/s','98.702736','475','No pipe elevations'])assert(svg.includes(text),text);
          assert(!svg.includes('2000-01-01'));
          if(process.env.SIM_EVIDENCE){
            const path=process.env.SIM_EVIDENCE+'/'+engine.name()+'-eps';
            await page.screenshot({path:path+'.png'});await writeFile(path+'.svg',svg);
          }
        }
      }
    }
    const long=(await readFile(fixtures+'route-series.inp','utf8')).replace('100 200 120','12000 200 120');
    await load(Buffer.from(long));await wait(/Validated/);await run.click();await wait(/saved frames/);
    await open.click();await dialog.getByRole('slider').press('ArrowRight');
    assert.equal(await dialog.locator('tbody tr').first().locator('td').nth(3).textContent(),'67.284089');
    const low=Buffer.from('[JUNCTIONS]\nJ 0 0.1 P\n[RESERVOIRS]\nR 100\n[PIPES]\nL R J 1 500 160 0 OPEN\n[PATTERNS]\nP 0.01 0.02\n[OPTIONS]\nUNITS LPS\nHEADLOSS H-W\n[TIMES]\nDURATION 1:00\nHYDRAULIC TIMESTEP 1:00\nPATTERN TIMESTEP 1:00\n[END]\n');
    await load(low);await wait(/Validated/);await run.click();await wait(/Results withheld.*Very low flows/);
    assert(await open.isDisabled());assert.equal(await dialog.locator('svg').count(),0);
    await load(await readFile(fixtures+'control.inp'));await wait(/Validated/);
    await run.click();await wait(/saved frames/);await open.click();
    await selector.selectOption('swmm');await wait(/Unsupported/);
    assert(await open.isDisabled());assert.equal(await dialog.locator('svg').count(),0);
    await selector.selectOption('epanet');await wait(/Validated/);
    await load(await readFile(fixtures+'tank.inp'));await wait(/Unsupported/);assert(await run.isDisabled());
    await page.keyboard.press('Escape');
    await dialog.waitFor({state:'detached'});
    assert.equal(await page.evaluate(()=>document.activeElement.id),'nsSimulate');
    guard.assertClean();assert.deepEqual(errors,[]);
    console.log(engine.name(),'EPS local run and export PASS');
  }finally{await browser.close();}
}
