// Real native run and real source reload; controlled restore fault injection verifies failure/retry UI.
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
    viewport: { width: Number(process.env.ICM_VIEWPORT_WIDTH||1440), height: Number(process.env.ICM_VIEWPORT_HEIGHT||1000) },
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
  const sources=await sourceSnapshot();await page.locator('#runCompleteSurveyBtn').click();
  await page.waitForFunction(()=>engine.active?.message?.name==='professional_survey_batch_result',null,{timeout:120000});
  // Inject ONLY the restart failure after real active worker termination.
  // This does not substitute an engineering result. Retry uses the real
  // original restart function and restores real sources.
  await page.evaluate(()=>{window.__realRestart=engine.restart;engine.restart=async function(){this.terminate('Operation cancelled; analysis worker is restarting.');throw new Error('Synthetic worker restore failure');};});
  await page.locator('#globalOperationCancel').press('Enter');
  const confirmation=page.getByRole('dialog',{name:'Cancel running and queued analysis'});
  verify('keyboard cancellation defaults to Keep running',await confirmation.evaluate(el=>document.activeElement?.textContent.trim()),'Keep running');
  await confirmation.getByRole('button',{name:'Cancel all'}).press('Enter');
  await page.waitForFunction(()=>__ICM_WORKBENCH__.status==='failed'&&document.getElementById('engineRetryBtn'),null,{timeout:30000});
  const status=page.locator('#completeSurveyStatus');
  verify('failed recovery announces retry instruction',/Worker recovery failed.*Retry Python/.test(await status.innerText()),true);
  verify('failed recovery leaves native run disabled',await page.locator('#runCompleteSurveyBtn').isDisabled(),true);
  verify('failed recovery preserves five source identities',JSON.stringify(await sourceSnapshot()),JSON.stringify(sources));
  verify('failed recovery offers header retry',await page.locator('#engineRetryBtn').isEnabled(),true);
  const inline=status.getByRole('button',{name:'Retry Python',exact:true});
  verify('failed recovery offers inline retry',await inline.isEnabled(),true);
  verify('contextual focus moves to local Retry',await inline.evaluate(el=>document.activeElement===el),true);
  verify('engine header is plain human status',await page.locator('#engineStatusHeadline').innerText(),'Engine restart failed — sources not yet restored');
  verify('raw diagnostic is in closed disclosure',await page.locator('.engine-error-detail').evaluate(el=>!el.open&&el.textContent.includes('Synthetic worker restore failure')),true);
  verify('failed trace outcome explicitly failed',await page.evaluate(()=>__ICM_WORKBENCH__.lastOperationRecovery?.outcome),'failed');
  verify('failed recovery no monthly export enabled',await page.locator('#surveyMonthlyPdfBtn').isDisabled(),true);
  await page.screenshot({path:root+'/restore-failed.png'});
  await page.evaluate(()=>{engine.restart=window.__realRestart;});
  if(process.env.ICM_PARTIAL_RESTORE==='1'){
    await page.evaluate(()=>{
      const item=[...state.files.values()].find(x=>x.displayName==='FM02.fdv');window.__failedSourceId=item.id;
      window.__realRecoveryCall=engine.call;
      engine.call=async function(name,args,...rest){
        if(name==='parse_source'&&args.path===item.virtualPath)throw Error('Synthetic single-source parse rejection during real restore');
        return window.__realRecoveryCall.call(this,name,args,...rest);
      };
    });
    await inline.press('Enter');
    await page.waitForFunction(()=>__ICM_WORKBENCH__.lastOperationRecovery?.outcome==='partial'&&!document.body.classList.contains('operation-restoring'),null,{timeout:coldWaitMs});
    const partial=await page.evaluate(()=>({trace:__ICM_WORKBENCH__.lastOperationRecovery,failed:state.files.get(window.__failedSourceId)?.status,ready:__ICM_WORKBENCH__.stateSummary().readyFiles}));
    verify('partial recovery keeps one failed identity explicit',partial.failed,'error');
    verify('partial recovery restores exactly four sources',partial.ready,4);
    verify('partial recovery outcome not complete',partial.trace.outcome,'partial');
    verify('partial header does not claim all sources ready',await page.locator('#engineStatusHeadline').innerText(),'Analysis worker ready — some sources not restored');
    verify('partial recovery local retry remains available',await inline.isEnabled(),true);
    verify('partial recovery no monthly export',await page.locator('#surveyMonthlyPdfBtn').isDisabled(),true);
    await noPopup('Partial recovery cannot export monthly assessment');
    await fs.writeFile(root+'/partial-recovery.json',JSON.stringify(partial,null,2));
    await page.screenshot({path:root+'/partial-recovery.png'});
    await page.evaluate(()=>{engine.call=window.__realRecoveryCall;});
  }
  await inline.press('Enter');
  await page.waitForFunction(()=>engine.ready&&__ICM_WORKBENCH__.status==='ready'&&!document.body.classList.contains('operation-busy')&&!document.getElementById('runCompleteSurveyBtn').disabled,null,{timeout:coldWaitMs});
  verify('keyboard retry returns focus to originating run',await page.evaluate(()=>document.activeElement?.id),'runCompleteSurveyBtn');
  verify('successful retry preserves exact source identities',JSON.stringify(await sourceSnapshot()),JSON.stringify(sources));
  verify('successful retry clears stale restore failure banner',!/Worker recovery failed|Retry Python/i.test(await status.innerText()),true);
  verify('successful retry reports cancelled run and no new result',/Run cancelled.*No new results/i.test(await status.innerText()),true);
  const recoveryTrace=await page.evaluate(()=>__ICM_WORKBENCH__.lastOperationRecovery);
  verify('retry phase names reflect real source processing',JSON.stringify(recoveryTrace?.phases.map(x=>x.phase)),JSON.stringify(['terminate','boot','sources','interpretations']));
  verify('manual retry records 5 actual restored sources',recoveryTrace?.restored,5);
  verify('manual retry records 5 per-source timings',recoveryTrace?.sources.filter(x=>x.restored&&Number.isFinite(x.elapsed_ms)).length,5);
  verify('post-retry no result monthly export disabled',await page.locator('#surveyMonthlyPdfBtn').isDisabled(),true);
  verify('successful retry still has no partial result',await page.evaluate(()=>Boolean(__ICM_WORKBENCH__.survey.batch)),false);
  await noPopup('Retry restored without completed batch');await page.screenshot({path:root+'/restore-retried.png'});
  await fs.writeFile(root+'/recovery-fault-actual.json',JSON.stringify({sources,recoveryTrace,status:await status.innerText(),ready:await page.evaluate(()=>engine.ready)},null,2));
  guard.assertClean();assert.deepEqual(errors,[]);assert.deepEqual(failures,[]);console.log('RECOVERY_FAULT_UI_PASS '+browserName);
}finally{await browser.close();}
