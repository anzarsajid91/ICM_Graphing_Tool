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
    const guard=installPrivacyGuard(context,base,{canaries:['private-model.inp','Test local datum','east-2','PRIVATE-HYDROLOGY']});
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
    const support='Saved 00:00:10 to 00:59:50 model clock · every 10 s · No saved frame at model end 01:00:00';
    assert((await dialog.locator('section').innerText()).includes(support));
    const [download]=await Promise.all([page.waitForEvent('download'),button('Download SVG').click()]);
    const svg=await readFile(await download.path(),'utf8');
    for(const expected of [support,'Test local datum','1.066672','+0.01466432','SWMM 5.2.4','00:40:00','m³/s','Source SHA-256','Normalized SHA-256'])assert(svg.includes(expected),expected);
    if(process.env.SIM_EVIDENCE){
      const path=process.env.SIM_EVIDENCE+'/'+engine.name();
      await page.screenshot({path:path+'.png'});await writeFile(path+'.svg',svg);
    }
    await page.setViewportSize({width:1024,height:768});
    assert(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth));
    await slider.press('ArrowRight');assert.match(await slider.getAttribute('aria-valuetext'),/00:40:10/);
    await datum.fill('Revised datum');assert.equal(await dialog.locator('svg').count(),0);
    await wait(/Validated/);
    await run.click();await wait(/359 saved frames/);await open.click();
    await button('Use in report').click();
    const emptySections=['LID_CONTROLS','LID_USAGE','DWF','PATTERNS','RDII','HYDROGRAPHS',
      'STORAGE','WEIRS','ORIFICES','OUTLETS','CONTROLS','RULES','PUMPS','TANKS','VALVES','FILES',
      'RAINGAGES','SUBCATCHMENTS','SUBAREAS','INFILTRATION'].map(name=>'['+name+']\n ; PRIVATE-HYDROLOGY').join('\n');
    const icm=';; Exported from InfoWorks ICM 2024.5.0 encoding=UTF8\n'+
      '[OPTIONS]\nFLOW_UNITS MGD\n[CONDUITS]\n; empty\n'+emptySections+
      '\n[INFLOWS]\nPRIVATE-HYDROLOGY 1 TIMESERIES PRIVATE-HYDROLOGY';
    await load(icm);await wait(/marked as an InfoWorks ICM SWMM export.*No conduit records/);
    let message=await status.textContent();
    assert.doesNotMatch(message,/LID|Dry-weather|RDII|Storage|controls, pumps|External files|stage series|PRIVATE-HYDROLOGY/);
    assert(await run.isDisabled()&&await open.isDisabled());
    assert.equal(await dialog.locator('svg').count(),0);
    assert.equal(await dialog.locator('small').textContent(),'');
    for(const extension of ['[INNOVYZE_TEST]\n; empty','[INNOVYZE_TEST]\nPRIVATE-HYDROLOGY value']){
      await load(icm+'\n'+extension);await wait(/INNOVYZE sections are unsupported/);
      assert.doesNotMatch(await status.textContent(),/PRIVATE-HYDROLOGY/);
    }
    await load('[INNOVYZE_TEST]\n; empty');await wait(/INNOVYZE sections are unsupported/);
    assert.doesNotMatch(await status.textContent(),/marked as an InfoWorks ICM/);
    await load('[OPTIONS]\nFLOW_UNITS MGD\n[PATTERNS]\nPRIVATE-HYDROLOGY HOURLY 1');
    await wait(/Only CMS/);assert.doesNotMatch(await status.textContent(),/Dry-weather|PRIVATE-HYDROLOGY/);
    await load('[OPTIONS]\nFLOW_UNITS MGD\n[OUTFALLS]\nX 0 TIMESERIES PRIVATE-HYDROLOGY');
    await wait(/stage series/);assert.doesNotMatch(await status.textContent(),/PRIVATE-HYDROLOGY/);
    await load('[FILES]\nUSE HOTSTART example.hsf');await wait(/External files are unsupported/);assert(await run.isDisabled());
    for(const [model,reason] of [
      [control+'\n[DWF]\nJ1 FLOW 0.010',/Dry-weather flow/],
      [control+'\n[RDII]\nJ1 UH 1',/RDII/],
      [prepared[9].text+'\n[STORAGE]\nTank 0 1',/Storage/],
      [control+'\n[WEIRS]\nW J1 OUT',/weirs/],
      [control+'\n[CONTROLS]\nRULE ABC',/controls/],
      [prepared[9].text.replace('TIMESERIES RAIN','FILE PRIVATE-HYDROLOGY.dat'),/External files/],
      [control+'\n[FILES]\nUSE HOTSTART PRIVATE-HYDROLOGY.hsf',/External files/]
    ]){
      await load(model);await wait(reason);
      assert.doesNotMatch(await status.textContent(),/PRIVATE-HYDROLOGY/);
      assert(await run.isDisabled()&&await open.isDisabled());
    }
    await load(prepared[9].text.replace('RAIN 00:10 12',''));
    await wait(/Rainfall and catchments/);
    assert(await run.isDisabled()&&await open.isDisabled());
    for(const [i,flow,runoff] of [[9,'0.01602799','0.01724057'],[10,'0.01169731','0.01236294']]){
      await load(prepared[i].text);await wait(/Validated.*rainfall/);
      await run.click();await wait(/359 saved frames.*runoff continuity error/);await open.click();
      // Drive the application's saved-frame control, not a second solver instance.
      const reference=await readFile('docs/reviews/consolidated-enhancement/evidence/swmm-dynamic-control/'+
        (i===9?'rain':'pervious')+'.csv','utf8');
      const rows=reference.trim().split(/\r?\n/).slice(1).map(row=>row.split(','));
      const frames=await slider.evaluate(el=>{
        const panel=el.closest('section'),values=[];
        for(let n=0;n<=Number(el.max);n++){
          el.value=String(n);el.dispatchEvent(new Event('input'));
          const cells=Array.from(panel.querySelectorAll('tbody td')).slice(2);
          const surface=panel.querySelector('p').textContent;
          values.push([panel.querySelector('h3').textContent,...cells.map(c=>parseFloat(c.textContent)),
            ...Array.from(surface.matchAll(/(?:Rain|Runoff|infiltration) ([0-9.]+)/g),m=>Number(m[1]))]);
        }
        return values;
      });
      assert.equal(frames.length,rows.length);
      const tolerance=[0.00000051,0.00000051,0.0000000051,0.00051,0.0000000051,0.00051];
      rows.forEach(([,clock,...expected],k)=>{
        const [title,...actual]=frames[k];
        assert(title.includes(clock),clock);
        assert.equal(actual.length,expected.length);
        expected.forEach((v,j)=>assert(Math.abs(actual[j]-Number(v))<=tolerance[j],clock+' column '+j));
      });
      await slider.evaluate(el=>{el.value='89';el.dispatchEvent(new Event('input'));});
      const evidence=['00:15:00','Rain 12.000 mm/h','Runoff '+runoff+' m³/s','+'+flow];
      if(i===10)evidence.push('Area-average infiltration 6.000 mm/h');
      const [sheet]=await Promise.all([page.waitForEvent('download'),button('Download SVG').click()]);
      const xml=await readFile(await sheet.path(),'utf8');
      for(const part of evidence){
        assert((await dialog.textContent()).includes(part),part);
        assert(xml.includes(part),part);
      }
      assert(xml.includes(prepared[i].sourceHash)&&xml.includes(prepared[i].solverHash));
      if(process.env.SIM_EVIDENCE){
        const prefix=process.env.SIM_EVIDENCE+'/'+engine.name()+'-surface-'+i;
        await page.screenshot({path:prefix+'.png'});await writeFile(prefix+'.svg',xml);
      }
    }
    for(const [text,pattern] of [[prepared[3].text,/saved frames/],[prepared[6].text,/1440 saved frames/],[prepared[7].text,/withheld.*1 unconverged/],[control.replaceAll('0.020','0').replaceAll('0.080','0.00000001'),/withheld.*-4\.2/]]){
      await load(text);await wait(/Validated/);await run.click();await wait(pattern);
      if((await status.textContent()).includes('withheld'))assert(await open.isDisabled());
      else{
        await open.click();assert(await dialog.locator('svg').isVisible());
        if(text===prepared[3].text)assert.match(await dialog.locator('tbody').textContent(),/00127/);
      }
    }
    const hourly=prepared[13];
    await load(hourly.text.replace('0.5 1.5','1.5'));await wait(/24 factors/);
    assert(await run.isDisabled()&&await open.isDisabled());
    await load(hourly.text);await wait(/Validated.*Hourly DWF/);
    await run.click();await wait(/2160 saved frames/);await open.click();
    // Fresh pinned native SWMM run on the original bytes, each hour at :30.
    const reference=[
      [.468914479,.0059971986,.0089961644],[.509006143,.0179999676,.0209999513],
      [.492116362,.0120000346,.0150000500],[.481805056,.0090000918,.0120001296],
      [.500837743,.0149999848,.0179999769],[.492116332,.0120000187,.0150000267]
    ];
    for(const [hour,[head,first,last]] of reference.entries()){
      await slider.evaluate((el,i)=>{el.value=i;el.dispatchEvent(new Event('input'));},179+360*hour);
      const rows=await dialog.locator('tbody tr').evaluateAll(tr=>tr.map(row=>[...row.cells].map(c=>c.textContent)));
      assert.equal(rows[0][0],'00127');assert.equal(rows[1][0],'east-2');
      assert(Math.abs(Number(rows[0][2])-head)<1e-5);
      assert(Math.abs(Number(rows[0][4])-first)<1e-6);
      assert(Math.abs(Number(rows[1][4])-last)<1e-6);
    }
    const [hourlyFile]=await Promise.all([page.waitForEvent('download'),button('Download SVG').click()]);
    const hourlySvg=await readFile(await hourlyFile.path(),'utf8');
    for(const part of ['05:30:00','0.012 → 00127 × Day_A','0.003 → B.02',
      'hourly factors from 00:00 · 0.5, 1.5, 1, 0.75, 1.25, 1',hourly.sourceHash,hourly.solverHash])
      assert(hourlySvg.includes(part),part);
    if(process.env.SIM_EVIDENCE){
      const prefix=process.env.SIM_EVIDENCE+'/'+engine.name()+'-hourly';
      await page.screenshot({path:prefix+'.png'});await writeFile(prefix+'.svg',hourlySvg);
    }
    // Both downstream routes must use the same saved time and upstream run.
    const split=prepared[16];
    await load(split.text);await wait(/Validated.*2 free outfalls/);
    await run.click();await wait(/2160 saved frames/);await open.click();
    const destination=dialog.getByLabel('Profile destination');
    await slider.evaluate(el=>{el.value=539;el.dispatchEvent(new Event('input'));});
    for(const [target,link,flow,head,other] of [
      ['WEST','west-3',.002874324,.085714459,'east-2'],
      ['OUT','east-2',.018125603,.074947618,'west-3']
    ]){
      if(target==='OUT'){
        await button('Use in report').click();
        assert.match(await dialog.locator('small').textContent(),/Selected in Reports/);
        await destination.focus();await destination.press('ArrowDown');await destination.press('Enter');
        assert.equal(await dialog.locator('small').textContent(),'');
      }
      assert.equal(await slider.inputValue(),'539');
      assert.match(await dialog.locator('h3').textContent(),/01:30:00/);
      const rows=await dialog.locator('tbody tr').evaluateAll(tr=>tr.map(row=>[...row.cells].map(c=>c.textContent)));
      assert.deepEqual(rows.map(r=>r[0]),['00127',link]);
      assert(Math.abs(Number(rows[0][4])-.017999968)<1e-6);
      assert(Math.abs(Number(rows[1][4])-flow)<1e-6);
      assert(Math.abs(Number(rows[1][3])-head)<1e-5);
      const [download]=await Promise.all([page.waitForEvent('download'),button('Download SVG').click()]);
      const xml=await readFile(await download.path(),'utf8');
      assert(xml.includes('Route to '+target)&&xml.includes(link)&&!xml.includes(other));
      assert(xml.includes(split.sourceHash)&&xml.includes('01:30:00')&&xml.includes('Both outfalls simulated'));
      if(process.env.SIM_EVIDENCE)await writeFile(process.env.SIM_EVIDENCE+'/'+engine.name()+'-'+target+'.svg',xml);
    }
    await page.setViewportSize({width:1024,height:768});
    const merge=prepared[17];
    await load(merge.text);await wait(/Validated.*2 inlets/);
    await run.click();await wait(/2160 saved frames/);await open.click();
    const inlet=dialog.getByLabel('Profile inlet');
    const layout=()=>dialog.evaluate(el=>{
      const bounds=el.getBoundingClientRect();
      const chart=el.querySelector('svg').getBoundingClientRect();
      const times=el.querySelector('.sim-times');
      const [start,,end]=[...times.children].map(item=>item.getBoundingClientRect());
      return {overflow:el.scrollWidth-el.clientWidth,sameLine:Math.abs(start.top-end.top)<1,
        fits:chart.bottom<=bounds.bottom+1,sliderFocused:el.querySelector('input[type=range]')===document.activeElement};
    });
    assert.deepEqual(await layout(),{overflow:0,sameLine:true,fits:true,sliderFocused:true});
    for(const width of [512,390]){
      await page.setViewportSize({width,height:640});
      const narrow=await layout();
      assert.equal(narrow.overflow,0);
      assert(narrow.sameLine&&narrow.sliderFocused);
    }
    await page.setViewportSize({width:1024,height:768});
    await slider.evaluate(el=>{el.value=539;el.dispatchEvent(new Event('input'));});
    for(const [origin,pipe,head,other,otherFlow,base] of [
      ['00127','00127',.509006143,'north-3',.003000028,'Constant DWF'],
      ['NORTH','north-3',.502976298,'00127',.017999968,'Hourly DWF']
    ]){
      if(origin==='NORTH')await inlet.selectOption('1');
      assert.equal(await slider.inputValue(),'539');
      const rows=await dialog.locator('tbody tr').evaluateAll(tr=>tr.map(row=>[...row.cells].map(c=>c.textContent)));
      assert.deepEqual(rows.map(r=>r[0]),[pipe,'east-2']);
      assert(Math.abs(Number(rows[0][2])-head)<1e-5);
      assert(Math.abs(Number(rows[1][4])-.020999966)<1e-6);
      const [download]=await Promise.all([page.waitForEvent('download'),button('Download SVG').click()]);
      const xml=await readFile(await download.path(),'utf8');
      assert(xml.includes('Route from '+origin)&&xml.includes('Join at B.02'));
      assert(xml.includes('Off profile · '+base)&&xml.includes('Other branch · '+other));
      assert(Math.abs(Number(xml.match(/Signed model flow ([-.0-9]+)/)[1])-otherFlow)<1e-6);
      assert(xml.includes(merge.sourceHash)&&xml.includes('01:30:00'));
      if(process.env.SIM_EVIDENCE)await writeFile(process.env.SIM_EVIDENCE+'/'+engine.name()+'-'+origin+'.svg',xml);
    }
    await page.setViewportSize({width:1280,height:940});
    const dry=prepared[12];
    await load(dry.text);await wait(/Validated.*Constant DWF.*2 loaded/);
    await run.click();await wait(/359 saved frames/);await open.click();
    await slider.evaluate(el=>{el.value='149';el.dispatchEvent(new Event('input'));});
    const [dryFile]=await Promise.all([page.waitForEvent('download'),button('Download SVG').click()]);
    const drySvg=await readFile(await dryFile.path(),'utf8');
    for(const part of ['00:25:00','Constant DWF (m³/s)','0.012 → 00127','0.003 → B.02',
        '+0.01199841','+0.01499771','0.492112','0.284331','0.067736']){
      assert((await dialog.textContent()).includes(part),part);
      assert(drySvg.includes(part),part);
    }
    assert(drySvg.includes(dry.sourceHash)&&drySvg.includes(dry.solverHash));
    if(process.env.SIM_EVIDENCE)await writeFile(process.env.SIM_EVIDENCE+'/'+engine.name()+'-dwf.svg',drySvg);
    await load(dry.text.replace('0.003','0.003 WEEKDAY'));
    await wait(/Dry-weather flow/);assert(await run.isDisabled()&&await open.isDisabled());
    assert.equal(await dialog.locator('svg').count(),0);
    const lateral=prepared[11];
    await load(lateral.text);await wait(/Validated.*2 inline flow series/);
    await run.click();await wait(/359 saved frames/);await open.click();
    await slider.evaluate(el=>{el.value='149';el.dispatchEvent(new Event('input'));});
    const [lateralFile]=await Promise.all([page.waitForEvent('download'),button('Download SVG').click()]);
    const lateralSvg=await readFile(await lateralFile.path(),'utf8');
    for(const part of ['00:25:00','INFLOW → 00127','LATERAL → B.02','+0.01222659','+0.03135325','0.318278']){
      assert((await dialog.textContent()).includes(part),part);
      assert(lateralSvg.includes(part),part);
    }
    if(process.env.SIM_EVIDENCE)await writeFile(process.env.SIM_EVIDENCE+'/'+engine.name()+'-lateral.svg',lateralSvg);
    // Never suggest relabelling a non-CMS model or dropping LID runoff controls.
    await load(lateral.text.replace(/FLOW_UNITS\s+CMS/i,'FLOW_UNITS CFS ; PRIVATE-HYDROLOGY')+
      '\n[LID_CONTROLS]\nPRIVATE-HYDROLOGY BC\n[LID_USAGE]\n');
    await wait(/Unsupported.*Only CMS.*Low-impact development.*complete model/);
    assert.doesNotMatch(await status.textContent(),/PRIVATE-HYDROLOGY/);
    assert(await run.isDisabled()&&await open.isDisabled());
    assert.equal(await dialog.locator('svg').count(),0);
    await load(lateral.text.replace('INFLOW  01:00','INFLOW  01:01'));
    await wait(/Unsupported input/);assert(await run.isDisabled()&&await open.isDisabled());
    assert.equal(await dialog.locator('svg').count(),0);
    await load(prepared[8].text);await wait(/Validated/);await run.click();await wait(/720 saved frames/);await open.click();
    await slider.evaluate(el=>{el.value='294';el.dispatchEvent(new Event('input'));});
    assert.match(await dialog.locator('h3').textContent(),/00:49:10/);
    assert.match(await dialog.locator('tbody tr').first().textContent(),/C1J1 → J2.*-0\.00353862 reverse/);
    const [reversal]=await Promise.all([page.waitForEvent('download'),button('Download SVG').click()]);
    const signed=await readFile(await reversal.path(),'utf8');
    assert(!signed.includes('No saved frame at model end'));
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
    const stage=prepared[18];
    await datum.fill('Model reference');
    await load(stage.text.replace('STAGE 01:00','STAGE 00:59'));
    await wait(/Unsupported.*stage series/);assert(await run.isDisabled());
    await load(stage.text);await wait(/Validated.*Inline stage/);
    await run.click();await wait(/359 saved frames/);await open.click();
    await slider.press('End');assert.equal(await slider.inputValue(),'358');
    assert.match(await dialog.locator('h3').textContent(),/00:59:50/);
    await slider.evaluate(el=>{el.value=119;el.dispatchEvent(new Event('input'));});
    const [stageDownload]=await Promise.all([page.waitForEvent('download'),button('Download SVG').click()]);
    const publication=await readFile(await stageDownload.path(),'utf8');
    for(const expected of ['Model reference','Stage boundary (m, model datum) · STAGE → OUT',
      'Bracketing stage inputs · 00:15:00 · 0.1 m / 00:25:00 · 0.65 m',
      'Saved outlet head 0.375000 m at 00:20:00','C2 · J2 → OUT','-0.03756211 reverse m³/s',
      '00:20:00 model clock','No saved frame at model end 01:00:00',stage.sourceHash,stage.solverHash])
      assert(publication.includes(expected),expected);
    // A prescribed boundary value is not the head saved by the solver.
    await slider.evaluate(el=>{el.value=149;el.dispatchEvent(new Event('input'));});
    const [atKnot]=await Promise.all([page.waitForEvent('download'),button('Download SVG').click()]);
    const distinct=await readFile(await atKnot.path(),'utf8');
    const shown=await dialog.locator('section p').first().textContent();
    for(const expected of ['Declared stage · 00:25:00 · 0.65 m','Saved outlet head 0.649771 m at 00:25:00'])
      assert(distinct.includes(expected)&&shown.includes(expected));
    assert(distinct.includes('-0.12386391 reverse m³/s')&&!distinct.includes('Bracketing stage inputs'));
    await button('Use in report').click();
    await button('Close').click();
    await dialog.waitFor({state:'detached'});
    assert.equal(await page.evaluate(()=>document.activeElement.id),'nsSimulate');
    await page.locator('.pw-primary-nav [data-workspace="reports"]').click();
    await page.getByLabel('Report template',{exact:true}).selectOption('simulation');
    const [reportFile]=await Promise.all([page.waitForEvent('download'),page.locator('#downloadReportBtn').click()]);
    const html=await readFile(await reportFile.path(),'utf8');
    const image=await page.evaluate(html=>new DOMParser().parseFromString(html,'text/html')
      .querySelector('figure img').getAttribute('src'),html);
    assert.equal(decodeURIComponent(image.slice(image.indexOf(',')+1)),distinct);
    if(process.env.SIM_EVIDENCE){
      const prefix=process.env.SIM_EVIDENCE+'/'+engine.name()+'-stage';
      await writeFile(prefix+'.svg',publication);await writeFile(prefix+'-knot.svg',distinct);
    }
    assert.deepEqual(errors,[]);guard.assertClean();console.log(engine.name(),'SWMM route PASS');
  }finally{await browser.close();}
}
