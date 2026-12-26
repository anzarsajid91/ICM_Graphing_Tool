import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { chromium } from 'playwright';
import { browserLaunchOptions, browserContextOptions } from './browser-environment.mjs';
import { installPrivacyGuard } from './privacy-network.mjs';

const base=process.env.ICM_BASE_URL;
const browser=await chromium.launch(browserLaunchOptions());
try{
  const context=await browser.newContext({...browserContextOptions(),acceptDownloads:true});
  const guard=installPrivacyGuard(context,base,{canaries:['SYNTHETIC-GENERATION-CAMERA']});
  const page=await context.newPage();
  const ready=tab=>tab.waitForFunction(()=>window.HBWorkspaceSession&&!HBWorkspaceSession.locked());
  await guard.navigate(page,base);
  await ready(page);
  await page.evaluate(()=>__ICM_PRECISION_WORKBENCH__.navigate('data','time-series',true));
  await page.setInputFiles('#fileInput',{name:'SYNTHETIC-GENERATION-CAMERA.csv',mimeType:'text/csv',
    buffer:Buffer.from('Timestamp,Depth (m)\n2026-01-01T00:00:00,100\n2026-01-01T00:05:00,200\n2026-01-01T00:10:00,300\n')});
  await page.waitForFunction(()=>__ICM_WORKBENCH__.stateSummary().readyFiles===1&&!document.body.classList.contains('operation-busy'));
  const obs=await page.locator('#observedSelect option').filter({hasText:'SYNTHETIC-GENERATION-CAMERA'}).first().getAttribute('value');
  await page.selectOption('#observedSelect',obs);
  await page.locator('#applyMappingBtn').click();
  await page.waitForFunction(()=>!document.getElementById('v2ExportNativeData').disabled);
  const modebar=page.locator('#timeChart .modebar-btn[data-title="Download plot as a png"]');
  await modebar.waitFor({state:'attached'});
  const download=page.waitForEvent('download');
  await modebar.click({force:true});
  const png=await download;
  assert.match(png.suggestedFilename(),/\.png$/);
  assert.deepEqual([...((await fs.readFile(await png.path())).subarray(0,8))],[137,80,78,71,13,10,26,10]);
  console.log('PASS live Plotly camera publishes a real PNG at the current generation');

  const other=await context.newPage();
  await guard.navigate(other,base);
  await ready(other);
  await other.evaluate(()=>__ICM_PRECISION_WORKBENCH__.navigate('reports','workspace',true));
  await other.locator('#workspaceName').fill('Synthetic newer configuration');
  await other.locator('#saveNamedWorkspaceBtn').click();
  await other.waitForFunction(()=>HBWorkspaceSession.generation()===1);
  let staleFiles=0;
  page.on('download',()=>staleFiles++);
  await modebar.click({force:true});
  const banner=page.locator('#workspaceGenerationConflict');
  await banner.waitFor();
  assert.match(await banner.innerText(),/generation 1.*viewing generation 0/);
  assert.equal(staleFiles,0);
  console.log('PASS real Plotly camera click on a superseded view produces no PNG');
  guard.assertClean();
}finally{await browser.close();}
