// Actual previously captured synthetic evidence in both revision cards.
// Verify meaningful two-side layout and narrow stacking, no horizontal
// viewport overflow and keyboard-ready controls; no numerical retesting.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {chromium,firefox} from 'playwright';
import {browserLaunchOptions,browserContextOptions} from './browser-environment.mjs';
import {installPrivacyGuard} from './privacy-network.mjs';
const engine=process.env.ICM_BROWSER||'chromium',base=process.env.ICM_BASE_URL||'http://127.0.0.1:8155/';
const browser=await {chromium,firefox}[engine].launch(browserLaunchOptions()),failures=[];
const verify=(name,actual,expected)=>{const pass=Object.is(actual,expected);console.log(JSON.stringify({name,actual,expected,pass}));if(!pass)failures.push(name);};
try{
 const context=await browser.newContext({...browserContextOptions(),viewport:{width:1440,height:1000},acceptDownloads:true});
 const page=await context.newPage(),guard=installPrivacyGuard(context,base),errors=[];
 page.on('pageerror',e=>errors.push(e.message));await guard.navigate(page,base);
 await page.locator('button[data-workspace="reports"]').click();await page.getByRole('tab',{name:'Revision comparison',exact:true}).click();
 const rev=page.locator('#tab-assessment-revision'),status=rev.locator('#hbAssessmentStatus');
 // Use the exact validated U51 emitted snapshot. No customer data.
 const a=await fs.readFile('../hb-coordination/p0-storage-rev-source-green/storage-a.json'),b=await fs.readFile('../hb-coordination/p0-storage-rev-source-green/storage-b.json');
 await rev.getByLabel('Open baseline snapshot',{exact:true}).setInputFiles({name:'baseline-storage.json',mimeType:'application/json',buffer:a});
 await status.filter({hasText:/Baseline snapshot opened locally/}).waitFor();
 await rev.getByLabel('Open proposed snapshot',{exact:true}).setInputFiles({name:'proposed-storage.json',mimeType:'application/json',buffer:b});
 await status.filter({hasText:/Proposed snapshot opened locally/}).waitFor();
 await rev.getByRole('button',{name:'Compare assessment snapshots',exact:true}).click();
 const root=process.env.ICM_EVIDENCE_DIR||'./test-results';await fs.mkdir(root,{recursive:true});
 const read=()=>page.evaluate(()=>{
  const e=document.querySelector('#hbAssessmentSides'),r=e.getBoundingClientRect(),cards=[...e.children].map(x=>{const c=x.getBoundingClientRect();return {left:c.left,right:c.right,top:c.top,bottom:c.bottom,width:c.width,height:c.height};});
  return {viewport:innerWidth,documentWidth:document.documentElement.clientWidth,scrollWidth:document.documentElement.scrollWidth,container:r.width,cards,grid:getComputedStyle(e).gridTemplateColumns};
 });
 const sizes=[];
 for(const width of [1440,1024,768]){
  await page.setViewportSize({width,height:1000});const state=await read();sizes.push(state);
  console.log('ACTUAL_REVISION_LAYOUT',JSON.stringify(state));
  const [left,right]=state.cards;
  if(width>=1024){verify('two comparison cards fill the usable width at '+width,(left.width+right.width)/state.container>=.9,true);verify('equal comparison cards use same row at '+width,Math.abs(left.top-right.top)<2&&Math.abs(left.width-right.width)<2,true);}
  else{verify('revision cards stack at '+width,right.top>=left.bottom-1,true);}
  verify('no horizontal viewport overflow at '+width,state.scrollWidth<=state.documentWidth+1,true);
  await page.locator('#hbAssessmentSides').scrollIntoViewIfNeeded();await page.screenshot({path:root+'/revision-layout-'+width+'.png'});
 }
 const button=rev.getByRole('button',{name:'Capture baseline',exact:true});await button.focus();verify('capture button keyboard focus usable',await button.evaluate(x=>x===document.activeElement),true);
 await fs.writeFile(root+'/revision-layout-geometry.json',JSON.stringify(sizes,null,2));
 assert.deepEqual(errors,[]);guard.assertClean();assert.deepEqual(failures,[]);console.log('REVISION_LAYOUT_RESPONSIVE_PASS '+engine);
}finally{await browser.close();}
