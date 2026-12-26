import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { browserContextOptions, browserLaunchOptions } from './browser-environment.mjs';
import { installPrivacyGuard } from './privacy-network.mjs';

const base=process.env.ICM_BASE_URL;
const browser=await chromium.launch(browserLaunchOptions());
try{
  const context=await browser.newContext({...browserContextOptions(),viewport:{width:1280,height:900}});
  const page=await context.newPage();
  const guard=installPrivacyGuard(context,base);
  await guard.navigate(page,base);
  await page.waitForFunction(()=>window.HBWorkspaceSession&&!HBWorkspaceSession.locked());
  await page.getByRole('link',{name:'Open network schematic'}).click();
  await page.locator('#nsDetailed').waitFor();
  await page.evaluate(()=>{
    const graph=ICMNetworkCore.empty();
    graph.nodes=[
      {id:'A',name:'Synthetic inflow',type:'manhole',colour:'blue',x:150,y:120,bindings:[],exclusions:[]},
      {id:'B',name:'Synthetic outfall',type:'outfall',colour:'red',x:260,y:165,bindings:[],exclusions:[]},
    ];
    graph.edges=[{id:'AB',from:'A',to:'B',colour:'blue'}];
    ICMNetworkSchematic.restore(graph);
  });
  await page.waitForFunction(()=>HBWorkspaceSession.generation()>0);
  const generation=await page.evaluate(()=>HBWorkspaceSession.generation());
  const popup=page.waitForEvent('popup');
  const menu=page.locator('.ns-export-menu > summary');
  await menu.click();
  await page.locator('#nsPdfExport').click();
  const report=await popup;
  const button=report.getByRole('button',{name:'Print / save PDF'});
  await button.waitFor();
  await report.emulateMedia({media:'print'});
  assert.equal(await report.locator('body > svg').isVisible(),false);
  assert.equal(await report.locator('#hbPrintWithheld').isVisible(),true);
  console.log('PASS direct print media withholds unissued schematic');
  await report.emulateMedia({media:'screen'});
  await report.evaluate(()=>{
    window.issued=[];
    window.print=()=>{
      window.dispatchEvent(new Event('beforeprint'));
      window.issued.push({armed:document.body.hasAttribute('data-hb-print-issued'),
        receipt:document.getElementById('hbPrintReceipt').textContent});
      window.dispatchEvent(new Event('afterprint'));
    };
  });
  await button.click();
  await report.waitForFunction(()=>window.issued.length===1);
  const [issue]=await report.evaluate(()=>window.issued);
  assert.equal(issue.armed,true);
  assert.match(issue.receipt,new RegExp('Workspace generation '+generation+' · .* · entire · Basis frozen at issue'));
  assert.match(issue.receipt,/Issued \d{4}-\d\d-\d\dT.*Z/);
  assert.equal(await report.locator('body').getAttribute('data-hb-print-issued'),null);
  assert.equal(await report.locator('#hbPrintReceipt').isVisible(),false);
  console.log('PASS actual app Print action arms one generation/scope/UTC issue and disarms');
  if(!await menu.evaluate(el=>el.parentElement.open))await menu.click();
  await page.locator('#nsPublicationTitle').fill('Changed synthetic scope');
  await button.click();
  await report.locator('#hbPrintWithheld').filter({hasText:'fresh preview'}).waitFor();
  assert.equal(await report.evaluate(()=>window.issued.length),1);
  console.log('PASS changed scope withholds an already-open schematic issue');
  await report.close();
  await page.locator('[data-workspace="hydraulics"]').click();
  await page.getByRole('tab',{name:'System curve',exact:true}).click();
  const system=page.locator('#tab-pipe-system');
  for(const [key,value] of Object.entries({static_head_m:-1,flow_m3_s:.05,curve_max_m3_s:.15,diameter_m:.3,length_m:1000,
    darcy_factor:.02,minor_k:2,entrance_k:.5,exit_k:1}))
    await system.locator('[name="'+key+'"]').fill(String(value));
  await system.getByRole('button',{name:'Calculate',exact:true}).click();
  await system.getByRole('status').filter({hasText:'System curve calculated'}).waitFor();
  await system.getByRole('button',{name:'Review calculation sheet',exact:true}).click();
  await page.evaluate(()=>{
    const original=window.open;
    window.open=function(...args){
      window.open=original;
      const popup=original.apply(this,args);
      popup.print=()=>{
        popup.dispatchEvent(new Event('beforeprint'));
        popup.issued={armed:popup.document.body.hasAttribute('data-hb-print-issued'),
          receipt:popup.document.getElementById('hbPrintReceipt').textContent};
        popup.dispatchEvent(new Event('afterprint'));
      };
      return popup;
    };
  });
  const hydraulicPopup=page.waitForEvent('popup');
  await system.getByRole('button',{name:'Print calculation sheet',exact:true}).click();
  const worksheet=await hydraulicPopup;
  await worksheet.waitForFunction(()=>window.issued);
  const hydraulicIssue=await worksheet.evaluate(()=>window.issued);
  assert.equal(hydraulicIssue.armed,true);
  assert.match(hydraulicIssue.receipt,/Pipe head loss and system curves calculation sheet · Basis frozen at issue/);
  await worksheet.emulateMedia({media:'print'});
  assert.equal(await worksheet.locator('main').isVisible(),false);
  assert.equal(await worksheet.locator('#hbPrintWithheld').isVisible(),true);
  console.log('PASS mounted calculation sheet prints once with a receipt and withholds later ambient print');
  guard.assertClean();
}finally{
  await browser.close();
}
