import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {browserContextOptions,browserLaunchOptions} from './browser-environment.mjs';
import {installPrivacyGuard} from './privacy-network.mjs';

const base=process.env.ICM_BASE_URL;
const browser=await chromium.launch(browserLaunchOptions());
try{
  const context=await browser.newContext({...browserContextOptions(),acceptDownloads:true,viewport:{width:1440,height:1000}});
  const page=await context.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const guard=installPrivacyGuard(context,base);
  const navigate=(area,section)=>page.evaluate(([a,s])=>__ICM_PRECISION_WORKBENCH__.navigate(a,s,true),[area,section]);
  await guard.navigate(page,base);
  await navigate('data','time-series');
  const flood=(name,value)=>({name,mimeType:'text/csv',buffer:Buffer.from('ID,Flood volume (m³)\nSYNTHETIC-001,'+value+'\n')});
  await page.setInputFiles('#fileInput',[flood('synthetic-a.csv',2),flood('synthetic-b.csv',8)]);
  await page.waitForFunction(()=>__ICM_WORKBENCH__.stateSummary().readyFiles===2&&!document.body.classList.contains('operation-busy'),null,{timeout:90000});
  await navigate('detriment','flooding');
  const field=key=>page.locator('#dtForm [data-key="'+key+'"]');
  await field('a.id').selectOption({label:'synthetic-a.csv'});
  await field('b.id').selectOption({label:'synthetic-b.csv'});
  await field('scope').fill('Synthetic matched storm');
  await field('threshold').fill('0');
  await field('scope_confirmed').check();
  const button=page.locator('#runDetrimentBtn');
  const hold=key=>page.evaluate(key=>{
    const worker=engine,original=worker.call;
    worker.call=async function(name,...args){
      const result=await original.call(this,name,...args);
      if(name==='detriment_result'){
        worker.call=original;
        await new Promise((resolve,reject)=>{
          window[key]={resolve,reject:()=>reject(Error('Synthetic stale DET callback'))};
        });
      }
      return result;
    };
  },key);
  const frame=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  await hold('oldDet');
  await button.click();
  await page.waitForFunction(()=>window.oldDet);
  const before=await page.evaluate(()=>HBWorkspaceSession.generation());
  const candidate=await page.evaluate(()=>workspaceObject(false));
  candidate.detriment.flooding.threshold=1;
  await page.setInputFiles('#workspaceInput',{name:'synthetic-det-restore.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(candidate))});
  await page.getByRole('button',{name:'Replace workspace'}).click();
  await page.waitForFunction(before=>HBWorkspaceSession.generation()===before+1&&!HBWorkspaceSession.locked(),before);
  await navigate('detriment','flooding');
  await field('scope_confirmed').check();
  await hold('newDet');
  await button.click();
  await page.waitForFunction(()=>window.newDet);
  const pending=await page.locator('#dtStatus').textContent();
  await page.evaluate(()=>window.oldDet.reject());
  await frame();
  assert(await button.isDisabled());
  assert.equal(await page.locator('#dtStatus').textContent(),pending);
  assert.equal(await page.evaluate(()=>ICMDetriment.result()),null);
  await page.evaluate(()=>window.newDet.resolve());
  await page.waitForFunction(()=>ICMDetriment.result()?.rows[0]?.delta===6&&!$('runDetrimentBtn').disabled);
  console.log('PASS DET restore and delayed worker rejection preserve newer run owner and known answer');

  await page.evaluate(()=>{
    const design=window.HydraDesign;
    window.HydraDesign={...design,prepareReportFont:async function(...args){
      window.HydraDesign=design;
      await design.prepareReportFont(...args);
      await new Promise((resolve,reject)=>{window.finishOldDetExport=()=>reject(Error('Synthetic stale export'));});
    }};
  });
  const exportButton=page.locator('#dtExportHtml');
  let downloads=0;
  page.on('download',()=>downloads++);
  await exportButton.click();
  await page.waitForFunction(()=>window.finishOldDetExport);
  await field('threshold').fill('3');
  await button.click();
  await page.waitForFunction(()=>ICMDetriment.result()?.rows[0]?.delta===6&&!$('runDetrimentBtn').disabled);
  const latest=await page.locator('#dtStatus').textContent();
  await page.evaluate(()=>window.finishOldDetExport());
  await frame();
  assert.equal(downloads,0);
  assert.equal(await page.locator('#dtStatus').textContent(),latest);
  const download=page.waitForEvent('download');
  await exportButton.click();
  assert.match(await readFile(await (await download).path(),'utf8'),/Qualified current/);
  assert.equal(downloads,1);
  console.log('PASS DET late HTML export writes zero files, leaves newer status intact and fresh HTML issues');
  assert.deepEqual(errors,[]);
  guard.assertClean();
}finally{await browser.close();}
