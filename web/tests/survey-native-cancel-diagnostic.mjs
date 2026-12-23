// Diagnostic of actual native cancellation as implemented, not the desired redesign.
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
const browser = await { chromium, firefox }[browserName].launch(
  browserLaunchOptions(),
);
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
  const started=Date.now();await page.locator('#runCompleteSurveyBtn').click();
  await page.waitForFunction(()=>engine.active?.message?.name==='professional_survey_batch_result'&&document.getElementById('globalOperationCancel')?.disabled===false,null,{timeout:120000});
  const before=await page.evaluate(()=>({active:engine.queueSnapshot(),title:document.getElementById('globalOperationTitle').textContent,detail:document.getElementById('globalOperationDetail').textContent,bar:document.getElementById('globalOperationBar').className,sourceCount:[...state.files.values()].filter(x=>x.status==='ready').length,hasBatch:Boolean(__ICM_WORKBENCH__.survey.batch)}));
  verify('actual native batch is active',before.active.running?.label,'professional_survey_batch_result');
  verify('before first result, no committed batch',before.hasBatch,false);
  verify('five authoritative sources before cancellation',before.sourceCount,5);
  await page.evaluate(()=>{const item=[...state.files.values()].find(x=>x.displayName==='FM01.fdv');window.__cancelDiagnosticQueueOutcome='waiting';engine.call('series_data',{path:item.virtualPath,column:'flow',max_points:10}).then(()=>window.__cancelDiagnosticQueueOutcome='resolved',e=>window.__cancelDiagnosticQueueOutcome=String(e.message));});
  await page.waitForFunction(()=>engine.queueSnapshot().waiting.some(x=>x.label==='series_data'));
  const queued=await page.evaluate(()=>engine.queueSnapshot());await page.screenshot({path:root+'/running-native-batch.png'});
  const beforeClick=Date.now();await page.locator('#globalOperationCancel').click();
  await page.waitForFunction(()=>window.__cancelDiagnosticQueueOutcome!=='waiting',null,{timeout:30000});
  const mid=await page.evaluate(()=>({title:document.getElementById('globalOperationTitle').textContent,detail:document.getElementById('globalOperationDetail').textContent,queuedOutcome:window.__cancelDiagnosticQueueOutcome,queue:engine.queueSnapshot(),hasBatch:Boolean(__ICM_WORKBENCH__.survey.batch),openDialogs:[...document.querySelectorAll('dialog[open]')].length}));
  verify('currently queued separate job rejected by global cancel',/cancelled|restarting/.test(mid.queuedOutcome),true);
  verify('no intermediate native batch committed',mid.hasBatch,false);
  verify('current UI does not show confirmation sheet',mid.openDialogs,0);
  await page.screenshot({path:root+'/restoring-after-cancel.png'});
  await page.waitForFunction(()=>engine.ready&&!document.body.classList.contains('operation-busy')&&!document.getElementById('runCompleteSurveyBtn').disabled,null,{timeout:coldWaitMs});
  const after=await page.evaluate(()=>({title:document.getElementById('completeSurveyStatus').textContent,sourceCount:[...state.files.values()].filter(x=>x.status==='ready').length,hasBatch:Boolean(__ICM_WORKBENCH__.survey.batch),fresh:__ICM_WORKBENCH__.surveyFresh('complete'),queue:engine.queueSnapshot()}));
  verify('five ready sources restored',after.sourceCount,5);verify('no cancelled result current',after.fresh,false);verify('no cancelled result committed',after.hasBatch,false);await noPopup('Cancelled batch');
  await page.screenshot({path:root+'/cancelled-settled.png'});
  await fs.writeFile(root+'/cancel-native-actual.json',JSON.stringify({before,queued,mid,after,elapsedBeforeCancelMs:beforeClick-started,recoveryElapsedMs:Date.now()-beforeClick},null,2));
  guard.assertClean();assert.deepEqual(errors,[]);assert.deepEqual(failures,[]);console.log('CURRENT_NATIVE_CANCEL_DIAGNOSTIC_PASS '+browserName);
}finally{await browser.close();}
