// Actual synthetic Detriment result and export contract. Incomplete or
// unreviewed assessment evidence must not look like an official deliverable.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {chromium,firefox} from 'playwright';
import {browserLaunchOptions,browserContextOptions} from './browser-environment.mjs';
import {installPrivacyGuard} from './privacy-network.mjs';
const name=process.env.ICM_BROWSER||'chromium',base=process.env.ICM_BASE_URL||'http://127.0.0.1:8000/';
const browser=await ({chromium,firefox}[name]).launch(browserLaunchOptions());
const context=await browser.newContext({...browserContextOptions(),viewport:{width:1440,height:1000},acceptDownloads:true});
const guard=installPrivacyGuard(context,base),page=await context.newPage(),errors=[],failures=[];
page.on('pageerror',error=>errors.push(error.message));
const root=process.env.ICM_EVIDENCE_DIR||'./test-results';
await fs.mkdir(root,{recursive:true});
const field=k=>page.locator('#dtForm [data-key="'+k+'"]');
const verify=(label,actual,expected)=>{const pass=actual===expected;console.log(JSON.stringify({label,actual,expected,pass}));if(!pass)failures.push(label);};
const choose=async(slot,name)=>{await field(slot+'.id').selectOption({label:name});};
async function download(id,label){
  const request=page.waitForEvent('download');await page.locator('#'+id).click();
  const file=await request,filename=file.suggestedFilename(),body=await fs.readFile(await file.path(),'utf8');
  await fs.writeFile(path.join(root,label+path.extname(filename)),body);
  return {filename,body};
}
try{
  await guard.navigate(page,base);
  await page.getByRole('link',{name:'Open Data / time series'}).click();
  await page.setInputFiles('#fileInput',['tests/fixtures/detriment/flood-a.csv','tests/fixtures/detriment/flood-b.csv']);
  await page.waitForFunction(()=>window.__ICM_WORKBENCH__.stateSummary().readyFiles===2,null,{timeout:240000});
  await page.evaluate(()=>window.__ICM_PRECISION_WORKBENCH__.navigate('detriment','flooding',false));
  await choose('a','flood-a.csv');await choose('b','flood-b.csv');
  await field('scope').fill('Synthetic matching scope');await field('threshold').fill('0');await field('scope_confirmed').check();
  await page.locator('#runDetrimentBtn').click();
  await page.waitForFunction(()=>window.ICMDetriment.result()?.rows?.length>0,null,{timeout:180000});
  const result=await page.evaluate(()=>window.ICMDetriment.result());
  verify('actual calculation retains known flood delta',result.rows.find(r=>r.asset_id==='001').delta,6);
  verify('actual full result records both unresolved assets',result.summary.unresolved,2);
  const fullCsv=await download('dtExportCsv','full-draft');
  const fullHtml=await download('dtExportHtml','full-draft');
  verify('full CSV draft filename',/draft/i.test(fullCsv.filename),true);
  verify('CSV keeps machine-readable header with qualification',fullCsv.body.split(/\r?\n/)[0].includes('"qualification_status"'),true);
  verify('CSV labels rows as DRAFT',fullCsv.body.includes('"DRAFT / UNREVIEWED"'),true);
  verify('full HTML draft filename',/draft/i.test(fullHtml.filename),true);
  verify('full HTML cover title DRAFT',/<title>[^<]*DRAFT/i.test(fullHtml.body),true);
  verify('full HTML contains unresolved reasons',/2 unresolved/i.test(fullHtml.body),true);
  verify('full HTML repeating print marker',/@top-right\s*\{[^}]*DRAFT/i.test(fullHtml.body),true);
  // The filtered view may show only valid detriments; it must not promote
  // an incomplete full applied assessment to a qualified report.
  await page.locator('#dtResults [data-key=filter]').selectOption('detriment');
  const filtered=await download('dtExportViewCsv','filtered-draft');
  verify('filtered CSV draft despite hiding unresolved rows',/draft/i.test(filtered.filename),true);
  verify('filtered CSV qualification explicitly covers applied scope',/applied scope/i.test(filtered.body),true);
  const filteredHtml=await download('dtExportViewHtml','filtered-draft');
  verify('filtered HTML names draft and scope',/<title>[^<]*DRAFT/i.test(filteredHtml.body)&&/current.view export/i.test(filteredHtml.body),true);
  if(name==='chromium'){
    for(const [label,artifact] of [['full',fullHtml],['filtered',filteredHtml]]){
      verify(label+' redundant body-level print mark present',artifact.body.includes('hb-draft-repeat'),true);
      for(const margin of [true,false]){
        const draftPage=await context.newPage(),markup=margin?artifact.body:artifact.body.replace(/@top-right\s*\{[^}]*\}/g,'');
        await draftPage.setContent(markup);
        verify(label+' print mark hidden in normal screen view',await draftPage.locator('.hb-draft-repeat').isVisible(),false);
        await draftPage.emulateMedia({media:'print'});
        verify(label+' repeat marker visible in print mode even without margin boxes',await draftPage.locator('.hb-draft-repeat').isVisible(),true);
        await draftPage.pdf({path:path.join(root,label+(margin?'-normal':'-simulated-no-margin')+'.pdf'),preferCSSPageSize:true,printBackground:true});
        await draftPage.close();
      }
    }
  }

  await page.locator('#dtResults [data-key=search]').fill('SYNTHETIC-ABSENT-NO-MATCH');
  verify('empty filtered view CSV blocked',await page.locator('#dtExportViewCsv').isDisabled(),true);
  verify('empty filtered view HTML blocked',await page.locator('#dtExportViewHtml').isDisabled(),true);
  verify('full export still available with empty transient filter',await page.locator('#dtExportCsv').isEnabled(),true);
  await page.locator('#dtResults [data-key=search]').fill('');
  await page.locator('#dtAssetIds').fill('001\nSYNTHETIC-ABSENT');
  await page.locator('#dtApplyIds').click();
  const applied=await download('dtExportCsv','applied-draft');
  verify('applied missing ID draft',/draft/i.test(applied.filename)&&applied.body.includes('SYNTHETIC-ABSENT'),true);
  await choose('b','flood-a.csv');
  verify('changed source invalidates previous result and both exports',await page.locator('#dtExportCsv').isDisabled()&&await page.locator('#dtExportHtml').isDisabled(),true);
  assert.deepEqual(errors,[]);guard.assertClean();assert.deepEqual(failures,[],'Detriment export qualification failures');
  console.log('DETRIMENT_DRAFT_QUALIFICATION_PASS '+name);
}finally{await browser.close();}
