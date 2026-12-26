// Normal synthetic FDV/R/workbook imports and actual complete/balance engines.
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
      0.1,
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
              (0.2 + 0.02 * Math.sin((2 * Math.PI * i) / 288)).toFixed(6) +
              " " +
              (0.5 + 0.02 * Math.cos((2 * Math.PI * i) / 288)).toFixed(6),
          )
          .join("\n") +
        "\n",
    ),
  });
  const rain = {
    name: "RG01.R",
    mimeType: "text/plain",
    buffer: Buffer.from(
      "**FIELD: 1,RAINFALL\n**UNITS: 1,mm/h\n*CSTART\n2601050000 2601120000 5\n*CEND\n" +
        Array.from({ length: count }, (_, i) =>
          i % 288 >= 96 && i % 288 < 120 ? "12" : "0",
        ).join(" ") +
        "\n",
    ),
  };
  await page.setInputFiles("#fileInput", [
    fdv("FM01", 1),
    fdv("FM02", 1),
    fdv("FM03", 2),
    rain,
  ]);
  await page.waitForFunction(
    () =>
      state.files.size === 4 &&
      [...state.files.values()].every((file) => file.status === "ready") &&
      !document.body.classList.contains("operation-busy"),
    null,
    { timeout: 240000 },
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
  const run=async()=>{
    await page.evaluate(()=>{const panel=document.getElementById('completeSurveyPanel');if(panel.classList.contains('tool-collapsed'))panel.querySelector('.tool-collapse-toggle').click();});
    const generation=await page.evaluate(()=>window.__ICM_WORKBENCH__.survey.generation);
    await page.locator('#runCompleteSurveyBtn').click();
    await page.waitForFunction(g=>{const wb=window.__ICM_WORKBENCH__;return wb.survey.generation>g&&wb.surveyFresh('complete')&&!document.body.classList.contains('operation-busy')&&!document.getElementById('runCompleteSurveyBtn').disabled},generation,{timeout:240000});
  };
  await run();
  const root=process.env.ICM_EVIDENCE_DIR||'./test-results';await fs.mkdir(root,{recursive:true});
  const actual=await page.evaluate(()=>{
    const wb=window.__ICM_WORKBENCH__,s=wb.survey;
    return {candidate:s.batch.network.candidate_wapug_events.length,qualified:s.batch.network.qualified_wapug_events.length,
      monitors:s.batch.monitors.map(m=>({id:m.monitor,status:m.status,weeks:(m.weekly?.weeks||[]).map(row=>({week:row.week_ending,wapug:row.wapug_storm,rag:row.rag})),response:m.event_response?.rows?.length||0})),
      balance:s.balance.rows,current:wb.surveyFresh('balance')};
  });
  await fs.writeFile(root+'/network-wapug-actual.json',JSON.stringify(actual,null,2));
  console.log(JSON.stringify({candidate:actual.candidate,qualified:actual.qualified,monitors:actual.monitors,balance:actual.balance[0]?.upstream_sum_m3,current:actual.current}));
  verify('mapped single gauge has local candidates',actual.candidate>0,true);
  verify('single network gauge cannot qualify network WAPUG',actual.qualified,0);
  verify('weekly WAPUG flags must respect explicit network qualification',actual.monitors.flatMap(m=>m.weeks).every(row=>row.wapug===false),true);
  verify('no network event response rows reported',actual.monitors.every(m=>m.response===0),true);
  verify('actual independent continuity remains current',actual.current,true);
  verify('actual raw balance retained',Math.round(actual.balance[0].upstream_sum_m3),120960);
  assert.deepEqual(errors,[]);guard.assertClean();assert.deepEqual(failures,[],'Network WAPUG scope');
}finally{await browser.close();}
