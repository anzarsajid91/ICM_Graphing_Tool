// Synthetic local sources; deterministic redraw at the exact UI boundary
// while a genuine duplicate review is open. No application imports mocked.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {chromium,firefox} from 'playwright';
import {browserLaunchOptions,browserContextOptions} from './browser-environment.mjs';
import {installPrivacyGuard} from './privacy-network.mjs';
const base=process.env.ICM_BASE_URL||'http://127.0.0.1:8192/';
const browserName=process.env.ICM_BROWSER||'chromium';
const browser=await {chromium,firefox}[browserName].launch(browserLaunchOptions());
const failures=[];
const verify=(name,actual,expected)=>{const pass=Object.is(actual,expected);console.log(JSON.stringify({name,actual,expected,pass}));if(!pass)failures.push(name);};
const reason='Synthetic separate reviewed context, not an implied matching asset.';
const txt='Timestamp,Flow (m3/s)\n2026-01-05T00:00:00,0.1\n2026-01-05T00:05:00,0.2\n2026-01-05T00:10:00,0.3\n';
try{
  const context=await browser.newContext({...browserContextOptions(),viewport:{width:1440,height:1000}});
  const page=await context.newPage(),errors=[],guard=installPrivacyGuard(context,base);
  page.on('pageerror',error=>errors.push(error.message));await guard.navigate(page,base);
  await page.locator('.pw-primary-nav [data-workspace="data"]').click();
  const files=[{name:'FM-Observed.csv',mimeType:'text/csv',buffer:Buffer.from(txt)},{name:'FM-Alias.csv',mimeType:'text/csv',buffer:Buffer.from(txt)}];
  await page.setInputFiles('#fileInput',files);
  await page.waitForFunction(()=>__ICM_WORKBENCH__.stateSummary().readyFiles===1&&[...state.files.values()].some(x=>x.displayName==='FM-Alias.csv'&&x.status==='duplicate'),null,{timeout:480000});
  const alias=await page.evaluate(()=>[...state.files.values()].find(x=>x.displayName==='FM-Alias.csv').id);
  const row=page.locator('[data-source-id="'+alias+'"]'),input=row.getByLabel('Distinct source context',{exact:true});
  await row.getByText('Review duplicate',{exact:true}).click();
  await input.fill(reason);
  await input.evaluate(el=>{el.focus();el.setSelectionRange(10,18);});
  const read=()=>page.evaluate(id=>{
    const item=state.files.get(id),node=[...document.querySelectorAll('#poolBody [data-source-id]')].find(r=>r.dataset.sourceId===id);
    const field=node.querySelector('[data-duplicate-reason]');
    return {open:node.querySelector('details').open,value:field.value,focused:document.activeElement===field,start:field.selectionStart,end:field.selectionEnd,status:item.status,assignable:allSeries().some(x=>x.item.id===id)};
  },alias);
  const before=await read();
  // Production code rerenders the entire table as other imported sources finish
  // parsing. Force that exact callback synchronously to make the regression
  // deterministic rather than depending on file/engine scheduling.
  await page.evaluate(()=>renderPool());
  const after=await read();
  verify('open duplicate review survives source pool redraw',after.open,true);
  verify('unsubmitted reason survives exact-row redraw',after.value,reason);
  verify('focus retained during redraw',after.focused,true);
  verify('start of selected text preserved',after.start,10);
  verify('end of selected text preserved',after.end,18);
  verify('redraw cannot declare a source',after.status,'duplicate');
  verify('redraw cannot make alias assignable',after.assignable,false);
  if(!after.open)await row.getByText('Review duplicate',{exact:true}).click();
  if(await input.inputValue()!==reason)await input.fill(reason);
  await row.getByRole('button',{name:'Declare distinct source',exact:true}).click();
  await page.waitForFunction(id=>state.files.get(id)?.status==='ready',alias,{timeout:480000});
  const final=await page.evaluate(id=>({status:state.files.get(id).status,declaredReason:state.files.get(id).duplicateReview?.reason,assignable:allSeries().some(x=>x.item.id===id)}),alias);
  verify('only explicit declaration activates alias',final.status,'ready');
  verify('explicit exact context retained',final.declaredReason,reason);
  verify('declared alias becomes assignable',final.assignable,true);
  const root=process.env.ICM_EVIDENCE_DIR||'./test-results';await fs.mkdir(root,{recursive:true});
  await fs.writeFile(root+'/duplicate-review-rerender.json',JSON.stringify({before,after,final},null,2));
  await page.screenshot({path:root+'/duplicate-review-rerender.png'});
  assert.deepEqual(errors,[]);guard.assertClean();assert.deepEqual(failures,[]);
  console.log('DUPLICATE_REVIEW_RERENDER_PASS '+browserName);
}finally{await browser.close();}
