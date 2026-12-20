import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {chromium,firefox} from 'playwright';
import {browserLaunchOptions,browserContextOptions} from './browser-environment.mjs';
import {installPrivacyGuard} from './privacy-network.mjs';

const engine=process.env.ICM_BROWSER||'chromium';
const base=process.env.ICM_BASE_URL||'http://127.0.0.1:8000/';
const browser=await ({chromium,firefox})[engine].launch(browserLaunchOptions());
const context=await browser.newContext({...browserContextOptions(),viewport:{width:1024,height:800},acceptDownloads:true});
const guard=installPrivacyGuard(context,base,{canaries:['SYNTHETIC-PAGING']});
const page=await context.newPage(),errors=[];
page.on('pageerror',error=>errors.push(error.message));
const asset=index=>'SYNTHETIC-PAGING-'+String(index).padStart(4,'0');
const size=1001;
const source=(name,proposed)=>({
  name,mimeType:'text/csv',
  buffer:Buffer.from('Node ID,Flood volume (m³),Simulation\n'+Array.from({length:size},(_,index)=>
    [asset(index),proposed&&index!==size-1?10:1,'Synthetic storm'].join(',')
  ).join('\n')+'\n')
});
const field=key=>page.locator('#dtForm [data-key="'+key+'"]');
const rows=page.locator('#dtTable tbody tr');
const result=page.locator('#dtResults');
const range=result.getByRole('status');
const previous=result.getByRole('button',{name:'Previous assets'});
const next=result.getByRole('button',{name:'Next assets'});
const search=result.getByRole('searchbox',{name:'Find asset'});
const show=result.getByRole('combobox',{name:'Show'});
const drawer=page.getByRole('complementary',{name:'Asset evidence',exact:true});
const ids=()=>rows.locator('td:first-child').allTextContents();
const focused=locator=>locator.evaluate(element=>document.activeElement===element);
async function download(id){
  const event=page.waitForEvent('download');
  await page.locator(id).click();
  return fs.readFile(await (await event).path(),'utf8');
}

