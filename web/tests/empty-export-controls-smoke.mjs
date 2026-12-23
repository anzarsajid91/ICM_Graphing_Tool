import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {chromium} from 'playwright';
import {browserLaunchOptions,browserContextOptions} from './browser-environment.mjs';
import {installPrivacyGuard} from './privacy-network.mjs';
const base=process.env.ICM_BASE_URL,root=process.env.ICM_EVIDENCE_DIR;
const browser=await chromium.launch(browserLaunchOptions()),failures=[];
const check=(name,actual,expected)=>{const pass=Object.is(actual,expected);console.log(JSON.stringify({name,actual,expected,pass}));if(!pass)failures.push(name);};
try{
 const context=await browser.newContext({...browserContextOptions(),viewport:{width:900,height:900},acceptDownloads:true});
 const page=await context.newPage(),guard=installPrivacyGuard(context,base),errors=[];page.on('pageerror',e=>errors.push(e.message));await guard.navigate(page,base);await fs.mkdir(root,{recursive:true});
 assert(process.env.GITHUB_SHA,'Run against an explicitly named pinned build');assert.equal(await page.locator('meta[name=icm-build-sha]').getAttribute('content'),process.env.GITHUB_SHA);
 const route=(w,p)=>page.evaluate(([w,p])=>__ICM_PRECISION_WORKBENCH__.navigate(w,p,true),[w,p]);
 let downloads=0,popups=0;page.on('download',()=>downloads++);page.on('popup',()=>popups++);
 await route('spills','assessment');await page.locator('#spillMatrixExport').waitFor();
 for(const id of ['spillMatrixExport','spillMatrixPng','spillMatrixPrint']){
  const button=page.locator('#'+id);
  check(id+' empty disabled',await button.isDisabled(),true);
  check(id+' reason association',await button.getAttribute('aria-describedby'),'spillMatrixStatus');
  // Direct handler rejection remains as defence if DOM disabled state is bypassed.
  await button.evaluate(el=>el.onclick?.());
 }
 check('empty spill visible reason',/Calculate spills for the current inputs before exporting/.test(await page.locator('#spillMatrixStatus').innerText()),true);
 check('no empty spill files or popup',downloads+popups,0);
 await page.locator('#spillMatrixStatus').scrollIntoViewIfNeeded();await page.screenshot({path:root+'/spill-empty-disabled.png'});
 await route('survey','monthly-review');await page.locator('#surveyMonthlyPdfBtn').waitFor();
 check('empty monthly PDF button actually disabled',await page.locator('#surveyMonthlyPdfBtn').isDisabled(),true);
 check('empty monthly PDF associates reason with button',await page.locator('#surveyMonthlyPdfBtn').getAttribute('aria-describedby'),'surveyMonthlyExportQualification');
 check('empty monthly PDF reason is visible',/Run flow survey assessment before exporting/.test(await page.locator('#surveyMonthlyExportQualification').innerText()),true);
 await route('reports','report-generation');
 const b=page.locator('#pwReportBuilderSurface');
 await b.getByRole('button',{name:'Export assessment report',exact:true}).click();
 await page.waitForFunction(()=>!document.body.classList.contains('operation-busy')&&/Apply a series mapping|current assessment evidence|Calculate|Import or create|Select|source/i.test(document.getElementById('pwReportStatusMirror').textContent),null,{timeout:60000});
 check('empty direct assessment no files/popups',downloads+popups,0);
 check('empty direct assessment visible error',/Apply a series mapping|current assessment evidence|Calculate|Import or create|Select|source/i.test(await page.locator('#pwReportStatusMirror').innerText()),true);
 await page.screenshot({path:root+'/report-empty-rejection.png'});
 await route('network','simulation-results');
 const mapping=page.locator('#hbExportResultMapping');await mapping.waitFor();
 check('mapping export identifies JSON not result CSV',await mapping.innerText(),'Download mapping JSON');
 check('mapping export tells configuration-only scope',/no results data/i.test(await mapping.getAttribute('title')),true);
 check('no unauthorized artifacts',downloads+popups,0);
 assert.deepEqual(errors,[]);guard.assertClean();assert.deepEqual(failures,[]);console.log('EMPTY_EXPORT_CONTROLS_PASS');
}finally{await browser.close();}
