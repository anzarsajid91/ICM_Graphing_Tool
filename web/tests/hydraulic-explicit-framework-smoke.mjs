// Fresh jurisdiction and catchment classification must be explicitly chosen;
// numerical worker calculations and exports must not use a default silently.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {chromium,firefox} from 'playwright';
import {browserLaunchOptions,browserContextOptions} from './browser-environment.mjs';
import {installPrivacyGuard} from './privacy-network.mjs';
const engine=process.env.ICM_BROWSER||'chromium',base=process.env.ICM_BASE_URL||'http://127.0.0.1:8161/';
const browser=await {chromium,firefox}[engine].launch(browserLaunchOptions()),failures=[];
const verify=(name,actual,expected)=>{const pass=Object.is(actual,expected);console.log(JSON.stringify({name,actual,expected,pass}));if(!pass)failures.push(name);};
try{
 const context=await browser.newContext({...browserContextOptions(),viewport:{width:1440,height:1000},acceptDownloads:true});
 const page=await context.newPage(),guard=installPrivacyGuard(context,base),errors=[];
 page.on('pageerror',e=>errors.push(e.message));await guard.navigate(page,base);
 const route=(w,s)=>page.evaluate(([w,s])=>__ICM_PRECISION_WORKBENCH__.navigate(w,s,true),[w,s]);
 await route('hydraulics','formula-a');
 const formula=page.locator('#tab-formula-a'),framework=formula.getByLabel('Permitting framework',{exact:true}),classification=formula.locator('tbody tr').first().locator('[name=classification]');
 await framework.waitFor();verify('fresh Formula A jurisdiction not preselected',await framework.inputValue(),'');verify('fresh catchment classification not preselected',await classification.inputValue(),'');
 const fill=async(parent,values)=>{for(const [name,value]of Object.entries(values))await parent.locator('[name="'+name+'"]').fill(String(value));};
 const row=formula.locator('tbody tr').first();
 await fill(row,{id:'Synthetic-A',population:100,domestic_l_head_day:150,infiltration_l_day:3000,trade_l_day:2000});
 const exportButton=panel=>panel.getByRole('button',{name:'Download calculation CSV'});
 const click=panel=>panel.getByRole('button',{name:'Calculate',exact:true}).click();
 const storage=panel=>panel.getByRole('status').first();
 // If defaults silently selected the form is valid and the real worker runs.
 await click(formula);await page.waitForFunction(()=>!document.querySelector('#designFlowForm button[type=submit]').disabled,null,{timeout:120000});
 verify('no explicit basis means no authoritative Formula A export',await exportButton(formula).isDisabled(),true);
 await framework.selectOption('england');await classification.selectOption('combined');
 await click(formula);await storage(formula).filter({hasText:/Retained flow calculated/}).waitFor({timeout:120000});
 const read=async panel=>{const p=page.waitForEvent('download');await exportButton(panel).click();return fs.readFile(await (await p).path(),'utf8');};
 const formulaCsv=await read(formula);verify('explicit England combined export records authoritative method',/ea-england-formula-a/.test(formulaCsv),true);
 verify('actual Formula A explicit combined independent value',/"Retained flow \(L\/day\)"[^\r\n]*"160000"/.test(formulaCsv),true);
 await classification.selectOption('');verify('clearing classification invalidates prior Formula A CSV',await exportButton(formula).isDisabled(),true);
 await route('hydraulics','treatment-flow');
 const treatment=page.locator('#tab-design-treatment'),treatFramework=treatment.getByLabel('Treatment framework',{exact:true});
 await treatFramework.waitFor();verify('fresh treatment jurisdiction not preselected',await treatFramework.inputValue(),'');
 await fill(treatment,{population:100,domestic_l_head_day:150,infiltration_dwf_l_day:2000,infiltration_max_l_day:6000,trade_l_day:4000,evidence:'Synthetic separately reviewed allowance basis'});
 await click(treatment);await page.waitForFunction(()=>!document.querySelector('#sepaTreatmentForm button[type=submit]').disabled,null,{timeout:120000});
 verify('no explicit treatment jurisdiction means no authoritative export',await exportButton(treatment).isDisabled(),true);
 await treatFramework.selectOption('sepa');await click(treatment);await storage(treatment).filter({hasText:/DWF and full treatment flows calculated/}).waitFor({timeout:120000});
 const treatmentCsv=await read(treatment);verify('explicit SEPA DWF and FFT matches 21000 and 63000',treatmentCsv.includes('"21000"')&&treatmentCsv.includes('"63000"'),true);
 const root=process.env.ICM_EVIDENCE_DIR||'./test-results';await fs.mkdir(root,{recursive:true});await fs.writeFile(root+'/formula-explicit.csv',formulaCsv);await fs.writeFile(root+'/treatment-explicit.csv',treatmentCsv);await page.screenshot({path:root+'/treatment-explicit.png'});
 assert.deepEqual(errors,[]);guard.assertClean();assert.deepEqual(failures,[]);console.log('HYDRAULIC_EXPLICIT_FRAMEWORK_PASS '+engine);
}finally{await browser.close();}
