// SPDX-License-Identifier: AGPL-3.0-only
import {createHash} from 'node:crypto';
import {chromium,firefox} from 'playwright';
import {readFile,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {installPrivacyGuard,resourcePaths} from '../../web/tests/privacy-network.mjs';
const base=process.env.ICM_BASE_URL;
assert.equal(new URL(base).hostname,'127.0.0.1');
const paths=resourcePaths();
for(const file of ['input-contract.mjs','session.mjs','worker.mjs','profile-pilot.mjs','artifacts/swmm-5.2.4.mjs','artifacts/swmm-5.2.4.wasm'])paths.add('pilot/'+file);
for(const file of ['contract.mjs','worker.mjs','profile.mjs','artifacts/epanet.mjs','artifacts/epanet.wasm'])paths.add('epanet/'+file);
const eps='docs/reviews/consolidated-enhancement/evidence/epanet-eps/';
const fixture='docs/reviews/consolidated-enhancement/evidence/swmm-dynamic-control/';
async function verifySource(svg,path){
  const hash=createHash('sha256').update(await readFile(path)).digest('hex');
  assert(svg.includes('Local model SHA-256 '+hash));
  assert(svg.includes(' · '+hash.slice(0,12)+' · Run '));
}
for(const engine of [chromium,firefox]){
  const browser=await engine.launch();
  try{
    const context=await browser.newContext({viewport:{width:1280,height:960}});
    const guard=installPrivacyGuard(context,base,{paths,canaries:['pervious.inp','rain.inp','tank.inp','reverse.inp','control.inp','branched.inp','reversal.inp','dynamic-control.inp','Synthetic local datum']});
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
      await verifySource(svg,fixture+(reversal?'reversal.inp':'dynamic-control.inp'));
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
    await page.setViewportSize({width:1280,height:960});
    await file.setInputFiles(fixture+'branched.inp');
    await dialog.getByText(/Validated · 4 nodes · 3 conduit/).waitFor();
    const destination=dialog.getByRole('combobox',{name:'Profile destination'});
    const open=dialog.getByRole('button',{name:'Open long section'});
    assert.equal(await destination.inputValue(),'');
    assert.equal(await dialog.locator('svg').count(),0);
    await click('Run simulation');
    await dialog.getByText(/359 frames/).waitFor({timeout:8000});
    assert(await open.isDisabled());
    await destination.selectOption('OUT');
    await open.click();
    const slider=dialog.getByRole('slider');
    await slider.fill('118');await slider.press('ArrowRight');
    for(const [id,length,flow,excluded] of [
      ['OUT',180,'C2 flow -0.04533194 m³/s (reverse)','C3'],
      ['EAST',235,'C3 flow +0.00495623 m³/s','C2']
    ]){
      if(id==='EAST')await destination.selectOption(id);
      assert.equal(await slider.inputValue(),'119');
      const download=page.waitForEvent('download',{timeout:5000});
      await click('Download SVG');
      const svg=await readFile(await (await download).path(),'utf8');
      await verifySource(svg,fixture+'branched.inp');
      for(const part of ['J1 → J2 → '+id,'00:20:00','Chainage 0 to '+length+' m',
        'J2 head 0.314834 m','C1 flow +0.01249144 m³/s',flow,'SWMM 5.2.4','Synthetic local datum']){
        assert(svg.includes(part),part);
      }
      assert(!svg.includes(excluded+' flow'));
      assert((await dialog.innerText()).includes(flow));
      const name=fixture+engine.name()+'-branch-'+id;
      await writeFile(name+'.svg',svg);
      await dialog.screenshot({path:name+'.png'});
      const rendered=await context.newPage();
      await rendered.setContent(svg);
      await rendered.locator('body > svg').screenshot({path:name+'-export.png'});
      await rendered.close();
    }
    for(const surface of ['pervious','rain']){
      const mixed=surface==='pervious';
      await file.setInputFiles(fixture+surface+'.inp');
      await dialog.getByText(/Validated · 2 nodes · 1 conduit/).waitFor({timeout:4000});
      assert(await open.isDisabled()&&await destination.isHidden());
      await click('Run simulation');
      await dialog.getByText(/359 frames/).waitFor({timeout:8000});
      await open.click();
      for(const [frame,clock,rate,runoff] of mixed?[[59,'00:10:00','12.0','0.00628156'],[119,'00:20:00','0.0','0.01512448']]:[[59,'00:10:00','12.0','0.00719776'],[119,'00:20:00','0.0','0.02454982']]){
        await slider.fill(String(frame));
        const screen=await dialog.locator('section').textContent();
        const pending=page.waitForEvent('download',{timeout:5000});
        await click('Download SVG');
        const svg=await readFile(await (await pending).path(),'utf8');
        await verifySource(svg,fixture+surface+'.inp');
        for(const part of [clock,'Surface S · rain '+rate+' mm/h · runoff '+runoff+' m³/s','(runoff)','Synthetic local datum']){
          assert(screen.includes(part)&&svg.includes(part),part);
        }
        const loss='Catchment-average infiltration '+(frame===59?'6.0':'0.0')+' mm/h';
        assert.equal(screen.includes(loss),mixed);
        assert.equal(svg.includes(loss),mixed);
        if(frame===(mixed?59:119)){
          const name=fixture+engine.name()+'-'+surface;
          await writeFile(name+'.svg',svg);
          await dialog.screenshot({path:name+'.png'});
          const rendered=await context.newPage();
          await rendered.setContent(svg);
          await rendered.locator('body > svg').screenshot({path:name+'-export.png'});
          await rendered.close();
        }
      }
    }
    for(const id of ['control','reverse','tank']){
      await page.setViewportSize({width:1280,height:960});
      const tank=id==='tank';
      await file.setInputFiles(eps+id+'.inp');
      await dialog.getByText(/Validated · 3 nodes · 2 pipes/).waitFor({timeout:4000});
      assert(await destination.isHidden()&&await open.isDisabled());
      assert.equal(await dialog.locator('svg').count(),0);
      await dialog.evaluate(d=>{
        const [start,stop]=d.querySelectorAll('button');start.click();stop.click();
      });
      await dialog.getByText(/Run cancelled/).waitFor();
      await click('Run simulation');
      await dialog.getByText(tank?/5 frames · EPANET/:/3 frames · EPANET/).waitFor({timeout:8000});
      await open.click();
      const reference=(await readFile(eps+id+'.csv','utf8')).trim().split(/\r?\n/).slice(1);
      assert.equal(reference.length,tank?5:3);
      for(const [frame,row] of reference.entries()){
        if(frame)await slider.press('ArrowRight');
        const [seconds,r,a,b,ra,ab,volume,status]=row.split(',').map(Number);
        assert.equal(seconds,tank?[0,1500,3600,5700,7200][frame]:frame*3600);
        const clock=new Date(seconds*1000).toISOString().slice(11,19);
        assert((await slider.getAttribute('aria-valuetext')).includes(clock));
        const signed=q=>(q>0?'+':'')+q.toFixed(3)+' L/s'+(q<0?' (reverse)':'');
        const expected=['EPANET 2.2','Datum: Synthetic',clock,'Station order R → A → B',
          'pipe elevations unavailable',tank?'7437848f5e71':id==='control'?'8619b7187640':'3450f7127165',
          'RA (R → A) '+signed(ra),(id==='reverse'?'AB (B → A) ':'AB (A → B) ')+signed(ab)];
        if(tank)expected.push('Tank B · '+volume.toFixed(3)+' m³ stored · RA '+(status?'open':'closed'));
        for(const [node,value] of [['R',r],['A',a],['B',b]]){
          expected.push(node+' head '+value.toFixed(6)+' m',node+' · '+value.toFixed(3)+' m');
        }
        const screen=await dialog.locator('section').textContent();
        const download=page.waitForEvent('download',{timeout:5000});
        await click('Download SVG');
        const svg=await readFile(await (await download).path(),'utf8');
        await verifySource(svg,eps+id+'.inp');
        for(const part of expected){
          assert(screen.includes(part),'Screen: '+part);
          assert(svg.includes(part),'Export: '+part);
        }
        assert(svg.includes('Chainage 0 to 250 m'));
        assert(!svg.includes('SWMM')&&!svg.includes('data-ns-profile-water'));
        if(frame!==1&&!(tank&&frame===3))continue;
        const name=eps+engine.name()+'-worker-'+id+(frame===3?'-reopen':'');
        await writeFile(name+'.svg',svg);
        await dialog.screenshot({path:name+'.png'});
        const rendered=await context.newPage();
        await rendered.setContent(svg);
        await rendered.locator('body > svg').screenshot({path:name+'-export.png'});
        await rendered.close();
      }
      if(id==='reverse'){
        for(const width of [1024,390]){
          await page.setViewportSize({width,height:780});
          assert(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Unexpected dialog overflow at '+width);
        }
        const region=dialog.getByRole('region',{name:'Long section profile'});
        await dialog.getByText(/Scroll the profile horizontally/).waitFor({timeout:3000});
        await region.focus();await region.press('ArrowRight');
        await page.waitForFunction(()=>document.querySelector('[aria-label="Long section profile"]').scrollLeft>0,null,{timeout:4000});
        await slider.press('Home');
        assert.match(await slider.getAttribute('aria-valuetext'),/00:00:00 model clock, frame 1/);
      }
    }
    await file.setInputFiles({name:'bad.inp',mimeType:'text/plain',buffer:Buffer.from('[FILES]')});
    await dialog.getByText(/Unsupported input/).waitFor();
    assert(await open.isDisabled()&&await destination.isHidden());
    assert.equal(await dialog.locator('svg').count(),0);
    assert(await dialog.getByRole('button',{name:'Download SVG'}).isHidden());
    await dialog.getByRole('button',{name:'Close',exact:true}).click();
    assert.deepEqual(errors,[]);guard.assertClean();console.log(engine.name(),'profile PASS');
  }finally{await browser.close();}
}
