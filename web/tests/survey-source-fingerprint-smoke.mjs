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

  const actual=await page.evaluate(()=>{
    const wb=window.__ICM_WORKBENCH__,signature=JSON.parse(wb.surveyDependencySignature('complete'));
    const files=[...state.files.values()];
    const source=spec=>{const item=files.find(f=>f.virtualPath===spec.path);return {path:spec.path,actual:item?.hash||null,recorded:spec.source_sha256||spec.source_fingerprint||null};};
    const monitors=signature.monitor_sources.map(source),rain=signature.rain_sources.map(source);
    const probe=item=>{
      const original=item.hash;
      try{item.hash='f'.repeat(64);return {applied:item.hash==='f'.repeat(64),complete:wb.surveyFresh('complete'),balance:wb.surveyFresh('balance'),monthly:wb.workflow26.monthlyReportQualification().status};}
      finally{item.hash=original;}
    };
    const monitor=probe(files.find(f=>f.virtualPath===signature.monitor_sources[0].path));
    const gauge=probe(files.find(f=>f.virtualPath===signature.rain_sources[0].path));
    return {monitors,rain,monitor,gauge,restored:{complete:wb.surveyFresh('complete'),balance:wb.surveyFresh('balance')}};
  });
  console.log('Actual signature/source-only mismatch probe '+JSON.stringify(actual));
  verify('synthetic monitor SHA mutation applied',actual.monitor.applied,true);
  verify('synthetic rainfall SHA mutation applied',actual.gauge.applied,true);
  verify('monitor signature explicitly carries exact actual SHA',actual.monitors.every(r=>r.actual&&r.actual===r.recorded),true);
  verify('rain signature explicitly carries exact actual SHA',actual.rain.every(r=>r.actual&&r.actual===r.recorded),true);
  verify('changed monitor SHA marks complete stale',actual.monitor.complete,false);
  verify('changed monitor SHA marks continuity stale',actual.monitor.balance,false);
  verify('changed monitor SHA blocks monthly export',actual.monitor.monthly,'blocked');
  verify('changed rainfall SHA marks complete stale',actual.gauge.complete,false);
  verify('changed rainfall SHA preserves independent volume balance',actual.gauge.balance,true);
  verify('changed rainfall SHA blocks monthly export',actual.gauge.monthly,'blocked');
  verify('restoring synthetic metadata leaves original complete current',actual.restored.complete,true);
  verify('restoring synthetic metadata leaves original balance current',actual.restored.balance,true);
  // Real separate continuity calculation held before engine dispatch. A rainfall-only
  // setting edit must not discard the independent hydraulic result.
  await navigate('volume-balance');
  await page.evaluate(()=>{const original=engine.call.bind(engine);window.__balanceRunOriginal=original;engine.call=async(name,...args)=>{if(name==='survey_volume_balance_result')await new Promise(resolve=>{window.__balanceRelease=resolve});return original(name,...args);};});
  await page.locator('#runSurveyBalanceBtn').click();
  await page.waitForFunction(()=>typeof window.__balanceRelease==='function');
  const priorFactor=await page.locator('#rainFactor').inputValue();
  await page.evaluate(()=>{const f=document.getElementById('rainFactor');f.value=String(Number(f.value||1)+.1);f.dispatchEvent(new Event('change',{bubbles:true}));});
  await page.evaluate(()=>{window.__balanceRelease();engine.call=window.__balanceRunOriginal;delete window.__balanceRelease;delete window.__balanceRunOriginal;});
  await page.waitForFunction(()=>!document.getElementById('runSurveyBalanceBtn').disabled,null,{timeout:180000});
  const separate=await page.evaluate(()=>{const wb=window.__ICM_WORKBENCH__,row=wb.survey.balance?.rows?.[0];return {balance:wb.surveyFresh('balance'),complete:wb.surveyFresh('complete'),upstream:row?.upstream_sum_m3,down:row?.downstream_volume_m3};});
  verify('rainfall-only setting edit preserves actual held continuity computation',separate.balance,true);
  verify('rainfall-only setting edit stales complete survey',separate.complete,false);
  verify('actual independent known continuity upstream retained',Math.abs(separate.upstream-120960)<1e-5,true);
  verify('actual independent known continuity downstream retained',Math.abs(separate.down-120960)<1e-5,true);
  await page.evaluate(value=>{const f=document.getElementById('rainFactor');f.value=value;f.dispatchEvent(new Event('change',{bubbles:true}));},priorFactor);
  // Remove and import a genuinely different local rainfall source through normal
  // Data Sources entry points. The independent balance stays current.
  await page.locator('.pw-primary-nav [data-workspace="data"]').click();
  const toggle=page.locator('#sourcePoolToggle');if(await toggle.count()&&/Show all/.test(await toggle.innerText()))await toggle.click();
  const rg=page.locator('tr[data-source-id]').filter({hasText:'RG01.R'});
  await rg.locator('[data-source-remove]').click();
  await page.waitForFunction(()=>window.__ICM_WORKBENCH__.stateSummary().readyFiles===3&&!document.body.classList.contains('operation-busy'),null,{timeout:180000});
  verify('removed gauge leaves independent balance current',await page.evaluate(()=>window.__ICM_WORKBENCH__.surveyFresh('balance')),true);
  verify('removed gauge stales complete survey',await page.evaluate(()=>window.__ICM_WORKBENCH__.surveyFresh('complete')),false);
  await page.setInputFiles('#fileInput',[{...rain,buffer:Buffer.from(rain.buffer.toString().replace(/ 12(?= |\n)/g,' 10'))}]);
  await page.waitForFunction(()=>window.__ICM_WORKBENCH__.stateSummary().readyFiles===4&&!document.body.classList.contains('operation-busy'),null,{timeout:180000});
  verify('replacement gauge leaves independent balance current',await page.evaluate(()=>window.__ICM_WORKBENCH__.surveyFresh('balance')),true);
  verify('replacement gauge leaves old complete survey stale',await page.evaluate(()=>window.__ICM_WORKBENCH__.surveyFresh('complete')),false);
  await navigate('monthly-review');
  await noPopup('Rain source replaced');
  await run();
  const after=await page.evaluate(()=>{const wb=window.__ICM_WORKBENCH__,s=JSON.parse(wb.survey.batchSignature);return {sha:s.rain_sources[0].source_sha256,complete:wb.surveyFresh('complete'),balance:wb.surveyFresh('balance')};});
  verify('complete recalculation binds different actual gauge SHA',after.sha!==actual.rain[0].actual&&/^[a-f0-9]{64}$/.test(after.sha),true);
  verify('new complete result is current',after.complete&&after.balance,true);
  await page.locator('.pw-primary-nav [data-workspace="data"]').click();
  if(await toggle.count()&&/Show all/.test(await toggle.innerText()))await toggle.click();
  const fm=page.locator('tr[data-source-id]').filter({hasText:'FM01.fdv'});
  await fm.locator('[data-source-remove]').click();
  await page.waitForFunction(()=>window.__ICM_WORKBENCH__.stateSummary().readyFiles===3&&!document.body.classList.contains('operation-busy'),null,{timeout:180000});
  verify('removed flow monitor stales both current results',await page.evaluate(()=>!window.__ICM_WORKBENCH__.surveyFresh('balance')&&!window.__ICM_WORKBENCH__.surveyFresh('complete')),true);
  await page.setInputFiles('#fileInput',[fdv('FM01',1.1)]);
  await page.waitForFunction(()=>window.__ICM_WORKBENCH__.stateSummary().readyFiles===4&&!document.body.classList.contains('operation-busy'),null,{timeout:180000});
  verify('replacement monitor with different bytes cannot revive old continuity',await page.evaluate(()=>!window.__ICM_WORKBENCH__.surveyFresh('balance')),true);
  await navigate('monthly-review');await noPopup('Flow source replaced');await run();
  const final=await page.evaluate(()=>{const wb=window.__ICM_WORKBENCH__,s=JSON.parse(wb.survey.batchSignature),row=wb.survey.balance.rows[0];return {sha:s.monitor_sources.find(m=>m.monitor==='FM01').source_sha256,up:row.upstream_sum_m3,down:row.downstream_volume_m3,fresh:wb.surveyFresh('complete')&&wb.surveyFresh('balance')};});
  const prior=actual.monitors[1].actual,newValues=upstream.map(value=>Number((value*1.1).toFixed(6))),expectedNew=newValues.slice(1).reduce((sum,v,i)=>sum+(newValues[i]+v)*150,0);
  verify('new flow result binds replacement actual SHA',final.sha!==prior&&/^[a-f0-9]{64}$/.test(final.sha),true);
  verify('new actual upstream volume matches independent trapezoid',Math.abs(final.up-(expectedUp+expectedNew))<1e-5,true);
  verify('new actual downstream volume preserved',Math.abs(final.down-(2*expectedUp))<1e-5,true);
  verify('new hydraulic and survey results are fresh',final.fresh,true);

  assert.deepEqual(errors,[]);guard.assertClean();
  assert.deepEqual(failures,[],'Source signature exact hash contract');
}finally{await browser.close();}
