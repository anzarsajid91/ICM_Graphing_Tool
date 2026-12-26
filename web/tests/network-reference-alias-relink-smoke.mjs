// Actual Data linking inspector references: an explicit alias is distinct
// from its canonical same-byte source; exact reason reattachment vs rename.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {chromium,firefox} from 'playwright';
import {browserLaunchOptions,browserContextOptions} from './browser-environment.mjs';
import {installPrivacyGuard} from './privacy-network.mjs';
const engine=process.env.ICM_BROWSER||'chromium',base=process.env.ICM_BASE_URL||'http://127.0.0.1:8146/';
const browser=await {chromium,firefox}[engine].launch(browserLaunchOptions()),failures=[];
const check=(name,actual,expected)=>{const pass=Object.is(actual,expected);console.log(JSON.stringify({name,actual,expected,pass}));if(!pass)failures.push(name);};
try{
 const context=await browser.newContext({...browserContextOptions(),viewport:{width:1440,height:1000},acceptDownloads:true});
 const page=await context.newPage(),guard=installPrivacyGuard(context,base),errors=[];
 page.on('pageerror',e=>errors.push(e.message));await guard.navigate(page,base);
 const route=(w,s)=>page.evaluate(([w,s])=>__ICM_PRECISION_WORKBENCH__.navigate(w,s,true),[w,s]);
 const bytes=Buffer.from('timestamp,Depth (m)\n2025-01-01T00:00:00,0\n2025-01-01T00:05:00,1\n2025-01-01T00:10:00,0\n');
 const contextReason='Synthetic reference context intentionally distinct despite identical samples';
 const wait=()=>page.waitForFunction(()=>!document.body.classList.contains('operation-busy')&&![...state.files.values()].some(x=>['reading','preview-ready','waiting-engine','validating','restoring'].includes(x.status)),null,{timeout:180000});
 const add=async names=>{await route('data','time-series');await page.setInputFiles('#fileInput',names.map(name=>({name,mimeType:'text/csv',buffer:bytes})));await wait();};
 const id=async name=>page.evaluate(name=>[...state.files.values()].find(x=>x.displayName===name)?.id,name);
 const declare=async(name,reason)=>{const key=await id(name),row=page.locator('[data-source-id="'+key+'"]');await row.getByText('Review duplicate',{exact:true}).click();await row.getByLabel('Distinct source context').fill(reason);await row.getByRole('button',{name:'Declare distinct source'}).click();await page.waitForFunction(key=>state.files.get(key)?.status==='ready',key,{timeout:120000});return key;};
 const remove=async name=>{await route('data','time-series');const key=await id(name);await page.locator('[data-source-remove="'+key+'"]').click();await page.waitForFunction(key=>!state.files.has(key),key);};
 await add(['Reference-Original.csv','Reference-Declared.csv']);await declare('Reference-Declared.csv',contextReason);
 await route('spills','network');await page.waitForSelector('#nsEdit');await page.click('#nsEdit');await page.click('#nsAddAsset');
 const n=await page.evaluate(()=>ICMNetworkSchematic.snapshot().nodes[0].id);
 await page.click('#nsEdit');
 const reopen=async()=>{await route('spills','network');if(!await page.locator('#nsPopup').isVisible())await page.locator('[data-ns-node="'+n+'"] [data-ns-frame]').click();await page.getByRole('tab',{name:'Data linking',exact:true}).click();};
 await reopen();
 const link=async name=>{await page.getByLabel('Reference source',{exact:true}).selectOption(await id(name));await page.getByLabel('Reference channel',{exact:true}).selectOption({label:'Depth (m)'});await page.getByRole('button',{name:'Link time series',exact:true}).click();};
 const referenceText=name=>page.locator('#nsInspectorPanel li').filter({hasText:name}).innerText();
 await link('Reference-Original.csv');await link('Reference-Declared.csv');
 const saved=await page.evaluate(()=>ICMNetworkSchematic.snapshot());
 check('two exact distinct references retained',saved.nodes[0].seriesLinks?.length,2);
 check('alias declaration retained in reference metadata',saved.nodes[0].seriesLinks.find(l=>l.sourceName==='Reference-Declared.csv')?.duplicate_review?.reason,contextReason);
 check('both initial references ready',/Source ready/.test(await referenceText('Reference-Original.csv'))&&/Source ready/.test(await referenceText('Reference-Declared.csv')),true);
 await remove('Reference-Declared.csv');await reopen();check('missing alias does not fall back to canonical',/Reload matching file/.test(await referenceText('Reference-Declared.csv')),true);
 await page.evaluate(saved=>ICMNetworkSchematic.restore(saved),saved);await reopen();check('saved alias remains missing after restore',/Reload matching file/.test(await referenceText('Reference-Declared.csv')),true);
 await add(['Reference-Declared.csv']);await reopen();check('unreviewed reimport does not satisfy exact alias reference',/Reload matching file/.test(await referenceText('Reference-Declared.csv')),true);
 await route('data','time-series');await declare('Reference-Declared.csv','Different declared interpretation');await reopen();check('different explicit context does not satisfy original reference',/Reload matching file/.test(await referenceText('Reference-Declared.csv')),true);
 await remove('Reference-Declared.csv');await add(['Reference-Declared.csv']);await declare('Reference-Declared.csv',contextReason);await reopen();check('same explicit context reattachment satisfies original reference',/Source ready/.test(await referenceText('Reference-Declared.csv')),true);
 // Canonical unique rename: remove both contexts, upload exactly the same
 // bytes once under a new name; canonical link rematches but alias never does.
 await remove('Reference-Declared.csv');await remove('Reference-Original.csv');await add(['Reference-Renamed.csv']);await reopen();
 check('unique canonical rename retains canonical reference',/Source ready/.test(await referenceText('Reference-Original.csv')),true);
 check('canonical rename does not satisfy declared alias',/Reload matching file/.test(await referenceText('Reference-Declared.csv')),true);
 const root=process.env.ICM_EVIDENCE_DIR||'./test-results';await fs.mkdir(root,{recursive:true});await fs.writeFile(root+'/saved-references.json',JSON.stringify(saved,null,2));await page.screenshot({path:root+'/reference-reattach.png'});
 assert.deepEqual(errors,[]);guard.assertClean();assert.deepEqual(failures,[]);console.log('NETWORK_REFERENCE_ALIAS_RELINK_PASS '+engine);
}finally{await browser.close();}
