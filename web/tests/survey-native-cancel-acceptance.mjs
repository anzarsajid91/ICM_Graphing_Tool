// Actual native cancel UI acceptance: atomic result, global scope, explicit confirmation and honest settle.
// All data, workbook, calculations and dated review operations are actual browser-local synthetic fixtures.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { chromium, firefox } from "playwright";
import {
  browserLaunchOptions,
  browserContextOptions,
} from "./browser-environment.mjs";
import { installPrivacyGuard } from "./privacy-network.mjs";
import { writeEvidence } from "./evidence-output.mjs";
import XLSX from "../vendor/sheetjs-0.20.3/xlsx.full.min.js";
const base = process.env.ICM_BASE_URL || "http://127.0.0.1:8008/";
const browserName = process.env.ICM_BROWSER || "chromium";
const coldWaitMs=Number(process.env.ICM_COLD_WAIT_MS||240000);
const launch=browserLaunchOptions();if(browserName==='firefox')launch.firefoxUserPrefs={'app.update.enabled':false,'app.update.auto':false,'app.update.background.enabled':false,'app.update.service.enabled':false};
const browser = await { chromium, firefox }[browserName].launch(launch);
const outcomes = [];
const failures=[];
const verify=(name,actual,expected)=>{const pass=actual===expected;console.log(JSON.stringify({name,actual,expected,pass}));if(!pass)failures.push(name);};
const record = (route, control, expected, observed) => {
  outcomes.push({
    route: "survey/" + route,
    control,
    status: "PASS",
    expected,
    observed,
  });
  console.log(
    "SURVEY_PROCESS_PASS " + browserName + " " + route + " " + control,
  );
};
try {
  const context = await browser.newContext({
    ...browserContextOptions(),
    acceptDownloads: true,
    viewport: { width: 1440, height: 1000 },
  });
  const guard = installPrivacyGuard(context, base),
    page = await context.newPage(),
    errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await guard.navigate(page, base);
  await page.waitForFunction(() => window.__ICM_WORKBENCH__?.workflow26);
  assert.equal(
    await page.locator('meta[name="icm-build-sha"]').getAttribute("content"),
    process.env.GITHUB_SHA,
  );
  const noPopup=async label=>{
    const before=context.pages().length;
    const result=await page.evaluate(async()=>{
      let opened=0,original=window.open;
      window.open=function(...args){opened++;return original.apply(this,args)};
      try{await window.__ICM_WORKBENCH__.workflow26.exportMonthlyPdf();return {opened,error:null};}
      catch(error){return {opened,error:String(error.message)};}
      finally{window.open=original;}
    });
    verify(label+' rejects',Boolean(result.error),true);
    verify(label+' no popup',result.opened,0);
    for(const extra of context.pages().slice(before))await extra.close();
  };
  await noPopup('Before run');
  await page.locator('.pw-primary-nav [data-workspace="data"]').click();
  const count = 2016,
    upstream = Array.from({ length: count + 1 }, (_, i) =>
      Number((0.1 + 0.01 * Math.sin((2 * Math.PI * i) / 288)).toFixed(6)),
    );
  const expectedUp = upstream
    .slice(1)
    .reduce((sum, value, i) => sum + (upstream[i] + value) * 150, 0);
  const fdv = (name, multiplier) => ({
    name: name + ".fdv",
    mimeType: "text/plain",
    buffer: Buffer.from(
      "**IDENTIFIER: 1," +
        name +
        "\n**FIELD: 3,FLOW,DEPTH,VELOCITY\n**UNITS: 3,m3/s,m,m/s\n**CONSTANTS: 2,START,INTERVAL\n*CSTART\n2601050000 5\n*CEND\n" +
        upstream
          .map(
            (flow, i) =>
              (flow * multiplier).toFixed(6) +
              " " +
              (0.25 + 0.025 * Math.sin((2 * Math.PI * i) / 288) + (i>=2*288&&i%288>=100&&i%288<136?0.15:0)).toFixed(6) +
              " " +
              (0.5 + 0.12 * Math.cos((2 * Math.PI * i) / 288) + (i>=2*288&&i%288>=100&&i%288<136?0.20:0)).toFixed(6),
          )
          .join("\n") +
        "\n",
    ),
  });
  // Retain two genuinely dry antecedent days before the first event so the
  // positive qualification fixture has full dry 24 h DWF plus 12 h rainfall support.
  const rain = {
    name: "RG01.R",
    mimeType: "text/plain",
    buffer: Buffer.from(
      "**FIELD: 1,RAINFALL\n**UNITS: 1,mm/h\n*CSTART\n2601050000 2601120000 5\n*CEND\n" +
        Array.from({ length: count }, (_, i) =>
          i >= 2 * 288 && i < 6 * 288 && i % 288 >= 96 && i % 288 < 120 ? "12" : "0",
        ).join(" ") +
        "\n",
    ),
  };
  await page.setInputFiles("#fileInput", [
    fdv("FM01", 1),
    fdv("FM02", 1),
    fdv("FM03", 2),
    rain,
    {...rain,name:"RG02.R",buffer:Buffer.from(rain.buffer.toString().replace(/ 12(?= |\n)/g," 10"))},
  ]);
  await page.waitForFunction(
    () =>
      state.files.size === 5 &&
      [...state.files.values()].every((file) => file.status === "ready") &&
      !document.body.classList.contains("operation-busy"),
    null,
    { timeout: coldWaitMs },
  );
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    book,
    XLSX.utils.aoa_to_sheet([
      ["FDV_Name", "RG", "Pipe Diameter (mm)", "Upstream Trace"],
      ["FM03", "RG02", 600, "FM01, FM02"],
      ["FM01", "RG01", 450, ""],
      ["FM02", "RG01", 450, ""],
    ]),
    "Associations",
  );
  await page.setInputFiles("#assocFileInput", {
    name: "fm_rg_assoc.xlsx",
    mimeType:
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: Buffer.from(XLSX.write(book, { type: "array", bookType: "xlsx" })),
  });
  await page.waitForFunction(
    () =>
      window.__ICM_WORKBENCH__.survey.association?.records?.length === 3 &&
      !document.body.classList.contains("operation-busy"),
    null,
    { timeout: 90000 },
  );
  const navigate = async (route) => {
    await page.evaluate(
      (route) =>
        window.__ICM_PRECISION_WORKBENCH__.navigate("survey", route, false),
      route,
    );
  };



  await navigate('monthly-review');
  await page.evaluate(()=>{const panel=document.getElementById('completeSurveyPanel');if(panel.classList.contains('tool-collapsed'))panel.querySelector('.tool-collapse-toggle').click();});
  const root=process.env.ICM_EVIDENCE_DIR||'./test-results';await fs.mkdir(root,{recursive:true});
  const sourceSnapshot=()=>page.evaluate(()=>[...state.files.values()].map(f=>({id:f.id,hash:f.hash,status:f.status})));
  const sources=await sourceSnapshot();
  const runBtn=page.locator('#runCompleteSurveyBtn'),cancelBtn=page.locator('#globalOperationCancel');
  const start=async()=>{
    await runBtn.click();
    await page.waitForFunction(()=>engine.active?.message?.name==='professional_survey_batch_result'&&!document.getElementById('globalOperationCancel').disabled,null,{timeout:120000});
    return page.evaluate(()=>engine.queueSnapshot().running.id);
  };
  const activeId=await start();
  const overlay=page.locator('#globalOperation');
  await overlay.locator('#globalOperationElapsed').waitFor();
  verify('running title uses human operation label',/complete survey/i.test(await overlay.locator('#globalOperationTitle').textContent()),true);
  verify('running visual detail contains no internal bridge name',!/professional_survey_batch_result|analysis-\d+/.test(await overlay.innerText()),true);
  verify('running elapsed display is explicit',/Elapsed \d+:\d{2}/.test(await overlay.locator('#globalOperationElapsed').innerText()),true);
  await page.evaluate(()=>{const item=[...state.files.values()].find(x=>x.displayName==='FM01.fdv');window.__cancelAcceptanceQueueOutcome='waiting';engine.call('series_data',{path:item.virtualPath,column:'flow',max_points:10}).then(()=>window.__cancelAcceptanceQueueOutcome='resolved',e=>window.__cancelAcceptanceQueueOutcome=String(e.message));});
  await page.waitForFunction(()=>engine.queueSnapshot().waiting.some(x=>x.label==='series_data'));
  await page.waitForFunction(()=>document.getElementById('globalOperationDetail').textContent.includes('1 waiting'));
  verify('header queue summary matches actual waiting job',/1 waiting/.test(await overlay.locator('#globalOperationDetail').innerText()),true);
  await page.screenshot({path:root+'/running.png'});
  await cancelBtn.click();const sheet=page.getByRole('dialog',{name:'Cancel running and queued analysis'});
  await sheet.waitFor();
  verify('confirmation explains global scope',/1 waiting|1 queued/.test(await sheet.innerText()),true);
  verify('confirmation names pending source import consequences',/pending source import/i.test(await sheet.innerText()),true);
  verify('confirmation promises no partial results',/No partial results/i.test(await sheet.innerText()),true);
  verify('keep running is default focused option',await sheet.evaluate(el=>document.activeElement?.textContent.trim()),'Keep running');
  await page.screenshot({path:root+'/confirm.png'});
  await sheet.getByRole('button',{name:'Keep running',exact:true}).click();
  verify('keep running closes confirmation',await sheet.isVisible(),false);
  verify('keep running keeps original active analysis',await page.evaluate(()=>engine.queueSnapshot().running.id),activeId);
  verify('keep running returns focus to cancel action',await page.evaluate(()=>document.activeElement.id),'globalOperationCancel');
  await cancelBtn.click();await sheet.waitFor();const beforeClick=Date.now();
  await sheet.getByRole('button',{name:'Cancel all',exact:true}).click();
  await page.waitForFunction(()=>window.__cancelAcceptanceQueueOutcome!=='waiting',null,{timeout:30000});
  verify('separate queued job cancellation explained and honoured',await page.evaluate(()=>/worker is restarting/.test(window.__cancelAcceptanceQueueOutcome)),true);
  verify('no first-run partial native result committed',await page.evaluate(()=>Boolean(__ICM_WORKBENCH__.survey.batch)),false);
  verify('run disabled during worker restoration',await runBtn.isDisabled()||await runBtn.getAttribute('aria-disabled')==='true',true);
  verify('restoring status distinct from failure',/Restoring|Cancelling|Restarting|Stopping previous/i.test(await overlay.innerText()),true);
  verify('restoring progress does not imply percentage',await overlay.locator('#globalOperationBar').evaluate(el=>el.classList.contains('indeterminate')),true);
  verify('no monthly export enabled during restoration',await page.locator('#surveyMonthlyPdfBtn').isDisabled(),true);
  await page.screenshot({path:root+'/restoring.png'});
  await page.waitForFunction(()=>engine.ready&&!document.body.classList.contains('operation-busy')&&!document.getElementById('runCompleteSurveyBtn').disabled,null,{timeout:coldWaitMs});
  const recoveryMs=Date.now()-beforeClick;
  const recoveryPhases=await page.evaluate(()=>__ICM_WORKBENCH__.lastOperationRecovery);
  verify('recovery phase timings present and nonnegative',recoveryPhases?.phases?.every(x=>Number.isFinite(x.elapsed_ms)&&x.elapsed_ms>=0),true);
  verify('recovery phase sequence is terminate boot sources interpretations',JSON.stringify(recoveryPhases?.phases.map(x=>x.phase)),JSON.stringify(['terminate','boot','sources','interpretations']));
  verify('exact five source timings measured',recoveryPhases?.sources?.filter(x=>x.restored&&Number.isFinite(x.elapsed_ms)).length,5);
  verify('recovery measured elapsed is positive',recoveryPhases?.elapsed_ms>0,true);
  verify('no result monthly export is actually disabled',await page.locator('#surveyMonthlyPdfBtn').isDisabled(),true);
  verify('all five authoritative ready sources restored exactly',JSON.stringify(await sourceSnapshot()),JSON.stringify(sources));
  verify('settled state has no new current result',await page.evaluate(()=>__ICM_WORKBENCH__.surveyFresh('complete')),false);
  const status=page.locator('#completeSurveyStatus');
  verify('settled status honestly states cancelled and no new results',/Run cancelled.*No new results/i.test(await status.innerText()),true);
  verify('settled status no longer claims worker restarting',!/worker is restarting|Operation failed/i.test(await status.innerText()),true);
  verify('settled cancellation uses non-error non-success status style',await status.locator('.operation-cancelled[role="status"]').count(),1);
  await noPopup('Cancelled batch');await page.screenshot({path:root+'/settled.png'});
  const firstState=await status.innerText();
  // Re-run after restoration; real independent full-source native reference.
  await start();
  await page.waitForFunction(()=>__ICM_WORKBENCH__.surveyFresh('complete')&&!document.body.classList.contains('operation-busy'),null,{timeout:coldWaitMs});
  const calculated=await page.evaluate(()=>{const wb=__ICM_WORKBENCH__,balance=wb.survey.balance.rows[0];return {downstream:balance.downstream_volume_m3,upstream:balance.upstream_sum_m3,signature:wb.survey.batchSignature,rows:wb.survey.batch.monitors.map(m=>m.status)};});
  verify('rerun independent 120960 m3 downstream',Math.abs(calculated.downstream-2*expectedUp)<1e-7,true);
  verify('rerun independent 120960 m3 upstream',Math.abs(calculated.upstream-2*expectedUp)<1e-7,true);
  verify('rerun retains actual complete source mapping',calculated.rows.every(r=>r==='complete'),true);
  await page.screenshot({path:root+'/rerun-current.png'});
  const priorScope=[];
  if(process.env.ICM_CANCEL_PRIOR_SCOPE==='1'){
    // A changed method makes the existing completed batch stale. Cancelling
    // a replacement must not promote old raw data; restore the exact prior
    // inputs, then cancel a true uncached re-run to verify Current retention.
    await page.evaluate(()=>{let d=document.getElementById('surveyPopulation').closest('details');while(d){d.open=true;d=d.parentElement?.closest('details');}});
    const population=page.locator('#surveyPopulation'),original=await population.inputValue();
    const cancelAndReturn=async label=>{
      const id=await start();await cancelBtn.click();await sheet.waitFor();await sheet.getByRole('button',{name:'Cancel all',exact:true}).click();
      await page.waitForFunction(()=>engine.ready&&!document.body.classList.contains('operation-busy')&&!document.getElementById('runCompleteSurveyBtn').disabled,null,{timeout:coldWaitMs});
      const result=await page.evaluate(()=>({signature:__ICM_WORKBENCH__.survey.batchSignature,fresh:__ICM_WORKBENCH__.surveyFresh('complete'),status:document.getElementById('completeSurveyStatus').textContent}));
      priorScope.push({label,id,...result});await page.screenshot({path:root+'/'+label+'.png'});return result;
    };
    await population.selectOption(original==='over50'?'under50':'over50');
    verify('changed scope immediately stales previous native batch',await page.evaluate(()=>__ICM_WORKBENCH__.surveyFresh('complete')),false);
    const stale=await cancelAndReturn('changed-scope-cancelled');
    verify('changed scope cancel preserves exact prior result signature',stale.signature,calculated.signature);
    verify('changed scope cancel does not promote stale result',stale.fresh,false);
    verify('changed scope cancel explicitly names stale result',/Previous assessment is Stale/.test(stale.status),true);
    await noPopup('Changed scope cancelled');
    await population.selectOption(original);
    verify('return to identical inputs restores exact prior current scope',await page.evaluate(()=>__ICM_WORKBENCH__.surveyFresh('complete')),true);
    const current=await cancelAndReturn('same-scope-cancelled');
    verify('same scope cancel retains exact prior native result signature',current.signature,calculated.signature);
    verify('same scope cancel retains current result',current.fresh,true);
    verify('same scope cancel explicitly names prior Current result',/Previous assessment remains Current/.test(current.status),true);
  }
  await fs.writeFile(root+'/native-cancel-actual.json',JSON.stringify({sources,firstState,recoveryMs,recoveryPhases,calculated,priorScope},null,2));
  guard.assertClean();assert.deepEqual(errors,[]);assert.deepEqual(failures,[]);console.log('NATIVE_CANCEL_ACCEPTANCE_PASS '+browserName);
}finally{await browser.close();}
