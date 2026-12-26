// User-triggered invalid flow survey run: fail honestly and announce the exact
// required input, not a green privacy/success banner.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {chromium,firefox} from 'playwright';
import {browserLaunchOptions,browserContextOptions} from './browser-environment.mjs';
import {installPrivacyGuard} from './privacy-network.mjs';
const name=process.env.ICM_BROWSER||'chromium',base=process.env.ICM_BASE_URL||'http://127.0.0.1:8042/';
const launch=browserLaunchOptions();if(name==='firefox')launch.firefoxUserPrefs={'app.update.enabled':false,'app.update.auto':false,'app.update.background.enabled':false,'app.update.service.enabled':false};
const browser=await {chromium,firefox}[name].launch(launch);
try{
 const context=await browser.newContext({...browserContextOptions(),viewport:{width:900,height:900}}),page=await context.newPage(),guard=installPrivacyGuard(context,base),errors=[];
 page.on('pageerror',e=>errors.push(e.message));await guard.navigate(page,base);
 await page.evaluate(()=>__ICM_PRECISION_WORKBENCH__.navigate('survey','monthly-review',false));
 const run=page.locator('#runCompleteSurveyBtn');await run.click();
 const status=page.locator('#completeSurveyStatus [role="alert"]');await status.waitFor();
 const observed=await status.evaluate(el=>({text:el.textContent,bg:getComputedStyle(el).backgroundColor,color:getComputedStyle(el).color,border:getComputedStyle(el).borderInlineStartColor,role:el.getAttribute('role')}));
 assert.match(observed.text,/Load fm_rg_assoc.xlsx first/);assert.equal(observed.role,'alert');
 assert.equal(observed.bg,'rgb(255, 240, 239)');assert.equal(observed.border,'rgb(156, 41, 41)');
 assert.equal(await page.evaluate(()=>Boolean(__ICM_WORKBENCH__.survey.batch)),false);
 const root=process.env.ICM_EVIDENCE_DIR||'./test-results';await fs.mkdir(root,{recursive:true});await status.scrollIntoViewIfNeeded();await page.screenshot({path:root+'/invalid-survey-error.png'});await fs.writeFile(root+'/invalid-survey-error.json',JSON.stringify(observed,null,2));
 guard.assertClean();assert.deepEqual(errors,[]);console.log('ACTUAL_OPERATION_ALERT_PASS '+name+' '+JSON.stringify(observed));
}finally{await browser.close();}