try{
  await guard.navigate(page,base);
  await page.locator('button[data-workspace="data"]').click();
  await page.locator('#dtReportUpload summary').click();
  await page.setInputFiles('#dtFileInput',[source('page-a.csv',false),source('page-b.csv',true)]);
  await page.waitForFunction(()=>[...state.files.values()].filter(item=>item.status==='ready').length===2,null,{timeout:120000});
  await page.locator('button[data-workspace="detriment"]').click();
  await field('a.id').selectOption({label:'page-a.csv'});
  await field('b.id').selectOption({label:'page-b.csv'});
  await field('scope_confirmed').check();
  await field('threshold').fill('5');
  await page.locator('#runDetrimentBtn').click();
  await page.waitForFunction(()=>window.ICMDetriment.result()?.rows.length===1001,null,{timeout:90000});
  console.log('DETRIMENT_TABLE_DOM '+JSON.stringify({browser:engine,assessmentRows:size,renderedRows:await rows.count(),
    tableElements:await result.locator('#dtTable *').count()}));
  assert.equal(await rows.count(),75);
  assert.deepEqual(await ids(),Array.from({length:75},(_,index)=>asset(index)));
  assert.equal(await range.textContent(),'Showing 1–75 of 1000 assets');
  assert(await previous.isDisabled());
  await next.press('Enter');
  assert.equal(await range.textContent(),'Showing 76–150 of 1000 assets');
  assert(await focused(next));
  const first=rows.first().getByRole('button',{name:'Inspect '+asset(75)});
  await first.press('Enter');
  await drawer.getByRole('heading',{name:asset(75),exact:true}).waitFor();
  assert.match(await drawer.textContent(),/Δ \+9 m³/);
  const closeEvidence=drawer.getByRole('button',{name:'Close asset evidence'});
  for(const [width,height] of [[640,330],[512,330],[768,500],[1024,800]]){
    await page.setViewportSize({width,height});
    const box=await drawer.boundingBox();
    assert(box && box.y>=0 && box.y+box.height<=height && box.height>=200 &&
      box.x>=0 && box.x+box.width<=width, JSON.stringify({width,height,box}));
    assert(await focused(drawer));
    await closeEvidence.click({trial:true,timeout:3000});
  }
  await page.keyboard.press('PageDown');
  await page.waitForTimeout(300);
  assert(await drawer.evaluate(el=>el.scrollTop>0),'Keyboard scrolls the evidence drawer');
  await page.keyboard.press('Tab');
  assert(await focused(closeEvidence));
  await page.keyboard.press('Tab');
  assert(await drawer.isHidden());
  assert(await focused(first));
  await first.press('Enter');
  await page.keyboard.press('Escape');
  assert(await drawer.isHidden());
  assert(await focused(first));
  await previous.press('Space');
  assert(await focused(next),'Boundary navigation keeps focus on an available page button');

  await next.click();
  const filtered=await download('#dtExportViewCsv');
  assert.equal(filtered.trim().split('\r\n').length,1001);
  assert(filtered.includes('"'+asset(999)+'"'));
  assert(!filtered.includes('"'+asset(1000)+'"'));
  const full=await download('#dtExportCsv');
  assert.equal(full.trim().split('\r\n').length,1002);
  assert(full.includes('"'+asset(1000)+'"'));
  const filteredHtml=await download('#dtExportViewHtml');
  assert(filteredHtml.includes('<td>'+asset(999)+'</td>'));
  assert(!filteredHtml.includes('<td>'+asset(1000)+'</td>'));

  await show.selectOption('all');
  assert(await focused(show));
  assert.equal(await range.textContent(),'Showing 1–75 of 1001 assets');
  await next.click();
  await search.fill(asset(1000));
  assert(await focused(search));
  assert.deepEqual(await ids(),[asset(1000)]);
  assert(await next.isHidden());
  await search.fill('absent asset');
  assert.equal(await range.textContent(),'No assets match this filter.');
  assert.equal(await rows.count(),0);
  await search.fill('');
  const sort=result.getByRole('combobox',{name:'Sort'});
  await sort.selectOption('asset');
  await next.click();
  await sort.selectOption('delta');
  assert.equal(await range.textContent(),'Showing 1–75 of 1001 assets');
  await page.evaluate(id=>window.ICMDetriment.openSchematicEvidence('flooding',id),asset(1000));
  await drawer.getByRole('heading',{name:asset(1000),exact:true}).waitFor();
  assert.equal(await range.textContent(),'Showing 976–1001 of 1001 assets');
  assert(await next.isDisabled());
  const last=rows.last().getByRole('button',{name:'Inspect '+asset(1000)});
  await page.keyboard.press('Escape');
  assert(await focused(last));
  const applied=Array.from({length:78},(_,index)=>asset(1000-index));
  await page.locator('#dtAssetIds').fill(applied.join('\n'));
  await page.locator('#dtApplyIds').click();
  assert.deepEqual(await ids(),applied.slice(0,75));
  await next.press('Space');
  assert.deepEqual(await ids(),applied.slice(75));
  assert.equal(await range.textContent(),'Showing 76–78 of 78 assets');
  assert((await download('#dtExportViewCsv')).includes('"'+applied[0]+'"'));
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth),0);
  assert.deepEqual(errors,[]);
  guard.assertClean();
  console.log('DETRIMENT_PAGINATION_PASS '+engine);
}catch(error){
  const state=await page.evaluate(()=>({
    sources:typeof state==='undefined'?[]:[...state.files.values()].map(source=>source.status),
    upload:document.getElementById('dtUploadStatus')?.textContent
  })).catch(()=>null);
  console.error('Synthetic Detriment workflow state',state,errors);
  throw error;
}finally{await browser.close();}
