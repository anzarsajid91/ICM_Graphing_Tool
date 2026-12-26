// R6 discovery of actual rendered controls on all registered empty routes.
// Does not treat visual enabled state or a handler rejection as tool sign-off.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {chromium} from 'playwright';
import {browserLaunchOptions,browserContextOptions} from './browser-environment.mjs';
import {installPrivacyGuard} from './privacy-network.mjs';
const base=process.env.ICM_BASE_URL||'http://127.0.0.1:8059/',root=process.env.ICM_EVIDENCE_DIR||'./test-results';
const browser=await chromium.launch(browserLaunchOptions());
try{
 const context=await browser.newContext({...browserContextOptions(),viewport:{width:900,height:900},acceptDownloads:true});
 const guard=installPrivacyGuard(context,base),page=await context.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));await guard.navigate(page,base);
 await page.waitForFunction(()=>window.__ICM_PRECISION_WORKBENCH__?.routes);
 assert(process.env.GITHUB_SHA,'Run against an explicitly named pinned build');
 assert.equal(await page.locator('meta[name=icm-build-sha]').getAttribute('content'),process.env.GITHUB_SHA);
 const routes=await page.evaluate(()=>Object.entries(__ICM_PRECISION_WORKBENCH__.routes).flatMap(([workspace,r])=>Object.keys(r.pages).map(sub=>[workspace,sub])));
 const outcomes=[];await fs.mkdir(root,{recursive:true});
 const stateFor=async()=>page.evaluate(()=>{
   const visible=el=>el.getClientRects().length>0&&getComputedStyle(el).visibility!=='hidden';
   const controls=[...document.querySelectorAll('button,input[type=button],input[type=submit],a[download]')].filter(el=>visible(el));
   return controls.map(el=>({id:el.id||null,label:(el.getAttribute('aria-label')||el.innerText||el.value||el.title||'').trim(),disabled:!!el.disabled,ariaDisabled:el.getAttribute('aria-disabled'),tabIndex:el.tabIndex,title:el.title||null,describedBy:(el.getAttribute('aria-describedby')||'').split(/\s+/).filter(Boolean).map(id=>document.getElementById(id)?.textContent.trim()).filter(Boolean),section:el.closest('section,article,.card')?.querySelector('h2,h3,h4')?.innerText||null}));
 });
 for(const [w,p] of routes){
  await page.evaluate(([w,p])=>__ICM_PRECISION_WORKBENCH__.navigate(w,p,false),[w,p]);
  await page.waitForFunction(([w,p])=>{const wb=__ICM_PRECISION_WORKBENCH__,r=wb.route(),root=wb.routes[w].pages[p].root?.();return r.workspace===w&&r.page===p&&root?.isConnected&&root.getClientRects().length>0&&!Array.from(root.querySelectorAll('.pw-empty-state')).some(x=>/^Opening .*…$/.test(x.textContent));},[w,p],{timeout:45000});
  const state=await stateFor();
  const consequential=state.filter(x=>/calculate|run |export|download|print|preview|copy point|review csv/i.test(x.label));
  outcomes.push({route:w+'/'+p,controlCount:state.length,consequential,sourceCount:await page.evaluate(()=>__ICM_WORKBENCH__.stateSummary().files)});
  console.log('EMPTY_ROUTE_CENSUS '+w+'/'+p+' '+consequential.length);
  await fs.writeFile(root+'/empty-route-census.json',JSON.stringify(outcomes,null,2));
 }
 // Revisit exact representative routes and capture real 900px visual state.
 for(const [w,p] of [['survey','monthly-review'],['spills','assessment'],['graphs','matrix'],['detriment','flooding'],['reports','report-generation']]){
  await page.evaluate(([w,p])=>__ICM_PRECISION_WORKBENCH__.navigate(w,p,false),[w,p]);await page.screenshot({path:root+'/'+w+'-'+p+'.png'});
 }
 assert.equal(outcomes.length,routes.length);assert.deepEqual(errors,[]);guard.assertClean();
 console.log('EMPTY_CONTROL_CENSUS_PASS '+outcomes.length+' registered routes; discovery only');
}finally{await browser.close();}
