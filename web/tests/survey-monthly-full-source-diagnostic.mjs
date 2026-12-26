// Separate complete-source diagnostic lane; not a replay of missing-gauge to full transition.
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
  const run=async()=>{
    await page.evaluate(()=>{const panel=document.getElementById('completeSurveyPanel');if(panel.classList.contains('tool-collapsed'))panel.querySelector('.tool-collapse-toggle').click();});
    const generation=await page.evaluate(()=>window.__ICM_WORKBENCH__.survey.generation);
    await page.locator('#runCompleteSurveyBtn').click();
    await page.waitForFunction(g=>{const wb=window.__ICM_WORKBENCH__;return wb.survey.generation>g&&wb.surveyFresh('complete')&&!document.body.classList.contains('operation-busy')&&!document.getElementById('runCompleteSurveyBtn').disabled},generation,{timeout:coldWaitMs});
  };
  console.log("FULL_SOURCE_BATCH_START");
  await run();
  console.log("FULL_SOURCE_BATCH_FINISHED");
  const evidenceDir=process.env.ICM_EVIDENCE_DIR||'./test-results';
  const fsPath=evidenceDir+'/monthly-draft-'+browserName;
  await fs.mkdir(evidenceDir,{recursive:true});
  const report=async()=>page.evaluate(()=>{
    const wb=window.__ICM_WORKBENCH__,html=wb.workflow26.monthlyReportHtml(),doc=new DOMParser().parseFromString(html,'text/html');
    const sources=[...state.files.values()].map(f=>({name:f.displayName,hash:f.hash}));
    const row=wb.survey.balance.rows[0];
    return {html,title:doc.title,body:doc.body.textContent,watermark:!!doc.querySelector('.monthly-draft-watermark'),sources,associationHash:wb.survey.associationSource.sha256,monitor:wb.survey.batch.monitors.find(m=>m.monitor==='FM03'),balance:{ratio:row.balance_ratio,downstream:row.downstream_volume_m3,upstream:row.upstream_sum_m3,formal:row.formal_decision_eligible}};
  });
  const unreviewed=await report();verify('complete sources but unreviewed remains draft',/DRAFT/.test(unreviewed.title),true);
  verify('independent balance remains formal',unreviewed.balance.formal,true);
  verify('exact downstream native volume',Math.abs(unreviewed.balance.downstream-2*expectedUp)<1e-7,true);
  verify('exact upstream native volume',Math.abs(unreviewed.balance.upstream-2*expectedUp)<1e-7,true);
  verify('all source hashes present',unreviewed.sources.every(r=>r.hash&&unreviewed.body.includes(r.hash))&&unreviewed.body.includes(unreviewed.associationHash),true);
  await fs.writeFile(evidenceDir+'/monthly-full-source-unreviewed-'+browserName+'.html',unreviewed.html);
  const oneReview=await page.evaluate(()=>{
    const wb=window.__ICM_WORKBENCH__,w=wb.workflow26,m=wb.survey.batch.monitors[0],row=w.weekRows('monitor-week',m.monitor)[0];
    w.applyWeeklyReview('monitor-week',m.monitor,w.weekKey(m.monitor,row),'auto','Reviewed one synthetic week','QA reviewer');
    const q=w.monthlyReportQualification();return {reviewed:q.reviewed,required:q.required,status:q.status};
  });
  verify('one review cannot qualify other weeks',oneReview.status,'draft');
  verify('one review recorded without blanket override',oneReview.reviewed,1);
  const reviewState=await page.evaluate(()=>{
    const wb=window.__ICM_WORKBENCH__,w=wb.workflow26,s=wb.survey;
    const before={monitors:s.batch.monitors.map(m=>({id:m.monitor,status:m.status,weeks:m.weekly?.weeks?.map(r=>({start:r.start,end:r.end,rag:r.rag}))})),gauges:s.batch.network.gauge_weekly,balance:s.balance.rows.map(r=>({rag:r.rag,formal:r.formal_decision_eligible}))};
    // Exercise the real review API, not synthetic assignments to its ledger.
    for(const m of s.batch.monitors)for(const row of w.weekRows('monitor-week',m.monitor))w.applyWeeklyReview('monitor-week',m.monitor,w.weekKey(m.monitor,row),'auto','Reviewed synthetic QA','QA reviewer');
    for(const g of s.batch.network.gauge_summary){
      const rows=w.weekRows('gauge-week',g.gauge);
      for(const row of rows)w.applyWeeklyReview('gauge-week',g.gauge,w.weekKey(g.gauge,row),'auto','Reviewed synthetic rainfall','QA reviewer');
    }
    for(const row of s.balance.rows)w.applyReview('balance',w.balanceRowKey(row),row.rag,row.rag,'Reviewed synthetic continuity','QA reviewer');
    return before;
  });
  console.log('actual review fixture '+JSON.stringify(reviewState));
  console.log('actual final qualification '+JSON.stringify(await page.evaluate(()=>window.__ICM_WORKBENCH__.workflow26.monthlyReportQualification())));
  const reviewed=await report();
  verify('current complete and reviewed can qualify',!/DRAFT/.test(reviewed.title),true);
  const eventScope=await page.evaluate(()=>window.__ICM_WORKBENCH__.workflow26.monthlyReportQualification().event_response);
  verify('positive fixture has supported event-response outcomes',eventScope.status,'assessed');
  verify('positive fixture retains four full-window network events',eventScope.qualified===4&&eventScope.assessed===12&&eventScope.unavailable===0,true);
  verify('actual native positive rows all have complete support',await page.evaluate(()=>window.__ICM_WORKBENCH__.survey.batch.monitors.every(m=>m.event_response.rows.every(r=>r.response_window_support_complete===true&&r.q_peak_window_support_complete===true&&r.depth_velocity_support_complete===true&&r.min_depth_pass!=null&&r.response_ratio_pass!=null))),true);
  verify('qualified report retains signed review identity',reviewed.body.includes('QA reviewer'),true);
  const future=await page.evaluate(()=>{const original=Date.now;Date.now=()=>original()-86400000;try{const wb=window.__ICM_WORKBENCH__,w=wb.workflow26,m=wb.survey.batch.monitors[0],row=w.weekRows('monitor-week',m.monitor)[0];return {qualification:w.monthlyReportQualification().status,reviewCurrent:w.reviewedWeekState('monitor-week',m.monitor,row).review_current};}finally{Date.now=original;}});
  verify('future-dated review cannot qualify',future.qualification,'draft');
  verify('future-dated review is historical in workspace',future.reviewCurrent,false);
  const legacy=await page.evaluate(()=>{
    const wb=window.__ICM_WORKBENCH__,w=wb.workflow26,s=wb.survey,m=s.batch.monitors[0],row=w.weekRows('monitor-week',m.monitor)[0],key=w.weekKey(m.monitor,row);
    s.reviewLedger.push({kind:'monitor-week',subject:key,event_type:'review_migrated',event_id:'synthetic-unbound-history',calculated_status_at_review:row.rag,reviewed_status:'Green',reviewer:'Legacy reviewer',event_at:new Date().toISOString()});
    w.rebuildReviewSnapshot();
    const state=w.reviewedWeekState('monitor-week',m.monitor,row),qualification=w.monthlyReportQualification().status;
    s.reviewLedger.pop();w.rebuildReviewSnapshot();
    const before=s.reviewLedger.length,balance=s.balance.rows[0];let blankBlocked=false;
    try{w.applyReview('balance',w.balanceRowKey(balance),balance.rag,balance.rag,'Synthetic blank identity','');}catch(error){blankBlocked=/reviewer name or initials/i.test(String(error.message));}
    return {current:state.review_current,historical:state.historical_review,date:state.review.reviewed_at,qualification,restored:w.monthlyReportQualification().status,blankBlocked,unchanged:before===s.reviewLedger.length};
  });
  verify('legacy unbound review remains historical',legacy.historical&&!legacy.current,true);
  verify('legacy migration event time not presented as review date',legacy.date,null);
  verify('legacy unbound override makes report draft',legacy.qualification,'draft');
  verify('restored valid synthetic reviews qualify again',legacy.restored,'qualified');
  verify('blank reviewer generic balance cannot create current override',legacy.blankBlocked&&legacy.unchanged,true);
  await fs.writeFile(evidenceDir+'/monthly-reviewed-'+browserName+'.html',reviewed.html);

  verify('qualified browser offers PDF after explicit review',await page.locator('#surveyMonthlyPdfBtn').textContent(),'Export monthly PDF');
  const blocked=await page.evaluate(async()=>{
    const original=window.open;window.open=()=>null;
    try{await window.__ICM_WORKBENCH__.workflow26.exportMonthlyPdf();return false;}
    catch(error){return /blocked the monthly PDF window/i.test(error.message);}
    finally{window.open=original;}
  });
  verify('qualified popup blocker reported without output',blocked,true);
  await page.evaluate(()=>{const field=document.getElementById('surveyBalanceTolerance');field.value='12';field.dispatchEvent(new Event('input',{bubbles:true}));field.dispatchEvent(new Event('change',{bubbles:true}));});
  await noPopup('Stale qualified assessment');
  assert.deepEqual(errors,[]);guard.assertClean();
  assert.deepEqual(failures,[],'Full-source positive qualification diagnostic failures');
  console.log('MONTHLY_FULL_SOURCE_DIAGNOSTIC_PASS '+browserName);
}catch(error){for(const context of browser.contexts())for(const page of context.pages())if(page.url().startsWith(base))console.error('MONTHLY_FULL_SOURCE_FAILURE_STATE',await page.evaluate(()=>({summary:window.__ICM_WORKBENCH__?.stateSummary(),status:document.getElementById('completeSurveyStatus')?.textContent,files:typeof state==='undefined'?[]:[...state.files.values()].map(f=>({name:f.displayName,status:f.status,error:f.error})),qualification:document.getElementById('surveyMonthlyExportQualification')?.textContent})).catch(()=>null));throw error;}finally{await browser.close();}
