import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {chromium,firefox} from 'playwright';
import {browserLaunchOptions,browserContextOptions} from './browser-environment.mjs';
import {installPrivacyGuard} from './privacy-network.mjs';
import {nativeNetwork} from './network-route-fixture.mjs';

const engine=process.env.ICM_BROWSER||'chromium';
const base=process.env.ICM_BASE_URL||'http://127.0.0.1:8000/';
const browser=await (engine==='firefox'?firefox:chromium).launch(browserLaunchOptions());
const context=await browser.newContext({...browserContextOptions(),acceptDownloads:true,viewport:{width:1440,height:1000}});
const page=await context.newPage(), guard=installPrivacyGuard(context,base,{canaries:['HB-LOCAL-CONTINUATION-TEST','HB-LOCAL-REVISION-1']});
const errors=[];
page.on('pageerror',error=>errors.push(error.message));
const submit=panel=>panel.getByRole('button',{name:'Calculate',exact:true}).click();
const status=(panel,pattern)=>panel.getByRole('status').filter({hasText:pattern}).waitFor({timeout:90000});
async function set(form,values){
  for(const [key,value] of Object.entries(values))await form.locator('[name="'+key+'"]').fill(String(value));
}
async function downloaded(panel){
  const event=page.waitForEvent('download');
  await panel.getByRole('button',{name:'Download calculation CSV'}).click();
  return fs.readFile(await (await event).path(),'utf-8');
}
try{
  await guard.navigate(page,base);
  await page.waitForFunction(()=>window.__ICM_PRECISION_WORKBENCH__?.navigate);
  assert.deepEqual(await page.evaluate(()=>window.__ICM_PRECISION_WORKBENCH__.route()),{workspace:'home',page:'overview'});
  await page.locator('[data-workspace="hydraulics"]').click();
  await page.getByRole('tab',{name:'System curve',exact:true}).click();
  const system=page.locator('#tab-pipe-system');
  const systemForm=system.locator('form');
  await set(systemForm,{static_head_m:-1,flow_m3_s:.05,curve_max_m3_s:.15,diameter_m:.3,length_m:1000,
    darcy_factor:.02,minor_k:2,entrance_k:.5,exit_k:1});
  // Exercise the admitted numeric limit, not a proposed operating lift.
  await set(systemForm,{static_head_m:-100000});
  await submit(system);await status(system,/System curve calculated/);
  const headTicks=await system.locator('.hydraulic-curve text[text-anchor="end"]').allTextContents();
  assert.equal(new Set(headTicks).size,5,'Offset head ticks must remain distinct');
  const fullSpeed=0.15/(Math.PI*0.3**2/4);
  const offsetLoss=(0.02*1000/0.3+3.5)*fullSpeed**2/(2*9.80665);
  headTicks.forEach((label,i)=>assert(Math.abs(Number(label)-(-100000+offsetLoss*i/4))<=0.05,label));
  await set(systemForm,{static_head_m:-1});
  await submit(system);await status(system,/System curve calculated/);
  const sheet=await downloaded(system);
  assert.match(sheet,/Total required head/);assert.match(sheet,/steady-fixed-darcy-v1/);
  const openSheet=system.getByRole('button',{name:'Review calculation sheet',exact:true});
  await openSheet.click();
  const worksheet=system.getByRole('dialog',{name:'Pipe head loss and system curves calculation sheet',exact:true});
  await worksheet.getByText('Calculation engine revision',{exact:true}).waitFor();
  await worksheet.getByText('Pipe loss contributions',{exact:true}).waitFor();
  assert.match(await worksheet.innerText(),/Hstatic.*V²\/\(2g\)/);
  const [sheetDownload]=await Promise.all([page.waitForEvent('download'),
    worksheet.getByRole('button',{name:'Download calculation HTML',exact:true}).click()]);
  assert.equal(sheetDownload.suggestedFilename(),'hydra-pipe-system.html');
  const printSheet=await fs.readFile(await sheetDownload.path(),'utf-8');
  assert.match(printSheet,/Content-Security-Policy/);
  assert.match(printSheet,/Pipe head loss and system curves/);
  assert.match(printSheet,/Total required head \(m\)/);
  assert.match(printSheet,/steady-fixed-darcy-v1/);
  await page.setViewportSize({width:512,height:330});
  const dimensions=await worksheet.evaluate(dialog=>{
    const plot=dialog.querySelector('.hydraulic-curve svg');
    const bounds=plot.getBoundingClientRect();
    const labels=[...plot.querySelectorAll('text')].map(t=>t.getBoundingClientRect());
    return {
      tables:[...dialog.querySelectorAll('.table-wrap')].map(w=>w.scrollWidth-w.clientWidth),
      inside:labels.every(t=>t.left>=bounds.left-1&&t.right<=bounds.right+1&&t.top>=bounds.top-1&&t.bottom<=bounds.bottom+1),
      smallest:Math.min(...labels.map(t=>t.height)),
    };
  });
  assert(dimensions.tables.length>=6&&dimensions.tables.every(extra=>extra<=1),JSON.stringify(dimensions));
  assert(dimensions.inside&&dimensions.smallest>=10,JSON.stringify(dimensions));
  await page.setViewportSize({width:1440,height:1000});
  assert.doesNotMatch(printSheet,/<script\b/);
  if(process.env.ICM_EVIDENCE_DIR){
    await fs.mkdir(process.env.ICM_EVIDENCE_DIR,{recursive:true});
    await worksheet.screenshot({path:process.env.ICM_EVIDENCE_DIR+'/v3-calculation-sheet-'+engine+'.png'});
  }
  await page.evaluate(()=>{
    const open=window.open;
    window.open=(...args)=>{
      const popup=open.apply(window,args);
      if(popup)popup.print=()=>{popup.document.body.dataset.printed='yes';};
      return popup;
    };
  });
  const [printTab]=await Promise.all([context.waitForEvent('page'),
    worksheet.getByRole('button',{name:'Print calculation sheet',exact:true}).click()]);
  await printTab.locator('body[data-printed="yes"]').waitFor({state:'attached'});
  assert.equal(printTab.url(),'about:blank');
  const audit=await printTab.locator('main table').evaluateAll(tables=>tables.map(t=>({
    title:t.caption?.textContent,
    header:[...t.tHead.rows[0].cells].map(c=>c.textContent),
    rows:[...t.tBodies[0].rows].map(row=>[...row.cells].map(c=>c.textContent))
  })));
  const branches=audit.find(t=>t.title==='Pipe loss contributions');
  assert.deepEqual(branches.header,['Stage','Branch','Parameter','Value']);
  const velocity=0.05/(Math.PI*0.3**2/4);
  const loss=(0.02*1000/0.3+2+0.5+1)*velocity**2/(2*9.80665);
  assert(Math.abs(Number(branches.rows.find(r=>r[2]==='Branch head loss (m)')[3])-loss)<1e-12);
  const dutyBasis=audit.find(t=>t.header[0]==='Basis');
  assert(Math.abs(Number(dutyBasis.rows.find(r=>r[0]==='Total required head (m)')[1])-(loss-1))<1e-12);
  const curve=audit.find(t=>t.title==='System curve');
  assert.deepEqual(curve.header,['Curve flow (m³/s)','Curve head (m)']);
  assert.equal(curve.rows.length,41);
  assert.deepEqual(curve.rows[0],['0','-1']);
  curve.rows.forEach(([flow,head],i)=>{
    const q=0.15*i/40;
    const speed=q/(Math.PI*0.3**2/4);
    const expected=-1+(0.02*1000/0.3+3.5)*speed**2/(2*9.80665);
    assert(Math.abs(Number(flow)-q)<1e-15,'Flow at curve point '+i);
    assert(Math.abs(Number(head)-expected)<1e-12,'Head at curve point '+i);
  });
  assert.match(await printTab.locator('main').innerText(),/Total required head \(m\)/);
  if(engine==='chromium'&&process.env.ICM_EVIDENCE_DIR){
    const pdf=await printTab.pdf({preferCSSPageSize:true,path:process.env.ICM_EVIDENCE_DIR+'/v3-calculation-sheet.pdf'});
    assert.equal(pdf.subarray(0,5).toString(),'%PDF-');
  }
  await printTab.close();
  await page.keyboard.press('Escape');await worksheet.waitFor({state:'hidden'});
  assert(await openSheet.evaluate(button=>document.activeElement===button));
  await openSheet.click();
  await worksheet.getByRole('button',{name:'Close',exact:true}).click();
  await worksheet.waitFor({state:'hidden'});
  async function openReports(){
    await page.locator('button[data-workspace="reports"]').click();
    await page.getByRole('tab',{name:'Report generation',exact:true}).click();
    return page.locator('#pwReportBuilderSurface');
  }
  async function openSystem(){
    await page.locator('button[data-workspace="hydraulics"]').click();
    await page.getByRole('tab',{name:'System curve',exact:true}).click();
  }
  const reports=await openReports();
  await reports.getByLabel('Report template',{exact:true}).selectOption('calculations');
  const previewReport=reports.getByRole('button',{name:'Preview assessment report',exact:true});
  await previewReport.click();
  await reports.getByText('Select at least one current calculation sheet.',{exact:false}).waitFor();
  const includedSheets=reports.getByRole('group',{name:'Calculation sheets',exact:true});
  const systemTitle='Pipe head loss and system curves calculation sheet';
  await includedSheets.getByRole('checkbox',{name:systemTitle,exact:true}).check();
  await previewReport.click();
  const reportDialog=reports.getByRole('dialog',{name:'Assessment report preview'});
  const reportFrame=reportDialog.frameLocator('iframe');
  await reportFrame.getByRole('heading',{name:'Hydra Bench — Engineering Calculations',exact:true}).waitFor();
  await reportFrame.getByRole('heading',{name:'Engineering calculation sheets',exact:true}).waitFor();
  await reportFrame.getByRole('heading',{name:systemTitle,exact:true}).waitFor();
  await reportFrame.getByText('Calculation engine revision',{exact:true}).waitFor();
  assert.match(await reportFrame.locator('.report-calculation-sheet').innerText(),/steady-fixed-darcy-v1/);
  if(process.env.ICM_EVIDENCE_DIR)await reportDialog.screenshot({path:process.env.ICM_EVIDENCE_DIR+'/v3-embedded-calculation-sheet-'+engine+'.png'});
  const [embeddedDownload]=await Promise.all([page.waitForEvent('download'),
    reportDialog.getByRole('button',{name:'Download preview',exact:true}).click()]);
  const embedded=await fs.readFile(await embeddedDownload.path(),'utf-8');
  assert.match(embedded,/Engineering calculation sheets/);
  assert.match(embedded,/Calculation engine revision/);
  assert.doesNotMatch(embedded,/Mapped series|Project data context/);
  assert.doesNotMatch(embedded,/<script\b/);
  await reportDialog.getByRole('button',{name:'Close',exact:true}).click();
  await page.getByRole('tab',{name:'Workspace save / restore',exact:true}).click();
  const [settingsDownload]=await Promise.all([page.waitForEvent('download'),
    page.getByRole('button',{name:'Export workspace JSON',exact:true}).click()]);
  const savedReport=await fs.readFile(await settingsDownload.path());
  const savedOptions=JSON.parse(savedReport).report_options;
  assert.equal(savedOptions.include_calculations,true);
  assert.deepEqual(savedOptions.calculation_sheets,['pipeSystemForm']);
  assert(!savedReport.includes('steady-fixed-darcy-v1'));
  await openSystem();
  await system.getByRole('button',{name:'Add row'}).click();
  assert.equal(await system.getByRole('button',{name:'Download calculation CSV'}).isDisabled(),true);
  assert(await openSheet.isDisabled());
  await openReports();
  const staleSheet=includedSheets.getByRole('checkbox',{name:systemTitle+' · calculate again',exact:true});
  assert(await staleSheet.isChecked());
  await previewReport.click();
  await reports.getByText('Refresh or deselect unavailable calculation sheets before generating the report.',{exact:false}).waitFor();
  await staleSheet.uncheck();
  await page.getByRole('tab',{name:'Workspace save / restore',exact:true}).click();
  const [restorePicker]=await Promise.all([page.waitForEvent('filechooser'),
    page.getByRole('button',{name:'Load workspace JSON',exact:true}).click()]);
  await restorePicker.setFiles({name:'synthetic-report-settings.json',mimeType:'application/json',buffer:savedReport});
  await page.waitForFunction(()=>Boolean(window.__ICM_WORKBENCH__.workspaceRestore?.completedAt));
  await openReports();
  assert(await staleSheet.isChecked());
  await staleSheet.uncheck();
  await includedSheets.getByRole('button',{name:'Open hydraulic calculations',exact:true}).click();
  await page.locator('#tab-hydraulics').waitFor();
  await openSystem();
  // Two identical parallel pipes share duty flow but experience the same loss.
  const branchesInput=systemForm.locator('tbody tr');
  await set(branchesInput.nth(1),{stage:1,diameter_m:.3,length_m:1000,darcy_factor:.02,minor_k:2,entrance_k:.5,exit_k:1});
  await submit(system);await status(system,/System curve calculated/);
  const parallelCsv=await downloaded(system);
  await openSheet.click();
  const contributions=worksheet.locator('table').filter({has:page.locator('caption',{hasText:'Pipe loss contributions'})});
  assert.equal(await contributions.locator('tbody').count(),2);
  const parallelRows=await contributions.locator('tbody tr').evaluateAll(rs=>rs.map(r=>[...r.cells].map(c=>c.textContent)));
  const csvLines=parallelCsv.split(/\r?\n/);
  const header=csvLines.findIndex(line=>line.startsWith('"Stage","Branch",'));
  assert(header>=0);
  const cells=line=>line.slice(1,-1).split('","');
  const fields=cells(csvLines[header]).slice(2);
  assert.equal(parallelRows.length,2*fields.length);
  for(const id of ['1','2']){
    const values=cells(csvLines[header+Number(id)]);
    const record=parallelRows.filter(row=>row[1]===id);
    assert.deepEqual(record,fields.map((field,i)=>['1',id,field,values[i+2]]));
    const value=field=>Number(record.find(r=>r[2]===field)[3]);
    assert(Math.abs(value('Flow (m³/s)')-.025)<1e-12);
    assert(Math.abs(value('Branch head loss (m)')-loss/4)<1e-12);
  }
  if(engine==='chromium'&&process.env.ICM_EVIDENCE_DIR){
    const [parallelPrint]=await Promise.all([context.waitForEvent('page'),
      worksheet.getByRole('button',{name:'Print calculation sheet',exact:true}).click()]);
    await parallelPrint.locator('body[data-printed="yes"]').waitFor({state:'attached'});
    await parallelPrint.pdf({preferCSSPageSize:true,path:process.env.ICM_EVIDENCE_DIR+'/parallel.pdf'});
    await parallelPrint.close();
  }
  await worksheet.getByRole('button',{name:'Close',exact:true}).click();
  await system.getByRole('button',{name:'Remove pipe branches row 2',exact:true}).click();
  await page.getByRole('tab',{name:'Pump duty',exact:true}).click();
  const pump=page.locator('#tab-pump-duty'), pumpForm=pump.locator('form');
  await set(pumpForm,{density_kg_m3:1000,efficiency:75});
  await pumpForm.locator('[name=flow]').nth(0).fill('0');
  await pumpForm.locator('[name=head]').nth(0).fill('10');
  await pumpForm.locator('[name=flow]').nth(1).fill('0.2');
  await pumpForm.locator('[name=head]').nth(1).fill('1');
  await submit(pump);await status(pump,/1 supported intersection/);
  const dutyCsv=await downloaded(pump);
  assert.match(dutyCsv,/Hydraulic power \(kW\)/);
  // Intersect H = 10 - 45Q with H = -1 + RQ² independently.
  const resistance=loss/.05**2;
  const dutyFlow=22/(45+Math.sqrt(45**2+44*resistance));
  const dutyHead=10-45*dutyFlow;
  const waterPower=9.80665*dutyFlow*dutyHead;
  await pump.getByRole('button',{name:'Review calculation sheet'}).click();
  const dutyDialog=pump.getByRole('dialog',{name:/calculation sheet/});
  const dutyTable=dutyDialog.locator('table').filter({has:page.locator('caption',{hasText:'Duty point values'})});
  const dutyRows=await dutyTable.locator('tbody tr').evaluateAll(rs=>rs.map(r=>r.cells[2].textContent));
  for(const [i,expected] of [dutyFlow,dutyHead,waterPower,waterPower/.75].entries()){
    assert(Math.abs(Number(dutyRows[i])-expected)<1e-11);
    assert(dutyCsv.includes('"'+dutyRows[i]+'"'));
  }
  assert.equal(await dutyDialog.locator('svg circle').count(),1);
  assert.equal(await dutyDialog.locator('svg polyline[stroke-dasharray="7 4"]').count(),1);
  if(engine==='chromium'&&process.env.ICM_EVIDENCE_DIR){
    const [dutyPrint]=await Promise.all([context.waitForEvent('page'),
      dutyDialog.getByRole('button',{name:'Print calculation sheet',exact:true}).click()]);
    await dutyPrint.locator('body[data-printed="yes"]').waitFor({state:'attached'});
    await dutyPrint.pdf({preferCSSPageSize:true,path:process.env.ICM_EVIDENCE_DIR+'/pump.pdf'});
    await dutyPrint.close();
  }
  await dutyDialog.getByRole('button',{name:'Close',exact:true}).click();
  await pump.getByRole('button',{name:'Edit pipe system'}).click();
  await systemForm.locator('[name=static_head_m]').fill('50');
  await page.getByRole('tab',{name:'Pump duty',exact:true}).click();
  assert.equal(await pump.getByRole('button',{name:'Download calculation CSV'}).isDisabled(),true);
  await submit(pump);await status(pump,/No intersection within/);

  assert.equal(await pump.locator('svg circle').count(),0,'No residual duty marker after a non-intersecting run');
  const importPump=pump.getByRole('button',{name:'Import pump curve CSV',exact:true});
  await importPump.click({timeout:5000});
  const pumpImport=pump.getByRole('dialog',{name:'Review pump curve CSV'});
  const supplyCurve=(text)=>pumpImport.getByLabel('Local pump curve CSV').setInputFiles({name:'synthetic-pump-curve.csv',
    mimeType:'text/csv',buffer:Buffer.from(text)});
  await supplyCurve('Head,Rate\n12,0\n5,"unterminated');
  await status(pumpImport,/Check quoting/);
  assert(await pumpImport.getByRole('button',{name:'Apply curve'}).isDisabled());
  await supplyCurve('Head,Rate\n12,0\n5,720');
  await status(pumpImport,/2 measured points/);
  await pumpImport.getByRole('button',{name:'Cancel'}).click();
  assert.equal(Number(await pumpForm.locator('[name=head]').nth(0).inputValue()),10);
  await importPump.click();
  await supplyCurve('Head,Rate\n12,0\n5,720');
  await status(pumpImport,/2 measured points/);
  await pumpImport.getByLabel('Flow column',{exact:true}).selectOption('1');
  await pumpImport.getByLabel('Head column',{exact:true}).selectOption('0');
  await pumpImport.getByLabel('Flow unit',{exact:true}).selectOption('m³/h');
  await pumpImport.getByLabel('Head unit',{exact:true}).selectOption('ft');
  await pumpImport.getByRole('button',{name:'Apply curve'}).click();
  await pumpImport.waitFor({state:'hidden'});
  assert.equal(Number(await pumpForm.locator('[name=flow]').nth(1).inputValue()),.2);
  assert.equal(Number(await pumpForm.locator('[name=head]').nth(1).inputValue()),1.524);
  await submit(pump);await status(pump,/No intersection within/);
  const pumpAudit=await downloaded(pump);
  assert.match(pumpAudit,/synthetic-pump-curve\.csv/);assert.match(pumpAudit,/Source SHA-256/);
  assert.match(pumpAudit,/System stage/);
  assert.match(pumpAudit,/Pwater = ρgQH/);
  assert.match(pumpAudit,/"Flow source column","Rate","m³\/h"/);
  assert.match(pumpAudit,/"Head source column","Head","ft"/);
  const reviewPump=async()=>{
    await pump.getByRole('button',{name:'Review calculation sheet'}).click();
    const result=await dutyDialog.evaluate(dialog=>({
      marks:dialog.querySelectorAll('svg circle').length,
      tables:Object.fromEntries([...dialog.querySelectorAll('.system-audit table')].map(t=>[
        t.caption?.textContent||'basis',[...t.querySelectorAll('tbody tr')].map(r=>[...r.cells].map(c=>c.textContent))
      ]))
    }));
    await dutyDialog.getByRole('button',{name:'Close',exact:true}).click();
    return result;
  };
  const arrangement=pumpForm.locator('[name=arrangement]');
  for(const mode of ['series','parallel']){
    await arrangement.selectOption(mode);
    await set(pumpForm,{pump_count:2});
    await submit(pump);await status(pump,/No intersection within/);
    const checked=await reviewPump();
    assert.equal(checked.marks,0);
    assert(!checked.tables['Duty point values']);
    const provenance=Object.fromEntries(checked.tables.basis);
    assert.equal(provenance['Flow source column'],'Rate (m³/h)');
    assert.equal(provenance['Head source column'],'Head (ft)');
    assert.equal(provenance['Curve input'],'As imported');
    const raw=[[0,12*.3048],[.2,5*.3048]];
    assert.deepEqual(checked.tables['Single-pump inputs'].map(r=>r.map(Number)),raw);
    assert.deepEqual(checked.tables['Configured pump curve'].map(r=>r.map(Number)),
      raw.map(([q,h])=>mode==='series'?[q,2*h]:[2*q,h]));
  }
  await arrangement.selectOption('single');
  await set(pumpForm,{pump_count:1});
  await pumpForm.locator('[name=head]').nth(1).fill('2');
  await submit(pump);await status(pump,/No intersection within/);
  assert.match(await downloaded(pump),/Edited after import/);

  await pump.getByRole('button',{name:'Edit pipe system'}).click();
  // Choose a rising pump segment whose residual is -R(Q-0.04)(Q-0.10).
  await systemForm.locator('[name=static_head_m]').fill(String(1+resistance*.004));
  await page.getByRole('tab',{name:'Pump duty',exact:true}).click();
  await pumpForm.locator('[name=head]').nth(0).fill('1');
  await pumpForm.locator('[name=head]').nth(1).fill(String(1+.2*.14*resistance));
  await submit(pump);await status(pump,/2 supported intersection/);
  const multiple=await reviewPump();
  assert.equal(multiple.marks,2);
  const roots=multiple.tables['Duty point values'].filter(r=>r[1]==='Flow (m³/s)');
  assert.equal(roots.length,2);
  for(const [i,q] of [.04,.1].entries())assert(Math.abs(Number(roots[i][2])-q)<1e-11);
  assert.deepEqual(multiple.tables['Duty point values'].filter(r=>r[1]==='Local slope indication').map(r=>r[2]),
    ['rising residual','falling residual']);
  await pump.getByRole('button',{name:'Edit pipe system'}).click();
  const friction=systemForm.getByRole('combobox',{name:'Friction method',exact:true});
  await friction.selectOption('calculated',{timeout:5000});
  assert(await systemForm.locator('[name=darcy_factor]').isHidden());
  const referenceRoughnessMm=600*3.7*(10**(-.5/Math.sqrt(.02))-2.51/(900000*Math.sqrt(.02)));
  await set(systemForm,{static_head_m:-2,flow_m3_s:1.5*Math.PI*.6**2/4,curve_max_m3_s:.6,diameter_m:.6,
    length_m:120,roughness_mm:referenceRoughnessMm,viscosity_m2_s:1e-6});
  await submit(system);await status(system,/System curve calculated/);
  const calculated=await downloaded(system);
  const duty=calculated.match(/"Total required head \(m\)","([^"]+)"/);
  assert(Math.abs(Number(duty?.[1])-(-2+7.5*1.5**2/(2*9.80665)))<1e-10);
  for(const expected of [/steady-calculated-darcy-v1/, /Kinematic viscosity/])assert.match(calculated,expected);
  const turbulentRow=calculated.match(/"([\d.]+)","turbulent"\r?\n/);
  assert(Math.abs(Number(turbulentRow?.[1])-900000)<1e-7);
  await set(systemForm,{diameter_m:.01,length_m:2,roughness_mm:0,flow_m3_s:.3*Math.PI*.01**2/4,curve_max_m3_s:.01});
  await submit(system);await status(system,/Duty withheld/);
  const transitionCsv=await downloaded(system);
  assert.match(transitionCsv,/Supported-flow limits/);
  assert.match(transitionCsv,/"Total required head \(m\)",""/);
  await openSheet.click();
  const gapSheet=await worksheet.locator('.system-audit table').evaluateAll(tables=>tables.map(t=>
    [...t.tBodies[0].rows].map(r=>[...r.cells].map(c=>c.textContent))));
  assert.equal(gapSheet.length,2,'No branch result table for unsupported duty');
  assert.equal(gapSheet[0].find(r=>r[0]==='Total required head (m)')[1],'Unavailable');
  const gaps=gapSheet[1].filter(r=>r[1]==='Unavailable');
  assert.equal(gaps.length,1);
  const gapRe=4*Number(gaps[0][0])/(Math.PI*.01*1e-6);
  assert(gapRe>=2000&&gapRe<=4000);
  assert(transitionCsv.includes('"'+gaps[0][0]+'",""'));
  assert.equal(gapSheet[1][0][1],'-2');
  await worksheet.getByRole('button',{name:'Close',exact:true}).click();
  assert(await system.getByRole('img',{name:'System head'}).locator('circle').count()>0);
  await page.getByRole('tab',{name:'Pump duty',exact:true}).click();
  await submit(pump);await status(pump,/Select fixed Darcy friction/);
  await pump.getByRole('button',{name:'Edit pipe system'}).click();
  await friction.selectOption('fixed');
  assert.equal(Number(await systemForm.locator('[name=darcy_factor]').inputValue()),.02);
  assert(await systemForm.locator('[name=roughness_mm]').isHidden());
  assert(await system.getByRole('button',{name:'Download calculation CSV'}).isDisabled());

  await page.getByRole('tab',{name:'Formula A',exact:true}).click();
  const design=page.locator('#tab-formula-a'),form=design.locator('form'),rows=form.locator('tbody tr');
  await form.getByRole('combobox',{name:'Permitting framework',exact:true}).selectOption('england');
  await rows.nth(0).locator('[name=classification]').selectOption('combined');
  await set(rows.nth(0),{id:'Combined-A',population:100,domestic_l_head_day:150,infiltration_l_day:3000,trade_l_day:2000});
  await form.getByRole('button',{name:'Add row'}).click();
  await set(rows.nth(1),{id:'Separate-B',population:50,domestic_l_head_day:120,infiltration_l_day:1000,trade_l_day:500,evidence:'Synthetic storm response review'});
  await rows.nth(1).locator('[name=classification]').selectOption('qualifying-separate');
  await submit(design);
  assert.equal(await design.getByRole('button',{name:'Download calculation CSV'}).isDisabled(),true);
  await rows.nth(1).locator('[name=eligibility_confirmed]').check();
  await submit(design);await status(design,/Retained flow calculated/);
  const formula=await downloaded(design);
  assert.match(formula,/180500/);
  assert.match(formula,/Synthetic storm response review/);
  assert.match(formula,/mixed Formula A/);
  await rows.nth(1).locator('[name=classification]').selectOption('excluded');
  await set(rows.nth(0),{domestic_l_head_day:140,infiltration_l_day:22800,trade_l_day:0});
  await design.getByText('Modelled continuation during spills',{exact:true}).click();
  const includeSimulation=design.getByLabel('Include a modelled continuation review',{exact:true});
  await includeSimulation.check();
  const openSimulation=design.getByRole('button',{name:'Open simulation results',exact:true});
  await openSimulation.click();
  const simulation=page.locator('#tab-simulation-results');
  const loadResults=(name,header,values)=>simulation.getByLabel('Local results CSV').setInputFiles({name,mimeType:'text/csv',
    buffer:Buffer.from([header,',L/s,L/s',...values].join('\n'))});
  await loadResults('synthetic-continuation.csv','Time,00127.1,B.2',[
    '2025-01-01 00:00:00,0,-1','2025-01-01 00:01:00,-2,-1','2025-01-01 00:02:00,-2,#N/A',
    '2025-01-01 00:03:00,-2,1','2025-01-01 00:04:00,-2,-3','2025-01-01 00:05:00,0,-3']);
  await status(simulation,/Preview ready/);
  for(const [label,value] of Object.entries({'Simulation ID':'HB-LOCAL-CONTINUATION-TEST','Model revision':'HB-LOCAL-REVISION-1',
    Scenario:'Baseline',Event:'Reviewed event','Optional missing-value token':'#N/A','Source result attribute':'Reported downstream flow'})){
    await simulation.getByLabel(label,{exact:true}).fill(value);
  }
  await simulation.getByLabel('Asset type').selectOption('link');
  await simulation.getByLabel('Link table').selectOption('conduit');
  await simulation.getByLabel('Result quantity').selectOption('flow');
  await simulation.getByLabel('Link end').selectOption('downstream');
  await simulation.getByLabel('Source unit').selectOption('L/s');
  await simulation.getByLabel('The next record contains units',{exact:true}).check();
  await simulation.getByLabel('The file contains instantaneous samples on the confirmed project clock',{exact:true}).check();
  for(const [mapping,column,id,suffix] of [[1,'2','00127','1'],[2,'3','B','2']]){
    if(mapping===2)await simulation.getByRole('button',{name:'Add mapped column',exact:true}).click();
    await simulation.getByLabel(`Mapping ${mapping} CSV column number`,{exact:true}).fill(column);
    await simulation.getByLabel(`Mapping ${mapping} Node or upstream ID`,{exact:true}).fill(id);
    await simulation.getByLabel(`Mapping ${mapping} Link suffix`,{exact:true}).fill(suffix);
  }
  const indexSimulation=simulation.getByRole('button',{name:'Index simulation results',exact:true});
  await indexSimulation.click();await status(simulation,/6 timestamps indexed for 2 result series/);
  await simulation.getByLabel('Event',{exact:true}).fill('Different event');
  await indexSimulation.click();
  await simulation.locator('#hbResultDetails').getByText('Different event',{exact:false}).waitFor();
  async function returnToFormula(){
    await page.locator('button[data-workspace="hydraulics"]').click();
    await page.getByRole('tab',{name:'Formula A',exact:true}).click();
  }
  await returnToFormula();
  const modelLabel='Baseline · Reviewed event · synthetic-continuation.csv';
  await design.getByLabel('Overflow results source',{exact:true}).selectOption({label:modelLabel});
  const continuationSource=design.getByLabel('Continuation results source',{exact:true});
  assert.equal(await continuationSource.locator('option').count(),2);
  await continuationSource.selectOption({label:modelLabel});
  await design.getByLabel('Filter overflow link IDs',{exact:true}).fill('00127.1');
  await design.getByLabel('Overflow link and end',{exact:true}).selectOption({label:'conduit 00127.1 · downstream'});
  const continuationLink=design.getByLabel('Continuation link and end',{exact:true});
  await continuationLink.selectOption({label:'conduit 00127.1 · downstream'});
  for(const role of ['Overflow','Continuation'])await design.getByLabel(role+' positive direction',{exact:true}).selectOption('-1');
  await design.getByLabel('Review start (project clock)',{exact:true}).fill('2025-01-01T00:00');
  await design.getByLabel('Review end (project clock)',{exact:true}).fill('2025-01-01T00:05');
  await design.getByLabel('Maximum supported sample gap (s)',{exact:true}).fill('180');
  await design.getByLabel('Overflow flow threshold (L/s)',{exact:true}).fill('1');
  await design.getByLabel('Reviewed overflow and continuation locations and basis',{exact:true}).fill('Synthetic receiving branch and signed link-end results');
  const sameRun=design.getByLabel('Both links belong to this assessment point and use the same reviewed run and project clock',{exact:true});
  await sameRun.check();await submit(design);await status(design,/Choose two distinct links/);
  await continuationLink.selectOption({label:'conduit B.2 · downstream'});
  assert(!(await sameRun.isChecked()));
  await sameRun.check();await submit(design);await status(design,/Retained flow calculated/);
  const spillReview=design.getByRole('table',{name:'Modelled continuation during physical spills',exact:true});
  assert.match(await spillReview.getByRole('row',{name:/Evidence coverage/}).innerText(),/partial/);
  assert.match(await spillReview.getByRole('row',{name:/Supported continuation deficit/}).innerText(),/0\.0975/);
  assert.match(await spillReview.getByRole('row',{name:/Supported volume above/}).innerText(),/0\.0375/);
  const spillAudit=await downloaded(design);
  assert.match(spillAudit,/"2025-01-01T00:00:30","2025-01-01T00:04:30","240","120","120"/);
  assert.match(spillAudit,/"Continuation","conduit B\.2 · downstream","Reported downstream flow","L\/s","synthetic-continuation\.csv","[a-f0-9]{64}"/);
  if(process.env.ICM_EVIDENCE_DIR){
    await fs.mkdir(process.env.ICM_EVIDENCE_DIR,{recursive:true});
    await spillReview.screenshot({path:process.env.ICM_EVIDENCE_DIR+'/v3-modelled-continuation-'+engine+'.png'});
  }
  await openSimulation.click();
  await simulation.getByLabel('Filter indexed events',{exact:true}).selectOption('Reviewed event');
  await simulation.getByLabel('Indexed source').selectOption({label:'Baseline · synthetic-continuation.csv'});
  await simulation.getByRole('button',{name:'Remove indexed source',exact:true}).click();
  await returnToFormula();
  assert(await design.getByRole('button',{name:'Download calculation CSV',exact:true}).isDisabled());
  await includeSimulation.uncheck();
  await rows.nth(1).locator('[name=classification]').selectOption('qualifying-separate');
  await rows.nth(1).locator('[name=eligibility_confirmed]').check();
  await set(rows.nth(0),{domestic_l_head_day:150,infiltration_l_day:3000,trade_l_day:2000});
  await set(rows.nth(1),{id:'Combined-A'});
  await submit(design);await status(design,/Catchment IDs must be unique/);
  assert.equal(await design.getByRole('button',{name:'Download calculation CSV'}).isDisabled(),true);
  await form.getByRole('button',{name:'Import catchment CSV'}).click();
  const mapping=design.getByRole('dialog',{name:'Review catchment CSV'});
  await mapping.getByLabel('Catchment CSV').setInputFiles({name:'synthetic-subcatchment.csv',mimeType:'text/csv',
    buffer:Buffer.from('**** hw_subcatchment\nsubcatchment_id,population,Domestic,I,E\n'+
      'UserUnits,,L/head/day,m3/day,L/day\n0012,100,150,3,2000\n0013,#D,120,1,500\n')});
  await mapping.getByRole('status').filter({hasText:/2 catchment/}).waitFor();
  await mapping.getByLabel('Reviewed domestic allowance (L/head/day)').selectOption('2');
  await mapping.getByLabel('Reviewed infiltration (L/day)').selectOption('3');
  await mapping.getByLabel('Reviewed trade (L/day)').selectOption('4');
  await mapping.getByRole('button',{name:'Apply mapped rows'}).click();
  assert.match(await mapping.getByRole('status').innerText(),/Confirm the units/);
  await mapping.getByLabel('I checked mapped units and reviewed daily allowances').check();
  await mapping.getByRole('button',{name:'Apply mapped rows'}).click();
  await mapping.waitFor({state:'hidden'});
  assert.equal(await rows.nth(0).locator('[name=id]').inputValue(),'0012');
  assert.equal(await rows.nth(1).locator('[name=population]').inputValue(),'');
  assert.equal(await rows.nth(1).locator('[name=classification]').inputValue(),'');
  await rows.nth(0).locator('[name=classification]').selectOption('combined');
  await rows.nth(1).locator('[name=classification]').selectOption('qualifying-separate');
  await set(rows.nth(1),{population:50,evidence:'Inherited population reviewed from synthetic source'});
  await rows.nth(1).locator('[name=eligibility_confirmed]').check();
  await submit(design);await status(design,/Retained flow calculated/);
  const importedSheet=await downloaded(design);
  assert.match(importedSheet,/180500/);assert.match(importedSheet,/Source SHA-256/);
  assert.match(importedSheet,/synthetic-subcatchment.csv/);assert.match(importedSheet,/#D/);
  const method=form.getByRole('combobox',{name:'Permitting framework',exact:true});
  await method.selectOption('scotland');
  assert(await design.getByRole('button',{name:'Download calculation CSV'}).isDisabled());
  const basis=form.getByRole('group',{name:'SEPA applicability'});
  await set(basis,{dilution:8,population_equivalent:250,evidence:'Synthetic reviewed inland overflow conditions'});
  for(const name of ['inland','no_interaction','imax_confirmed'])await basis.locator('[name='+name+']').check();
  await submit(design);await status(design,/dilution greater than 8:1/);
  await set(basis,{dilution:9});
  await submit(design);await status(design,/Retained flow calculated/);
  const scotland=await downloaded(design);
  assert.match(scotland,/sepa-scotland-wat-g-058/);assert.match(scotland,/180500/);
  assert.match(scotland,/Maximum infiltration Imax/);
  await basis.locator('[name=simpler_combined]').check();
  await set(basis,{separate_fraction_percent:18,allocation_basis:'Synthetic reviewed drainage allocation'});
  await submit(design);await status(design,/Retained flow calculated/);
  const simplified=await downloaded(design);
  assert.match(simplified,/236500/);assert.match(simplified,/simpler combined equation/);
  if(process.env.ICM_EVIDENCE_DIR){
    await fs.mkdir(process.env.ICM_EVIDENCE_DIR,{recursive:true});
    await design.screenshot({path:process.env.ICM_EVIDENCE_DIR+'/v3-sepa-formula-a-'+engine+'.png'});
  }
  await method.selectOption('england');assert(await basis.isHidden());
  await submit(design);await status(design,/Retained flow calculated/);
  assert.match(await downloaded(design),/180500/);
  const permitBasis=design.getByLabel('Permit and framework applicability evidence',{exact:true});
  await method.selectOption('wales');
  await permitBasis.fill('Reviewed synthetic GN066 applicability');
  await submit(design);await status(design,/Retained flow calculated/);
  const welsh=await downloaded(design);
  assert.match(welsh,/nrw-wales-gn066-v2-2026-07/);assert.match(welsh,/180500/);
  await method.selectOption('ireland');
  assert.equal(await permitBasis.inputValue(),'');
  await permitBasis.fill('Reviewed synthetic combined licence design basis');
  await rows.nth(1).locator('[name=classification]').selectOption('excluded');
  await submit(design);await status(design,/Retained flow calculated/);
  const irish=await downloaded(design);
  assert.match(irish,/ie-doe-epa-swo-section-6-2/);assert.match(irish,/160000/);
  await method.selectOption('documented');
  const project=form.getByRole('group',{name:'Documented additive method'});
  await set(project,{name:'Reviewed synthetic project method',reference:'Permit schedule 2, revision A',
    evidence:'Reviewed applicability for the synthetic case',domestic_factor:2,infiltration_factor:1.2,
    trade_factor:2.5,population_allowance_l_head_day:50});
  await submit(design);await status(design,/Retained flow calculated/);
  const custom=await downloaded(design);
  assert.match(custom,/documented-project-continuation-v1/);assert.match(custom,/43600/);
  assert.match(custom,/Permit schedule 2, revision A/);
  await method.selectOption('england');

  await design.getByRole('button',{name:'Import catchment CSV',exact:true}).click();
  await mapping.getByLabel('Catchment CSV',{exact:true}).setInputFiles({name:'synthetic-native-defaults.csv',mimeType:'text/csv',buffer:Buffer.from(
    '**** hw_subcatchment\nsubcatchment_id,land_use_id,contributing_area,population,connectivity,wastewater_profile,Domestic,I,E,base_flow,additional_foul_flow,trade_profile,trade_flow\n'+
    'UserUnits,,m²,,%,,L/head/day,L/day,L/day,m³/s,L/s,,L/s\n0012,LU-01,25000,,,,125,1500,200,0.012,0.01,1,0.02\n0013,LU-01,30000,0,0,0,150,0,0,0.003,0,1,0')});
  await status(mapping,/2 catchment rows?/);
  await mapping.getByText('Review native land-use defaults',{exact:true}).click();
  const unitsReview=mapping.getByRole('button',{name:'Review ICM defaults',exact:true});
  await mapping.getByLabel('Land-use CSV',{exact:true}).setInputFiles({name:'synthetic-land-use.csv',mimeType:'text/csv',buffer:Buffer.from(
    '**** hw_land_use\nland_use_id,population_density,connectivity,wastewater_profile\nUserUnits,people/ha,%,\nLU-01,80,90,2')});
  await status(mapping,/1 land-use rows available/);
  await mapping.getByLabel('Contributing-area unit',{exact:true}).selectOption('ha');
  await mapping.getByLabel('Population-density unit',{exact:true}).selectOption('people/ha');
  await mapping.getByLabel('Reviewed ICM revision and land-use export basis',{exact:true}).fill('Synthetic matching ICM model revision and native displayed units');
  await unitsReview.click();await status(mapping,/Confirm the supported area unit/);
  await mapping.getByLabel('Contributing-area unit',{exact:true}).selectOption('m²');
  await unitsReview.click();await status(mapping,/Reviewed 2 catchment rows/);
  const nativeDefaults=mapping.getByRole('table',{name:'Proposed ICM defaults',exact:true});
  assert.match(await nativeDefaults.getByRole('row',{name:/0012/}).innerText(),/200 · land use row 4\s+90 · land use row 4\s+2 · land use row 4\s+180/);
  assert.match(await nativeDefaults.getByRole('row',{name:/0013/}).innerText(),/0 · subcatchment row 5\s+0 · subcatchment row 5\s+0 · subcatchment row 5\s+0/);
  await mapping.getByLabel('Use reviewed inherited population for blank native population cells',{exact:true}).check();
  for(const [label,column] of [['Reviewed domestic allowance (L/head/day)','6'],['Reviewed infiltration (L/day)','7'],['Reviewed trade (L/day)','8']]){
    await mapping.getByLabel(label,{exact:true}).selectOption(column);
  }
  await mapping.getByText('Review native Waste Water and Trade Waste events',{exact:true}).click();
  const water='TITLE\nSynthetic wastewater event\nUnits_Concentration,Units_Average_Flow\nmg/l,L/day\nPROFILE_NUMBER,FLOW\n2,160\nDESIGN_PROFILES\nTIME,FLOW\n00:00,2\n';
  const factory='PROFILE_NUMBER,PROFILE_DESCRIPTION,FLOW\n1,Synthetic trade factor,1.25\n';
  const eventUpload=(label,name,text)=>mapping.getByLabel(label,{exact:true}).setInputFiles({name,mimeType:'text/csv',buffer:Buffer.from(text)});
  await eventUpload('Trade Waste event CSV','synthetic-wrong-event.csv',water);
  await status(mapping,/Average-flow units mark a Waste Water event/);
  await mapping.getByRole('button',{name:'Clear event sources',exact:true}).click();
  await status(mapping,/ICM event sources cleared/);
  await eventUpload('Waste Water event CSV','synthetic-wastewater-event.csv',water);
  await status(mapping,/1 fixed Waste Water event profile/);
  await eventUpload('Trade Waste event CSV','synthetic-trade-event.csv',factory);
  await status(mapping,/1 fixed Trade Waste event profile/);
  const reviewLoading=mapping.getByRole('button',{name:'Review nominal ICM loading',exact:true});
  await reviewLoading.click();await status(mapping,/Record the reviewed simulation/);
  await mapping.getByLabel('Reviewed ICM simulation, revision and event basis',{exact:true}).fill('Synthetic shared run and source event basis');
  await mapping.getByLabel('Source additional foul flow unit',{exact:true}).selectOption('L/s');
  await mapping.getByLabel('Source nominal trade flow unit',{exact:true}).selectOption('L/s');
  await mapping.getByLabel('Waste Water per-capita flow unit',{exact:true}).selectOption('m³/day');
  await reviewLoading.click();await status(mapping,/Confirm the per-capita flow unit/);
  await mapping.getByLabel('Waste Water per-capita flow unit',{exact:true}).selectOption('L/day');
  await reviewLoading.click();await status(mapping,/Reviewed nominal ICM loading for 2 catchment/);
  const nominal=mapping.getByRole('table',{name:'Model loading review',exact:true});
  assert.match(await nominal.getByRole('row',{name:/0012/}).innerText(),/180\s+2\s+160\s+864\s+29,?664\s+2,?160/);
  assert.match(await nominal.getByRole('row',{name:/0012/}).innerText(),/recorded legacy scaling factor/);
  await mapping.getByLabel('Use reviewed event per-capita flow as the project domestic allowance',{exact:true}).check();
  await mapping.getByLabel('I checked mapped units and reviewed daily allowances',{exact:true}).check();
  await mapping.getByRole('button',{name:'Apply mapped rows',exact:true}).click();
  await status(mapping,/leave the domestic allowance column unmapped/);
  await mapping.getByLabel('Reviewed domestic allowance (L/head/day)',{exact:true}).selectOption('');
  await mapping.getByRole('button',{name:'Apply mapped rows',exact:true}).click();
  await mapping.waitFor({state:'hidden'});
  for(const [index,expected] of [[0,'200'],[1,'0']]){
    assert.equal(await rows.nth(index).locator('[name=population]').inputValue(),expected);
    await rows.nth(index).locator('[name=classification]').selectOption('combined');
  }
  assert.equal(await rows.nth(0).locator('[name=domestic_l_head_day]').inputValue(),'160');
  assert.equal(await rows.nth(0).locator('[name=infiltration_l_day]').inputValue(),'1500');
  assert.equal(await rows.nth(0).locator('[name=trade_l_day]').inputValue(),'200');
  assert.equal(await rows.nth(1).locator('[name=domestic_l_head_day]').inputValue(),'');
  await rows.nth(1).locator('[name=domestic_l_head_day]').fill('150');
  await submit(design);await status(design,/Retained flow calculated/);
  const inheritedSheet=await downloaded(design);
  assert.match(inheritedSheet,/"Retained flow \(L\/day\)","306100"/);
  assert.match(inheritedSheet,/"Population default applied to source lines","4"/);
  assert.match(inheritedSheet,/"Original subcatchment","base_flow","0.012","m³\/s"/);
  assert.match(inheritedSheet,/"Land-use export","synthetic-land-use\.csv","[a-f0-9]{64}"/);
  assert.match(inheritedSheet,/"ICM event source","domestic","synthetic-wastewater-event\.csv","[a-f0-9]{64}"/);
  assert.match(inheritedSheet,/"Reviewed fixed per-capita unit","L\/day"/);
  assert.match(inheritedSheet,/"Model loading review","4","0012","180","2","160","864","29664","1","1.25","2160"/);

  async function loadNetwork(text,inspect=false){
    await page.locator('button[data-workspace="network"]').click();
    await page.getByRole('tab',{name:'Schematic',exact:true}).click();
    await page.locator('#nsLoadInput').setInputFiles({name:'synthetic-upstream-network.csv',mimeType:'text/csv',buffer:Buffer.from(text)});
    await page.check('#nsContextUnits');await page.click('#nsContextApply');
    try{
      await page.locator('#nsContextApply').waitFor({state:'hidden'});
    }catch(error){
      const contextMessage=await page.locator('#nsContextMessage').textContent();
      throw new Error('Network context did not apply: '+contextMessage,{cause:error});
    }
    if(inspect){
      await page.locator('#nsSvg [data-ns-node="B"]').focus();
      await page.keyboard.press('Enter');
      await page.getByRole('button',{name:'Review Formula A catchments',exact:true}).click();
      await design.waitFor();
      return;
    }
    await page.locator('button[data-workspace="hydraulics"]').click();
    await page.getByRole('tab',{name:'Formula A',exact:true}).click();
  }
  await loadNetwork(nativeNetwork,true);
  await design.getByRole('button',{name:'Import catchment CSV',exact:true}).click();
  const upstream=[['**** hw_subcatchment'],
    ['subcatchment_id','drains_to','node_id','link_suffix','to_subcatchment_id','ground_node','population','Domestic','I','E'],
    ['UserUnits','','','','','','','L/head/day','L/day','L/day'],
    ['C01','Node','00127','','','',100,150,3000,2000],
    ['C02','Node','Z','','','',50,150,3000,2000],
    ['C03','Node','00127','','','Z',40,150,3000,2000],
    ['C04','Node','00127','','','',50,150,3000,2000],
    ['C04','Node','Z','','','',50,150,3000,2000],
    ['C05','Multiple links','','','','',80,150,3000,2000]];
  await mapping.getByLabel('Catchment CSV',{exact:true}).setInputFiles({name:'synthetic-contributing-catchments.csv',mimeType:'text/csv',
    buffer:Buffer.from(upstream.map(row=>row.join(',')).join('\n'))});
  await status(mapping,/6 catchment row/);
  await mapping.getByLabel('Reviewed domestic allowance (L/head/day)').selectOption('7');
  await mapping.getByLabel('Reviewed infiltration (L/day)').selectOption('8');
  await mapping.getByLabel('Reviewed trade (L/day)').selectOption('9');
  await mapping.getByLabel('I checked mapped units and reviewed daily allowances').check();
  await mapping.getByRole('button',{name:'Review network contributions',exact:true}).click();
  assert.equal(await mapping.getByLabel('Assessment asset',{exact:true}).locator('option:checked').textContent(),'Node B');
  await mapping.getByText('Review lateral link report',{exact:true}).click();
  const lateral=()=>mapping.getByLabel('Lateral link report CSV',{exact:true}).setInputFiles({name:'synthetic-lateral-report.csv',mimeType:'text/csv',
    buffer:Buffer.from('Share,Host,Reach,Catchment\n25,00127,1,C05\n75,B,3,C05\n')});
  await lateral();await status(mapping,/2 reported lateral paths/);
  await mapping.getByRole('button',{name:'Trace reviewed drainage',exact:true}).click();
  await status(mapping,/Map distinct lateral columns and confirm/);
  await mapping.getByRole('button',{name:'Remove lateral link report',exact:true}).click();
  await status(mapping,/Lateral link report removed/);
  await lateral();await status(mapping,/2 reported lateral paths/);
  for(const [label,column] of [['Lateral catchment ID','3'],['Lateral receiving upstream node','1'],
    ['Lateral receiving link suffix','2'],['Reported lateral weight','0'],['Reported weight unit','percent']])
    await mapping.getByLabel(label,{exact:true}).selectOption(column);
  await mapping.getByLabel('Lateral report revision and review note',{exact:true}).fill('Synthetic revision with full native grid');
  await mapping.getByLabel('I checked the report revision and included the complete lateral grids',{exact:true}).check();
  await mapping.getByRole('button',{name:'Trace reviewed drainage',exact:true}).click();
  await status(mapping,/1 candidate · 1 disconnected · 2 ambiguous · 2 duplicate/);
  await mapping.getByText('Reported lateral paths',{exact:true}).click();
  await mapping.getByText('00127.1 · 0.25 · Candidate',{exact:false}).waitFor();
  await mapping.getByText('B.3 · 0.75 · Disconnected',{exact:false}).waitFor();
  await mapping.getByRole('button',{name:'Apply mapped rows',exact:true}).click();
  await status(mapping,/Review the decision and evidence/);
  await mapping.getByLabel('Catchment source row 4 Decision',{exact:true}).selectOption('include');
  for(const [label,value] of [['Population',50],['Infiltration',25],['Trade',80]]){
    await mapping.getByLabel('Catchment source row 4 '+label+' share (%)',{exact:true}).fill(String(value));
  }
  await mapping.getByLabel('Catchment source row 4 Evidence',{exact:true}).fill('Synthetic reviewed separate contribution shares');
  for(const line of [5,6,7,8]){
    await mapping.getByLabel('Catchment source row '+line+' Decision',{exact:true}).selectOption('exclude');
    await mapping.getByLabel('Catchment source row '+line+' Evidence',{exact:true}).fill('Excluded in the synthetic case');
  }
  await mapping.getByLabel('Catchment source row 9 Decision',{exact:true}).selectOption('include');
  const dividedPopulation=mapping.getByLabel('Catchment source row 9 Population share (%)',{exact:true});
  assert.equal(await dividedPopulation.inputValue(),'');
  await dividedPopulation.fill('25');
  await mapping.getByLabel('Catchment source row 9 Infiltration share (%)',{exact:true}).fill('0');
  await mapping.getByLabel('Catchment source row 9 Trade share (%)',{exact:true}).fill('10');
  await mapping.getByLabel('Catchment source row 9 Evidence',{exact:true}).fill('Three independent allowances reviewed against the source paths');
  await mapping.getByRole('button',{name:'Apply mapped rows',exact:true}).click();
  await mapping.waitFor({state:'hidden'});
  assert.equal(await rows.nth(0).locator('[name=population]').inputValue(),'50');
  assert.equal(await rows.nth(0).locator('[name=infiltration_l_day]').inputValue(),'750');
  assert.equal(await rows.nth(0).locator('[name=trade_l_day]').inputValue(),'1600');
  assert.equal(await rows.count(),5);
  assert.equal(await rows.nth(4).locator('[name=population]').inputValue(),'20');
  await rows.nth(0).locator('[name=classification]').selectOption('combined');
  await rows.nth(4).locator('[name=classification]').selectOption('combined');
  await submit(design);await status(design,/Retained flow calculated/);
  const allocated=await downloaded(design);
  assert.match(allocated,/"Retained flow \(L\/day\)","111850"/);
  assert.match(allocated,/"Assessment asset","Node B"/);
  assert.match(allocated,/"Candidate","Nominal topology reaches the selected assessment asset.*","include","50","25","80"/);
  assert.match(allocated,/"C03","Ambiguous","Review the separate groundwater destination/);
  assert.match(allocated,/"Reviewed lateral path","C05","2","00127","1","0.25","Candidate"/);
  assert.match(allocated,/"Reviewed lateral path","C05","3","B","3","0.75","Disconnected"/);
  await design.getByText('Sensitivity and comparisons',{exact:true}).click();
  await design.getByLabel('Sensitivity per input (%)',{exact:true}).fill('10');
  await design.getByLabel('Permit pass-forward flow (L/s)',{exact:true}).fill('0.9');
  await design.getByLabel('Permit source and assessed conditions',{exact:true}).fill('Synthetic permit schedule and matching location');
  await design.getByRole('button',{name:'Load conduit choices',exact:true}).click();
  await status(design,/eligible circular conduits/);
  await design.getByLabel('Compare an eligible native conduit',{exact:true}).selectOption({label:'00127.1'});
  assert(await design.getByLabel('Pipe trial kinematic viscosity (m²/s)',{exact:true}).isVisible());
  await submit(design);await status(design,/Retained flow calculated/);
  const continuationReview=await downloaded(design);
  assert.match(continuationReview,/"Population","101280","122420"/);
  assert.match(continuationReview,/"Permit pass-forward flow","0.9","-0.394[\d]+","below screening flow"/);
  assert.match(continuationReview,/"Pipe capacity · 00127.1","288.09[\d]+","[\d.]+","at or above screening flow"/);
  assert.match(continuationReview,/"Source conduit","00127.1"/);
  await loadNetwork(nativeNetwork.replace('00127,B,1,CIRC,100','00127,B,1,CIRC,110'));
  assert(await design.getByRole('button',{name:'Download calculation CSV',exact:true}).isDisabled());
  await submit(design);await status(design,/source lengths differ/);
  await loadNetwork(nativeNetwork.replace('00127,B,1,CIRC','00127,C,1,CIRC'));
  assert(await design.getByRole('button',{name:'Download calculation CSV',exact:true}).isDisabled());
  await submit(design);await status(design,/Network topology changed/);

  await page.getByRole('tab',{name:'Treatment flows',exact:true}).click();
  const treatment=page.locator('#tab-design-treatment'),treatmentForm=treatment.locator('form');
  await treatment.getByLabel('Treatment framework',{exact:true}).selectOption('sepa');
  await set(treatmentForm,{population:100,domestic_l_head_day:150,infiltration_dwf_l_day:2000,infiltration_max_l_day:6000,
    trade_l_day:4000,evidence:'Synthetic separately reviewed dry-weather and maximum infiltration'});
  await submit(treatment);await status(treatment,/DWF and full treatment flows calculated/);
  const treatmentSheet=await downloaded(treatment);
  assert.match(treatmentSheet,/wat-g-065/);assert.match(treatmentSheet,/"21000"/);assert.match(treatmentSheet,/"63000"/);
  if(process.env.ICM_EVIDENCE_DIR)await treatment.screenshot({path:process.env.ICM_EVIDENCE_DIR+'/v3-sepa-treatment-'+engine+'.png'});
  await set(treatmentForm,{infiltration_max_l_day:1000});
  await submit(treatment);await status(treatment,/Maximum infiltration must be at least/);
  await treatment.getByLabel('Treatment framework',{exact:true}).selectOption('england');
  const seasonal=treatment.getByLabel('Review different winter and summer populations or allowances',{exact:true});
  assert(await seasonal.isVisible());
  await seasonal.check();
  await set(treatmentForm,{population:100,domestic_l_head_day:150,infiltration_dwf_l_day:2500,infiltration_max_l_day:12000,
    trade_l_day:1000,summer_population:150,summer_domestic_l_head_day:150,summer_infiltration_dwf_l_day:2500,
    summer_infiltration_max_l_day:4000,summer_trade_l_day:1000,summer_evidence:'Reviewed synthetic summer allowances'});
  await submit(treatment);await status(treatment,/Governing EA FFT calculated for summer/);
  const seasonalSheet=await downloaded(treatment);
  assert.match(seasonalSheet,/"Governing FFT \(L\/day\)","74500"/);
  assert.match(seasonalSheet,/"Winter evidence"/);
  assert.match(seasonalSheet,/"Summer evidence","Reviewed synthetic summer allowances"/);
  await seasonal.uncheck();assert(await treatmentForm.locator('[name=summer_population]').isHidden());
  await submit(treatment);await status(treatment,/Governing EA FFT calculated for annual/);
  assert.match(await downloaded(treatment),/"Governing FFT \(L\/day\)","60000"/);

  await page.getByRole('tab',{name:'Peak foul flow',exact:true}).click();
  const loading=page.locator('#tab-design-foul'),loadingForm=loading.locator('form');
  await set(loadingForm,{population:400,domestic_l_head_day:150,commercial_l_day:5500,infiltration_l_day:12000,
    trade_l_day:2000,domestic_factor:6,commercial_factor:3.5,trade_factor:3,evidence:'Synthetic reviewed new wastewater network assumptions'});
  await loading.getByLabel('I reviewed the new-network foul loading basis and the distinct inputs',{exact:true}).check();
  await submit(loading);await status(loading,/Reviewed peak foul flow calculated/);
  const loadSheet=await downloaded(loading);
  assert.match(loadSheet,/"Design foul flow \(L\/day\)","397250"/);
  assert.match(loadSheet,/"Peaked commercial domestic \(L\/day\)","19250"/);
  assert.match(loadSheet,/uisce-eireann-cds-5030-03-rev3-2025-eq1-v1/);

  await page.getByRole('tab',{name:'Velocity and shear',exact:true}).click();
  const section=page.locator('#tab-section-check'),sectionForm=section.locator('form');
  await set(sectionForm,{diameter_m:.6,depth_m:.3,flow_m3_s:.15,minimum_velocity_m_s:.75,energy_gradient:.005,
    evidence:'Synthetic uniform open section and reviewed project criterion'});
  await submit(section);await status(section,/Circular gravity section reviewed/);
  assert.match(await downloaded(section),/"Mean boundary shear \(Pa\)",""/);
  await section.getByLabel('Steady uniform flow and the energy gradient are reviewed for mean shear',{exact:true}).check();
  await submit(section);await status(section,/Circular gravity section reviewed/);
  const sectionSheet=await downloaded(section);
  const shear=sectionSheet.match(/"Mean boundary shear \(Pa\)","([^"]+)"/);
  assert(Math.abs(Number(shear?.[1])-7.3549875)<1e-10);
  assert.match(sectionSheet,/"Project velocity screen","meets threshold"/);
  await set(sectionForm,{depth_m:0});
  await submit(section);await status(section,/dry section cannot convey/);
  assert(await section.getByRole('button',{name:'Download calculation CSV',exact:true}).isDisabled());

  await page.getByRole('tab',{name:'Pipe capacity',exact:true}).click();
  assert.equal(await page.locator('#pipeCapacityForm').isVisible(),true);
  assert.deepEqual(errors,[]);
  guard.assertClean();
  console.log('HYDRAULIC_DESIGN_PASS '+engine);
}finally{await browser.close();}
