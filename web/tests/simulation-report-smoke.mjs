// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium,firefox} from 'playwright';
import {installPrivacyGuard} from './privacy-network.mjs';

const base=process.env.ICM_BASE_URL;
assert.equal(new URL(base).hostname,'127.0.0.1');
const root='docs/reviews/consolidated-enhancement/evidence/';
const cases=[
  ['swmm','swmm-dynamic-control/dynamic-control.inp',239,'00:40:00 model clock','1.066672'],
  ['epanet','epanet-eps/route-series.inp',1,'01:00:00 elapsed','-20.00000000 reverse']
];
for(const engine of [chromium,firefox]){
  const browser=await engine.launch();
  try{
    const context=await browser.newContext({viewport:{width:1024,height:800},acceptDownloads:true});
    const guard=installPrivacyGuard(context,base,{canaries:['own-model.inp','Datum-Private']});
    const page=await context.newPage();
    page.setDefaultTimeout(12000);
    const errors=[];
    page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
    await guard.navigate(page,base);
    const nav=key=>page.locator('.pw-primary-nav [data-workspace="'+key+'"]').click();
    for(const [key,path,index,clock,value] of cases){
      await nav('network');
      if(key==='swmm'){
        const buffer=await readFile('docs/reviews/v3.0.1/evidence/branched-network.csv');
        await page.setInputFiles('#nsLoadInput',{name:'SyntheticNetworkReport.csv',mimeType:'text/csv',buffer});
        await page.locator('#nsContextUnits').check();
        await page.locator('#nsContextApply').click();
        await page.locator('#nsContextApply').waitFor({state:'hidden'});
      }
      await page.getByRole('button',{name:'Simulation setup',exact:true}).click();
      const dialog=page.locator('.ns-simulation');
      const action=name=>dialog.getByRole('button',{name,exact:true}).click();
      await dialog.locator('select').selectOption(key);
      await dialog.getByLabel(/Vertical datum/).fill('Datum-Private <test> & unit');
      const model=await readFile(root+path,'utf8');
      const longId='W'.repeat(30)+'1';
      const buffer=Buffer.from(key==='swmm'?model.replaceAll('J1',longId):model);
      await dialog.locator('input[type=file]').setInputFiles({name:'own-model.inp',mimeType:'text/plain',buffer});
      await action('Run simulation');
      await action('Open long section');
      const slider=dialog.getByRole('slider');
      await slider.evaluate((el,i)=>{el.value=i;el.dispatchEvent(new Event('input'));},index);
      const [svgFile]=await Promise.all([page.waitForEvent('download'),action('Download SVG')]);
      const svg=await readFile(await svgFile.path(),'utf8');
      assert(svg.includes(clock)&&svg.includes(value));
      await action('Use in report');
      const check=page.locator('#reportIncludeSimulation');
      assert(await check.isChecked());
      await slider.press('ArrowRight');
      assert(!await check.isChecked());
      await slider.press('ArrowLeft');
      await action('Use in report');
      if(key==='swmm'){
        const datum=dialog.getByLabel(/Vertical datum/);
        await datum.fill('Changed datum');
        assert(!await check.isChecked());
        assert.equal(await dialog.locator('svg').count(),0);
        await datum.fill('Datum-Private <test> & unit');
        await action('Run simulation');await action('Open long section');
        await slider.evaluate((el,i)=>{el.value=i;el.dispatchEvent(new Event('input'));},index);
        await action('Use in report');
      }
      const [current]=await Promise.all([page.waitForEvent('download'),action('Download SVG')]);
      const selected=await readFile(await current.path(),'utf8');
      assert(selected.includes(clock)&&selected.includes(value));
      await action('Close');
      await nav('reports');
      assert(await check.isChecked());
      await page.getByLabel('Report template',{exact:true}).selectOption('simulation');
      const workspace=await page.evaluate(()=>workspaceObject());
      assert.equal(workspace.report_options.include_simulation,false);
      assert(!JSON.stringify(workspace).includes('Datum-Private'));
      const download=page.locator('#downloadReportBtn');
      const [file]=await Promise.all([page.waitForEvent('download'),download.click()]);
      const html=await readFile(await file.path(),'utf8');
      const report=await context.newPage();
      await report.setContent(html);
      const figure=report.locator('figure img');
      assert.equal(await figure.count(),1);
      assert((await figure.getAttribute('alt')).includes(value));
      const uri=await figure.getAttribute('src');
      assert.equal(decodeURIComponent(uri.slice(uri.indexOf(',')+1)),selected);
      assert(await figure.evaluate(img=>img.complete&&img.naturalWidth>0));
      assert(!html.includes('own-model.inp'));
      if(process.env.SIM_EVIDENCE)await report.screenshot({path:process.env.SIM_EVIDENCE+'/'+engine.name()+'-'+key+'.png',fullPage:true});
      if(process.env.SIM_EVIDENCE&&engine===chromium)
        await report.pdf({path:process.env.SIM_EVIDENCE+'/'+key+'.pdf',preferCSSPageSize:true,printBackground:true});
      await report.close();
      await page.getByRole('button',{name:'Preview assessment report'}).click();
      const preview=page.locator('.hb-report-preview');
      const image=preview.frameLocator('iframe').locator('figure img');
      await image.waitFor();
      assert.equal(await image.getAttribute('src'),uri);
      await preview.getByRole('button',{name:'Close'}).click();
      await page.locator('#reportIncludeNetwork').check();
      const [combined]=await Promise.all([page.waitForEvent('download'),download.click()]);
      const mixed=await readFile(await combined.path(),'utf8');
      assert(mixed.includes(uri)&&mixed.includes('101 nodes')&&mixed.includes('independent of schematic'));
      assert(mixed.indexOf('<h2>Simulation profile')<mixed.indexOf('<h2>Network schematic'));
      await page.locator('#reportIncludeNetwork').uncheck();
      if(key==='swmm'){
        assert(selected.includes(longId));
        const system=page.locator('#tab-pipe-system');
        const goSystem=async()=>{
          await nav('hydraulics');
          await page.getByRole('tab',{name:'System curve',exact:true}).click();
        };
        await goSystem();
        const inputs={static_head_m:-1,flow_m3_s:.05,curve_max_m3_s:.15,diameter_m:.3,
          length_m:1000,darcy_factor:.02,minor_k:2,entrance_k:.5,exit_k:1};
        for(const [name,v] of Object.entries(inputs))
          await system.locator('[name="'+name+'"]').fill(String(v));
        await system.getByRole('button',{name:'Calculate',exact:true}).click();
        await system.getByRole('status').filter({hasText:/System curve calculated/}).waitFor({timeout:90000});
        await nav('reports');
        const sheets=page.locator('#reportIncludeCalculations');
        await sheets.check();
        await page.getByRole('checkbox',{name:'Pipe head loss and system curves calculation sheet',exact:true}).check();
        const [packet]=await Promise.all([page.waitForEvent('download'),download.click()]);
        const combinedHtml=await readFile(await packet.path(),'utf8');
        assert(combinedHtml.includes(uri)&&combinedHtml.includes('steady-fixed-darcy-v1'));
        assert(!combinedHtml.includes('Mapped series'));
        const printed=await context.newPage();
        await printed.setContent(combinedHtml);
        if(process.env.SIM_EVIDENCE&&engine===chromium)
          await printed.pdf({path:process.env.SIM_EVIDENCE+'/mixed.pdf',preferCSSPageSize:true,printBackground:true});
        await printed.close();
        await goSystem();
        await system.locator('[name="diameter_m"]').fill('0.4');
        await nav('reports');
        await page.getByRole('button',{name:'Preview assessment report'}).click();
        await page.locator('#pwReportBuilderSurface').getByText(/Refresh or deselect unavailable calculation sheets/).waitFor();
        await sheets.uncheck();
      }
      if(key==='epanet'){
        await page.evaluate(async saved=>{await applyWorkspace(saved);},workspace);
        await nav('reports');
        assert(!await page.getByRole('button',{name:'Remove profile'}).isVisible());
      }else await page.getByRole('button',{name:'Remove profile'}).click();
      assert(!await check.isChecked());
      await check.check();await download.click();
      await page.locator('#pwReportStatusMirror').getByText(/Use in report/).waitFor();
      console.log(engine.name(),key,'profile report parity PASS');
    }
    guard.assertClean();assert.deepEqual(errors,[]);
  }finally{await browser.close();}
}
